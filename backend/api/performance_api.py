"""业绩统计 API"""

from fastapi import APIRouter, Query, Request, HTTPException
from pydantic import BaseModel
from backend.database import get_db
from backend.schemas import ApiResponse, PaginatedData
from backend.api.auth import user_scope, get_current_user, ROLE_LEVEL

router = APIRouter()


class PerformanceCreate(BaseModel):
    user_id: int = 1
    customer_id: int | None = None
    product_id: int | None = None
    title: str = ""
    unit_price: float = 0
    quantity: int = 1
    rental_period: int = 6
    deal_date: str = ""
    notes: str = ""
    salesperson: str = ""


@router.get("/")
def list_records(request: Request, user_id: int = 1, page: int = Query(1,ge=1), page_size: int = Query(50,ge=1,le=200), month: str = Query("")):
    conn = get_db()
    uid, org_wide = user_scope(request, user_id)
    if org_wide:
        where = "1=1"; params = []
    else:
        where = "pr.user_id=?"; params = [uid]
    if month:
        where += " AND strftime('%Y-%m', pr.deal_date)=?"; params.append(month)
    total = conn.execute(f"SELECT COUNT(*) FROM performance_records pr WHERE {where}", params).fetchone()[0]
    items = conn.execute(f"SELECT pr.*, c.name as customer_name, p.name as product_name FROM performance_records pr LEFT JOIN customers c ON pr.customer_id=c.id LEFT JOIN products p ON pr.product_id=p.id WHERE {where} ORDER BY pr.deal_date DESC LIMIT ? OFFSET ?", params + [page_size, (page-1)*page_size]).fetchall()
    conn.close()
    return ApiResponse(data=PaginatedData(items=[dict(r) for r in items], total=total, page=page, page_size=page_size).model_dump()).model_dump()


@router.post("/")
def add_record(request: Request, body: PerformanceCreate):
    """Add a performance record. Admin/leader can assign to any user."""
    user = get_current_user(request)
    if user:
        role = user.get("role", "sales")
        current_uid = user.get("id", 1)
        # Admin/leader can assign record to a different user via body.user_id
        if role in ("admin", "leader") and body.user_id and body.user_id != current_uid:
            actual_uid = body.user_id
        else:
            actual_uid = current_uid
    else:
        actual_uid = body.user_id or 1
    amount = body.unit_price * body.quantity
    title = body.title.strip() or "成交订单"
    conn = get_db()
    c = conn.execute(
        "INSERT INTO performance_records (user_id,customer_id,product_id,title,amount,unit_price,quantity,rental_period,deal_date,notes,salesperson) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        [actual_uid, body.customer_id, body.product_id, title, amount, body.unit_price, body.quantity, body.rental_period, body.deal_date or None, body.notes, body.salesperson])
    conn.commit()
    r = conn.execute("SELECT * FROM performance_records WHERE id=?", [c.lastrowid]).fetchone()
    conn.close()
    return ApiResponse(data=dict(r), message="已添加").model_dump()


@router.delete("/{record_id}")
def delete_record(request: Request, record_id: int):
    """Delete a performance record. Only admin and leader can delete."""
    user = get_current_user(request)
    if not user:
        raise HTTPException(403, "未登录")
    role = user.get("role", "sales")
    if ROLE_LEVEL.get(role, 0) < ROLE_LEVEL["leader"]:
        raise HTTPException(403, "权限不足：仅管理员和组长可删除")
    conn = get_db()
    conn.execute("DELETE FROM performance_records WHERE id=?", [record_id])
    conn.commit(); conn.close()
    return ApiResponse(message="已删除").model_dump()


@router.get("/stats")
def get_stats(request: Request, user_id: int = 1, month: str = ""):
    conn = get_db()
    uid, org_wide = user_scope(request, user_id)
    if org_wide:
        where = "1=1"; params = []
    else:
        where = "user_id=?"; params = [uid]
    if month: where += " AND strftime('%Y-%m', deal_date)=?"; params.append(month)
    total_amount = conn.execute(f"SELECT COALESCE(SUM(amount),0) FROM performance_records WHERE {where}", params).fetchone()[0]
    total_count = conn.execute(f"SELECT COUNT(*) FROM performance_records WHERE {where}", params).fetchone()[0]
    by_period = conn.execute(f"SELECT rental_period, COUNT(*) as cnt, COALESCE(SUM(amount),0) as total FROM performance_records WHERE {where} GROUP BY rental_period", params).fetchall()
    conn.close()
    return ApiResponse(data={
        "total_amount": total_amount, "total_count": total_count,
        "by_period": [{"period": r["rental_period"], "count": r["cnt"], "total": r["total"]} for r in by_period],
    }).model_dump()
