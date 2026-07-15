"""综合数据分析 API — 日/周/月统计 / 转化漏斗 / 客户分布 / 目标达成率 / 产品分析"""

from fastapi import APIRouter, Query
from backend.database import get_db
from backend.schemas import ApiResponse
from datetime import date, timedelta
import json

router = APIRouter()


@router.get("/overview")
def overview(user_id: int = 0):
    conn = get_db()
    org_wide = (user_id == 0)

    if org_wide:
        uname = None  # no name filter
    else:
        user = conn.execute("SELECT name FROM users WHERE id=?", [user_id]).fetchone()
        uname = user["name"] if user else ""

    today = date.today()
    week_start = today - timedelta(days=today.weekday())
    month_start = today.replace(day=1)

    def revenue_between(start, end):
        if org_wide:
            return conn.execute(
                "SELECT COALESCE(SUM(total_amount),0) FROM quotes "
                "WHERE date(quote_date) BETWEEN ? AND ?",
                [str(start), str(end)]
            ).fetchone()[0] or 0
        else:
            return conn.execute(
                "SELECT COALESCE(SUM(total_amount),0) FROM quotes "
                "WHERE quoter_name=? AND date(quote_date) BETWEEN ? AND ?",
                [uname, str(start), str(end)]
            ).fetchone()[0] or 0

    def perf_revenue_between(start, end):
        if org_wide:
            return conn.execute(
                "SELECT COALESCE(SUM(amount),0) FROM performance_records "
                "WHERE date(deal_date) BETWEEN ? AND ?",
                [str(start), str(end)]
            ).fetchone()[0] or 0
        else:
            return conn.execute(
                "SELECT COALESCE(SUM(amount),0) FROM performance_records "
                "WHERE user_id=? AND date(deal_date) BETWEEN ? AND ?",
                [user_id, str(start), str(end)]
            ).fetchone()[0] or 0

    def new_customers_between(start, end):
        if org_wide:
            return conn.execute(
                "SELECT COUNT(*) FROM customers WHERE date(created_at) BETWEEN ? AND ?",
                [str(start), str(end)]
            ).fetchone()[0]
        else:
            return conn.execute(
                "SELECT COUNT(*) FROM customers WHERE owner_id=? AND date(created_at) BETWEEN ? AND ?",
                [user_id, str(start), str(end)]
            ).fetchone()[0]

    def quotes_between(start, end):
        if org_wide:
            return conn.execute(
                "SELECT COUNT(*) FROM quotes WHERE date(quote_date) BETWEEN ? AND ?",
                [str(start), str(end)]
            ).fetchone()[0]
        else:
            return conn.execute(
                "SELECT COUNT(*) FROM quotes WHERE quoter_name=? AND date(quote_date) BETWEEN ? AND ?",
                [uname, str(start), str(end)]
            ).fetchone()[0]

    # Daily
    daily_revenue = revenue_between(today, today) + perf_revenue_between(today, today)
    daily_customers = new_customers_between(today, today)
    daily_quotes = quotes_between(today, today)

    # Weekly
    weekly_revenue = revenue_between(week_start, today) + perf_revenue_between(week_start, today)
    weekly_customers = new_customers_between(week_start, today)
    weekly_quotes = quotes_between(week_start, today)

    # Monthly
    monthly_revenue = revenue_between(month_start, today) + perf_revenue_between(month_start, today)
    monthly_customers = new_customers_between(month_start, today)
    monthly_quotes = quotes_between(month_start, today)

    # Targets
    targets = {}
    if not org_wide:
        for row in conn.execute("SELECT target_type, target_value FROM sales_targets WHERE user_id=?", [user_id]).fetchall():
            targets[row["target_type"]] = row["target_value"]

    daily_target = targets.get("daily", 50000)
    weekly_target = targets.get("weekly", 250000)
    monthly_target = targets.get("monthly", 1000000)

    # Performance count this month
    if org_wide:
        monthly_perf_count = conn.execute(
            "SELECT COUNT(*) FROM performance_records WHERE date(deal_date) BETWEEN ? AND ?",
            [str(month_start), str(today)]
        ).fetchone()[0]
    else:
        monthly_perf_count = conn.execute(
            "SELECT COUNT(*) FROM performance_records WHERE user_id=? AND date(deal_date) BETWEEN ? AND ?",
            [user_id, str(month_start), str(today)]
        ).fetchone()[0]

    # Conversion funnel — mutually exclusive stages
    if org_wide:
        total_cust = conn.execute("SELECT COUNT(*) FROM customers").fetchone()[0]
        won = conn.execute("SELECT COUNT(*) FROM conversations WHERE status='won'").fetchone()[0]
        in_conv = conn.execute("""
            SELECT COUNT(DISTINCT customer_id) FROM conversations
            WHERE status='active' AND customer_id NOT IN (SELECT customer_id FROM conversations WHERE status='won')
        """).fetchone()[0]
        contacted = conn.execute("""
            SELECT COUNT(DISTINCT customer_id) FROM conversations
            WHERE customer_id NOT IN (SELECT customer_id FROM conversations WHERE status IN ('won','active'))
        """).fetchone()[0]
    else:
        total_cust = conn.execute("SELECT COUNT(*) FROM customers WHERE owner_id=?", [user_id]).fetchone()[0]
        won = conn.execute("""
            SELECT COUNT(*) FROM conversations c2
            JOIN customers c ON c2.customer_id=c.id WHERE c.owner_id=? AND c2.status='won'
        """, [user_id]).fetchone()[0]
        in_conv = conn.execute("""
            SELECT COUNT(DISTINCT c2.customer_id) FROM conversations c2
            JOIN customers c ON c2.customer_id=c.id
            WHERE c.owner_id=? AND c2.status='active'
            AND c2.customer_id NOT IN (SELECT customer_id FROM conversations WHERE status='won')
        """, [user_id]).fetchone()[0]
        contacted = conn.execute("""
            SELECT COUNT(DISTINCT c2.customer_id) FROM conversations c2
            JOIN customers c ON c2.customer_id=c.id
            WHERE c.owner_id=?
            AND c2.customer_id NOT IN (SELECT customer_id FROM conversations WHERE status IN ('won','active'))
        """, [user_id]).fetchone()[0]

    # Customer distribution
    grade_dist = []
    for g in ['A', 'B', 'C', 'D']:
        if org_wide:
            grade_dist.append({
                "grade": g,
                "count": conn.execute("SELECT COUNT(*) FROM customers WHERE grade=?", [g]).fetchone()[0]
            })
        else:
            grade_dist.append({
                "grade": g,
                "count": conn.execute("SELECT COUNT(*) FROM customers WHERE owner_id=? AND grade=?", [user_id, g]).fetchone()[0]
            })

    source_dist = []
    if org_wide:
        source_rows = conn.execute("SELECT extra_data FROM customers WHERE extra_data!='{}'").fetchall()
    else:
        source_rows = conn.execute("SELECT extra_data FROM customers WHERE owner_id=? AND extra_data!='{}'", [user_id]).fetchall()
    for row in source_rows:
        try:
            extra = json.loads(row["extra_data"])
            src = extra.get("source", "未知")
            found = next((s for s in source_dist if s["name"] == src), None)
            if found:
                found["count"] += 1
            else:
                source_dist.append({"name": src, "count": 1})
        except Exception:
            pass

    pool_dist = {}
    if org_wide:
        pool_rows = conn.execute("SELECT pool, COUNT(*) as c FROM customers GROUP BY pool").fetchall()
    else:
        pool_rows = conn.execute("SELECT pool, COUNT(*) as c FROM customers WHERE owner_id=? GROUP BY pool", [user_id]).fetchall()
    for row in pool_rows:
        pool_dist[row["pool"]] = row["c"]

    # Product breakdown: top 5 products by revenue (quotes + performance)
    product_rev = {}
    if org_wide:
        qi_rows = conn.execute("""
            SELECT qi.product_id, p.name as product_name,
                   COALESCE(SUM(qi.subtotal), 0) as rev, COUNT(*) as cnt,
                   COALESCE(SUM(qi.quantity), 0) as qty
            FROM quote_items qi
            JOIN quotes q ON qi.quote_id = q.id
            LEFT JOIN products p ON qi.product_id = p.id
            GROUP BY qi.product_id
        """).fetchall()
    else:
        qi_rows = conn.execute("""
            SELECT qi.product_id, p.name as product_name,
                   COALESCE(SUM(qi.subtotal), 0) as rev, COUNT(*) as cnt,
                   COALESCE(SUM(qi.quantity), 0) as qty
            FROM quote_items qi
            JOIN quotes q ON qi.quote_id = q.id
            LEFT JOIN products p ON qi.product_id = p.id
            WHERE q.quoter_name = ?
            GROUP BY qi.product_id
        """, [uname]).fetchall()
    for row in qi_rows:
        pid = row["product_id"]
        if pid:
            product_rev[pid] = {
                "product_id": pid, "product_name": row["product_name"] or f"产品#{pid}",
                "revenue": row["rev"] or 0, "deals": row["cnt"], "quantity": row["qty"] or 0,
            }
    if org_wide:
        pr_rows = conn.execute("""
            SELECT pr.product_id, p.name as product_name,
                   COALESCE(SUM(pr.amount), 0) as rev, COUNT(*) as cnt,
                   COALESCE(SUM(pr.quantity), 0) as qty
            FROM performance_records pr
            LEFT JOIN products p ON pr.product_id = p.id
            WHERE pr.product_id IS NOT NULL
            GROUP BY pr.product_id
        """).fetchall()
    else:
        pr_rows = conn.execute("""
            SELECT pr.product_id, p.name as product_name,
                   COALESCE(SUM(pr.amount), 0) as rev, COUNT(*) as cnt,
                   COALESCE(SUM(pr.quantity), 0) as qty
            FROM performance_records pr
            LEFT JOIN products p ON pr.product_id = p.id
            WHERE pr.user_id = ? AND pr.product_id IS NOT NULL
            GROUP BY pr.product_id
        """, [user_id]).fetchall()
    for row in pr_rows:
        pid = row["product_id"]
        if pid and pid in product_rev:
            product_rev[pid]["revenue"] += row["rev"] or 0
            product_rev[pid]["deals"] += row["cnt"]
            product_rev[pid]["quantity"] += row["qty"] or 0
        elif pid:
            product_rev[pid] = {
                "product_id": pid, "product_name": row["product_name"] or f"产品#{pid}",
                "revenue": row["rev"] or 0, "deals": row["cnt"], "quantity": row["qty"] or 0,
            }
    product_breakdown = sorted(product_rev.values(), key=lambda x: x["revenue"], reverse=True)[:5]
    for p in product_breakdown:
        p["revenue"] = round(p["revenue"], 2)

    # Revenue source breakdown (quotes vs performance this month)
    monthly_q_rev = revenue_between(month_start, today)
    monthly_p_rev = perf_revenue_between(month_start, today)
    source_breakdown = {
        "quotes": round(monthly_q_rev, 2),
        "performance": round(monthly_p_rev, 2),
        "combined": round(monthly_q_rev + monthly_p_rev, 2),
    }

    conn.close()
    return ApiResponse(data={
        "daily": {"revenue": daily_revenue, "customers": daily_customers, "quotes": daily_quotes,
                   "target": daily_target, "pct": round(min(daily_revenue / daily_target * 100, 100), 1) if daily_target else 0},
        "weekly": {"revenue": weekly_revenue, "customers": weekly_customers, "quotes": weekly_quotes,
                    "target": weekly_target, "pct": round(min(weekly_revenue / weekly_target * 100, 100), 1) if weekly_target else 0},
        "monthly": {"revenue": monthly_revenue, "customers": monthly_customers, "quotes": monthly_quotes,
                     "target": monthly_target, "pct": round(min(monthly_revenue / monthly_target * 100, 100), 1) if monthly_target else 0},
        "funnel": {"total": total_cust, "contacted": contacted, "in_conversation": in_conv, "won": won},
        "distributions": {"grades": grade_dist, "sources": source_dist, "pools": pool_dist},
        "product_breakdown": product_breakdown,
        "source_breakdown": source_breakdown,
        "performance_count": monthly_perf_count,
    }).model_dump()


@router.get("/trends")
def trends(user_id: int = 0, days: int = 30):
    """近N天每日营收和新增客户趋势（合并 quotes + performance）"""
    conn = get_db()
    org_wide = (user_id == 0)

    if not org_wide:
        uname = conn.execute("SELECT name FROM users WHERE id=?", [user_id]).fetchone()["name"]

    data = []
    for i in range(days):
        d = date.today() - timedelta(days=days - 1 - i)
        if org_wide:
            q_rev = conn.execute(
                "SELECT COALESCE(SUM(total_amount),0) FROM quotes WHERE date(quote_date)=?",
                [str(d)]
            ).fetchone()[0] or 0
            p_rev = conn.execute(
                "SELECT COALESCE(SUM(amount),0) FROM performance_records WHERE date(deal_date)=?",
                [str(d)]
            ).fetchone()[0] or 0
            cust = conn.execute(
                "SELECT COUNT(*) FROM customers WHERE date(created_at)=?",
                [str(d)]
            ).fetchone()[0]
        else:
            q_rev = conn.execute(
                "SELECT COALESCE(SUM(total_amount),0) FROM quotes WHERE quoter_name=? AND date(created_at)=?",
                [uname, str(d)]
            ).fetchone()[0] or 0
            p_rev = conn.execute(
                "SELECT COALESCE(SUM(amount),0) FROM performance_records WHERE user_id=? AND date(deal_date)=?",
                [user_id, str(d)]
            ).fetchone()[0] or 0
            cust = conn.execute(
                "SELECT COUNT(*) FROM customers WHERE owner_id=? AND date(created_at)=?",
                [user_id, str(d)]
            ).fetchone()[0]
        data.append({"date": str(d), "revenue": round(q_rev + p_rev, 2), "customers": cust})
    conn.close()
    return ApiResponse(data=data).model_dump()


@router.get("/products")
def product_analytics(user_id: int = Query(None)):
    """Product sales analytics: ranking by revenue/count from both systems."""
    conn = get_db()

    # Aggregate from both systems
    # Use parameterized queries to prevent SQL injection
    q_params = [] if not user_id else [user_id]
    per_params = [] if not user_id else [user_id]
    conn.execute("CREATE TEMP TABLE IF NOT EXISTS _aprod AS "
                 "SELECT product_id, SUM(rev) as total_rev, SUM(cnt) as total_cnt, SUM(qty) as total_qty "
                 "FROM ("
                 "  SELECT qi.product_id, COALESCE(SUM(qi.subtotal), 0) as rev, COUNT(*) as cnt, COALESCE(SUM(qi.quantity), 0) as qty "
                 "  FROM quote_items qi JOIN quotes q ON qi.quote_id = q.id "
                 + ("WHERE q.quoter_name = (SELECT name FROM users WHERE id = ?) " if user_id else "") +
                 "  GROUP BY qi.product_id "
                 "  UNION ALL "
                 "  SELECT pr.product_id, COALESCE(SUM(pr.amount), 0) as rev, COUNT(*) as cnt, COALESCE(SUM(pr.quantity), 0) as qty "
                 "  FROM performance_records pr WHERE pr.product_id IS NOT NULL "
                 + ("AND pr.user_id = ? " if user_id else "") +
                 "  GROUP BY pr.product_id"
                 ") GROUP BY product_id",
                 q_params + per_params)

    rows = conn.execute("""
        SELECT p.id, p.name, p.category,
               COALESCE(ap.total_rev, 0) as total_revenue,
               COALESCE(ap.total_cnt, 0) as total_deals,
               COALESCE(ap.total_qty, 0) as total_quantity
        FROM products p
        LEFT JOIN _aprod ap ON p.id = ap.product_id
        ORDER BY total_revenue DESC
    """).fetchall()

    conn.execute("DROP TABLE IF EXISTS _aprod")
    result = []
    for r in rows:
        result.append({
            "product_id": r["id"], "product_name": r["name"], "category": r["category"],
            "total_revenue": round(r["total_revenue"], 2),
            "total_deals": r["total_deals"],
            "total_quantity": r["total_quantity"],
        })
    conn.close()
    return ApiResponse(data=result).model_dump()


@router.get("/pipeline")
def pipeline_analytics(user_id: int = 0):
    """Pipeline analytics: customers in each stage with estimated vs actual revenue."""
    conn = get_db()
    org_wide = (user_id == 0)

    stages = [
        {"stage": "new", "label": "新线索"},
        {"stage": "contacted", "label": "已联系"},
        {"stage": "qualifying", "label": "需求确认"},
        {"stage": "proposal", "label": "报价中"},
        {"stage": "negotiation", "label": "谈判中"},
        {"stage": "won", "label": "已成交"},
        {"stage": "lost", "label": "已输单"},
    ]
    pipeline = []
    for s in stages:
        if org_wide:
            rows = conn.execute(
                "SELECT id, name, extra_data FROM customers WHERE extra_data LIKE '%stage%' || ? || '%'",
                [s["stage"]]
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, name, extra_data FROM customers WHERE owner_id=? AND extra_data LIKE '%stage%' || ? || '%'",
                [user_id, s["stage"]]
            ).fetchall()
        count = len(rows)
        estimated = 0.0
        actual = 0.0
        customer_ids = []
        for r in rows:
            customer_ids.append(r["id"])
            try:
                ex = json.loads(r["extra_data"])
                estimated += float(ex.get("estimated_amount", 0) or 0)
            except Exception:
                pass

        # Actual revenue from both systems for these customers
        if customer_ids:
            placeholders = ",".join("?" * len(customer_ids))
            actual = conn.execute(
                f"SELECT COALESCE(SUM(total_amount), 0) FROM quotes WHERE customer_id IN ({placeholders})",
                customer_ids
            ).fetchone()[0] or 0
            actual += conn.execute(
                f"SELECT COALESCE(SUM(amount), 0) FROM performance_records WHERE customer_id IN ({placeholders})",
                customer_ids
            ).fetchone()[0] or 0

        pipeline.append({
            "stage": s["stage"], "label": s["label"],
            "count": count,
            "estimated_revenue": round(estimated, 2),
            "actual_revenue": round(actual, 2),
        })
    conn.close()
    return ApiResponse(data=pipeline).model_dump()
