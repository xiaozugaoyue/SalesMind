"""管理后台 API — 全平台数据总览 / 所有人数据 / 总业绩（需管理员权限）"""

from fastapi import APIRouter, HTTPException, Query
from backend.database import get_db
from backend.schemas import ApiResponse
from backend.api.auth_middleware import is_admin

router = APIRouter()


def row_to_dict(row):
    return dict(row) if row else {}


@router.get("/overview")
def admin_overview(user_id: int = 1):
    """全平台总览数据（管理员）"""
    if not is_admin(user_id):
        raise HTTPException(403, "需要管理员权限")
    conn = get_db()

    total_users = conn.execute("SELECT COUNT(*) as c FROM users").fetchone()["c"]
    total_customers = conn.execute("SELECT COUNT(*) as c FROM customers").fetchone()["c"]
    total_conversations = conn.execute("SELECT COUNT(*) as c FROM conversations").fetchone()["c"]
    active_conversations = conn.execute(
        "SELECT COUNT(*) as c FROM conversations WHERE status='active'"
    ).fetchone()["c"]
    won_deals = conn.execute(
        "SELECT COUNT(*) as c FROM conversations WHERE status='won'"
    ).fetchone()["c"]

    total_quotes = conn.execute("SELECT COUNT(*) as c FROM quotes").fetchone()["c"]
    total_quote_rev = conn.execute(
        "SELECT COALESCE(SUM(total_amount),0) as c FROM quotes"
    ).fetchone()["c"]

    # Performance records
    total_perf = conn.execute("SELECT COUNT(*) as c FROM performance_records").fetchone()["c"]
    total_perf_rev = conn.execute(
        "SELECT COALESCE(SUM(amount),0) as c FROM performance_records"
    ).fetchone()["c"]

    # This month
    won_this_month = conn.execute(
        "SELECT COUNT(*) as c FROM conversations WHERE status='won' AND strftime('%Y-%m',updated_at)=strftime('%Y-%m','now')"
    ).fetchone()["c"]
    revenue_this_month = conn.execute(
        "SELECT COALESCE(SUM(total_amount),0) as c FROM quotes WHERE strftime('%Y-%m',created_at)=strftime('%Y-%m','now')"
    ).fetchone()["c"]
    perf_rev_this_month = conn.execute(
        "SELECT COALESCE(SUM(amount),0) as c FROM performance_records WHERE strftime('%Y-%m',deal_date)=strftime('%Y-%m','now')"
    ).fetchone()["c"]

    conn.close()
    return ApiResponse(data={
        "total_users": total_users,
        "total_customers": total_customers,
        "total_conversations": total_conversations,
        "active_conversations": active_conversations,
        "won_deals": won_deals,
        "won_this_month": won_this_month,
        "total_quotes": total_quotes,
        "total_revenue": total_quote_rev,
        "revenue_this_month": revenue_this_month,
        "performance_count": total_perf,
        "performance_revenue": round(total_perf_rev or 0, 2),
        "performance_revenue_this_month": round(perf_rev_this_month or 0, 2),
        "combined_revenue": round((total_quote_rev or 0) + (total_perf_rev or 0), 2),
        "combined_revenue_this_month": round((revenue_this_month or 0) + (perf_rev_this_month or 0), 2),
    }).model_dump()


@router.get("/user-performance")
def user_performance():
    """每个用户的业绩排行（quotes + performance_records）"""
    conn = get_db()
    users = conn.execute("SELECT id, name, role FROM users").fetchall()
    result = []
    for u in users:
        won = conn.execute(
            """SELECT COUNT(*) as c FROM conversations c2
               JOIN customers cust ON c2.customer_id = cust.id
               WHERE cust.owner_id = ? AND c2.status = 'won'""",
            [u["id"]],
        ).fetchone()["c"]
        active = conn.execute(
            """SELECT COUNT(*) as c FROM conversations c2
               JOIN customers cust ON c2.customer_id = cust.id
               WHERE cust.owner_id = ? AND c2.status = 'active'""",
            [u["id"]],
        ).fetchone()["c"]
        cust_count = conn.execute(
            "SELECT COUNT(*) as c FROM customers WHERE owner_id = ?", [u["id"]]
        ).fetchone()["c"]

        # Revenue: quotes (via user_id FK, fallback to name match) + performance_records
        q_rev = conn.execute(
            "SELECT COALESCE(SUM(total_amount), 0) FROM quotes WHERE user_id = ? OR (user_id IS NULL AND quoter_name = ?)",
            [u["id"], u["name"]]
        ).fetchone()[0]
        p_rev = conn.execute(
            "SELECT COALESCE(SUM(amount), 0) FROM performance_records WHERE user_id = ?",
            [u["id"]]
        ).fetchone()[0]
        p_cnt = conn.execute(
            "SELECT COUNT(*) FROM performance_records WHERE user_id = ?",
            [u["id"]]
        ).fetchone()[0]

        result.append({
            "id": u["id"], "name": u["name"], "role": u["role"],
            "customer_count": cust_count, "active_conversations": active,
            "won_deals": won,
            "revenue": round((q_rev or 0) + (p_rev or 0), 2),
            "quote_revenue": round(q_rev or 0, 2),
            "performance_revenue": round(p_rev or 0, 2),
            "performance_count": p_cnt,
        })
    result.sort(key=lambda x: x["revenue"], reverse=True)
    conn.close()
    return ApiResponse(data=result).model_dump()


@router.get("/monthly-trend")
def monthly_trend():
    """近12个月业绩趋势（合并 quotes + performance）"""
    conn = get_db()

    q_rows = conn.execute("""
        SELECT strftime('%Y-%m', created_at) as month,
               COUNT(*) as quotes,
               COALESCE(SUM(total_amount),0) as revenue
        FROM quotes
        WHERE created_at >= date('now', '-12 months')
        GROUP BY month ORDER BY month
    """).fetchall()

    p_rows = conn.execute("""
        SELECT strftime('%Y-%m', deal_date) as month,
               COUNT(*) as cnt,
               COALESCE(SUM(amount),0) as revenue
        FROM performance_records
        WHERE deal_date >= date('now', '-12 months')
        GROUP BY month ORDER BY month
    """).fetchall()

    monthly: dict[str, dict] = {}
    for r in q_rows:
        monthly[r["month"]] = {"month": r["month"], "quotes": r["quotes"],
                                "revenue": round(r["revenue"], 2), "perf_count": 0, "perf_revenue": 0.0}
    for r in p_rows:
        if r["month"] not in monthly:
            monthly[r["month"]] = {"month": r["month"], "quotes": 0, "revenue": 0.0,
                                    "perf_count": 0, "perf_revenue": 0.0}
        monthly[r["month"]]["perf_count"] = r["cnt"]
        monthly[r["month"]]["perf_revenue"] = round(r["revenue"], 2)

    result = []
    for m in sorted(monthly.keys()):
        d = monthly[m]
        d["combined_revenue"] = round(d["revenue"] + d["perf_revenue"], 2)
        d["combined_count"] = d["quotes"] + d["perf_count"]
        result.append(d)

    conn.close()
    return ApiResponse(data=result).model_dump()


@router.get("/product-analytics")
def product_analytics(user_id: int = Query(None)):
    """Product sales analytics for admin dashboard."""
    conn = get_db()

    conn.execute("CREATE TEMP TABLE IF NOT EXISTS _admin_ps AS "
                 "SELECT product_id, SUM(rev) as total_rev, SUM(cnt) as total_cnt, SUM(qty) as total_qty "
                 "FROM ("
                 "  SELECT qi.product_id, COALESCE(SUM(qi.subtotal), 0) as rev, COUNT(*) as cnt, COALESCE(SUM(qi.quantity), 0) as qty "
                 "  FROM quote_items qi GROUP BY qi.product_id "
                 "  UNION ALL "
                 "  SELECT pr.product_id, COALESCE(SUM(pr.amount), 0) as rev, COUNT(*) as cnt, COALESCE(SUM(pr.quantity), 0) as qty "
                 "  FROM performance_records pr WHERE pr.product_id IS NOT NULL GROUP BY pr.product_id"
                 ") GROUP BY product_id")

    rows = conn.execute("""
        SELECT p.id, p.name, p.category,
               COALESCE(aps.total_rev, 0) as total_revenue,
               COALESCE(aps.total_cnt, 0) as total_deals,
               COALESCE(aps.total_qty, 0) as total_quantity
        FROM products p
        LEFT JOIN _admin_ps aps ON p.id = aps.product_id
        ORDER BY total_revenue DESC
    """).fetchall()

    conn.execute("DROP TABLE IF EXISTS _admin_ps")

    # Top salesperson per product
    result = []
    for r in rows:
        top_sp = conn.execute("""
            SELECT q.quoter_name as name, COUNT(*) as cnt
            FROM quote_items qi JOIN quotes q ON qi.quote_id = q.id
            WHERE qi.product_id = ? GROUP BY q.quoter_name ORDER BY cnt DESC LIMIT 1
        """, [r["id"]]).fetchone()
        result.append({
            "product_id": r["id"], "product_name": r["name"], "category": r["category"],
            "total_revenue": round(r["total_revenue"], 2),
            "total_deals": r["total_deals"],
            "total_quantity": r["total_quantity"],
            "top_salesperson": top_sp["name"] if top_sp else "",
        })

    conn.close()
    return ApiResponse(data=result).model_dump()


@router.get("/team-performance")
def team_performance(period: str = "month"):
    """每个用户指定时间段内的业绩排行 + 客户数据（today/week/month）。
    返回: 用户列表（按业绩排序）+ 团队汇总 + 客户类型分布 + 漏斗 + 趋势"""
    from datetime import date, timedelta

    conn = get_db()
    today = date.today()
    week_start = today - timedelta(days=today.weekday())
    month_start = today.replace(day=1)

    if period == "today":
        date_start = today
    elif period == "week":
        date_start = week_start
    else:
        date_start = month_start
    date_end = today

    users = conn.execute("SELECT id, name, role, team_id FROM users").fetchall()
    result = []
    team_revenue = 0
    team_customers = 0
    team_deals = 0

    for u in users:
        q_rev = conn.execute(
            """SELECT COALESCE(SUM(total_amount), 0) FROM quotes
               WHERE (user_id = ? OR (user_id IS NULL AND quoter_name = ?))
               AND date(COALESCE(quote_date, created_at)) BETWEEN ? AND ?""",
            [u["id"], u["name"], str(date_start), str(date_end)]
        ).fetchone()[0] or 0
        p_rev = conn.execute(
            """SELECT COALESCE(SUM(amount), 0) FROM performance_records
               WHERE user_id = ? AND date(deal_date) BETWEEN ? AND ?""",
            [u["id"], str(date_start), str(date_end)]
        ).fetchone()[0] or 0
        p_cnt = conn.execute(
            """SELECT COUNT(*) FROM performance_records
               WHERE user_id = ? AND date(deal_date) BETWEEN ? AND ?""",
            [u["id"], str(date_start), str(date_end)]
        ).fetchone()[0]
        new_cust = conn.execute(
            "SELECT COUNT(*) FROM customers WHERE owner_id = ? AND date(created_at) BETWEEN ? AND ?",
            [u["id"], str(date_start), str(date_end)]
        ).fetchone()[0]
        grade_dist = {}
        for g in ['A', 'B', 'C', 'D']:
            cnt = conn.execute(
                "SELECT COUNT(*) FROM customers WHERE owner_id = ? AND grade = ?",
                [u["id"], g]
            ).fetchone()[0]
            if cnt > 0:
                grade_dist[g] = cnt
        won = conn.execute(
            """SELECT COUNT(*) FROM conversations c2
               JOIN customers cust ON c2.customer_id = cust.id
               WHERE cust.owner_id = ? AND c2.status = 'won'
               AND date(c2.updated_at) BETWEEN ? AND ?""",
            [u["id"], str(date_start), str(date_end)]
        ).fetchone()[0]
        active = conn.execute(
            """SELECT COUNT(*) FROM conversations c2
               JOIN customers cust ON c2.customer_id = cust.id
               WHERE cust.owner_id = ? AND c2.status = 'active'""",
            [u["id"]]
        ).fetchone()[0]
        total_cust = conn.execute(
            "SELECT COUNT(*) FROM customers WHERE owner_id = ?", [u["id"]]
        ).fetchone()[0]
        revenue = round((q_rev or 0) + (p_rev or 0), 2)
        if revenue > 0 or new_cust > 0 or won > 0:
            team_revenue += revenue
            team_customers += new_cust
            team_deals += won + p_cnt
        result.append({
            "id": u["id"], "name": u["name"], "role": u["role"], "team_id": u["team_id"],
            "revenue": revenue,
            "quote_revenue": round(q_rev or 0, 2),
            "performance_revenue": round(p_rev or 0, 2),
            "performance_count": p_cnt,
            "new_customers": new_cust,
            "total_customers": total_cust,
            "active_conversations": active,
            "won_deals": won,
            "grade_distribution": grade_dist,
        })
    result.sort(key=lambda x: x["revenue"], reverse=True)

    total_cust = conn.execute("SELECT COUNT(*) FROM customers").fetchone()[0]
    won_all = conn.execute(
        """SELECT COUNT(DISTINCT customer_id) FROM conversations
           WHERE status = 'won' AND date(updated_at) BETWEEN ? AND ?""",
        [str(date_start), str(date_end)]
    ).fetchone()[0]
    in_conv = conn.execute(
        """SELECT COUNT(DISTINCT customer_id) FROM conversations
           WHERE status = 'active'
           AND customer_id NOT IN (SELECT customer_id FROM conversations WHERE status = 'won')"""
    ).fetchone()[0]
    new_leads = conn.execute(
        "SELECT COUNT(*) FROM customers WHERE date(created_at) BETWEEN ? AND ?",
        [str(date_start), str(date_end)]
    ).fetchone()[0]
    team_grade_dist = []
    for g in ['A', 'B', 'C', 'D']:
        team_grade_dist.append({
            "grade": g,
            "count": conn.execute("SELECT COUNT(*) FROM customers WHERE grade = ?", [g]).fetchone()[0]
        })
    trend_days = {"today": 1, "week": 7, "month": (today - month_start).days + 1}[period]
    trend = []
    for i in range(trend_days):
        d = today - timedelta(days=trend_days - 1 - i)
        q_rev_d = conn.execute(
            "SELECT COALESCE(SUM(total_amount), 0) FROM quotes WHERE date(COALESCE(quote_date, created_at)) = ?",
            [str(d)]
        ).fetchone()[0] or 0
        p_rev_d = conn.execute(
            "SELECT COALESCE(SUM(amount), 0) FROM performance_records WHERE date(deal_date) = ?",
            [str(d)]
        ).fetchone()[0] or 0
        cust_d = conn.execute(
            "SELECT COUNT(*) FROM customers WHERE date(created_at) = ?",
            [str(d)]
        ).fetchone()[0]
        trend.append({"date": str(d), "revenue": round(q_rev_d + p_rev_d, 2), "customers": cust_d})
    conn.close()
    return ApiResponse(data={
        "period": period,
        "members": result,
        "team_summary": {
            "total_revenue": team_revenue,
            "new_customers": team_customers,
            "total_deals": team_deals,
            "member_count": len([r for r in result if r["revenue"] > 0 or r["new_customers"] > 0]),
            "active_members": len(result),
        },
        "funnel": {
            "total": total_cust,
            "new_leads": new_leads,
            "in_conversation": in_conv,
            "won": won_all,
        },
        "grade_distribution": team_grade_dist,
        "trend": trend,
    }).model_dump()
