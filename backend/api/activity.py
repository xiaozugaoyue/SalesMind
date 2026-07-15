"""活动动态 API"""

from fastapi import APIRouter
from backend.database import get_db
from backend.schemas import ApiResponse

router = APIRouter()

@router.get("/feed")
def activity_feed(user_id: int = 1, limit: int = 10):
    conn = get_db()
    events = []

    # Recent customers
    customers = conn.execute("SELECT name, company, created_at FROM customers WHERE owner_id=? ORDER BY created_at DESC LIMIT ?", [user_id, limit]).fetchall()
    for r in customers:
        events.append({"type": "customer", "text": f"新增客户：{r['name']}{' (' + r['company'] + ')' if r['company'] else ''}", "time": r["created_at"]})

    # Recent quotes/deals
    uname = conn.execute("SELECT name FROM users WHERE id=?", [user_id]).fetchone()["name"]
    deals = conn.execute("SELECT title, total_amount, quote_date FROM quotes WHERE quoter_name=? ORDER BY created_at DESC LIMIT ?", [uname, limit]).fetchall()
    for r in deals:
        events.append({"type": "deal", "text": f"成交：{r['title']} ¥{r['total_amount']:,.0f}", "time": r["quote_date"]})

    # Recent conversations
    convs = conn.execute("""
        SELECT c.title, c.created_at, cust.name as cname FROM conversations c
        JOIN customers cust ON c.customer_id = cust.id WHERE cust.owner_id=?
        ORDER BY c.created_at DESC LIMIT ?
    """, [user_id, limit]).fetchall()
    for r in convs:
        events.append({"type": "chat", "text": f"对话：{r['cname']} - {r['title']}", "time": r["created_at"]})

    events.sort(key=lambda x: x["time"], reverse=True)
    conn.close()
    return ApiResponse(data=events[:limit]).model_dump()
