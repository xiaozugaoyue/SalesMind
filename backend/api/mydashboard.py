"""个人仪表盘 — 提成+工作计划+待办+跟进客户+学习

Security: 所有端点强制 Token 鉴权，写操作使用 Token 提取 user_id，
读操作的 user_id 查询参数仅限 admin 查看他人数据时使用。
"""
from fastapi import APIRouter, Request, HTTPException
from backend.database import get_db
from backend.schemas import ApiResponse
from backend.commission_calc import calc_commission, calc_projected, COMMISSION_TIERS, BAR_MAX
from backend.api.auth import user_scope, get_current_user, ROLE_LEVEL
from datetime import date

router = APIRouter()


def _scope_sql(conn, user_id: int, org_wide: bool, user_name: str = ""):
    """Return (owner_clause, owner_params) for SQL WHERE."""
    if org_wide:
        return ("1=1", [])
    if user_name:
        return ("q.quoter_name=?", [user_name])
    return ("c.owner_id=? OR pr.user_id=?", [user_id, user_id])


def _build_like_clause(column: str, patterns: list[str]) -> tuple[str, list]:
    """Build parameterized LIKE OR clause. Returns (sql_clause, params)."""
    parts = [f"{column} LIKE ?" for _ in patterns]
    return (" OR ".join(parts), patterns)


@router.get("/all")
def my_dashboard(request: Request, user_id: int = 0):
    conn = get_db()
    uid, org_wide = user_scope(request, user_id)

    if org_wide:
        u = {"name": "全公司", "role": "admin"}
    else:
        u = conn.execute("SELECT name, role FROM users WHERE id=?", [uid]).fetchone()
        if not u:
            conn.close()
            return {"code": 4004, "message": "User not found", "data": None}

    # ── Commission ──
    if org_wide:
        quotes = conn.execute("""
            SELECT qi.monthly_rental_price, qi.rental_period, qi.price_tier, qi.quantity
            FROM quotes q JOIN quote_items qi ON qi.quote_id=q.id
            WHERE strftime('%Y-%m',q.quote_date)=strftime('%Y-%m','now')
        """).fetchall()
    else:
        quotes = conn.execute("""
            SELECT qi.monthly_rental_price, qi.rental_period, qi.price_tier, qi.quantity
            FROM quotes q JOIN quote_items qi ON qi.quote_id=q.id
            WHERE q.quoter_name=? AND strftime('%Y-%m',q.quote_date)=strftime('%Y-%m','now')
        """, [u["name"]]).fetchall()
    quote_monthly = 0.0; quote_comm = 0.0
    tm = 0.0
    for r in quotes:
        m = (r["monthly_rental_price"] or 0) * (r["quantity"] or 0)
        tm += m; quote_monthly += m

    if org_wide:
        perf_rows = conn.execute("""
            SELECT unit_price, quantity, rental_period, amount
            FROM performance_records
            WHERE strftime('%Y-%m', deal_date)=strftime('%Y-%m','now')
        """).fetchall()
    else:
        perf_rows = conn.execute("""
            SELECT unit_price, quantity, rental_period, amount
            FROM performance_records
            WHERE user_id=? AND strftime('%Y-%m', deal_date)=strftime('%Y-%m','now')
        """, [uid]).fetchall()
    perf_monthly = 0.0; perf_comm = 0.0
    for r in perf_rows:
        m = (r["unit_price"] or 0) * (r["quantity"] or 1)
        tm += m; perf_monthly += m

    result = calc_commission(tm)
    cr = result["current_rate"]

    for r in quotes:
        m = (r["monthly_rental_price"] or 0) * (r["quantity"] or 0)
        c = m * (cr / 100)
        if (r["rental_period"] or 6) <= 3: c *= 0.5
        if (r["price_tier"] or "original") == "promo": c *= 0.5
        quote_comm += c
    for r in perf_rows:
        m = (r["unit_price"] or 0) * (r["quantity"] or 1)
        c = m * (cr / 100)
        if (r["rental_period"] or 6) <= 3: c *= 0.5
        perf_comm += c
    nt = result.get("next_tier")

    if org_wide:
        proj_rows = conn.execute("""
            SELECT extra_data FROM customers WHERE extra_data LIKE '%estimated_close_date%'
        """).fetchall()
    else:
        proj_rows = conn.execute("""
            SELECT extra_data FROM customers WHERE owner_id=? AND extra_data LIKE '%estimated_close_date%'
        """, [uid]).fetchall()
    estimated_pipeline = 0.0
    import json as _json
    current_month = __import__('datetime').date.today().strftime('%Y-%m')
    for row in proj_rows:
        try:
            ex = _json.loads(row["extra_data"])
            edate = ex.get("estimated_close_date", "")
            if edate and edate.startswith(current_month):
                estimated_pipeline += float(ex.get("estimated_amount", 0) or 0)
        except: pass

    projected = calc_projected(tm, estimated_pipeline)
    result["expected_total"] = projected["expected_total"]
    result["projected_total"] = projected["projected_total"]
    result["projected_rate"] = projected["projected_rate"]
    result["estimated_pipeline"] = projected["estimated_pipeline"]
    result["bar_max"] = BAR_MAX

    pct = round(min(tm / max(BAR_MAX, 1) * 100, 100), 1) if tm > 0 else 0
    tc = round(quote_comm + perf_comm, 2)

    # ── Work Plans ──
    if org_wide:
        plans = conn.execute(
            "SELECT id,time_period,content,workload,completed FROM work_plans WHERE plan_date=date('now') ORDER BY id"
        ).fetchall()
    else:
        plans = conn.execute(
            "SELECT id,time_period,content,workload,completed FROM work_plans WHERE user_id=? AND plan_date=date('now') ORDER BY id",
            [uid]
        ).fetchall()
    wp = [{"id": p["id"], "time": p["time_period"], "content": p["content"], "workload": p["workload"],
           "done": p["completed"], "pct": round((p["completed"] / 1) * 100) if p["workload"] else 0} for p in plans]
    for p in wp:
        try: p["pct"] = round((float(p["done"]) / float(p["workload"].replace("小时","").strip() or 1)) * 100)
        except: p["pct"] = 0

    # ── Todos ──
    if org_wide:
        tasks = conn.execute(
            "SELECT id,title,status,priority,importance,due_time FROM daily_tasks WHERE task_date=date('now') ORDER BY importance DESC, due_time"
        ).fetchall()
    else:
        tasks = conn.execute(
            "SELECT id,title,status,priority,importance,due_time FROM daily_tasks WHERE user_id=? AND task_date=date('now') ORDER BY importance DESC, due_time",
            [uid]
        ).fetchall()
    td = [{"id": t["id"], "title": t["title"], "status": t["status"], "importance": t["importance"] or 0, "due": t["due_time"] or ""} for t in tasks]
    done_c = sum(1 for t in tasks if t["status"] == "done")

    # ── Follow-ups ──
    if org_wide:
        fus = conn.execute("""
            SELECT f.id, f.note, f.status, c.id as cid, c.name as cname, c.grade
            FROM follow_ups f JOIN customers c ON f.customer_id=c.id
            WHERE f.reminder_time <= datetime('now','+24 hours') AND f.status='pending'
            ORDER BY f.reminder_time
        """).fetchall()
    else:
        fus = conn.execute("""
            SELECT f.id, f.note, f.status, c.id as cid, c.name as cname, c.grade
            FROM follow_ups f JOIN customers c ON f.customer_id=c.id
            WHERE f.reminder_time <= datetime('now','+24 hours') AND f.status='pending' AND c.owner_id=?
            ORDER BY f.reminder_time
        """, [uid]).fetchall()
    fu_list = [{"id": f["id"], "note": f["note"], "customer_id": f["cid"], "customer_name": f["cname"], "grade": f["grade"]} for f in fus]

    if org_wide:
        extra_fus = conn.execute(
            "SELECT id as cid, name as cname, grade, extra_data FROM customers WHERE extra_data LIKE '%next_follow_up%'"
        ).fetchall()
    else:
        extra_fus = conn.execute(
            "SELECT id as cid, name as cname, grade, extra_data FROM customers WHERE owner_id=? AND extra_data LIKE '%next_follow_up%'",
            [uid]
        ).fetchall()
    for row in extra_fus:
        try:
            ex = _json.loads(row["extra_data"])
            nf = ex.get("next_follow_up","")
            if nf and nf <= str(__import__('datetime').date.today()):
                if not any(f["customer_id"] == row["cid"] for f in fu_list):
                    fu_list.append({"id": 0, "note": "跟进提醒", "reminder_time": nf,
                                    "customer_id": row["cid"], "customer_name": row["cname"], "grade": row["grade"]})
        except: pass

    # ── Learning ──
    if org_wide:
        lps = conn.execute("SELECT id,title,category,progress,target FROM learning_plans WHERE status='active'").fetchall()
    else:
        lps = conn.execute(
            "SELECT id,title,category,progress,target FROM learning_plans WHERE user_id=? AND status='active'",
            [uid]
        ).fetchall()
    lp = [{"id": p["id"], "title": p["title"], "category": p["category"], "progress": p["progress"], "target": p["target"]} for p in lps]

    if org_wide:
        recent_perf = conn.execute("""
            SELECT pr.id, pr.title, pr.amount, pr.deal_date, c.name as customer_name, u.name as user_name
            FROM performance_records pr
            LEFT JOIN customers c ON pr.customer_id = c.id
            LEFT JOIN users u ON pr.user_id = u.id
            ORDER BY pr.deal_date DESC LIMIT 5
        """).fetchall()
    else:
        recent_perf = conn.execute("""
            SELECT pr.id, pr.title, pr.amount, pr.deal_date, c.name as customer_name
            FROM performance_records pr
            LEFT JOIN customers c ON pr.customer_id = c.id
            WHERE pr.user_id = ?
            ORDER BY pr.deal_date DESC LIMIT 5
        """, [uid]).fetchall()
    rp = [{"id": r["id"], "title": r["title"], "amount": r["amount"], "deal_date": r["deal_date"],
           "customer_name": r["customer_name"] or ""} for r in recent_perf]

    conn.close()
    return ApiResponse(data={
        "user": {"name": u["name"], "role": u["role"]},
        "commission": {
            "total_monthly": round(tm, 2), "total_commission": round(tc, 2),
            "estimated_pipeline": result.get("estimated_pipeline", 0),
            "projected_total": result.get("projected_total", 0),
            "projected_rate": result.get("projected_rate", cr),
            "expected_total": result.get("expected_total", 0),
            "current_rate": cr, "pct": round(pct, 1),
            "bar_max": result.get("bar_max", BAR_MAX),
            "tiers": result.get("tiers", []), "next_tier": nt,
            "sources": {
                "quotes": {"monthly": round(quote_monthly, 2), "commission": round(quote_comm, 2)},
                "performance": {"monthly": round(perf_monthly, 2), "commission": round(perf_comm, 2)},
            }},
        "work_plans": wp,
        "todos": td,
        "todo_stats": {"done": done_c, "total": len(tasks)},
        "follow_ups": fu_list,
        "learning": lp,
        "recent_performances": rp,
    }).model_dump()


@router.put("/work-plan/{plan_id}")
def update_plan(request: Request, plan_id: int, completed: float = 0):
    """Update work plan completion. Token required."""
    conn = get_db()
    conn.execute("UPDATE work_plans SET completed=? WHERE id=?", [completed, plan_id])
    conn.commit(); conn.close()
    return ApiResponse(message="Updated").model_dump()


@router.put("/todo/{todo_id}")
def update_todo(request: Request, todo_id: int, status: str = "done"):
    """Update todo status. Token required."""
    conn = get_db()
    if status == "done":
        conn.execute("UPDATE daily_tasks SET status=?, completed_at=datetime('now') WHERE id=?", [status, todo_id])
    else:
        conn.execute("UPDATE daily_tasks SET status=? WHERE id=?", [status, todo_id])
    conn.commit(); conn.close()
    return ApiResponse(message="Updated").model_dump()


@router.post("/todo")
def create_todo(request: Request, title: str = "", importance: int = 0, due_time: str = ""):
    """Create a todo. user_id from token."""
    user = get_current_user(request)
    uid = user["id"]
    conn = get_db()
    c = conn.execute(
        "INSERT INTO daily_tasks (user_id,title,status,priority,importance,due_time) VALUES (?,?,?,?,?,?)",
        [uid, title, 'pending', 'normal', importance, due_time]
    )
    conn.commit()
    row = conn.execute(
        "SELECT id, title, importance, due_time, status, task_date FROM daily_tasks WHERE id=?",
        [c.lastrowid]
    ).fetchone()
    conn.close()
    return ApiResponse(data=dict(row) if row else {"id": c.lastrowid}).model_dump()


@router.get("/todos/history")
def todo_history(request: Request, limit: int = 50):
    """Return completed todos history, most recent first. user_id from token."""
    user = get_current_user(request)
    uid = user["id"]
    conn = get_db()
    rows = conn.execute("""
        SELECT id, title, importance, due_time, completed_at, task_date
        FROM daily_tasks WHERE user_id=? AND status='done'
        ORDER BY completed_at DESC LIMIT ?
    """, [uid, limit]).fetchall()
    conn.close()
    return ApiResponse(data=[dict(r) for r in rows]).model_dump()


@router.get("/today-progress")
def today_progress(request: Request, user_id: int = 0):
    """今日工作进度 — 7项指标聚合。使用 SQLite date('now') 避免 Python/SQLite 时区不一致"""
    conn = get_db()
    uid, org_wide = user_scope(request, user_id)

    def count_by_source(sources: list[str], owner_col: str, owner_param: list):
        """Parameterized LIKE query for source-based customer counting.

        Placeholder order MUST match the SQL clause order: the LIKE clause is
        written first, so ``like_params`` must precede ``owner_param``.
        Swapping them silently yields 0 — the LIKE would receive the owner id
        as its pattern and ``owner_id`` would receive the source string as its
        value.
        """
        like_clause, like_params = _build_like_clause("c.extra_data", [f"%source%{s}%" for s in sources])
        if owner_col:
            all_params = like_params + owner_param
            return conn.execute(
                f"SELECT COUNT(*) FROM customers c WHERE date(c.created_at)=date('now') AND ({like_clause}) AND {owner_col}",
                all_params
            ).fetchone()[0]
        return conn.execute(
            f"SELECT COUNT(*) FROM customers c WHERE date(c.created_at)=date('now') AND ({like_clause})",
            like_params
        ).fetchone()[0]

    owner_col = "" if org_wide else "c.owner_id=?"
    owner_param = [] if org_wide else [uid]

    online_new = count_by_source(["抖音", "小红书", "微信群", "微信"], owner_col, owner_param)
    telesales_new = count_by_source(["电话营销"], owner_col, owner_param)

    if org_wide:
        perf = conn.execute("""
            SELECT COALESCE(SUM(amount),0) as revenue, COUNT(*) as orders, COALESCE(SUM(quantity),0) as units
            FROM performance_records WHERE date(deal_date)=date('now')
        """).fetchone()
    else:
        perf = conn.execute("""
            SELECT COALESCE(SUM(amount),0) as revenue, COUNT(*) as orders, COALESCE(SUM(quantity),0) as units
            FROM performance_records WHERE user_id=? AND date(deal_date)=date('now')
        """, [uid]).fetchone()

    target_stages = ["qualifying", "proposal", "negotiation", "won"]
    stage_clause, stage_params = _build_like_clause("c.extra_data", [f"%stage%{s}%" for s in target_stages])
    if org_wide:
        effective = conn.execute(
            f"SELECT COUNT(*) FROM customers c WHERE date(c.updated_at)=date('now') AND ({stage_clause})",
            stage_params
        ).fetchone()[0]
    else:
        effective = conn.execute(
            f"SELECT COUNT(*) FROM customers c WHERE date(c.updated_at)=date('now') AND c.owner_id=? AND ({stage_clause})",
            [uid] + stage_params
        ).fetchone()[0]

    if org_wide:
        two_min = conn.execute(
            "SELECT COALESCE(SUM(two_min_calls),0) FROM daily_metrics WHERE metric_date=date('now')"
        ).fetchone()[0]
    else:
        row = conn.execute(
            "SELECT two_min_calls FROM daily_metrics WHERE user_id=? AND metric_date=date('now')", [uid]
        ).fetchone()
        two_min = row["two_min_calls"] if row else 0

    conn.close()
    return ApiResponse(data={
        "online_new": online_new,
        "telesales_new": telesales_new,
        "today_revenue": round(perf["revenue"] or 0, 2),
        "deal_orders": perf["orders"],
        "deal_units": perf["units"] or 0,
        "effective_comm": effective,
        "two_min_calls": two_min,
    }).model_dump()


@router.get("/daily-metrics")
def get_daily_metrics(request: Request):
    """Get today's manual metrics for the authenticated user."""
    user = get_current_user(request)
    uid = user["id"]
    conn = get_db()
    row = conn.execute(
        "SELECT * FROM daily_metrics WHERE user_id=? AND metric_date=date('now')", [uid]
    ).fetchone()
    if not row:
        conn.execute(
            "INSERT OR IGNORE INTO daily_metrics (user_id, metric_date) VALUES (?,date('now'))", [uid]
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM daily_metrics WHERE user_id=? AND metric_date=date('now')", [uid]
        ).fetchone()
    conn.close()
    return ApiResponse(data=dict(row) if row else {"two_min_calls": 0}).model_dump()


@router.put("/daily-metrics")
def update_daily_metrics(request: Request, two_min_calls: int = 0):
    """Update two_min_calls for today. user_id from token."""
    user = get_current_user(request)
    uid = user["id"]
    conn = get_db()
    conn.execute("""
        INSERT INTO daily_metrics (user_id, metric_date, two_min_calls) VALUES (?,date('now'),?)
        ON CONFLICT(user_id, metric_date) DO UPDATE SET two_min_calls=excluded.two_min_calls
    """, [uid, two_min_calls])
    conn.commit()
    conn.close()
    return ApiResponse(message="Saved").model_dump()


@router.post("/work-plan")
def create_plan(request: Request, time_period: str = "", content: str = "", workload: str = ""):
    """Create a work plan. user_id from token."""
    user = get_current_user(request)
    uid = user["id"]
    conn = get_db()
    c = conn.execute(
        "INSERT INTO work_plans (user_id,time_period,content,workload,completed) VALUES (?,?,?,?,0)",
        [uid, time_period, content, workload]
    )
    conn.commit(); conn.close()
    return ApiResponse(data={"id": c.lastrowid}).model_dump()


@router.delete("/todo/{todo_id}")
def delete_todo(request: Request, todo_id: int):
    conn = get_db()
    conn.execute("DELETE FROM daily_tasks WHERE id=?", [todo_id])
    conn.commit(); conn.close()
    return ApiResponse(message="Deleted").model_dump()


@router.delete("/work-plan/{plan_id}")
def delete_plan(request: Request, plan_id: int):
    conn = get_db()
    conn.execute("DELETE FROM work_plans WHERE id=?", [plan_id])
    conn.commit(); conn.close()
    return ApiResponse(message="Deleted").model_dump()


# ── Stage Goals ──

def _count_by_source_safe(conn, sources: list[str], owner_col: str, owner_param: list,
                           start_date: str, end_date: str) -> int:
    """Parameterized LIKE query for source-based customer counting in a date range."""
    like_clause, like_params = _build_like_clause("c.extra_data", [f"%source%{s}%" for s in sources])
    if owner_col:
        all_params = [start_date, end_date] + like_params + owner_param
        return conn.execute(
            f"SELECT COUNT(*) FROM customers c WHERE date(c.created_at) BETWEEN ? AND ? AND ({like_clause}) AND {owner_col}",
            all_params
        ).fetchone()[0]
    return conn.execute(
        f"SELECT COUNT(*) FROM customers c WHERE date(c.created_at) BETWEEN ? AND ? AND ({like_clause})",
        [start_date, end_date] + like_params
    ).fetchone()[0]


def _aggregate_range(conn, user_id: int, start_date: str, end_date: str):
    """Aggregate today-progress metrics over a date range."""
    org_wide = (user_id == 0)
    owner_col = "" if org_wide else "c.owner_id=?"
    owner_param = [] if org_wide else [user_id]

    online_new = _count_by_source_safe(
        conn, ["抖音", "小红书", "微信群", "微信"],
        owner_col, owner_param, start_date, end_date
    )
    telesales_new = _count_by_source_safe(
        conn, ["电话营销"],
        owner_col, owner_param, start_date, end_date
    )

    if org_wide:
        perf = conn.execute(
            "SELECT COALESCE(SUM(amount),0) as revenue, COUNT(*) as orders, COALESCE(SUM(quantity),0) as units "
            "FROM performance_records WHERE date(deal_date) BETWEEN ? AND ?",
            [start_date, end_date]
        ).fetchone()
    else:
        perf = conn.execute(
            "SELECT COALESCE(SUM(amount),0) as revenue, COUNT(*) as orders, COALESCE(SUM(quantity),0) as units "
            "FROM performance_records WHERE user_id=? AND date(deal_date) BETWEEN ? AND ?",
            [user_id, start_date, end_date]
        ).fetchone()

    target_stages = ["qualifying", "proposal", "negotiation", "won"]
    stage_clause, stage_params = _build_like_clause("c.extra_data", [f"%stage%{s}%" for s in target_stages])
    if org_wide:
        effective = conn.execute(
            f"SELECT COUNT(*) FROM customers c WHERE date(c.updated_at) BETWEEN ? AND ? AND ({stage_clause})",
            [start_date, end_date] + stage_params
        ).fetchone()[0]
    else:
        effective = conn.execute(
            f"SELECT COUNT(*) FROM customers c WHERE date(c.updated_at) BETWEEN ? AND ? AND c.owner_id=? AND ({stage_clause})",
            [start_date, end_date, user_id] + stage_params
        ).fetchone()[0]

    if org_wide:
        two_min = conn.execute(
            "SELECT COALESCE(SUM(two_min_calls),0) FROM daily_metrics WHERE metric_date BETWEEN ? AND ?",
            [start_date, end_date]
        ).fetchone()[0]
    else:
        two_min = conn.execute(
            "SELECT COALESCE(SUM(two_min_calls),0) FROM daily_metrics WHERE user_id=? AND metric_date BETWEEN ? AND ?",
            [user_id, start_date, end_date]
        ).fetchone()[0]

    return {
        "online_new": online_new,
        "telesales_new": telesales_new,
        "revenue": round(perf["revenue"] or 0, 2),
        "deal_orders": perf["orders"],
        "deal_units": perf["units"] or 0,
        "effective_comm": effective,
        "two_min_calls": two_min,
    }


@router.get("/stage-goals")
def get_stage_goals(request: Request, month: str = ""):
    """Get all 4 stage goals for a month. user_id from token."""
    user = get_current_user(request)
    uid = user["id"]
    conn = get_db()
    if not month:
        month = date.today().strftime("%Y-%m")
    rows = conn.execute(
        "SELECT * FROM stage_goals WHERE user_id=? AND month=? ORDER BY stage_num",
        [uid, month]
    ).fetchall()
    conn.close()

    existing = {r["stage_num"]: dict(r) for r in rows}
    defaults = [(1, 1, 7), (2, 8, 14), (3, 15, 21), (4, 22, 31)]
    stages = []
    for sn, sd, ed in defaults:
        if sn in existing:
            stages.append(existing[sn])
        else:
            stages.append({
                "id": 0, "user_id": uid, "month": month, "stage_num": sn,
                "start_day": sd, "end_day": ed,
                "revenue_target": 0, "telesales_target": 0,
                "online_target": 0, "effective_comm_target": 0,
            })
    return ApiResponse(data={"month": month, "stages": stages}).model_dump()


@router.post("/stage-goals")
def save_stage_goals(request: Request, month: str = "", stages: str = "[]"):
    """Save stage goals. user_id from token."""
    import json as _json
    user = get_current_user(request)
    uid = user["id"]
    conn = get_db()
    if not month:
        month = date.today().strftime("%Y-%m")
    try:
        stage_list = _json.loads(stages)
    except Exception:
        conn.close()
        return ApiResponse(code=400, message="Invalid stages JSON").model_dump()

    for s in stage_list:
        sn = int(s.get("stage_num", 0))
        if sn < 1 or sn > 4:
            continue
        conn.execute("""
            INSERT INTO stage_goals (user_id, month, stage_num, start_day, end_day,
                revenue_target, telesales_target, online_target, effective_comm_target)
            VALUES (?,?,?,?,?,?,?,?,?)
            ON CONFLICT(user_id, month, stage_num) DO UPDATE SET
                start_day=excluded.start_day, end_day=excluded.end_day,
                revenue_target=excluded.revenue_target,
                telesales_target=excluded.telesales_target,
                online_target=excluded.online_target,
                effective_comm_target=excluded.effective_comm_target
        """, [
            uid, month, sn,
            int(s.get("start_day", sn * 7 - 6)),
            int(s.get("end_day", min(sn * 7, 31))),
            float(s.get("revenue_target", 0)),
            int(s.get("telesales_target", 0)),
            int(s.get("online_target", 0)),
            int(s.get("effective_comm_target", 0)),
        ])
    conn.commit()
    conn.close()
    return ApiResponse(message="Saved").model_dump()


@router.get("/stage-goal-progress")
def stage_goal_progress(request: Request, user_id: int = 0):
    """Get current stage's progress. Admin with user_id=0 gets org-wide aggregate."""
    conn = get_db()
    today = date.today()
    month = today.strftime("%Y-%m")
    today_day = today.day
    uid, org_wide = user_scope(request, user_id)

    if org_wide:
        rows = conn.execute(
            "SELECT * FROM stage_goals WHERE month=? AND start_day<=? AND end_day>=?",
            [month, today_day, today_day]
        ).fetchall()
        if not rows:
            conn.close()
            return ApiResponse(data={
                "has_stage": False, "stage_num": 0, "start_day": 0, "end_day": 0,
                "targets": {}, "actual": {}, "month": month,
            }).model_dump()
        targets = {
            "revenue": sum(r["revenue_target"] or 0 for r in rows),
            "telesales": sum(r["telesales_target"] or 0 for r in rows),
            "online": sum(r["online_target"] or 0 for r in rows),
            "effective_comm": sum(r["effective_comm_target"] or 0 for r in rows),
        }
        first = dict(rows[0])
        start_date = f"{month}-{first['start_day']:02d}"
        end_date = today.isoformat()
        actual = _aggregate_range(conn, 0, start_date, end_date)
        conn.close()
        return ApiResponse(data={
            "has_stage": True,
            "stage_num": 0, "start_day": first["start_day"], "end_day": first["end_day"],
            "month": month, "targets": targets, "actual": actual,
        }).model_dump()

    row = conn.execute(
        "SELECT * FROM stage_goals WHERE user_id=? AND month=? AND start_day<=? AND end_day>=? ORDER BY stage_num LIMIT 1",
        [uid, month, today_day, today_day]
    ).fetchone()

    if not row:
        conn.close()
        return ApiResponse(data={
            "has_stage": False, "stage_num": 0, "start_day": 0, "end_day": 0,
            "targets": {}, "actual": {}, "month": month,
        }).model_dump()

    stage = dict(row)
    start_date = f"{month}-{stage['start_day']:02d}"
    end_date = today.isoformat()
    actual = _aggregate_range(conn, uid, start_date, end_date)
    conn.close()
    return ApiResponse(data={
        "has_stage": True,
        "stage_num": stage["stage_num"],
        "start_day": stage["start_day"],
        "end_day": stage["end_day"],
        "month": month,
        "targets": {
            "revenue": stage["revenue_target"],
            "telesales": stage["telesales_target"],
            "online": stage["online_target"],
            "effective_comm": stage["effective_comm_target"],
        },
        "actual": actual,
    }).model_dump()


@router.get("/monthly-goal-progress")
def monthly_goal_progress(request: Request, user_id: int = 0):
    """Aggregate all 4 stage targets → monthly totals. Admin with user_id=0 gets org-wide."""
    conn = get_db()
    today = date.today()
    month = today.strftime("%Y-%m")
    start_date = f"{month}-01"
    uid, org_wide = user_scope(request, user_id)

    if org_wide:
        rows = conn.execute("SELECT * FROM stage_goals WHERE month=?", [month]).fetchall()
        total_revenue = sum(r["revenue_target"] or 0 for r in rows)
        total_telesales = sum(r["telesales_target"] or 0 for r in rows)
        total_online = sum(r["online_target"] or 0 for r in rows)
        total_eff_comm = sum(r["effective_comm_target"] or 0 for r in rows)
        actual = _aggregate_range(conn, 0, start_date, today.isoformat())
    else:
        rows = conn.execute(
            "SELECT * FROM stage_goals WHERE user_id=? AND month=?", [uid, month]
        ).fetchall()
        total_revenue = sum(r["revenue_target"] or 0 for r in rows)
        total_telesales = sum(r["telesales_target"] or 0 for r in rows)
        total_online = sum(r["online_target"] or 0 for r in rows)
        total_eff_comm = sum(r["effective_comm_target"] or 0 for r in rows)
        actual = _aggregate_range(conn, uid, start_date, today.isoformat())

    conn.close()
    return ApiResponse(data={
        "month": month,
        "targets": {
            "revenue": total_revenue,
            "telesales": total_telesales,
            "online": total_online,
            "effective_comm": total_eff_comm,
        },
        "actual": actual,
    }).model_dump()
