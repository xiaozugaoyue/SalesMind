"""操作日志 API — 关键操作审计追踪 / 分页查询"""

from fastapi import APIRouter, Query
from backend.database import get_db
from backend.schemas import ApiResponse, PaginatedData

router = APIRouter()


def row_to_dict(row) -> dict:
    return dict(row) if row else {}


@router.get("/")
def list_audit_logs(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    entity_type: str = Query(""),
    user_id: int = Query(None),
):
    """List audit logs with filters."""
    conn = get_db()
    where = ["1=1"]
    params = []

    if entity_type:
        where.append("entity_type = ?")
        params.append(entity_type)
    if user_id:
        where.append("user_id = ?")
        params.append(user_id)

    where_sql = " AND ".join(where)
    total = conn.execute(
        f"SELECT COUNT(*) as total FROM audit_log WHERE {where_sql}", params
    ).fetchone()["total"]

    items = conn.execute(
        f"SELECT * FROM audit_log WHERE {where_sql} ORDER BY created_at DESC LIMIT ? OFFSET ?",
        params + [page_size, (page - 1) * page_size],
    ).fetchall()
    conn.close()

    return ApiResponse(
        data=PaginatedData(
            items=[row_to_dict(r) for r in items],
            total=total,
            page=page,
            page_size=page_size,
        ).model_dump()
    ).model_dump()
