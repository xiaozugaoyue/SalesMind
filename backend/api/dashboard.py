"""数据看板 API — 核心统计 / 转化漏斗 / 销售排行 / 客户分布 / 趋势"""

from fastapi import APIRouter, Query
from backend.database import get_db
from backend.schemas import ApiResponse

router = APIRouter()


@router.get("/stats")
def get_stats():
    """Get core statistics including cross-module revenue data."""
    conn = get_db()
    total_customers = conn.execute("SELECT COUNT(*) as c FROM customers").fetchone()["c"]
    active_conversations = conn.execute(
        "SELECT COUNT(*) as c FROM conversations WHERE status = 'active'"
    ).fetchone()["c"]
    won_this_month = conn.execute(
        """SELECT COUNT(*) as c FROM conversations
           WHERE status = 'won' AND strftime('%Y-%m', updated_at) = strftime('%Y-%m', 'now')"""
    ).fetchone()["c"]
    overdue_followups = conn.execute(
        "SELECT COUNT(*) as c FROM follow_ups WHERE reminder_time <= datetime('now') AND status = 'pending'"
    ).fetchone()["c"]

    # Combined revenue for current month (quotes + performance)
    monthly_quote_rev = conn.execute(
        "SELECT COALESCE(SUM(total_amount), 0) FROM quotes WHERE strftime('%Y-%m', quote_date) = strftime('%Y-%m', 'now')"
    ).fetchone()[0]
    monthly_perf_rev = conn.execute(
        "SELECT COALESCE(SUM(amount), 0) FROM performance_records WHERE strftime('%Y-%m', deal_date) = strftime('%Y-%m', 'now')"
    ).fetchone()[0]
    monthly_revenue = round((monthly_quote_rev or 0) + (monthly_perf_rev or 0), 2)

    # All-time combined revenue
    total_quote_rev = conn.execute("SELECT COALESCE(SUM(total_amount), 0) FROM quotes").fetchone()[0]
    total_perf_rev = conn.execute("SELECT COALESCE(SUM(amount), 0) FROM performance_records").fetchone()[0]
    total_revenue = round((total_quote_rev or 0) + (total_perf_rev or 0), 2)

    # Combined deal count this month
    monthly_quote_cnt = conn.execute(
        "SELECT COUNT(*) FROM quotes WHERE strftime('%Y-%m', quote_date) = strftime('%Y-%m', 'now')"
    ).fetchone()[0]
    monthly_perf_cnt = conn.execute(
        "SELECT COUNT(*) FROM performance_records WHERE strftime('%Y-%m', deal_date) = strftime('%Y-%m', 'now')"
    ).fetchone()[0]

    conn.close()
    return ApiResponse(data={
        "total_customers": total_customers,
        "active_conversations": active_conversations,
        "won_this_month": won_this_month,
        "overdue_followups": overdue_followups,
        "monthly_revenue": monthly_revenue,
        "monthly_quote_revenue": round(monthly_quote_rev or 0, 2),
        "monthly_performance_revenue": round(monthly_perf_rev or 0, 2),
        "total_revenue": total_revenue,
        "deal_count_this_month": monthly_quote_cnt + monthly_perf_cnt,
    }).model_dump()


@router.get("/funnel")
def get_funnel():
    """Get conversion funnel data."""
    conn = get_db()
    total = conn.execute("SELECT COUNT(*) as c FROM customers").fetchone()["c"]
    contacted = conn.execute(
        "SELECT COUNT(DISTINCT customer_id) as c FROM conversations"
    ).fetchone()["c"]
    in_conversation = conn.execute(
        "SELECT COUNT(DISTINCT customer_id) as c FROM conversations WHERE status = 'active'"
    ).fetchone()["c"]
    won = conn.execute(
        "SELECT COUNT(*) as c FROM conversations WHERE status = 'won'"
    ).fetchone()["c"]

    conn.close()
    return ApiResponse(data=[
        {"stage": "Total Customers", "count": total},
        {"stage": "Contacted", "count": contacted},
        {"stage": "In Conversation", "count": in_conversation},
        {"stage": "Won", "count": won},
    ]).model_dump()


@router.get("/ranking")
def get_ranking():
    """Get top 5 sales reps by combined revenue (quotes + performance)."""
    conn = get_db()
    users = conn.execute("SELECT id, name FROM users").fetchall()
    ranked = []
    for u in users:
        q_rev = conn.execute(
            "SELECT COALESCE(SUM(total_amount), 0) FROM quotes WHERE user_id = ?", [u["id"]]
        ).fetchone()[0]
        p_rev = conn.execute(
            "SELECT COALESCE(SUM(amount), 0) FROM performance_records WHERE user_id = ?", [u["id"]]
        ).fetchone()[0]
        won = conn.execute(
            """SELECT COUNT(*) FROM conversations cv
               LEFT JOIN customers c ON cv.customer_id = c.id
               WHERE c.owner_id = ? AND cv.status = 'won'""",
            [u["id"]],
        ).fetchone()[0]
        ranked.append({
            "name": u["name"],
            "revenue": round((q_rev or 0) + (p_rev or 0), 2),
            "won_count": won,
        })
    ranked.sort(key=lambda x: x["revenue"], reverse=True)
    conn.close()
    return ApiResponse(data=ranked[:5]).model_dump()


@router.get("/distribution")
def get_distribution():
    """Get customer grade distribution."""
    conn = get_db()
    dist = conn.execute(
        "SELECT grade, COUNT(*) as count FROM customers GROUP BY grade ORDER BY grade"
    ).fetchall()
    conn.close()
    return ApiResponse(data=[{"grade": r["grade"], "count": r["count"]} for r in dist]).model_dump()


@router.get("/trends")
def get_trends():
    """Get 30-day customer growth trend."""
    conn = get_db()
    trends = conn.execute(
        """SELECT date(created_at) as day, COUNT(*) as count
           FROM customers
           WHERE created_at >= date('now', '-30 days')
           GROUP BY day ORDER BY day"""
    ).fetchall()
    conn.close()
    return ApiResponse(data=[{"day": r["day"], "count": r["count"]} for r in trends]).model_dump()


@router.get("/revenue-trends")
def revenue_trends(user_id: int = Query(None)):
    """Get 12-month revenue trend combining quotes and performance_records."""
    conn = get_db()

    # Quotes by month
    if user_id:
        q_rows = conn.execute("""
            SELECT strftime('%Y-%m', quote_date) as m, COALESCE(SUM(total_amount), 0) as rev, COUNT(*) as cnt
            FROM quotes
            WHERE (user_id = ? OR (user_id IS NULL AND quoter_name = (SELECT name FROM users WHERE id = ?)))
            AND quote_date >= date('now', '-12 months')
            GROUP BY m ORDER BY m
        """, [user_id, user_id]).fetchall()
    else:
        q_rows = conn.execute("""
            SELECT strftime('%Y-%m', quote_date) as m, COALESCE(SUM(total_amount), 0) as rev, COUNT(*) as cnt
            FROM quotes
            WHERE quote_date >= date('now', '-12 months')
            GROUP BY m ORDER BY m
        """).fetchall()

    # Performance by month
    if user_id:
        p_rows = conn.execute("""
            SELECT strftime('%Y-%m', deal_date) as m, COALESCE(SUM(amount), 0) as rev, COUNT(*) as cnt
            FROM performance_records
            WHERE user_id = ? AND deal_date >= date('now', '-12 months')
            GROUP BY m ORDER BY m
        """, [user_id]).fetchall()
    else:
        p_rows = conn.execute("""
            SELECT strftime('%Y-%m', deal_date) as m, COALESCE(SUM(amount), 0) as rev, COUNT(*) as cnt
            FROM performance_records
            WHERE deal_date >= date('now', '-12 months')
            GROUP BY m ORDER BY m
        """).fetchall()

    # Merge
    monthly: dict[str, dict] = {}
    for r in q_rows:
        monthly[r["m"]] = {"month": r["m"], "quote_revenue": round(r["rev"], 2), "quote_count": r["cnt"],
                           "perf_revenue": 0.0, "perf_count": 0}
    for r in p_rows:
        if r["m"] not in monthly:
            monthly[r["m"]] = {"month": r["m"], "quote_revenue": 0.0, "quote_count": 0,
                               "perf_revenue": 0.0, "perf_count": 0}
        monthly[r["m"]]["perf_revenue"] = round(r["rev"], 2)
        monthly[r["m"]]["perf_count"] = r["cnt"]

    result = []
    for m in sorted(monthly.keys()):
        d = monthly[m]
        d["combined_revenue"] = round(d["quote_revenue"] + d["perf_revenue"], 2)
        d["combined_count"] = d["quote_count"] + d["perf_count"]
        result.append(d)

    conn.close()
    return ApiResponse(data=result).model_dump()
