"""客户管理 API — 客户 CRUD / AI 画像生成 / 自动分级 / 标签管理 / 私海公海流转"""

import json
from fastapi import APIRouter, Query, Request
from backend.database import get_db, safe_commit, db_conn
from backend.schemas import (
    ApiResponse, PaginatedData,
    CustomerCreate, CustomerUpdate,
    GradeRequest, ProfileRequest, TagsRequest, PoolRequest,
    BatchUpdateRequest, BatchPoolRequest, BatchDeleteRequest,
)
from backend.api.auth import get_current_user, require_admin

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
    stage: str = Query(""),
    source: str = Query(""),
    status: str = Query(""),
    date_from: str = Query(""),
    date_to: str = Query(""),
    owner: int = Query(0),
    sort: str = Query("updated_at"),
):
    """List customers with pagination, search, and filters. Non-admin users see only their own customers."""
    conn = get_db()
    user = get_current_user(request)
    where_clauses = []
    params = []

    # Role-based scoping
    user_role = user.get("role", "sales") if user else "sales"
    is_team = user_role in ("admin", "leader")
    if pool == "public":
        where_clauses.append("c.pool = 'public'")
    elif pool == "private":
        if is_team and owner > 0:
            where_clauses.append("c.pool = 'private' AND c.owner_id = ?")
            params.append(owner)
        elif is_team:
            where_clauses.append("c.pool = 'private'")  # 全团队私海（管理端）
        else:
            uid = user.get("id", 1) if user else 1
            where_clauses.append("c.pool = 'private' AND c.owner_id = ?")
            params.append(uid)
    else:
        # 不指定池（列表页等）：admin/leader 看全部；销售看「自己的私海 + 全部公海」
        if is_team and owner > 0:
            where_clauses.append("c.owner_id = ?")
            params.append(owner)
        elif not is_team:
            uid = user.get("id", 1) if user else 1
            where_clauses.append("(c.pool = 'public' OR (c.pool = 'private' AND c.owner_id = ?))")
            params.append(uid)
        # is_team and owner == 0 → 不加过滤，返回全部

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
    if stage:
        where_clauses.append("json_extract(c.extra_data, '$.stage') = ?")
        params.append(stage)
    if source:
        where_clauses.append("json_extract(c.extra_data, '$.source') = ?")
        params.append(source)
    if status:
        where_clauses.append("c.id IN (SELECT customer_id FROM conversations WHERE status = ?)")
        params.append(status)
    if date_from:
        where_clauses.append("c.created_at >= ?")
        params.append(date_from)
    if date_to:
        where_clauses.append("c.created_at <= ?")
        params.append(date_to + " 23:59:59")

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
    safe_commit(conn)  # retry-safe commit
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
    safe_commit(conn)  # retry-safe commit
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
    else:
        owner_filter = ""
        owner_params = []
    private_count = conn.execute(
        f"SELECT COUNT(*) as c FROM customers WHERE pool='private'{owner_filter}", owner_params
    ).fetchone()["c"]
    # 公海池共享，数量不按 owner 统计
    public_count = conn.execute(
        "SELECT COUNT(*) as c FROM customers WHERE pool='public'", []
    ).fetchone()["c"]
    stale = conn.execute(
        f"SELECT COUNT(*) as c FROM customers WHERE pool='private' AND updated_at <= datetime('now','-30 days'){owner_filter}", owner_params
    ).fetchone()["c"]
    conn.close()
    return ApiResponse(data={"private": private_count, "public": public_count, "stale": stale}).model_dump()


def run_auto_flow(no_followup_days: int = 30, grace_days: int = 10) -> int:
    """自动将“长期无跟进记录”的私海客户转入公海。

    规则：私海 + 未成交 + 录入已满 grace_days 天（新客户保护期）+ 最近
    no_followup_days 天内 follow_ups 表中没有任何该客户的跟进记录 → 转入公海。
    两个窗口相互独立：grace_days 只决定“新客户在录入后多少天内永不被自动清”，
    no_followup_days 决定“老客户多少天无跟进才清”。
    新增“新客户保护期”：录入未满 grace_days 天的客户永不被自动清，
    给销售足够的首次跟进窗口，避免刚录入的客户被误扫进公海。
    转入时记录 released_by_owner_id = 原 owner（”放它去公海的人“），使其需等 3 天冷却
    才能自行领回，他人可立即领取。
    返回实际移动的数量。
    """
    with db_conn() as conn:
        result = conn.execute(
            "UPDATE customers SET pool='public', released_by_owner_id = owner_id, owner_id=NULL, "
            "entered_public_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP "
            "WHERE pool='private' "
            "AND COALESCE(json_extract(extra_data, '$.stage'), '') != '已成交' "
            "AND created_at <= datetime('now', ?) "  # 新客户保护期：录入已满 grace_days 天
            "AND id NOT IN ("
            "    SELECT DISTINCT customer_id FROM follow_ups "
            "    WHERE created_at >= datetime('now', ?)"
            ")",
            [f'-{grace_days} days', f'-{no_followup_days} days'],
        )
        safe_commit(conn)  # retry-safe commit
        count = result.rowcount
    return count


@router.post("/auto-flow")
def auto_flow(days: int = 30):
    """手动触发：将长期无跟进记录的私海客户转入公海（默认30天）。已成交客户永远不流入公海。"""
    count = run_auto_flow(no_followup_days=days)
    return ApiResponse(data={"moved": count}, message=f"{count} customers moved to public pool").model_dump()


@router.post("/batch-pool")
def batch_pool(request: Request, body: BatchPoolRequest):
    """Batch move customers between pools. 公海客户流入后3天内不能批量转回私海。"""
    user = get_current_user(request)
    uid = user.get("id", 1) if user else 1
    customer_ids = body.customer_ids
    pool = body.pool
    conn = get_db()
    if pool == "private":
        # 检查哪些在冷却期内（用 entered_public_at，避免被普通编辑重置）
        # 冷却期只卡"本人放进去的"：别人放进公海的不受3天限制
        cooling_ids = conn.execute(
            "SELECT id FROM customers WHERE id IN ({}) AND pool='public' AND entered_public_at > datetime('now', '-3 days') "
            "AND released_by_owner_id = ?".format(
                ",".join("?" for _ in customer_ids)
            ),
            customer_ids + [uid],
        ).fetchall()
        if cooling_ids:
            conn.close()
            ids = [r["id"] for r in cooling_ids]
            return ApiResponse(code=4003, message=f"以下客户由你本人放入公海不足3天，暂不可领回: {ids}").model_dump()
    for cid in customer_ids:
        if pool == "private":
            # 认领：归属当前用户，清空流入时间
            conn.execute(
                "UPDATE customers SET pool='private', owner_id=?, entered_public_at=NULL, released_by_owner_id=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?",
                [uid, cid],
            )
        else:
            # 释放到公海：记录"谁放的"，解除归属，重置流入时间
            conn.execute(
                "UPDATE customers SET pool='public', released_by_owner_id = owner_id, owner_id=NULL, entered_public_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=?",
                [cid],
            )
    safe_commit(conn)  # retry-safe commit
    conn.close()
    return ApiResponse(message=f"{len(customer_ids)} customers moved to {pool}").model_dump()


@router.post("/batch-update")
def batch_update(body: BatchUpdateRequest):
    """批量更新客户：阶段(写入 extra_data JSON)/标签(主表)/负责人(主表)。空字段表示不改。"""
    customer_ids = body.customer_ids
    stage = body.stage
    tags = body.tags
    owner_id = body.owner_id
    if not customer_ids:
        return ApiResponse(code=4001, message="未选择客户").model_dump()
    conn = get_db()
    for cid in customer_ids:
        extra_payload: dict = {}
        if stage:
            extra_payload["stage"] = stage
        core: dict = {}
        if tags != "":
            core["tags"] = tags
        if owner_id > 0:
            core["owner_id"] = owner_id
        if extra_payload:
            existing = conn.execute("SELECT extra_data FROM customers WHERE id=?", [cid]).fetchone()
            if existing:
                current_extra = json.loads(existing["extra_data"] or "{}")
                current_extra.update(extra_payload)
                core["extra_data"] = json.dumps(current_extra, ensure_ascii=False)
        if core:
            set_clause = ", ".join(f"{k} = ?" for k in core)
            conn.execute(f"UPDATE customers SET {set_clause}, updated_at = CURRENT_TIMESTAMP WHERE id = ?", list(core.values()) + [cid])
    safe_commit(conn)
    conn.close()
    return ApiResponse(message=f"已更新 {len(customer_ids)} 个客户").model_dump()


@router.post("/batch-delete")
def batch_delete(request: Request, body: BatchDeleteRequest):
    """批量删除客户（级联删除关联对话与消息）。仅管理员可用。"""
    require_admin(request)  # 非管理员直接 403
    customer_ids = body.customer_ids
    if not customer_ids:
        return ApiResponse(code=4001, message="未选择客户").model_dump()
    conn = get_db()
    for cid in customer_ids:
        conn.execute("DELETE FROM customers WHERE id = ?", [cid])
    safe_commit(conn)
    conn.close()
    return ApiResponse(message=f"已删除 {len(customer_ids)} 个客户").model_dump()


@router.delete("/{customer_id}")
def delete_customer(request: Request, customer_id: int):
    """删除单个客户（级联删除关联对话与消息）。仅管理员可用。"""
    require_admin(request)  # 非管理员直接 403
    conn = get_db()
    conn.execute("DELETE FROM customers WHERE id = ?", [customer_id])
    safe_commit(conn)
    conn.close()
    return ApiResponse(message="Customer deleted").model_dump()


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
    safe_commit(conn)  # retry-safe commit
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
        safe_commit(conn)  # retry-safe commit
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

    safe_commit(conn)  # retry-safe commit
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [customer_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(customer)).model_dump()


@router.post("/{customer_id}/grade")
def grade_customer(customer_id: int, body: GradeRequest = None):
    """Grade a customer using AI analysis."""
    # Phase 1: Read data + close connection (don't hold lock during AI call)
    conn = get_db()
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [customer_id]).fetchone()
    if not customer:
        conn.close()
        return {"code": 4004, "message": "Customer not found", "data": None}

    messages = conn.execute(
        """SELECT m.role, m.content FROM messages m
           JOIN conversations c ON m.conversation_id = c.id
           WHERE c.customer_id = ? ORDER BY m.created_at""",
        [customer_id],
    ).fetchall()
    profile = customer["profile"] or ""
    history = [{"role": m["role"], "content": m["content"]} for m in messages]
    conn.close()  # ← Release lock BEFORE AI call

    # Phase 2: AI call (no DB connection held)
    import asyncio
    from backend.ai_provider import ai_provider

    history_text = "\n".join(f"{h['role']}: {h['content']}" for h in history)
    grade, reason = asyncio.new_event_loop().run_until_complete(
        ai_provider.auto_grade(profile, history_text or "No conversation yet")
    )

    # Phase 3: Reopen connection, write result, close again
    conn = get_db()
    conn.execute("UPDATE customers SET grade = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [grade, customer_id])
    safe_commit(conn)  # retry-safe commit
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [customer_id]).fetchone()
    conn.close()
    return ApiResponse(data={"grade": grade, "reason": reason, "customer": row_to_dict(customer)}).model_dump()


@router.post("/{customer_id}/profile")
def generate_profile(customer_id: int):
    """Generate AI customer profile."""
    # Phase 1: Read data + close connection (don't hold lock during AI call)
    conn = get_db()
    messages = conn.execute(
        """SELECT m.role, m.content FROM messages m
           JOIN conversations c ON m.conversation_id = c.id
           WHERE c.customer_id = ? ORDER BY m.created_at""",
        [customer_id],
    ).fetchall()
    history = [{"role": m["role"], "content": m["content"]} for m in messages]
    conn.close()  # ← Release lock BEFORE AI call

    # Phase 2: AI call (no DB connection held)
    import asyncio
    from backend.ai_provider import ai_provider

    profile = asyncio.new_event_loop().run_until_complete(
        ai_provider.generate_profile(history)
    )
    profile_json = json.dumps(profile, ensure_ascii=False)

    # Phase 3: Reopen connection, write result, close again
    conn = get_db()
    conn.execute("UPDATE customers SET profile = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [profile_json, customer_id])
    safe_commit(conn)  # retry-safe commit
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [customer_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(customer)).model_dump()


@router.put("/{customer_id}/tags")
def update_tags(customer_id: int, body: TagsRequest):
    """Update customer tags."""
    conn = get_db()
    conn.execute("UPDATE customers SET tags = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [body.tags, customer_id])
    safe_commit(conn)  # retry-safe commit
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [customer_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(customer)).model_dump()


@router.put("/{customer_id}/pool")
def update_pool(customer_id: int, body: PoolRequest, request: Request):
    """Move customer between private and public pool. 公海客户流入后3天内不能转回私海。"""
    user = get_current_user(request)
    uid = user.get("id", 1) if user else 1
    conn = get_db()
    cust = conn.execute("SELECT pool, owner_id FROM customers WHERE id=?", [customer_id]).fetchone()
    if body.pool == "private":
        # 从公海转私海：冷却期只卡"本人放进去的"，别人放进公海的不受3天限制
        if cust and cust["pool"] == "public":
            cooldown = conn.execute(
                "SELECT CASE WHEN entered_public_at > datetime('now', '-3 days') AND released_by_owner_id = ? THEN 1 ELSE 0 END as cooling "
                "FROM customers WHERE id=?",
                [uid, customer_id],
            ).fetchone()
            if cooldown and cooldown["cooling"] == 1:
                conn.close()
                return ApiResponse(code=4003, message="该客户由你本人放入公海，3天内不能自行领回").model_dump()
        # 认领：归属当前用户，清空流入时间与释放人
        conn.execute(
            "UPDATE customers SET pool='private', owner_id=?, entered_public_at=NULL, released_by_owner_id=NULL, updated_at=CURRENT_TIMESTAMP WHERE id=?",
            [uid, customer_id],
        )
    else:
        # 释放到公海：记录"谁放的"，解除归属，重置流入时间
        old_owner = cust["owner_id"] if cust else None
        conn.execute(
            "UPDATE customers SET pool='public', owner_id=NULL, released_by_owner_id=?, entered_public_at=CURRENT_TIMESTAMP, updated_at=CURRENT_TIMESTAMP WHERE id=?",
            [old_owner, customer_id],
        )
    safe_commit(conn)  # retry-safe commit
    customer = conn.execute("SELECT * FROM customers WHERE id = ?", [customer_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(customer)).model_dump()
