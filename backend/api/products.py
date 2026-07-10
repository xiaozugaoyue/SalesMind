"""设备租赁 API — 设备管理 / 分类筛选 / 三级价格（原价/主管价/特惠价）"""

from fastapi import APIRouter, Query, Request, HTTPException
from backend.database import get_db
from backend.schemas import ApiResponse, PaginatedData, ProductCreate, ProductUpdate
from backend.api.auth import require_admin

router = APIRouter()


def row_to_dict(row) -> dict:
    return dict(row) if row else {}


@router.get("/")
def list_products(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: str = Query(""),
    category: str = Query(""),
):
    """List products with search and filters."""
    conn = get_db()
    where = ["1=1"]
    params = []

    if search:
        where.append("(name LIKE ? OR description LIKE ?)")
        params.extend([f"%{search}%", f"%{search}%"])
    if category:
        where.append("category = ?")
        params.append(category)

    where_sql = " AND ".join(where)
    total = conn.execute(
        f"SELECT COUNT(*) as total FROM products WHERE {where_sql}", params
    ).fetchone()["total"]

    items = conn.execute(
        f"SELECT * FROM products WHERE {where_sql} ORDER BY updated_at DESC LIMIT ? OFFSET ?",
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
def create_product(request: Request, body: ProductCreate):
    """Create a product. Admin only."""
    require_admin(request)
    conn = get_db()
    cursor = conn.execute(
        "INSERT INTO products (name, category, specs, price, description, monthly_rental_original, monthly_rental_manager, monthly_rental_promo, image_urls, detailed_specs, use_cases) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [body.name, body.category, body.specs, body.price, body.description, body.monthly_rental_original, body.monthly_rental_manager, body.monthly_rental_promo, body.image_urls, body.detailed_specs, body.use_cases],
    )
    conn.commit()
    item = conn.execute("SELECT * FROM products WHERE id = ?", [cursor.lastrowid]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(item)).model_dump()


@router.get("/stats/ranking")
def product_ranking(
    sort: str = Query("revenue"),
    limit: int = Query(20, ge=1, le=100),
):
    """All products ranked by sales performance (quotes + performance_records)."""
    conn = get_db()

    # Aggregate from both systems
    conn.execute("CREATE TEMP TABLE IF NOT EXISTS _psales AS "
                 "SELECT product_id, SUM(rev) as total_rev, SUM(cnt) as total_cnt, SUM(qty) as total_qty "
                 "FROM ("
                 "  SELECT qi.product_id, COALESCE(SUM(qi.subtotal), 0) as rev, COUNT(*) as cnt, COALESCE(SUM(qi.quantity), 0) as qty "
                 "  FROM quote_items qi GROUP BY qi.product_id "
                 "  UNION ALL "
                 "  SELECT pr.product_id, COALESCE(SUM(pr.amount), 0) as rev, COUNT(*) as cnt, COALESCE(SUM(pr.quantity), 0) as qty "
                 "  FROM performance_records pr WHERE pr.product_id IS NOT NULL GROUP BY pr.product_id"
                 ") GROUP BY product_id")

    order = "total_rev DESC" if sort in ("revenue",) else "total_cnt DESC" if sort in ("count", "deals") else "total_qty DESC"
    rows = conn.execute(f"""
        SELECT p.id, p.name, p.category,
               p.monthly_rental_original, p.monthly_rental_manager, p.monthly_rental_promo,
               COALESCE(ps.total_rev, 0) as total_revenue,
               COALESCE(ps.total_cnt, 0) as total_deals,
               COALESCE(ps.total_qty, 0) as total_quantity
        FROM products p
        LEFT JOIN _psales ps ON p.id = ps.product_id
        ORDER BY {order}
        LIMIT ?
    """, [limit]).fetchall()

    conn.execute("DROP TABLE IF EXISTS _psales")
    conn.close()
    return ApiResponse(data=[dict(r) for r in rows]).model_dump()


@router.get("/{product_id}")
def get_product(product_id: int):
    """Get a product."""
    conn = get_db()
    item = conn.execute("SELECT * FROM products WHERE id = ?", [product_id]).fetchone()
    conn.close()
    if not item:
        return {"code": 4004, "message": "Product not found", "data": None}
    return ApiResponse(data=row_to_dict(item)).model_dump()


@router.put("/{product_id}")
def update_product(request: Request, product_id: int, body: ProductUpdate):
    """Update a product. Admin only."""
    require_admin(request)
    conn = get_db()
    updates = {k: v for k, v in body.model_dump(exclude_none=True).items()}
    if not updates:
        conn.close()
        return {"code": 4000, "message": "No fields to update", "data": None}
    set_clause = ", ".join(f"{k} = ?" for k in updates)
    values = list(updates.values()) + [product_id]
    conn.execute(f"UPDATE products SET {set_clause}, updated_at = CURRENT_TIMESTAMP WHERE id = ?", values)
    conn.commit()
    item = conn.execute("SELECT * FROM products WHERE id = ?", [product_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(item)).model_dump()


@router.get("/{product_id}/sales")
def product_sales(product_id: int):
    """Sales statistics for a single product from both quotes and performance_records."""
    conn = get_db()
    # From quote_items
    qi_stats = conn.execute("""
        SELECT COUNT(*) as cnt, COALESCE(SUM(qi.subtotal), 0) as total_rev,
               COALESCE(SUM(qi.quantity), 0) as total_qty
        FROM quote_items qi
        JOIN quotes q ON qi.quote_id = q.id
        WHERE qi.product_id = ?
    """, [product_id]).fetchone()

    qi_tiers = conn.execute("""
        SELECT qi.price_tier, COUNT(*) as cnt, COALESCE(SUM(qi.subtotal), 0) as total_rev
        FROM quote_items qi
        JOIN quotes q ON qi.quote_id = q.id
        WHERE qi.product_id = ?
        GROUP BY qi.price_tier
    """, [product_id]).fetchall()

    qi_periods = conn.execute("""
        SELECT qi.rental_period, COUNT(*) as cnt, COALESCE(SUM(qi.subtotal), 0) as total_rev
        FROM quote_items qi
        JOIN quotes q ON qi.quote_id = q.id
        WHERE qi.product_id = ?
        GROUP BY qi.rental_period
    """, [product_id]).fetchall()

    # From performance_records
    pr_stats = conn.execute("""
        SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total_rev,
               COALESCE(SUM(quantity), 0) as total_qty
        FROM performance_records
        WHERE product_id = ?
    """, [product_id]).fetchone()

    pr_periods = conn.execute("""
        SELECT rental_period, COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total_rev
        FROM performance_records
        WHERE product_id = ?
        GROUP BY rental_period
    """, [product_id]).fetchall()

    conn.close()
    return ApiResponse(data={
        "product_id": product_id,
        "total_deals": (qi_stats["cnt"] or 0) + (pr_stats["cnt"] or 0),
        "total_revenue": round((qi_stats["total_rev"] or 0) + (pr_stats["total_rev"] or 0), 2),
        "total_quantity": (qi_stats["total_qty"] or 0) + (pr_stats["total_qty"] or 0),
        "quote_tiers": [dict(r) for r in qi_tiers],
        "quote_periods": [dict(r) for r in qi_periods],
        "performance_periods": [dict(r) for r in pr_periods],
    }).model_dump()


@router.delete("/{product_id}")
def delete_product(request: Request, product_id: int):
    """Delete a product. Admin only."""
    require_admin(request)
    conn = get_db()
    conn.execute("DELETE FROM products WHERE id = ?", [product_id])
    conn.commit()
    conn.close()
    return ApiResponse(message="Product deleted").model_dump()


@router.post("/batch-import")
def batch_import(request: Request, body: dict):
    """Batch import products from JSON array. Admin only."""
    require_admin(request)
    items = body.get("items", [])
    if not items:
        return {"code": 4000, "message": "No items provided", "data": None}
    conn = get_db()
    count = 0
    for item in items:
        conn.execute(
            "INSERT INTO products (name, category, specs, price, description, monthly_rental_original, monthly_rental_manager, monthly_rental_promo, image_urls, detailed_specs, use_cases) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                item.get("name", ""),
                item.get("category", ""),
                item.get("specs", "{}"),
                float(item.get("price", 0)),
                item.get("description", ""),
                float(item.get("monthly_rental_original", 0)),
                float(item.get("monthly_rental_manager", 0)),
                float(item.get("monthly_rental_promo", 0)),
                item.get("image_urls", "[]"),
                item.get("detailed_specs", "{}"),
                item.get("use_cases", "[]"),
            ],
        )
        count += 1
    conn.commit()
    conn.close()
    return ApiResponse(data={"imported": count}).model_dump()
