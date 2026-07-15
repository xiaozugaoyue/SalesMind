"""AI 对话 API — 创建对话 / 发送消息 / AI 智能回复 / 编辑消息 / 重新生成"""

import json
import asyncio
from fastapi import APIRouter, Query, Request
from backend.database import get_db, safe_commit
from backend.schemas import (
    ApiResponse, PaginatedData,
    ConversationCreate, MessageCreate, MessageEdit,
    RegenerateRequest, StatusUpdate,
)
from backend.ai_provider import ai_provider
from backend.api.auth import get_current_user, is_admin as _is_admin

router = APIRouter()


def _get_user_id(request: Request) -> int:
    """Get current user ID from token. Returns 1 as fallback."""
    user = get_current_user(request)
    return user.get("id", 1) if user else 1


def row_to_dict(row) -> dict:
    if row is None:
        return {}
    return dict(row)


@router.get("/by-customer/{customer_id}")
def get_conversation_by_customer(customer_id: int):
    """Get existing active conversation for a customer, or return null."""
    conn = get_db()
    conv = conn.execute(
        "SELECT * FROM conversations WHERE customer_id=? AND status='active' ORDER BY updated_at DESC LIMIT 1",
        [customer_id],
    ).fetchone()
    conn.close()
    if conv:
        return ApiResponse(data=row_to_dict(conv)).model_dump()
    return ApiResponse(data=None, message="No active conversation").model_dump()


@router.post("/")
def create_conversation(request: Request, body: ConversationCreate):
    """Create a new conversation (fast, no AI blocking)."""
    uid = _get_user_id(request)
    conn = get_db()
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [body.customer_id]).fetchone()
    if not customer:
        conn.close()
        return {"code": 4004, "message": "Customer not found", "data": None}

    name = customer["name"] or "客户"
    title = body.title or f"与 {name} 的对话"

    cursor = conn.execute(
        "INSERT INTO conversations (customer_id, title, status, context, user_id) VALUES (?, ?, 'active', ?, ?)",
        [body.customer_id, title, body.context or "{}", uid],
    )
    conv_id = cursor.lastrowid

    # Add a placeholder message while AI generates
    # Default placeholder message
    placeholder = f"你好{name}，我是你的专属销售顾问，很高兴为你服务！请问有什么可以帮助你的？"
    conn.execute("INSERT INTO messages (conversation_id, role, content) VALUES (?, 'assistant', ?)", [conv_id, placeholder])
    safe_commit(conn)  # retry-safe commit

    # Try async AI generation in background
    try:
        import threading
        def gen_opening():
            try:
                client_info = {"name": customer["name"] or "客户", "company": customer["company"] or "", "position": customer["position"] or ""}
                loop = asyncio.new_event_loop()
                opening = loop.run_until_complete(ai_provider.generate_opening(client_info))
                loop.close()
                if opening and not opening.startswith('[AI Error'):
                    db2 = get_db()
                    db2.execute("UPDATE messages SET content=? WHERE id=(SELECT MAX(id) FROM messages WHERE conversation_id=?)", [opening, conv_id])
                    safe_commit(db2); db2.close()
            except: pass
        threading.Thread(target=gen_opening, daemon=True).start()
    except: pass

    conversation = conn.execute("SELECT * FROM conversations WHERE id = ?", [conv_id]).fetchone()
    messages = conn.execute("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at", [conv_id]).fetchall()
    conn.close()
    return ApiResponse(data={"conversation": row_to_dict(conversation), "messages": [row_to_dict(m) for m in messages]}).model_dump()


@router.get("/")
def list_conversations(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: str = Query(""),
    status: str = Query(""),
    sort: str = Query("updated_at"),
):
    """List conversations with filters. Scoped by owner: admin sees all, others see own."""
    conn = get_db()
    uid = _get_user_id(request)
    is_admin = _is_admin(request)

    where = ["1=1"]
    params = []

    # Data isolation: non-admin users only see their own conversations
    if not is_admin:
        where.append("c.user_id = ?")
        params.append(uid)

    if search:
        where.append("(c.title LIKE ? OR cust.name LIKE ?)")
        params.extend([f"%{search}%", f"%{search}%"])
    if status:
        where.append("c.status = ?")
        params.append(status)

    where_sql = " AND ".join(where)
    sort_col = "c.updated_at" if sort == "updated_at" else "c.created_at"

    count = conn.execute(
        f"SELECT COUNT(*) as total FROM conversations c LEFT JOIN customers cust ON c.customer_id = cust.id WHERE {where_sql}",
        params,
    ).fetchone()["total"]

    items = conn.execute(
        f"""SELECT c.*, cust.name as customer_name, cust.grade as customer_grade, cust.extra_data as customer_extra, cust.phone as customer_phone
            FROM conversations c
            LEFT JOIN customers cust ON c.customer_id = cust.id
            WHERE {where_sql} ORDER BY {sort_col} DESC LIMIT ? OFFSET ?""",
        params + [page_size, (page - 1) * page_size],
    ).fetchall()

    conn.close()
    return ApiResponse(
        data=PaginatedData(
            items=[row_to_dict(r) for r in items],
            total=count,
            page=page,
            page_size=page_size,
        ).model_dump()
    ).model_dump()


@router.get("/{conversation_id}")
def get_conversation(conversation_id: int):
    """Get conversation details."""
    conn = get_db()
    conv = conn.execute(
        """SELECT c.*, cust.name as customer_name, cust.company as customer_company, cust.grade as customer_grade, cust.extra_data as customer_extra
           FROM conversations c LEFT JOIN customers cust ON c.customer_id = cust.id
           WHERE c.id = ?""",
        [conversation_id],
    ).fetchone()
    if not conv:
        conn.close()
        return {"code": 4004, "message": "Conversation not found", "data": None}
    conn.close()
    return ApiResponse(data=row_to_dict(conv)).model_dump()


@router.get("/{conversation_id}/messages")
def get_messages(conversation_id: int):
    """Get all messages for a conversation."""
    conn = get_db()
    messages = conn.execute(
        "SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at",
        [conversation_id],
    ).fetchall()
    conn.close()
    return ApiResponse(data=[row_to_dict(m) for m in messages]).model_dump()


@router.post("/{conversation_id}/messages")
def send_message(conversation_id: int, body: MessageCreate):
    """Send a user message and get AI reply with RAG context."""
    # Phase 1: Save user message + read all context data
    conn = get_db()
    conn.execute(
        "INSERT INTO messages (conversation_id, role, content) VALUES (?, ?, ?)",
        [conversation_id, body.role, body.content],
    )

    conv = conn.execute("SELECT * FROM conversations WHERE id = ?", [conversation_id]).fetchone()
    if not conv:
        conn.close()
        return {"code": 4004, "message": "Conversation not found", "data": None}

    customer = conn.execute(
        "SELECT * FROM customers WHERE id = ?", [conv["customer_id"]]
    ).fetchone()
    customer_profile = customer["profile"] if customer and customer["profile"] else ""

    messages = conn.execute(
        "SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at",
        [conversation_id],
    ).fetchall()
    history = [{"role": m["role"], "content": m["content"]} for m in messages]

    knowledge_items = conn.execute(
        """SELECT title, content FROM knowledge
           WHERE id IN (SELECT rowid FROM knowledge_fts WHERE knowledge_fts MATCH ?)
           LIMIT 5""",
        [body.content],
    ).fetchall()
    kn_context = "\n".join(f"# {k['title']}\n{k['content'][:300]}" for k in knowledge_items) if knowledge_items else ""

    product_context = ""
    if any(kw in body.content for kw in ["价格", "配置", "型号", "多少钱", "产品", "电脑", "设备"]):
        products = conn.execute("SELECT name, specs, price, description FROM products LIMIT 5").fetchall()
        if products:
            product_context = "\n".join(
                f"# {p['name']} | 价格：{p['price']}元\n配置：{p['specs']}\n{p['description'][:200]}"
                for p in products
            )

    conn.close()  # ← Release DB lock BEFORE AI call (critical fix for database is locked)

    # Phase 2: AI call — no DB connection held, other requests can write freely
    ai_reply = asyncio.new_event_loop().run_until_complete(
        ai_provider.generate_reply(
            user_message=body.content,
            conversation_history=history,
            knowledge_context=kn_context,
            customer_profile=customer_profile,
            product_context=product_context,
        )
    )

    # Phase 3: Reopen connection, save AI reply + update timestamp
    conn = get_db()
    conn.execute(
        "INSERT INTO messages (conversation_id, role, content) VALUES (?, 'assistant', ?)",
        [conversation_id, ai_reply],
    )
    conn.execute("UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", [conversation_id])
    safe_commit(conn)  # retry-safe commit

    new_messages = conn.execute(
        "SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 2",
        [conversation_id],
    ).fetchall()
    conn.close()

    return ApiResponse(data={
        "user_message": row_to_dict(new_messages[1]) if len(new_messages) > 1 else None,
        "ai_reply": row_to_dict(new_messages[0]),
        "knowledge_used": [row_to_dict(k) for k in knowledge_items] if knowledge_items else [],
    }).model_dump()


@router.put("/messages/{message_id}")
def edit_message(message_id: int, body: MessageEdit):
    """Edit an AI message."""
    conn = get_db()
    conn.execute(
        "UPDATE messages SET content = ?, edited = 1 WHERE id = ?",
        [body.content, message_id],
    )
    safe_commit(conn)  # retry-safe commit
    msg = conn.execute("SELECT * FROM messages WHERE id = ?", [message_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(msg)).model_dump()


@router.patch("/{conversation_id}")
def update_status(conversation_id: int, body: StatusUpdate):
    """Update conversation status."""
    conn = get_db()
    conn.execute(
        "UPDATE conversations SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [body.status, conversation_id],
    )
    # If won, record in customer extra_data
    if body.status == "won":
        conn.execute(
            """UPDATE customers SET extra_data = json_set(extra_data, '$.won_at', datetime('now')),
               updated_at = CURRENT_TIMESTAMP
               WHERE id = (SELECT customer_id FROM conversations WHERE id = ?)""",
            [conversation_id],
        )
    safe_commit(conn)  # retry-safe commit
    conv = conn.execute("SELECT * FROM conversations WHERE id = ?", [conversation_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(conv)).model_dump()


@router.post("/{conversation_id}/regenerate")
def regenerate_reply(conversation_id: int):
    """Regenerate the last AI reply."""
    # Phase 1: Read all data needed + close connection
    conn = get_db()
    conv = conn.execute("SELECT * FROM conversations WHERE id = ?", [conversation_id]).fetchone()
    if not conv:
        conn.close()
        return {"code": 4004, "message": "Conversation not found", "data": None}

    messages = conn.execute(
        "SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at",
        [conversation_id],
    ).fetchall()
    history = [{"role": m["role"], "content": m["content"]} for m in messages]

    # Remove last assistant message, keep user message at end
    if history and history[-1]["role"] == "assistant":
        history.pop()
    if history and history[-1]["role"] == "user":
        last_user_msg = history[-1]["content"]
    else:
        conn.close()
        return {"code": 4000, "message": "No user message to regenerate from", "data": None}

    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [conv["customer_id"]]).fetchone()
    customer_profile = customer["profile"] if customer and customer["profile"] else ""

    knowledge_items = conn.execute(
        "SELECT title, content FROM knowledge WHERE id IN (SELECT rowid FROM knowledge_fts WHERE knowledge_fts MATCH ?) LIMIT 5",
        [last_user_msg],
    ).fetchall()
    kn_context = "\n".join(f"# {k['title']}\n{k['content'][:300]}" for k in knowledge_items) if knowledge_items else ""

    conn.close()  # ← Release DB lock BEFORE AI call

    # Phase 2: AI call (no DB held)
    ai_reply = asyncio.new_event_loop().run_until_complete(
        ai_provider.generate_reply(
            user_message=last_user_msg,
            conversation_history=history[:-1],
            knowledge_context=kn_context,
            customer_profile=customer_profile,
        )
    )

    # Phase 3: Reopen + write result
    conn = get_db()
    conn.execute(
        "INSERT INTO messages (conversation_id, role, content) VALUES (?, 'assistant', ?)",
        [conversation_id, ai_reply],
    )
    safe_commit(conn)  # retry-safe commit
    new_msg = conn.execute(
        "SELECT * FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1",
        [conversation_id],
    ).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(new_msg)).model_dump()


@router.post("/simulate")
async def simulate_customer(body: dict):
    """AI customer simulation for sales training.
    Expects: { system_prompt, message, history? }
    """
    from backend.ai_provider import ai_provider
    reply = await ai_provider.simulate_customer(
        system_prompt=body.get("system_prompt", ""),
        user_message=body.get("message", ""),
        history=body.get("history"),
    )
    return ApiResponse(data={"reply": reply}).model_dump()
