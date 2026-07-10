"""客户管理 API — 客户 CRUD / AI 画像生成 / 自动分级 / 标签管理 / 私海公海流转"""

import json
from fastapi import APIRouter, Query, Request
from backend.database import get_db
from backend.schemas import (
    ApiResponse, PaginatedData,
    CustomerCreate, CustomerUpdate,
    GradeRequest, ProfileRequest, TagsRequest, PoolRequest,
)
from backend.api.auth import get_current_user

router = APIRouter()


def row_to_dict(row) -> dict:
    if row is None:
        return {}
    return dict(row)


@router.get("/")
def list_customers(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: str = Query("", max_length=200),
    grade: str = Query(""),
    pool: str = Query(""),
    tag: str = Query(""),
    sort: str = Query("updated_at"),
):
    """List customers with pagination, search, and filters. Non-admin users see only their own customers."""
    conn = get_db()
    user = get_current_user(request)
    where_clauses = []
    params = []

    # Role-based scoping: non-admin users see only their own customers
    if not user or user.get("role", "sales") != "admin":
        uid = user.get("id", 1) if user else 1
        where_clauses.append("c.owner_id = ?")
        params.append(uid)

    if search:
        where_clauses.append("c.id IN (SELECT rowid FROM customers_fts WHERE customers_fts MATCH ?)")
        params.append(search)
    if grade:
        where_clauses.append("c.grade = ?")
        params.append(grade)
    if pool:
        where_clauses.append("c.pool = ?")
        params.append(pool)
    if tag:
        where_clauses.append("c.tags LIKE ?")
        params.append(f"%{tag}%")

    where_sql = " AND ".join(where_clauses) if where_clauses else "1=1"
    sort_col = sort if sort in ("created_at", "updated_at", "grade", "name") else "updated_at"

    # Total count
    count_row = conn.execute(
        f"SELECT COUNT(*) as total FROM customers c WHERE {where_sql}", params
    ).fetchone()
    total = count_row["total"]

    # Paginated items with revenue enrichment
    items = conn.execute(
        f"SELECT c.*, "
        f"COALESCE((SELECT SUM(total_amount) FROM quotes WHERE customer_id=c.id), 0) + "
        f"COALESCE((SELECT SUM(amount) FROM performance_records WHERE customer_id=c.id), 0) as total_revenue, "
        f"(SELECT COUNT(*) FROM quotes WHERE customer_id=c.id) + "
        f"(SELECT COUNT(*) FROM performance_records WHERE customer_id=c.id) as deal_count, "
        f"MAX((SELECT MAX(quote_date) FROM quotes WHERE customer_id=c.id), "
        f"    (SELECT MAX(deal_date) FROM performance_records WHERE customer_id=c.id)) as last_deal_date "
        f"FROM customers c WHERE {where_sql} ORDER BY {sort_col} DESC LIMIT ? OFFSET ?",
        params + [page_size, (page - 1) * page_size],
    ).fetchall()

    conn.close()
    enriched = []
    for r in items:
        d = row_to_dict(r)
        d["total_revenue"] = round(d.get("total_revenue", 0), 2)
        enriched.append(d)
    return ApiResponse(
        data=PaginatedData(
            items=enriched,
            total=total,
            page=page,
            page_size=page_size,
        ).model_dump()
    ).model_dump()


@router.post("/")
def create_customer(request: Request, body: CustomerCreate):
    """Create a new customer. owner_id set from current user."""
    user = get_current_user(request)
    owner_id = user.get("id", 1) if user else (body.owner_id or 1)
    conn = get_db()
    extra = {
        "gender": body.gender,
        "is_decision_maker": body.is_decision_maker,
        "source": body.source,
        "requirement": body.requirement,
        "douyin_id": body.douyin_id,
        "xiaohongshu_id": body.xiaohongshu_id,
        "wechat_id": body.wechat_id,
        "city": body.city,
        "company_size": body.company_size,
        "proficiency": body.proficiency,
        "communication_style": body.communication_style,
    }
    cursor = conn.execute(
        """INSERT INTO customers (name, phone, company, position, tags, pool, owner_id, extra_data)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        [body.name, body.phone, body.company, body.position, body.tags, body.pool, owner_id, json.dumps(extra, ensure_ascii=False)],
    )
    customer_id = cursor.lastrowid
    conn.commit()
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [customer_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(customer)).model_dump()


@router.post("/find-or-create")
def find_or_create_customer(request: Request, body: CustomerCreate):
    """Find existing customer by name+phone, or create new one. Returns (customer, created)."""
    user = get_current_user(request)
    owner_id = user.get("id", 1) if user else (body.owner_id or 1)
    conn = get_db()
    # Search by phone first (most unique), then by name+company
    existing = None
    if body.phone:
        existing = conn.execute("SELECT * FROM customers WHERE phone = ?", [body.phone]).fetchone()
    if not existing:
        existing = conn.execute(
            "SELECT * FROM customers WHERE name = ? AND company = ?",
            [body.name, body.company or ""],
        ).fetchone()
    if existing:
        conn.close()
        return ApiResponse(data={"customer": row_to_dict(existing), "created": False}).model_dump()

    # Create new customer with full extended fields
    extra = {
        "gender": body.gender, "is_decision_maker": body.is_decision_maker,
        "source": body.source, "requirement": body.requirement,
        "douyin_id": body.douyin_id, "xiaohongshu_id": body.xiaohongshu_id,
        "wechat_id": body.wechat_id, "city": body.city,
        "company_size": body.company_size, "proficiency": body.proficiency,
        "communication_style": body.communication_style,
    }
    cursor = conn.execute(
        "INSERT INTO customers (name, phone, company, position, tags, pool, owner_id, extra_data) VALUES (?,?,?,?,?,?,?,?)",
        [body.name, body.phone, body.company, body.position, body.tags, body.pool, owner_id, json.dumps(extra, ensure_ascii=False)],
    )
    conn.commit()
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [cursor.lastrowid]).fetchone()
    conn.close()
    return ApiResponse(data={"customer": row_to_dict(customer), "created": True}).model_dump()


# ═══ Static routes (must be before /{customer_id}) ═══

@router.get("/pool-stats")
def pool_stats(request: Request):
    """Get private vs public pool counts. Scoped by owner for non-admin."""
    conn = get_db()
    user = get_current_user(request)
    owner_filter = ""
    owner_params = []
    if not user or user.get("role", "sales") != "admin":
        uid = user.get("id", 1) if user else 1
        owner_filter = " AND owner_id = ?"
        owner_params = [uid]
    private_count = conn.execute(
        f"SELECT COUNT(*) as c FROM customers WHERE pool='private'{owner_filter}", owner_params
    ).fetchone()["c"]
    public_count = conn.execute(
        f"SELECT COUNT(*) as c FROM customers WHERE pool='public'{owner_filter}", owner_params
    ).fetchone()["c"]
    stale = conn.execute(
        f"SELECT COUNT(*) as c FROM customers WHERE pool='private' AND updated_at <= datetime('now','-30 days'){owner_filter}", owner_params
    ).fetchone()["c"]
    conn.close()
    return ApiResponse(data={"private": private_count, "public": public_count, "stale": stale}).model_dump()


@router.post("/auto-flow")
def auto_flow(days: int = 30):
    """Auto-move stale private customers to public pool."""
    conn = get_db()
    result = conn.execute(
        "UPDATE customers SET pool='public', updated_at=CURRENT_TIMESTAMP WHERE pool='private' AND updated_at <= datetime('now', ?)",
        [f'-{days} days'],
    )
    conn.commit()
    count = result.rowcount
    conn.close()
    return ApiResponse(data={"moved": count}, message=f"{count} customers moved to public pool").model_dump()


@router.post("/batch-pool")
def batch_pool(customer_ids: list[int], pool: str = "public"):
    """Batch move customers between pools."""
    conn = get_db()
    for cid in customer_ids:
        conn.execute("UPDATE customers SET pool=?, updated_at=CURRENT_TIMESTAMP WHERE id=?", [pool, cid])
    conn.commit()
    conn.close()
    return ApiResponse(message=f"{len(customer_ids)} customers moved to {pool}").model_dump()


@router.get("/{customer_id}/deals")
def get_customer_deals(customer_id: int):
    """Get all deals for a customer from both quotes and performance_records."""
    conn = get_db()
    # Quotes — use subquery to get representative item info (first item),
    # avoiding row duplication from LEFT JOIN with quote_items
    quotes = conn.execute("""
        SELECT q.id, q.title, q.total_amount as amount, q.quote_date as deal_date,
               q.status, q.quoter_name as salesperson, 'quote' as source,
               (SELECT qi.rental_period FROM quote_items qi WHERE qi.quote_id = q.id LIMIT 1) as rental_period,
               (SELECT qi.monthly_rental_price FROM quote_items qi WHERE qi.quote_id = q.id LIMIT 1) as unit_price,
               (SELECT SUM(qi.quantity) FROM quote_items qi WHERE qi.quote_id = q.id) as quantity
        FROM quotes q
        WHERE q.customer_id = ?
    """, [customer_id]).fetchall()

    # Performance records
    perf = conn.execute("""
        SELECT id, title, amount, deal_date,
               'completed' as status, salesperson,
               source, rental_period, unit_price, quantity
        FROM performance_records WHERE customer_id = ?
    """, [customer_id]).fetchall()

    unified = [dict(r) for r in quotes] + [dict(r) for r in perf]
    unified.sort(key=lambda x: x.get("deal_date") or "", reverse=True)
    conn.close()
    return ApiResponse(data=unified).model_dump()


@router.post("/{customer_id}/deals")
def add_customer_deal(customer_id: int, amount: float = 0, rental_period: int = 6, title: str = "", close_date: str = ""):
    """Add a won deal for a customer."""
    conn = get_db()
    cust = conn.execute("SELECT name, owner_id FROM customers WHERE id=?", [customer_id]).fetchone()
    if not cust: conn.close(); return {"code": 4004, "message": "Customer not found", "data": None}
    # Get salesperson name from owner
    owner_name = ""
    if cust["owner_id"]:
        owner = conn.execute("SELECT name FROM users WHERE id=?", [cust["owner_id"]]).fetchone()
        owner_name = owner["name"] if owner else ""
    deal_date = close_date or __import__('datetime').date.today().isoformat()
    c = conn.execute("INSERT INTO quotes (title,customer_id,company_name,quoter_name,contact_info,total_amount,quote_date) VALUES (?,?,?,?,?,?,?)",
                     [title or f"{cust['name']} 成交订单", customer_id, "", owner_name, "", amount, deal_date])
    qid = c.lastrowid
    conn.execute("INSERT INTO quote_items (quote_id,product_id,product_name,specs,monthly_rental_price,price_tier,rental_period,quantity,subtotal) VALUES (?,?,?,?,?,?,?,?,?)",
                 [qid, 1, title or "成交", "{}", amount / max(rental_period, 1), "original", rental_period, 1, amount])
    conn.commit()
    deal = conn.execute("SELECT * FROM quotes WHERE id=?", [qid]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(deal)).model_dump()


@router.put("/deals/{deal_id}")
def update_deal(deal_id: int, amount: float = 0, rental_period: int = 6, close_date: str = "", quoter_name: str = ""):
    """Update a deal (admin/manager can edit any deal)."""
    conn = get_db()
    upd = {}
    if amount > 0: upd["total_amount"] = amount
    if rental_period: upd["rental_period"] = rental_period
    if close_date: upd["quote_date"] = close_date
    if quoter_name: upd["quoter_name"] = quoter_name
    if upd:
        sets = ", ".join(f"{k}=?" for k in upd)
        vals = list(upd.values()) + [deal_id]
        conn.execute(f"UPDATE quotes SET {sets} WHERE id=?", vals)
        if rental_period:
            conn.execute("UPDATE quote_items SET rental_period=?, monthly_rental_price=?, subtotal=? WHERE quote_id=?",
                         [rental_period, amount/max(rental_period,1), amount, deal_id])
        conn.commit()
    deal = conn.execute("SELECT * FROM quotes WHERE id=?", [deal_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(deal)).model_dump()


# ═══ Parameterized routes ═══

@router.get("/{customer_id}")
def get_customer(customer_id: int):
    """Get customer details with recent conversation summary."""
    conn = get_db()
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [customer_id]).fetchone()
    if not customer:
        conn.close()
        return {"code": 4004, "message": "Customer not found", "data": None}

    # Recent conversations
    conversations = conn.execute(
        "SELECT id, title, status, updated_at FROM conversations WHERE customer_id = ? ORDER BY updated_at DESC LIMIT 5",
        [customer_id],
    ).fetchall()

    # Revenue summary from both systems
    quote_rev = conn.execute(
        "SELECT COALESCE(SUM(total_amount), 0), COUNT(*), MAX(quote_date) FROM quotes WHERE customer_id = ?",
        [customer_id]
    ).fetchone()
    perf_rev = conn.execute(
        "SELECT COALESCE(SUM(amount), 0), COUNT(*), MAX(deal_date) FROM performance_records WHERE customer_id = ?",
        [customer_id]
    ).fetchone()

    result = row_to_dict(customer)
    # Join owner name (ponytail: one query beats two)
    owner = conn.execute("SELECT name, role FROM users WHERE id=?", [customer["owner_id"] or 0]).fetchone()
    result["owner_name"] = owner["name"] if owner else ""
    result["owner_role"] = owner["role"] if owner else ""
    result["recent_conversations"] = [row_to_dict(c) for c in conversations]
    result["total_revenue"] = round((quote_rev[0] or 0) + (perf_rev[0] or 0), 2)
    result["deal_count"] = (quote_rev[1] or 0) + (perf_rev[1] or 0)
    result["last_deal_date"] = max(quote_rev[2] or "", perf_rev[2] or "")
    conn.close()
    return ApiResponse(data=result).model_dump()


@router.put("/{customer_id}")
def update_customer(customer_id: int, body: CustomerUpdate):
    """Update customer fields. Extended profile fields go into extra_data JSON."""
    conn = get_db()
    data = body.model_dump(exclude_none=True)
    # Separate core fields from extra_data fields
    core_fields = {"name", "phone", "company", "position", "grade", "profile", "tags", "pool", "extra_data"}
    extra_fields = {
        "gender", "is_decision_maker", "source", "requirement",
        "douyin_id", "xiaohongshu_id", "wechat_id", "city", "company_size",
        "proficiency", "communication_style",
        "stage", "next_follow_up", "estimated_amount", "estimated_close_date", "favorite",
    }

    core_updates = {k: v for k, v in data.items() if k in core_fields}
    extra_updates = {k: v for k, v in data.items() if k in extra_fields}

    # Merge extra_updates into existing extra_data
    if extra_updates:
        existing = conn.execute("SELECT extra_data FROM customers WHERE id=?", [customer_id]).fetchone()
        current_extra = json.loads(existing["extra_data"] or "{}")
        current_extra.update(extra_updates)
        core_updates["extra_data"] = json.dumps(current_extra, ensure_ascii=False)

    if core_updates:
        set_clause = ", ".join(f"{k} = ?" for k in core_updates)
        values = list(core_updates.values()) + [customer_id]
        conn.execute(f"UPDATE customers SET {set_clause}, updated_at = CURRENT_TIMESTAMP WHERE id = ?", values)

    # Sync follow-up: when next_follow_up is set, create/update follow_ups record
    nfu = extra_updates.get("next_follow_up") or (data.get("next_follow_up") if "next_follow_up" in data else None)
    if nfu:
        cust_name = conn.execute("SELECT name FROM customers WHERE id=?", [customer_id]).fetchone()
        existing_fu = conn.execute(
            "SELECT id FROM follow_ups WHERE customer_id=? AND status='pending' AND date(reminder_time)=date(?)",
            [customer_id, nfu]
        ).fetchone()
        if existing_fu:
            conn.execute("UPDATE follow_ups SET reminder_time=? WHERE id=?", [nfu, existing_fu["id"]])
        else:
            conn.execute(
                "INSERT INTO follow_ups (customer_id, reminder_time, status, note) VALUES (?,?, 'pending', ?)",
                [customer_id, nfu, f"跟进 {cust_name['name'] if cust_name else ''}"]
            )

    conn.commit()
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [customer_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(customer)).model_dump()


@router.delete("/{customer_id}")
def delete_customer(customer_id: int):
    """Delete a customer (cascades to conversations and messages)."""
    conn = get_db()
    conn.execute("DELETE FROM customers WHERE id = ?", [customer_id])
    conn.commit()
    conn.close()
    return ApiResponse(message="Customer deleted").model_dump()


@router.post("/{customer_id}/grade")
def grade_customer(customer_id: int, body: GradeRequest = None):
    """Grade a customer using AI analysis."""
    conn = get_db()
    # Get conversation history for AI analysis
    messages = conn.execute(
        """SELECT m.role, m.content FROM messages m
           JOIN conversations c ON m.conversation_id = c.id
           WHERE c.customer_id = ? ORDER BY m.created_at""",
        [customer_id],
    ).fetchall()
    history = [{"role": m["role"], "content": m["content"]} for m in messages]

    import asyncio
    from backend.ai_provider import ai_provider

    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [customer_id]).fetchone()
    profile = customer["profile"] or ""
    history_text = "\n".join(f"{h['role']}: {h['content']}" for h in history)
    grade, reason = asyncio.new_event_loop().run_until_complete(
        ai_provider.auto_grade(profile, history_text or "No conversation yet")
    )

    conn.execute("UPDATE customers SET grade = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [grade, customer_id])
    conn.commit()
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [customer_id]).fetchone()
    conn.close()
    return ApiResponse(data={"grade": grade, "reason": reason, "customer": row_to_dict(customer)}).model_dump()


@router.post("/{customer_id}/profile")
def generate_profile(customer_id: int):
    """Generate AI customer profile."""
    conn = get_db()
    messages = conn.execute(
        """SELECT m.role, m.content FROM messages m
           JOIN conversations c ON m.conversation_id = c.id
           WHERE c.customer_id = ? ORDER BY m.created_at""",
        [customer_id],
    ).fetchall()
    history = [{"role": m["role"], "content": m["content"]} for m in messages]

    import asyncio
    from backend.ai_provider import ai_provider

    profile = asyncio.new_event_loop().run_until_complete(
        ai_provider.generate_profile(history)
    )
    profile_json = json.dumps(profile, ensure_ascii=False)

    conn.execute("UPDATE customers SET profile = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [profile_json, customer_id])
    conn.commit()
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [customer_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(customer)).model_dump()


@router.put("/{customer_id}/tags")
def update_tags(customer_id: int, body: TagsRequest):
    """Update customer tags."""
    conn = get_db()
    conn.execute("UPDATE customers SET tags = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [body.tags, customer_id])
    conn.commit()
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [customer_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(customer)).model_dump()


@router.put("/{customer_id}/pool")
def update_pool(customer_id: int, body: PoolRequest):
    """Move customer between private and public pool."""
    conn = get_db()
    conn.execute("UPDATE customers SET pool = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [body.pool, customer_id])
    conn.commit()
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [customer_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(customer)).model_dump()
