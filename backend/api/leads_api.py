"""待清洗客户 API — leads CRUD + convert to customer"""
import json
from fastapi import APIRouter, Request, Query, HTTPException
from pydantic import BaseModel
from backend.database import get_db
from backend.schemas import ApiResponse, PaginatedData
from backend.api.auth import get_current_user

router = APIRouter()


class LeadCreate(BaseModel):
    company: str = ""
    phones: str = ""
    douyin_id: str = ""
    legal_rep: str = ""
    address: str = ""
    biz_judgment: str = ""
    source: str = "风鸟查询"
    extra_data: dict = {}


class LeadUpdate(BaseModel):
    company: str | None = None
    phones: str | None = None
    douyin_id: str | None = None
    legal_rep: str | None = None
    address: str | None = None
    biz_judgment: str | None = None


def _row(r):
    return dict(r) if r else {}


# ── Create ──

@router.post("/")
def create_lead(request: Request, body: LeadCreate):
    """Save search result to leads list."""
    user = get_current_user(request)
    uid = user.get("id", 1) if user else 1
    conn = get_db()
    c = conn.execute(
        """INSERT INTO leads (company, phones, douyin_id, legal_rep, address, biz_judgment, owner_id, source, extra_data)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        [body.company, body.phones, body.douyin_id, body.legal_rep, body.address,
         body.biz_judgment, uid, body.source, json.dumps(body.extra_data or {}, ensure_ascii=False)],
    )
    conn.commit()
    row = conn.execute("SELECT * FROM leads WHERE id=?", [c.lastrowid]).fetchone()
    conn.close()
    return ApiResponse(data=_row(row), message="已保存到待清洗列表").model_dump()


# ── List ──

@router.get("/")
def list_leads(
    request: Request,
    status: str = Query("pending"),
    search: str = Query(""),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
):
    """List leads. Non-admin sees only own leads."""
    user = get_current_user(request)
    is_admin = user.get("role", "") == "admin" if user else False
    uid = user.get("id", 1) if user else 1
    conn = get_db()
    where = ["1=1"]
    params = []
    if not is_admin:
        where.append("owner_id = ?")
        params.append(uid)
    if status:
        where.append("status = ?")
        params.append(status)
    if search:
        where.append("(company LIKE ? OR phones LIKE ?)")
        params.extend([f"%{search}%", f"%{search}%"])
    w = " AND ".join(where)
    total = conn.execute(f"SELECT COUNT(*) FROM leads WHERE {w}", params).fetchone()[0]
    rows = conn.execute(
        f"SELECT * FROM leads WHERE {w} ORDER BY created_at DESC LIMIT ? OFFSET ?",
        params + [page_size, (page - 1) * page_size],
    ).fetchall()
    conn.close()
    return ApiResponse(data=PaginatedData(items=[_row(r) for r in rows], total=total, page=page, page_size=page_size).model_dump()).model_dump()


# ── Update ──

@router.put("/{lead_id}")
def update_lead(request: Request, lead_id: int, body: LeadUpdate):
    """Update lead fields."""
    user = get_current_user(request)
    if not user:
        raise HTTPException(403, "未登录")
    conn = get_db()
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if not updates:
        conn.close()
        return {"code": 4000, "message": "No fields"}
    set_c = ", ".join(f"{k}=?" for k in updates)
    vals = list(updates.values()) + [lead_id]
    conn.execute(f"UPDATE leads SET {set_c} WHERE id=?", vals)
    conn.commit()
    row = conn.execute("SELECT * FROM leads WHERE id=?", [lead_id]).fetchone()
    conn.close()
    return ApiResponse(data=_row(row), message="已更新").model_dump()


# ── Delete ──

@router.delete("/{lead_id}")
def delete_lead(request: Request, lead_id: int):
    """Delete a lead."""
    user = get_current_user(request)
    if not user:
        raise HTTPException(403, "未登录")
    conn = get_db()
    conn.execute("DELETE FROM leads WHERE id=?", [lead_id])
    conn.commit()
    conn.close()
    return ApiResponse(message="已删除").model_dump()


# ── Convert to customer ──

@router.post("/{lead_id}/convert")
def convert_lead(request: Request, lead_id: int):
    """Convert lead to customer — creates customer, marks lead as converted."""
    user = get_current_user(request)
    uid = user.get("id", 1) if user else 1
    conn = get_db()
    lead = conn.execute("SELECT * FROM leads WHERE id=?", [lead_id]).fetchone()
    if not lead:
        conn.close()
        return {"code": 4004, "message": "Lead not found", "data": None}
    ld = _row(lead)
    # Parse extra_data from lead for CRM fields
    lead_extra = {}
    try:
        lead_extra = json.loads(ld.get("extra_data", "{}") or "{}")
    except:
        lead_extra = {}

    # Use first phone line as primary phone
    phones_text = ld.get("phones", "") or ""
    primary_phone = (phones_text.split("\n")[0] or "").strip() if phones_text else ""

    # Map CRM fields from lead.extra_data → customer columns
    customer_douyin_id = ld.get("douyin_id", "") or lead_extra.get("douyin_id", "")
    customer_ip_location = lead_extra.get("ip_location", "")
    customer_gender = lead_extra.get("gender", "")
    customer_is_decision_maker = lead_extra.get("is_decision_maker", "")
    customer_xiaohongshu_id = lead_extra.get("xiaohongshu_id", "")
    customer_wechat_id = lead_extra.get("wechat_id", "")
    customer_city = lead_extra.get("city", "")
    customer_company_size = lead_extra.get("company_size", "")
    customer_proficiency = lead_extra.get("proficiency", "")
    customer_comm_style = lead_extra.get("communication_style", "")
    customer_address = ld.get("address", "")

    # Build tags: include biz_judgment and ip_location
    tags_parts = ["企业查询"]
    if ld.get("biz_judgment"):
        tags_parts.append(ld["biz_judgment"])
    if customer_ip_location:
        tags_parts.append(customer_ip_location)

    # Keep remaining CRM data in customer's extra_data
    customer_extra = json.dumps({
        "legal_rep": ld.get("legal_rep", ""),
        "lead_phones": phones_text,
        "lead_id": lead_id,
        "lead_source": ld.get("source", "风鸟查询"),
        "proficiency": customer_proficiency,
        "communication_style": customer_comm_style,
    }, ensure_ascii=False)

    c = conn.execute(
        """INSERT INTO customers
           (name, phone, company, position, gender, is_decision_maker,
            source, douyin_id, xiaohongshu_id, wechat_id,
            city, company_size, tags, pool, owner_id, extra_data)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        [
            ld["company"],        # name
            primary_phone,        # phone
            ld["company"],        # company
            "",                   # position (keep empty for now)
            customer_gender,
            customer_is_decision_maker,
            "企业查询",           # source
            customer_douyin_id,
            customer_xiaohongshu_id,
            customer_wechat_id,
            customer_city,
            customer_company_size,
            " ".join(tags_parts), # tags
            "private",            # pool
            uid,
            customer_extra,
        ],
    )
    conn.execute("UPDATE leads SET status='converted', updated_at=CURRENT_TIMESTAMP WHERE id=?", [lead_id])
    conn.commit()
    customer = conn.execute("SELECT * FROM customers WHERE id=?", [c.lastrowid]).fetchone()
    conn.close()
    return ApiResponse(data=_row(customer), message="已录入客户管理").model_dump()
