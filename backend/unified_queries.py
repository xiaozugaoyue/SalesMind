"""Unified cross-module query layer for SalesMind.

Provides shared functions that combine data from both deal systems:
  - System A: quotes + quote_items
  - System B: performance_records

All functions use the standard get_db() connection from backend.database.
"""

from backend.database import get_db


def get_user_revenue(user_id: int, start_date: str = None, end_date: str = None) -> float:
    """Combined revenue from quotes (via user_id FK) + performance_records."""
    conn = get_db()
    date_filter = ""
    params_extra = []
    if start_date and end_date:
        date_filter = " AND date(quote_date) BETWEEN ? AND ?"
        params_extra = [start_date, end_date]

    quote_rev = conn.execute(
        "SELECT COALESCE(SUM(total_amount), 0) FROM quotes WHERE user_id = ?" + date_filter,
        [user_id] + params_extra
    ).fetchone()[0]

    date_filter2 = date_filter.replace("quote_date", "deal_date")
    perf_rev = conn.execute(
        "SELECT COALESCE(SUM(amount), 0) FROM performance_records WHERE user_id = ?" + date_filter2,
        [user_id] + params_extra
    ).fetchone()[0]
    conn.close()
    return round(quote_rev + perf_rev, 2)


def get_user_revenue_by_month(user_id: int, months: int = 12) -> list[dict]:
    """Monthly revenue trend from both systems for the last N months."""
    conn = get_db()
    rows = conn.execute("""
        SELECT strftime('%Y-%m', quote_date) as m, COALESCE(SUM(total_amount), 0) as rev
        FROM quotes WHERE user_id = ?
        AND quote_date >= date('now', ? || ' months')
        GROUP BY m
    """, [user_id, f"-{months}"]).fetchall()
    quote_by_month = {r["m"]: r["rev"] for r in rows}

    rows2 = conn.execute("""
        SELECT strftime('%Y-%m', deal_date) as m, COALESCE(SUM(amount), 0) as rev
        FROM performance_records WHERE user_id = ?
        AND deal_date >= date('now', ? || ' months')
        GROUP BY m
    """, [user_id, f"-{months}"]).fetchall()
    perf_by_month = {r["m"]: r["rev"] for r in rows2}

    all_months = sorted(set(list(quote_by_month.keys()) + list(perf_by_month.keys())))
    result = []
    for m in all_months:
        result.append({
            "month": m,
            "revenue": round(quote_by_month.get(m, 0) + perf_by_month.get(m, 0), 2),
            "quote_revenue": round(quote_by_month.get(m, 0), 2),
            "performance_revenue": round(perf_by_month.get(m, 0), 2),
        })
    conn.close()
    return result


def get_unified_deals(customer_id: int) -> list[dict]:
    """All deals for a customer from both quotes and performance_records, merged."""
    conn = get_db()
    quotes = conn.execute("""
        SELECT q.id, q.title, q.total_amount as amount, q.quote_date as deal_date,
               q.status, q.quoter_name as salesperson,
               'quote' as source, NULL as rental_period, NULL as unit_price, NULL as quantity
        FROM quotes q WHERE q.customer_id = ?
    """, [customer_id]).fetchall()
    perf = conn.execute("""
        SELECT pr.id, pr.title, pr.amount, pr.deal_date,
               'completed' as status, pr.salesperson,
               pr.source, pr.rental_period, pr.unit_price, pr.quantity
        FROM performance_records pr WHERE pr.customer_id = ?
    """, [customer_id]).fetchall()

    unified = []
    for r in quotes:
        d = dict(r)
        d["display_date"] = d["deal_date"] or ""
        unified.append(d)
    for r in perf:
        d = dict(r)
        d["display_date"] = d["deal_date"] or ""
        unified.append(d)
    unified.sort(key=lambda x: x["display_date"], reverse=True)
    conn.close()
    return unified


def get_product_sales(product_id: int) -> dict:
    """Sales statistics for a single product from both systems."""
    conn = get_db()
    # From quote_items
    qi = conn.execute("""
        SELECT COUNT(*) as cnt, COALESCE(SUM(qi.subtotal), 0) as total_rev,
               COALESCE(SUM(qi.quantity), 0) as total_qty,
               qi.price_tier, qi.rental_period
        FROM quote_items qi
        JOIN quotes q ON qi.quote_id = q.id
        WHERE qi.product_id = ?
        GROUP BY qi.price_tier, qi.rental_period
    """, [product_id]).fetchall()

    # From performance_records
    pr = conn.execute("""
        SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total_rev,
               COALESCE(SUM(quantity), 0) as total_qty,
               'performance' as price_tier, rental_period
        FROM performance_records
        WHERE product_id = ?
        GROUP BY rental_period
    """, [product_id]).fetchall()

    total_revenue = sum(r["total_rev"] for r in qi) + sum(r["total_rev"] for r in pr)
    total_count = sum(r["cnt"] for r in qi) + sum(r["cnt"] for r in pr)
    total_quantity = sum(r["total_qty"] for r in qi) + sum(r["total_qty"] for r in pr)

    conn.close()
    return {
        "product_id": product_id,
        "total_revenue": round(total_revenue, 2),
        "total_deals": total_count,
        "total_quantity": total_quantity,
        "quote_breakdown": [dict(r) for r in qi],
        "performance_breakdown": [dict(r) for r in pr],
    }


def get_product_ranking(sort_by: str = "revenue", limit: int = 20) -> list[dict]:
    """All products ranked by sales performance across both systems."""
    conn = get_db()

    conn.execute("CREATE TEMP TABLE IF NOT EXISTS _prod_sales AS "
                 "SELECT product_id, SUM(rev) as total_rev, SUM(cnt) as total_cnt, SUM(qty) as total_qty "
                 "FROM ("
                 "  SELECT qi.product_id, COALESCE(SUM(qi.subtotal), 0) as rev, COUNT(*) as cnt, COALESCE(SUM(qi.quantity), 0) as qty "
                 "  FROM quote_items qi GROUP BY qi.product_id "
                 "  UNION ALL "
                 "  SELECT pr.product_id, COALESCE(SUM(pr.amount), 0) as rev, COUNT(*) as cnt, COALESCE(SUM(pr.quantity), 0) as qty "
                 "  FROM performance_records pr WHERE pr.product_id IS NOT NULL GROUP BY pr.product_id"
                 ") GROUP BY product_id")

    order = "total_rev DESC" if sort_by == "revenue" else "total_cnt DESC" if sort_by == "count" else "total_qty DESC"
    rows = conn.execute(f"""
        SELECT p.id, p.name, p.category, p.monthly_rental_original, p.monthly_rental_manager, p.monthly_rental_promo,
               COALESCE(ps.total_rev, 0) as total_revenue,
               COALESCE(ps.total_cnt, 0) as total_deals,
               COALESCE(ps.total_qty, 0) as total_quantity
        FROM products p
        LEFT JOIN _prod_sales ps ON p.id = ps.product_id
        ORDER BY {order}
        LIMIT ?
    """, [limit]).fetchall()

    conn.execute("DROP TABLE IF EXISTS _prod_sales")
    conn.close()
    return [dict(r) for r in rows]


def get_customer_revenue_summary(customer_id: int) -> dict:
    """Total revenue, deal count, and last deal date for one customer."""
    conn = get_db()
    quote_rev = conn.execute(
        "SELECT COALESCE(SUM(total_amount), 0), COUNT(*), MAX(quote_date) FROM quotes WHERE customer_id = ?",
        [customer_id]
    ).fetchone()
    perf_rev = conn.execute(
        "SELECT COALESCE(SUM(amount), 0), COUNT(*), MAX(deal_date) FROM performance_records WHERE customer_id = ?",
        [customer_id]
    ).fetchone()

    total_revenue = round((quote_rev[0] or 0) + (perf_rev[0] or 0), 2)
    total_deals = (quote_rev[1] or 0) + (perf_rev[1] or 0)
    last_date = max(quote_rev[2] or "", perf_rev[2] or "")
    conn.close()
    return {
        "customer_id": customer_id,
        "total_revenue": total_revenue,
        "total_deals": total_deals,
        "last_deal_date": last_date,
    }


def get_all_customer_revenue() -> dict[int, dict]:
    """Revenue summary for all customers (for list enrichment). Returns {customer_id: summary}."""
    conn = get_db()
    q_rows = conn.execute("""
        SELECT customer_id, COALESCE(SUM(total_amount), 0) as rev, COUNT(*) as cnt, MAX(quote_date) as last_dt
        FROM quotes GROUP BY customer_id
    """).fetchall()
    p_rows = conn.execute("""
        SELECT customer_id, COALESCE(SUM(amount), 0) as rev, COUNT(*) as cnt, MAX(deal_date) as last_dt
        FROM performance_records GROUP BY customer_id
    """).fetchall()

    result = {}
    for r in q_rows:
        cid = r["customer_id"]
        result[cid] = {"total_revenue": r["rev"], "total_deals": r["cnt"], "last_deal_date": r["last_dt"] or ""}
    for r in p_rows:
        cid = r["customer_id"]
        if cid in result:
            result[cid]["total_revenue"] += r["rev"]
            result[cid]["total_deals"] += r["cnt"]
            if (r["last_dt"] or "") > result[cid]["last_deal_date"]:
                result[cid]["last_deal_date"] = r["last_dt"] or ""
        else:
            result[cid] = {"total_revenue": r["rev"], "total_deals": r["cnt"], "last_deal_date": r["last_dt"] or ""}
    for v in result.values():
        v["total_revenue"] = round(v["total_revenue"], 2)
    conn.close()
    return result


def get_combined_monthly_stats(year_month: str = None) -> dict:
    """Platform-wide combined stats for a given month (default: current month)."""
    import datetime
    if not year_month:
        year_month = datetime.date.today().strftime("%Y-%m")

    conn = get_db()
    quote_rev = conn.execute(
        "SELECT COALESCE(SUM(total_amount), 0) FROM quotes WHERE strftime('%Y-%m', quote_date) = ?",
        [year_month]
    ).fetchone()[0]
    quote_cnt = conn.execute(
        "SELECT COUNT(*) FROM quotes WHERE strftime('%Y-%m', quote_date) = ?",
        [year_month]
    ).fetchone()[0]
    perf_rev = conn.execute(
        "SELECT COALESCE(SUM(amount), 0) FROM performance_records WHERE strftime('%Y-%m', deal_date) = ?",
        [year_month]
    ).fetchone()[0]
    perf_cnt = conn.execute(
        "SELECT COUNT(*) FROM performance_records WHERE strftime('%Y-%m', deal_date) = ?",
        [year_month]
    ).fetchone()[0]
    conn.close()
    return {
        "year_month": year_month,
        "quote_revenue": round(quote_rev, 2),
        "quote_count": quote_cnt,
        "performance_revenue": round(perf_rev, 2),
        "performance_count": perf_cnt,
        "combined_revenue": round(quote_rev + perf_rev, 2),
        "combined_count": quote_cnt + perf_cnt,
    }
