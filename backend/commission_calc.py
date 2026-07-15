"""共享提成计算 — commission.py 和 mydashboard.py 统一使用"""

COMMISSION_TIERS = [
    (1, 4500, 25),
    (4500, 6500, 30),
    (6500, 10000, 35),
    (10000, 14000, 40),
    (14000, 20000, 50),
    (20000, 30000, 60),
    (30000, float('inf'), 70),
]

# Progress bar visual max — uses the highest real cap (not inf)
BAR_MAX = 30000


def get_tier_rate(total_amount: float) -> int:
    """Get the jump-point commission rate for a given total."""
    rate = 25  # default
    for lo, hi, r in COMMISSION_TIERS:
        if total_amount >= lo:
            rate = r
    return rate


def calc_commission(total_monthly: float) -> dict:
    """
    Jump-point commission calculation.
    Returns total commission and detailed breakdown.
    """
    rate = get_tier_rate(total_monthly)
    commission = total_monthly * rate / 100

    # Find next tier for motivation
    next_tier = None
    for lo, hi, r in COMMISSION_TIERS:
        if total_monthly < lo:
            diff = lo - total_monthly
            extra = total_monthly * (r - rate) / 100
            next_tier = {"rate": r, "diff": round(diff, 2), "extra": round(extra, 2)}
            break

    return {
        "total_monthly": round(total_monthly, 2),
        "current_rate": rate,
        "total_commission": round(commission, 2),
        "tiers": [{"threshold": 0 if i == 0 else lo, "rate": r} for i, (lo, hi, r) in enumerate(COMMISSION_TIERS)],
        "next_tier": next_tier,
        "bar_max": BAR_MAX,  # max value for progress bar visualization
    }


def calc_projected(closed_revenue: float, estimated_pipeline: float) -> dict:
    """
    Calculate projected total income:
    - 预计总业绩 = 已成交业绩 + 客户预估本月成交
    - 预计总收入 = 预计总业绩 × 对应提成点位
    """
    projected_total = closed_revenue + estimated_pipeline
    projected_rate = get_tier_rate(projected_total)
    projected_income = projected_total * projected_rate / 100
    closed_commission = closed_revenue * get_tier_rate(closed_revenue) / 100

    return {
        "closed_revenue": round(closed_revenue, 2),
        "closed_commission": round(closed_commission, 2),
        "estimated_pipeline": round(estimated_pipeline, 2),
        "projected_total": round(projected_total, 2),       # 预计总业绩
        "projected_rate": projected_rate,                     # 对应提成点位
        "expected_total": round(projected_income, 2),        # 预计总收入
    }
