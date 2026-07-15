"""跟进提醒 API — 提醒创建 / 到期检查 / 完成 / 延迟"""

from datetime import datetime
from fastapi import APIRouter, Query
from backend.database import get_db
from backend.schemas import ApiResponse, PaginatedData, FollowUpCreate, FollowUpUpdate, SnoozeRequest

router = APIRouter()


def row_to_dict(row) -> dict:
    return dict(row) if row else {}


@router.get("/")
def list_followups(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: str = Query(""),
):
    """List follow-ups with filters."""
    conn = get_db()
    where = ["1=1"]
    params = []
    if status:
        where.append("status = ?")
        params.append(status)

    where_sql = " AND ".join(where)
    total = conn.execute(
        f"SELECT COUNT(*) as total FROM follow_ups WHERE {where_sql}", params
    ).fetchone()["total"]

    items = conn.execute(
        f"""SELECT f.*, c.name as customer_name, c.company as customer_company
            FROM follow_ups f LEFT JOIN customers c ON f.customer_id = c.id
            WHERE {where_sql} ORDER BY f.reminder_time ASC LIMIT ? OFFSET ?""",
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


@router.post("/")
def create_followup(body: FollowUpCreate):
    """Create a follow-up reminder."""
    conn = get_db()
    cursor = conn.execute(
        "INSERT INTO follow_ups (customer_id, reminder_time, note, operator, type) VALUES (?, ?, ?, ?, ?)",
        [body.customer_id, body.reminder_time, body.note, body.operator or '', body.type or ''],
    )
    conn.commit()
    item = conn.execute("SELECT * FROM follow_ups WHERE id = ?", [cursor.lastrowid]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(item)).model_dump()


@router.get("/customer/{customer_id}")
def list_followups_by_customer(customer_id: int):
    """Get the full follow-up timeline for one customer (for the detail page)."""
    conn = get_db()
    items = conn.execute(
        """SELECT f.*, c.name as customer_name, c.company as customer_company
           FROM follow_ups f LEFT JOIN customers c ON f.customer_id = c.id
           WHERE f.customer_id = ?
           ORDER BY f.created_at DESC, f.id DESC""",
        [customer_id],
    ).fetchall()
    conn.close()
    return ApiResponse(data=[row_to_dict(r) for r in items]).model_dump()


@router.put("/{followup_id}")
def update_followup(followup_id: int, body: FollowUpUpdate):
    """Update a follow-up."""
    conn = get_db()
    updates = {k: v for k, v in body.model_dump(exclude_none=True).items()}
    if not updates:
        conn.close()
        return {"code": 4000, "message": "No fields to update", "data": None}
    set_clause = ", ".join(f"{k} = ?" for k in updates)
    values = list(updates.values()) + [followup_id]
    conn.execute(f"UPDATE follow_ups SET {set_clause} WHERE id = ?", values)
    conn.commit()
    item = conn.execute("SELECT * FROM follow_ups WHERE id = ?", [followup_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(item)).model_dump()


@router.delete("/{followup_id}")
def delete_followup(followup_id: int):
    """Delete a follow-up."""
    conn = get_db()
    conn.execute("DELETE FROM follow_ups WHERE id = ?", [followup_id])
    conn.commit()
    conn.close()
    return ApiResponse(message="Follow-up deleted").model_dump()


@router.get("/due")
def get_due_followups():
    """Get today's due follow-ups (reminder_time is today or earlier, status = pending)."""
    conn = get_db()
    items = conn.execute(
        """SELECT f.*, c.name as customer_name, c.company as customer_company
           FROM follow_ups f LEFT JOIN customers c ON f.customer_id = c.id
           WHERE date(f.reminder_time) <= date('now') AND f.status = 'pending'
           ORDER BY f.reminder_time ASC"""
    ).fetchall()
    conn.close()
    return ApiResponse(data=[row_to_dict(r) for r in items]).model_dump()


@router.post("/{followup_id}/complete")
def complete_followup(followup_id: int):
    """Mark a follow-up as completed."""
    conn = get_db()
    conn.execute("UPDATE follow_ups SET status = 'completed' WHERE id = ?", [followup_id])
    conn.commit()
    item = conn.execute("SELECT * FROM follow_ups WHERE id = ?", [followup_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(item)).model_dump()


@router.post("/{followup_id}/snooze")
def snooze_followup(followup_id: int, body: SnoozeRequest = None):
    """Snooze a follow-up by specified minutes."""
    minutes = body.minutes if body else 30
    conn = get_db()
    conn.execute(
        "UPDATE follow_ups SET reminder_time = datetime(reminder_time, ?), status = 'pending' WHERE id = ?",
        [f'+{minutes} minutes', followup_id],
    )
    conn.commit()
    item = conn.execute("SELECT * FROM follow_ups WHERE id = ?", [followup_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(item)).model_dump()
