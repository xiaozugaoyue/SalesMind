"""提成计算 API — 跳点制度 / 期数调整 / 破价调整"""

from fastapi import APIRouter
from backend.database import get_db
from backend.schemas import ApiResponse
from backend.commission_calc import calc_commission as calc_total_commission, calc_projected, COMMISSION_TIERS, BAR_MAX

router = APIRouter()


def calc_deal_commission(monthly_total: float, rental_period: int, price_tier: str, total_monthly: float) -> float:
    """Calculate single deal commission with period/promo adjustments."""
    # Use the total-based rate from shared calculator
    result = calc_total_commission(total_monthly)
    rate = result["current_rate"] / 100
    commission = monthly_total * rate

    # Three-month rental: commission halved
    if rental_period <= 3:
        commission *= 0.5

    # Promo price: commission halved
    if price_tier == "promo":
        commission *= 0.5

    return commission


@router.get("/my")
def my_commission(user_id: int = 1):
    """当前用户的提成数据 — 使用统一跳点计算"""
    conn = get_db()

    # Collect all monthly revenue first (need total for correct tier rate)
    deals = []  # (monthly, rental_period, price_tier, source_info)

    quotes = conn.execute("""
        SELECT q.id, qi.monthly_rental_price, qi.rental_period, qi.price_tier, qi.quantity
        FROM quotes q JOIN quote_items qi ON qi.quote_id = q.id
        WHERE q.quoter_name = (SELECT name FROM users WHERE id = ?)
          AND strftime('%Y-%m', q.created_at) = strftime('%Y-%m', 'now')
    """, [user_id]).fetchall()

    for row in quotes:
        monthly = (row["monthly_rental_price"] or 0) * (row["quantity"] or 0)
        deals.append((monthly, row["rental_period"] or 6, row["price_tier"] or "original", {"quote_id": row["id"]}))

    perf_rows = conn.execute("""
        SELECT id, unit_price, quantity, rental_period
        FROM performance_records
        WHERE user_id = ? AND strftime('%Y-%m', deal_date) = strftime('%Y-%m', 'now')
    """, [user_id]).fetchall()

    for row in perf_rows:
        monthly = (row["unit_price"] or 0) * (row["quantity"] or 1)
        deals.append((monthly, row["rental_period"] or 6, "original", {"perf_id": row["id"]}))

    # Calculate total monthly first (needed for correct tier rate)
    total_monthly = sum(d[0] for d in deals)

    # Use shared calculator for summary
    result = calc_total_commission(total_monthly)

    # Now calculate per-deal commission details
    details = []
    for monthly, period, tier, src in deals:
        comm = calc_deal_commission(monthly, period, tier, total_monthly)
        entry = {"product_monthly": monthly, "rental_period": period,
                 "price_tier": tier, "commission": round(comm, 2)}
        entry.update(src)
        details.append(entry)

    # Split by source
    q_monthly = sum(d[0] for d in deals if "quote_id" in d[3])
    p_monthly = sum(d[0] for d in deals if "perf_id" in d[3])
    q_comm = sum(d["commission"] for d in details if "quote_id" in d)
    p_comm = sum(d["commission"] for d in details if "perf_id" in d)

    # Projected: sum estimated_amount from customers where estimated_close_date is this month
    import json as _json
    import datetime
    current_month = datetime.date.today().strftime('%Y-%m')
    proj_rows = conn.execute("""
        SELECT extra_data FROM customers WHERE owner_id=? AND extra_data LIKE '%estimated_close_date%'
    """, [user_id]).fetchall()
    estimated_pipeline = 0.0
    for row in proj_rows:
        try:
            ex = _json.loads(row["extra_data"])
            edate = ex.get("estimated_close_date", "")
            if edate and edate.startswith(current_month):
                estimated_pipeline += float(ex.get("estimated_amount", 0) or 0)
        except: pass

    # Use shared projected calculator
    projected = calc_projected(total_monthly, estimated_pipeline)

    conn.close()
    return ApiResponse(data={
        **result,
        "estimated_pipeline": projected["estimated_pipeline"],
        "projected_total": projected["projected_total"],       # 预计总业绩
        "projected_rate": projected["projected_rate"],           # 对应点位
        "expected_total": projected["expected_total"],           # 预计总收入
        "bar_max": BAR_MAX,
        "details": details,
        "sources": {
            "quotes": {"monthly": round(q_monthly, 2), "commission": round(q_comm, 2)},
            "performance": {"monthly": round(p_monthly, 2), "commission": round(p_comm, 2)},
        },
    }).model_dump()
