"""排行榜 API — 个人业绩 / 小组业绩 / 虚拟形象"""

from fastapi import APIRouter
from backend.database import get_db
from backend.schemas import ApiResponse

router = APIRouter()


def _get_user_revenue(conn, user_name: str, user_id: int, monthly: bool = False) -> tuple[float, int, float, int]:
    """Get combined revenue from quotes (via user_id FK) + performance_records.
    Falls back to quoter_name match for quotes that predate the user_id FK migration.
    Returns (total_revenue, quote_count, performance_revenue, performance_count).
    """
    date_filter = ""
    if monthly:
        date_filter = " AND strftime('%Y-%m', quote_date)=strftime('%Y-%m','now')"
    quote_rev = conn.execute(
        f"SELECT COALESCE(SUM(total_amount), 0), COUNT(*) FROM quotes "
        f"WHERE (user_id = ? OR (user_id IS NULL AND quoter_name = ?)){date_filter}",
        [user_id, user_name]
    ).fetchone()
    q_rev = quote_rev[0] or 0
    q_cnt = quote_rev[1] or 0

    date_filter2 = date_filter.replace("quote_date", "deal_date")
    perf = conn.execute(
        f"SELECT COALESCE(SUM(amount), 0), COUNT(*) FROM performance_records "
        f"WHERE user_id = ?{date_filter2}",
        [user_id]
    ).fetchone()
    p_rev = perf[0] or 0
    p_cnt = perf[1] or 0

    return (q_rev + p_rev, q_cnt, p_rev, p_cnt)


@router.get("/personal")
def personal_ranking():
    """个人业绩排行：营收（quotes + performance）、成交单数、客户数、活跃对话"""
    conn = get_db()
    users = conn.execute("SELECT id, name, role, avatar, signature FROM users").fetchall()
    result = []
    for u in users:
        total_rev, q_cnt, p_rev, p_cnt = _get_user_revenue(conn, u["name"], u["id"])
        won = conn.execute(
            "SELECT COUNT(*) FROM conversations c2 JOIN customers cust ON c2.customer_id=cust.id "
            "WHERE cust.owner_id=? AND c2.status='won'",
            [u["id"]],
        ).fetchone()[0]
        active = conn.execute(
            "SELECT COUNT(*) FROM conversations c2 JOIN customers cust ON c2.customer_id=cust.id "
            "WHERE cust.owner_id=? AND c2.status='active'",
            [u["id"]],
        ).fetchone()[0]
        cust_count = conn.execute(
            "SELECT COUNT(*) FROM customers WHERE owner_id=?", [u["id"]]
        ).fetchone()[0]
        result.append({
            "id": u["id"], "name": u["name"], "role": u["role"],
            "avatar": u["avatar"] or "", "signature": u["signature"] or "",
            "revenue": round(total_rev, 2),
            "quote_revenue": round(total_rev - p_rev, 2),
            "performance_revenue": round(p_rev, 2),
            "quote_count": q_cnt, "performance_count": p_cnt,
            "won_deals": won, "active_chats": active,
            "customer_count": cust_count,
        })
    result.sort(key=lambda x: x["revenue"], reverse=True)
    conn.close()
    return ApiResponse(data=result).model_dump()


@router.get("/team")
def team_ranking():
    """小组业绩排行：按组汇总（quotes + performance）"""
    conn = get_db()
    teams = conn.execute("SELECT DISTINCT team_id FROM users").fetchall()
    result = []
    for t in teams:
        tid = t["team_id"]
        members = conn.execute("SELECT id, name FROM users WHERE team_id=?", [tid]).fetchall()
        member_ids = [m["id"] for m in members]
        member_names = [m["name"] for m in members]
        if not member_ids:
            continue
        placeholders = ",".join("?" * len(member_ids))

        total_rev = 0.0
        q_cnt = 0
        p_rev = 0.0
        p_cnt = 0
        for m in members:
            rev, qc, pr, pc = _get_user_revenue(conn, m["name"], m["id"])
            total_rev += rev
            q_cnt += qc
            p_rev += pr
            p_cnt += pc

        won = conn.execute(
            f"SELECT COUNT(*) FROM conversations c2 JOIN customers cust ON c2.customer_id=cust.id "
            f"WHERE cust.owner_id IN ({placeholders}) AND c2.status='won'",
            member_ids,
        ).fetchone()[0]
        total_cust = conn.execute(
            f"SELECT COUNT(*) FROM customers WHERE owner_id IN ({placeholders})", member_ids
        ).fetchone()[0]
        result.append({
            "team_id": tid, "team_name": f"第{tid}组", "member_count": len(members),
            "revenue": round(total_rev, 2),
            "quote_revenue": round(total_rev - p_rev, 2),
            "performance_revenue": round(p_rev, 2),
            "quote_count": q_cnt, "performance_count": p_cnt,
            "won_deals": won, "customer_count": total_cust, "members": member_names,
        })
    result.sort(key=lambda x: x["revenue"], reverse=True)
    conn.close()
    return ApiResponse(data=result).model_dump()


@router.get("/monthly")
def monthly_ranking():
    """本月排行（quotes + performance）"""
    conn = get_db()
    users = conn.execute("SELECT id, name, role, avatar, signature FROM users").fetchall()
    result = []
    for u in users:
        total_rev, q_cnt, p_rev, p_cnt = _get_user_revenue(conn, u["name"], u["id"], monthly=True)
        won = conn.execute(
            "SELECT COUNT(*) FROM conversations c2 JOIN customers cust ON c2.customer_id=cust.id "
            "WHERE cust.owner_id=? AND c2.status='won' AND strftime('%Y-%m',c2.updated_at)=strftime('%Y-%m','now')",
            [u["id"]],
        ).fetchone()[0]
        result.append({
            "id": u["id"], "name": u["name"], "role": u["role"],
            "avatar": u["avatar"] or "", "signature": u["signature"] or "",
            "revenue": round(total_rev, 2),
            "quote_revenue": round(total_rev - p_rev, 2),
            "performance_revenue": round(p_rev, 2),
            "quote_count": q_cnt, "performance_count": p_cnt,
            "won_deals": won,
        })
    result.sort(key=lambda x: x["revenue"], reverse=True)
    conn.close()
    return ApiResponse(data=result).model_dump()
