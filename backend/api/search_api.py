"""全局搜索 API"""

from fastapi import APIRouter, Query
from backend.database import get_db
from backend.schemas import ApiResponse

router = APIRouter()

@router.get("/")
def global_search(q: str = Query(""), user_id: int = 1, limit: int = 10):
    if not q.strip(): return ApiResponse(data=[]).model_dump()
    conn = get_db()
    results = []

    # Customers
    customers = conn.execute("""
        SELECT id, name, company, phone, 'customer' as type
        FROM customers WHERE owner_id=? AND (name LIKE ? OR company LIKE ? OR phone LIKE ?)
        LIMIT ?
    """, [user_id, f"%{q}%", f"%{q}%", f"%{q}%", limit]).fetchall()
    for r in customers:
        results.append({"id": r["id"], "title": r["name"], "subtitle": r["company"] or r["phone"] or "", "type": "customer", "url": "/customers"})

    # Conversations
    convs = conn.execute("""
        SELECT c.id, c.title, cust.name as cname, 'conversation' as type
        FROM conversations c JOIN customers cust ON c.customer_id=cust.id
        WHERE cust.owner_id=? AND c.title LIKE ?
        LIMIT ?
    """, [user_id, f"%{q}%", limit]).fetchall()
    for r in convs:
        results.append({"id": r["id"], "title": r["title"], "subtitle": r["cname"] or "", "type": "conversation", "url": "/chat"})

    # Knowledge
    kb = conn.execute("""
        SELECT id, title, category, 'knowledge' as type
        FROM knowledge WHERE title LIKE ? OR content LIKE ?
        LIMIT ?
    """, [f"%{q}%", f"%{q}%", limit]).fetchall()
    for r in kb:
        results.append({"id": r["id"], "title": r["title"], "subtitle": r["category"] or "", "type": "knowledge", "url": "/knowledge"})

    # Products
    prods = conn.execute("""
        SELECT id, name, category, 'product' as type
        FROM products WHERE name LIKE ? OR description LIKE ?
        LIMIT ?
    """, [f"%{q}%", f"%{q}%", limit]).fetchall()
    for r in prods:
        results.append({"id": r["id"], "title": r["name"], "subtitle": r["category"] or "", "type": "product", "url": "/products"})

    conn.close()
    results.sort(key=lambda x: len(x["title"]))
    return ApiResponse(data=results[:limit]).model_dump()
