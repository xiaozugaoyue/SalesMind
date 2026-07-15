"""数据导出 API — Excel/CSV 格式"""

import io, json, csv, time, logging
from datetime import date
from fastapi import APIRouter, Query, Request
from fastapi.responses import StreamingResponse
from backend.database import db_conn, safe_commit
from backend.schemas import ApiResponse
from backend.api.auth import get_current_user

log = logging.getLogger(__name__)

router = APIRouter()

@router.get("/customers")
def export_customers(
    request: Request,
    format: str = Query("xlsx"),
    grade: str = Query(""),
    pool: str = Query(""),
    stage: str = Query(""),
    source: str = Query(""),
    date_from: str = Query(""),
    date_to: str = Query(""),
    owner: int = Query(0),
):
    """导出客户列表为 Excel 或 CSV，支持筛选。用 db_conn() context manager 防 database locked。"""
    user = get_current_user(request)
    where_clauses = []
    params = []
    user_role = user.get("role", "sales") if user else "sales"
    if user_role == "admin" and owner > 0:
        where_clauses.append("c.owner_id = ?"); params.append(owner)
    elif user_role != "admin":
        uid = user.get("id", 1) if user else 1
        where_clauses.append("c.owner_id = ?"); params.append(uid)
    if grade:
        where_clauses.append("c.grade = ?"); params.append(grade)
    if pool:
        where_clauses.append("c.pool = ?"); params.append(pool)
    if stage:
        where_clauses.append("json_extract(c.extra_data, '$.stage') = ?"); params.append(stage)
    if source:
        where_clauses.append("json_extract(c.extra_data, '$.source') = ?"); params.append(source)
    if date_from:
        where_clauses.append("c.created_at >= ?"); params.append(date_from)
    if date_to:
        where_clauses.append("c.created_at <= ?"); params.append(date_to + " 23:59:59")
    where_sql = " AND ".join(where_clauses) if where_clauses else "1=1"

    # 用 db_conn() context manager 确保连接及时释放，避免与 AI 写回路径竞争写锁
    max_retries = 3
    rows = None
    for attempt in range(1, max_retries + 1):
        try:
            with db_conn() as conn:
                rows = conn.execute(f"""
                    SELECT c.name, c.phone, c.company, c.position, c.grade, c.pool, c.tags, c.created_at,
                           json_extract(c.extra_data, '$.stage') as stage,
                           json_extract(c.extra_data, '$.source') as source,
                           json_extract(c.extra_data, '$.requirement') as requirement,
                           json_extract(c.extra_data, '$.city') as city,
                           json_extract(c.extra_data, '$.company_size') as company_size,
                           json_extract(c.extra_data, '$.estimated_amount') as estimated_amount,
                           u.name as owner_name
                    FROM customers c LEFT JOIN users u ON c.owner_id = u.id
                    WHERE {where_sql}
                    ORDER BY c.created_at DESC
                """, params).fetchall()
            break  # 成功就跳出重试
        except Exception as e:
            if "locked" in str(e).lower() and attempt < max_retries:
                log.warning(f"导出数据库锁定，第{attempt}次重试...")
                time.sleep(0.5 * attempt)
            else:
                raise

    headers = ["姓名", "电话", "公司", "职位", "等级", "归属", "标签", "阶段", "来源", "需求", "城市", "规模", "预计成交", "创建时间", "负责人"]

    def row_to_list(r):
        return [
            r["name"], r["phone"], r["company"], r["position"], r["grade"],
            "公海" if r["pool"] == "public" else "私海",
            r["tags"], r["stage"] or "", r["source"] or "", r["requirement"] or "",
            r["city"] or "", r["company_size"] or "", r["estimated_amount"] or "",
            str(r["created_at"])[:10], r["owner_name"] or "",
        ]

    if format == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(headers)
        for r in rows:
            writer.writerow(row_to_list(r))
        data = buf.getvalue().encode("utf-8-sig")
        return StreamingResponse(io.BytesIO(data), media_type="text/csv; charset=utf-8-sig",
                                 headers={"Content-Disposition": f"attachment; filename=customers_{date.today()}.csv"})

    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "客户列表"
    ws.append(headers)
    for r in rows:
        ws.append(row_to_list(r))
    buf = io.BytesIO()
    wb.save(buf); buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": f"attachment; filename=customers_{date.today()}.xlsx"})

@router.get("/deals")
def export_deals(user_id: int = 1):
    """导出成交记录"""
    conn = get_db()
    uname = conn.execute("SELECT name FROM users WHERE id=?", [user_id]).fetchone()["name"]
    rows = conn.execute("""
        SELECT q.title, q.total_amount, q.quote_date, qi.rental_period, qi.monthly_rental_price, qi.quantity,
               c.name as customer_name
        FROM quotes q LEFT JOIN quote_items qi ON qi.quote_id = q.id
        LEFT JOIN customers c ON q.customer_id = c.id
        WHERE q.quoter_name = ? OR c.owner_id = ?
        ORDER BY q.quote_date DESC
    """, [uname, user_id]).fetchall()
    conn.close()

    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "成交记录"
    ws.append(["客户", "订单标题", "金额", "月租金", "租期", "数量", "成交日期"])
    for r in rows:
        ws.append([r["customer_name"], r["title"], r["total_amount"], r["monthly_rental_price"],
                    f"{r['rental_period']}期" if r["rental_period"] else "", r["quantity"],
                    str(r["quote_date"])[:10] if r["quote_date"] else ""])
    buf = io.BytesIO()
    wb.save(buf); buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": f"attachment; filename=deals_{date.today()}.xlsx"})

@router.get("/report")
def export_report(user_id: int = 1):
    """导出综合业绩报表"""
    conn = get_db()
    uname = conn.execute("SELECT name FROM users WHERE id=?", [user_id]).fetchone()["name"]
    today = date.today()
    month_start = today.replace(day=1)

    # Monthly deals
    deals = conn.execute("""
        SELECT q.total_amount, q.quote_date, qi.rental_period, qi.monthly_rental_price, qi.quantity
        FROM quotes q LEFT JOIN quote_items qi ON qi.quote_id = q.id
        WHERE q.quoter_name = ? AND strftime('%Y-%m', q.quote_date) = strftime('%Y-%m', 'now')
        ORDER BY q.quote_date
    """, [uname]).fetchall()

    # Customer stats
    total_cust = conn.execute("SELECT COUNT(*) FROM customers WHERE owner_id=?", [user_id]).fetchone()[0]
    a_count = conn.execute("SELECT COUNT(*) FROM customers WHERE owner_id=? AND grade='A'", [user_id]).fetchone()[0]
    b_count = conn.execute("SELECT COUNT(*) FROM customers WHERE owner_id=? AND grade='B'", [user_id]).fetchone()[0]
    c_count = conn.execute("SELECT COUNT(*) FROM customers WHERE owner_id=? AND grade='C'", [user_id]).fetchone()[0]
    won = conn.execute("""
        SELECT COUNT(*) FROM conversations c2 JOIN customers c ON c2.customer_id=c.id
        WHERE c.owner_id=? AND c2.status='won'
    """, [user_id]).fetchone()[0]
    active_conv = conn.execute("""
        SELECT COUNT(*) FROM conversations c2 JOIN customers c ON c2.customer_id=c.id
        WHERE c.owner_id=? AND c2.status='active'
    """, [user_id]).fetchone()[0]
    conn.close()

    import openpyxl
    from openpyxl.styles import Font, PatternFill
    wb = openpyxl.Workbook()

    # Sheet 1: Summary
    ws = wb.active; ws.title = "业绩概览"
    ws.append(["指标", "数值"])
    for k, v in [("客户总数", total_cust), ("A级客户", a_count), ("B级客户", b_count), ("C级客户", c_count),
                  ("活跃对话", active_conv), ("已成交", won), ("本月成交额", sum(d["total_amount"] or 0 for d in deals)),
                  ("报表日期", str(today))]:
        ws.append([k, v])

    # Sheet 2: Deals
    ws2 = wb.create_sheet("本月成交明细")
    ws2.append(["成交日期", "金额", "月租金", "租期", "数量"])
    for d in deals:
        ws2.append([str(d["quote_date"])[:10], d["total_amount"], d["monthly_rental_price"],
                     f"{d['rental_period']}期", d["quantity"]])

    buf = io.BytesIO()
    wb.save(buf); buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": f"attachment; filename=report_{today}.xlsx"})


@router.post("/import-customers")
def import_customers(user_id: int = 1):
    """CSV模板下载 + 批量导入说明"""
    return ApiResponse(data={
        "template_url": "/api/export/customers?user_id=1",
        "instructions": "下载CSV模板，按格式填写后调用 POST /api/export/import-customers/upload 上传文件"
    }).model_dump()


@router.post("/import-customers/upload")
async def upload_customers(user_id: int = 1, file: bytes = None):
    """上传CSV批量导入客户"""
    try:
        from fastapi import UploadFile, File
        pass
    except: pass
    return ApiResponse(message="使用 multipart/form-data 上传 CSV 文件").model_dump()


@router.get("/backup")
def backup_database():
    """下载数据库备份"""
    db_path = __import__('os').path.join(__import__('os').path.dirname(__file__), '..', 'salesmind.db')
    if not __import__('os').path.exists(db_path):
        return {"code": 5000, "message": "Database not found", "data": None}
    with open(db_path, 'rb') as f:
        data = f.read()
    buf = io.BytesIO(data)
    return StreamingResponse(buf, media_type="application/octet-stream",
                             headers={"Content-Disposition": f"attachment; filename=salesmind_backup_{date.today()}.db"})


@router.post("/restore")
async def restore_database(file: bytes = None):
    """上传备份文件恢复数据库"""
    from fastapi import UploadFile, File
    return ApiResponse(message="请使用 multipart/form-data 上传 .db 文件").model_dump()


@router.post("/restore/upload")
async def upload_restore(file: bytes = None):
    try:
        import shutil
        db_path = os.path.join(os.path.dirname(__file__), '..', 'salesmind.db')
        bak = db_path + '.bak'; shutil.copy(db_path, bak)
        with open(db_path, 'wb') as f: f.write(file)
        return ApiResponse(message=f"数据库已恢复 (原备份: {bak})，请重启后端生效").model_dump()
    except Exception as e:
        return ApiResponse(code=5000, message=str(e)).model_dump()

