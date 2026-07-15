"""Quotation management and export API — monthly rental + tiered pricing."""

import json, io, os, html
from datetime import date
from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse
from backend.database import get_db
from backend.schemas import ApiResponse, PaginatedData, QuoteCreate, QuoteUpdate

router = APIRouter()

PRICE_TIERS = {"original": "原价", "manager": "主管价", "promo": "特惠价"}
RENTAL_PERIOD_OPTIONS = [3, 6, 12]  # months

def row_to_dict(row):
    return dict(row) if row else {}


@router.get("/")
def list_quotes(page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100)):
    conn = get_db()
    total = conn.execute("SELECT COUNT(*) as t FROM quotes").fetchone()["t"]
    items = conn.execute("SELECT * FROM quotes ORDER BY created_at DESC LIMIT ? OFFSET ?",
                         [page_size, (page - 1) * page_size]).fetchall()
    conn.close()
    return ApiResponse(data=PaginatedData(
        items=[row_to_dict(r) for r in items], total=total, page=page, page_size=page_size
    ).model_dump()).model_dump()


@router.post("/")
def create_quote(body: QuoteCreate):
    conn = get_db()
    total = sum(it.subtotal if it.subtotal is not None else it.monthly_rental_price * it.rental_period * it.quantity for it in body.items)
    qd = body.quote_date or date.today().isoformat()
    cur = conn.execute(
        "INSERT INTO quotes (title, customer_id, company_name, quoter_name, contact_info, quote_date, total_amount) VALUES (?,?,?,?,?,?,?)",
        [body.title or f"报价单 {qd}", body.customer_id, body.company_name, body.quoter_name, body.contact_info, qd, total],
    )
    qid = cur.lastrowid
    for it in body.items:
        sub = it.subtotal if it.subtotal is not None else it.monthly_rental_price * it.rental_period * it.quantity
        conn.execute(
            "INSERT INTO quote_items (quote_id, product_id, product_name, specs, monthly_rental_price, price_tier, rental_period, quantity, subtotal) VALUES (?,?,?,?,?,?,?,?,?)",
            [qid, it.product_id, it.product_name, it.specs, it.monthly_rental_price, it.price_tier, it.rental_period, it.quantity, sub],
        )
    conn.commit()
    q = conn.execute("SELECT * FROM quotes WHERE id=?", [qid]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(q)).model_dump()


@router.get("/{quote_id}")
def get_quote(quote_id: int):
    conn = get_db()
    q = conn.execute("SELECT * FROM quotes WHERE id=?", [quote_id]).fetchone()
    if not q: conn.close(); return {"code": 4004, "message": "Quote not found", "data": None}
    items = conn.execute("SELECT * FROM quote_items WHERE quote_id=?", [quote_id]).fetchall()
    result = row_to_dict(q); result["items"] = [row_to_dict(i) for i in items]
    conn.close()
    return ApiResponse(data=result).model_dump()


@router.put("/{quote_id}")
def update_quote(quote_id: int, body: QuoteUpdate):
    conn = get_db()
    upd = {k: v for k, v in body.model_dump(exclude_none=True, exclude={"items"}).items()}
    if upd:
        sets = ", ".join(f"{k}=?" for k in upd)
        conn.execute(f"UPDATE quotes SET {sets} WHERE id=?", list(upd.values()) + [quote_id])
    if body.items is not None:
        total = 0
        conn.execute("DELETE FROM quote_items WHERE quote_id=?", [quote_id])
        for it in body.items:
            sub = it.subtotal if it.subtotal is not None else it.monthly_rental_price * it.rental_period * it.quantity
            total += sub
            conn.execute(
                "INSERT INTO quote_items (quote_id,product_id,product_name,specs,monthly_rental_price,price_tier,rental_period,quantity,subtotal) VALUES (?,?,?,?,?,?,?,?,?)",
                [quote_id, it.product_id, it.product_name, it.specs, it.monthly_rental_price, it.price_tier, it.rental_period, it.quantity, sub],
            )
        conn.execute("UPDATE quotes SET total_amount=? WHERE id=?", [total, quote_id])
    conn.commit()
    q = conn.execute("SELECT * FROM quotes WHERE id=?", [quote_id]).fetchone()
    items = conn.execute("SELECT * FROM quote_items WHERE quote_id=?", [quote_id]).fetchall()
    result = row_to_dict(q); result["items"] = [row_to_dict(i) for i in items]
    conn.close()
    return ApiResponse(data=result).model_dump()


@router.delete("/{quote_id}")
def delete_quote(quote_id: int):
    conn = get_db()
    conn.execute("DELETE FROM quote_items WHERE quote_id=?", [quote_id])
    conn.execute("DELETE FROM quotes WHERE id=?", [quote_id])
    conn.commit(); conn.close()
    return ApiResponse(message="Quote deleted").model_dump()


@router.put("/{quote_id}/status")
def update_quote_status(quote_id: int, status: str = "draft"):
    """Update quote status: draft → sent → accepted / rejected"""
    if status not in ("draft", "sent", "accepted", "rejected"):
        return ApiResponse(code=4000, message="Invalid status").model_dump()
    conn = get_db()
    conn.execute("UPDATE quotes SET status=? WHERE id=?", [status, quote_id])
    conn.commit()
    q = conn.execute("SELECT * FROM quotes WHERE id=?", [quote_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(q)).model_dump()


# ═══ EXPORT ═══

def _get_quote_data(quote_id: int):
    conn = get_db()
    q = conn.execute("SELECT * FROM quotes WHERE id=?", [quote_id]).fetchone()
    if not q: conn.close(); return None, None
    items = conn.execute("SELECT * FROM quote_items WHERE quote_id=?", [quote_id]).fetchall()
    conn.close()
    return row_to_dict(q), [row_to_dict(i) for i in items]


@router.get("/{quote_id}/export/html")
def export_html(quote_id: int):
    q, items = _get_quote_data(quote_id)
    if not q: return {"code": 4004, "message": "Quote not found", "data": None}
    esc = html.escape
    rows = "\n".join(
        f"<tr><td>{esc(str(i['product_name']))}</td><td>{esc(str(i.get('specs',''))[:60])}</td><td>¥{i['monthly_rental_price']:.0f}/月</td><td>{PRICE_TIERS.get(i.get('price_tier',''),'')}</td><td>{i['rental_period']}个月</td><td>{i['quantity']}</td><td style=\"text-align:right\">¥{i['subtotal']:,.0f}</td></tr>"
        for i in items
    )
    html  = f"""<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>报价单</title>
<style>body{{font-family:system-ui,sans-serif;padding:40px;color:#1a1d27}}h1{{color:#4F6EF7}}
table{{width:100%;border-collapse:collapse;margin-top:16px}}th,td{{border:1px solid #e5e7eb;padding:10px 12px;font-size:14px}}
th{{background:#f5f6fa}}.total{{font-size:18px;font-weight:bold;text-align:right;margin-top:16px}}
.header{{display:flex;justify-content:space-between;margin-bottom:24px;font-size:14px;color:#6b7280}}</style></head><body>
<h1>租赁报价单</h1><div class="header"><div><strong>{esc(str(q.get('company_name','')))}</strong><br>报价人：{esc(str(q.get('quoter_name','')))}<br>联系方式：{esc(str(q.get('contact_info','')))}</div>
<div>报价日期：{esc(str(q.get('quote_date','')))}<br>编号：QT-{quote_id:04d}</div></div>
<table><thead><tr><th>设备名称</th><th>配置</th><th>月租金</th><th>价格类型</th><th>租期</th><th>数量</th><th>小计</th></tr></thead><tbody>{rows}</tbody></table>
<p class="total">合计金额：¥{q['total_amount']:,.0f}</p></body></html>"""
    return StreamingResponse(io.BytesIO(html.encode("utf-8")), media_type="text/html",
                             headers={"Content-Disposition": f"attachment; filename=quote_{quote_id}.html"})


@router.get("/{quote_id}/export/pdf")
def export_pdf(quote_id: int):
    q, items = _get_quote_data(quote_id)
    if not q: return {"code": 4004, "message": "Quote not found", "data": None}
    try:
        from reportlab.lib.pagesizes import A4
        from reportlab.lib import colors
        from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
        from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
        from reportlab.pdfbase import pdfmetrics
        from reportlab.pdfbase.ttfonts import TTFont
    except ImportError:
        return {"code": 5000, "message": "reportlab not installed", "data": None}

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, topMargin=40, bottomMargin=40)
    styles = getSampleStyleSheet()
    elements = []

    font_name = "Helvetica"
    for fp in ["C:/Windows/Fonts/msyh.ttc", "C:/Windows/Fonts/simsun.ttc", "C:/Windows/Fonts/simhei.ttf"]:
        if os.path.exists(fp):
            try: pdfmetrics.registerFont(TTFont("CJK", fp)); font_name = "CJK"; break
            except: pass

    title_style = ParagraphStyle("T2", parent=styles["Title"], fontName=font_name, fontSize=20, textColor=colors.HexColor("#4F6EF7"))
    elements.append(Paragraph("租赁报价单", title_style)); elements.append(Spacer(1, 12))
    info = ParagraphStyle("Info", fontName=font_name, fontSize=10, textColor=colors.HexColor("#6b7280"))
    elements.append(Paragraph(f"<b>{q['company_name']}</b> &nbsp; 报价人：{q['quoter_name']} &nbsp; 联系方式：{q['contact_info']}", info))
    elements.append(Paragraph(f"报价日期：{q['quote_date']} &nbsp; 编号：QT-{quote_id:04d}", info)); elements.append(Spacer(1, 16))

    header = ["设备名称", "配置", "月租金", "价格类型", "租期", "数量", "小计"]
    data = [header]
    for i in items:
        data.append([
            str(i["product_name"]), str(i["specs"])[:50],
            f"¥{i['monthly_rental_price']:.0f}/月",
            PRICE_TIERS.get(i.get("price_tier", ""), ""),
            f"{i['rental_period']}个月", str(i["quantity"]),
            f"¥{i['subtotal']:,.0f}",
        ])
    data.append(["", "", "", "", "", "合计", f"¥{q['total_amount']:,.0f}"])

    table = Table(data, colWidths=[90, 100, 70, 55, 50, 40, 70])
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#F5F6FA")),
        ("TEXTSIZE", (0, 0), (-1, -1), 9),
        ("FONTNAME", (0, 0), (-1, -1), font_name),
        ("ALIGN", (2, 0), (-1, -1), "RIGHT"),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#E5E7EB")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -2), [colors.white, colors.HexColor("#FAFAFB")]),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("FONTNAME", (0, -1), (-1, -1), font_name),
        ("FONTSIZE", (0, -1), (-1, -1), 12),
    ]))
    elements.append(table); elements.append(Spacer(1, 12))
    elements.append(Paragraph(f"合计金额：¥{q['total_amount']:,.0f}", ParagraphStyle("Total", fontName=font_name, fontSize=14, alignment=2)))
    doc.build(elements); buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f"attachment; filename=quote_{quote_id}.pdf"})


@router.get("/{quote_id}/export/image")
def export_image(quote_id: int):
    q, items = _get_quote_data(quote_id)
    if not q: return {"code": 4004, "message": "Quote not found", "data": None}
    esc = html.escape
    rows = "\n".join(
        f"<tr><td>{esc(str(i['product_name']))}</td><td>{esc(str(i.get('specs',''))[:40])}</td><td>¥{i['monthly_rental_price']:.0f}/月</td><td>{PRICE_TIERS.get(i.get('price_tier',''),'')}</td><td>{i['rental_period']}个月</td><td>{i['quantity']}</td><td style=\"text-align:right\">¥{i['subtotal']:,.0f}</td></tr>"
        for i in items
    )
    html = f"""<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>报价单</title>
<style>body{{font-family:system-ui,sans-serif;padding:20px;color:#1a1d27;width:800px;margin:0 auto}}
h1{{color:#4F6EF7;font-size:22px;margin-bottom:4px}}
.header{{display:flex;justify-content:space-between;margin-bottom:16px;font-size:13px;color:#6b7280}}
table{{width:100%;border-collapse:collapse}}th,td{{border:1px solid #e5e7eb;padding:8px 10px;font-size:13px}}
th{{background:#f5f6fa}}.total{{font-size:18px;font-weight:bold;text-align:right;margin-top:12px}}</style></head><body>
<h1>租赁报价单</h1><div class="header"><div><strong>{esc(str(q.get('company_name','')))}</strong><br>报价人：{esc(str(q.get('quoter_name','')))}<br>{esc(str(q.get('contact_info','')))}</div><div>{esc(str(q.get('quote_date','')))}<br>QT-{quote_id:04d}</div></div>
<table><thead><tr><th>设备</th><th>配置</th><th>月租金</th><th>价格</th><th>租期</th><th>数量</th><th>小计</th></tr></thead><tbody>{rows}</tbody></table>
<p class="total">合计：¥{q['total_amount']:,.0f}</p></body></html>"""
    return StreamingResponse(io.BytesIO(html.encode("utf-8")), media_type="text/html",
                             headers={"Content-Disposition": f"inline; filename=quote_{quote_id}_card.html"})
