"""待清洗客户 API — leads CRUD + convert to customer"""
import json
from fastapi import APIRouter, Request, Query, HTTPException
from pydantic import BaseModel
from backend.database import get_db, safe_commit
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
    source: str | None = None
    extra_data: dict | None = None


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
    safe_commit(conn)  # retry-safe commit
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
    try:
        raw = body.model_dump()
        # extra_data 是 dict，SQLite 需要字符串，序列化
        if isinstance(raw.get("extra_data"), dict):
            raw["extra_data"] = json.dumps(raw["extra_data"], ensure_ascii=False)
        updates = {k: v for k, v in raw.items() if v is not None}
        if not updates:
            conn.close()
            return {"code": 4000, "message": "No fields"}
        set_c = ", ".join(f"{k}=?" for k in updates)
        vals = list(updates.values()) + [lead_id]
        conn.execute(f"UPDATE leads SET {set_c} WHERE id=?", vals)
        safe_commit(conn)  # retry-safe commit
        row = conn.execute("SELECT * FROM leads WHERE id=?", [lead_id]).fetchone()
        conn.close()
        return ApiResponse(data=_row(row), message="已更新").model_dump()
    except Exception as e:
        conn.close()
        import traceback
        traceback.print_exc()
        raise HTTPException(500, f"更新失败: {str(e)}")


# ── Delete ──

@router.delete("/{lead_id}")
def delete_lead(request: Request, lead_id: int):
    """Delete a lead."""
    user = get_current_user(request)
    if not user:
        raise HTTPException(403, "未登录")
    conn = get_db()
    conn.execute("DELETE FROM leads WHERE id=?", [lead_id])
    safe_commit(conn)  # retry-safe commit
    conn.close()
    return ApiResponse(message="已删除").model_dump()


# ── Convert to customer ──

@router.post("/{lead_id}/convert")
def convert_lead(request: Request, lead_id: int):
    """Convert lead to customer — creates customer, marks lead as converted.
    企业关联信息（电话/法人/地址）不写入客户主字段，仅保留在 extra_data 供参考。"""
    user = get_current_user(request)
    uid = user.get("id", 1) if user else 1
    conn = get_db()
    lead = conn.execute("SELECT * FROM leads WHERE id=?", [lead_id]).fetchone()
    if not lead:
        conn.close()
        return {"code": 4004, "message": "Lead not found", "data": None}
    ld = _row(lead)
    # 企业关联信息只存 extra_data，不作为客户主字段
    phones_text = ld.get("phones", "") or ""
    # 抖音号来源兜底：主列 douyin_id 优先，为空时回退到 extra_data（兼容旧线索），
    # 否则图片 OCR 识别的抖音号会因主列为空而丢失
    _lead_extra = {}
    try:
        _lead_extra = json.loads(ld.get("extra_data") or "{}") if ld.get("extra_data") else {}
    except Exception:
        _lead_extra = {}
    _douyin = ld.get("douyin_id") or _lead_extra.get("douyin_id") or ""
    extra = json.dumps({
        "douyin_id": _douyin,
        "source": ld.get("source", "企业查询"),
        "biz_judgment": ld.get("biz_judgment", ""),
        # 企业关联数据（参考用，不在客户管理主界面显示）
        "legal_rep": ld.get("legal_rep", ""),
        "address": ld.get("address", ""),
        "enterprise_phones": phones_text,
        "lead_id": lead_id,
    }, ensure_ascii=False)
    # phone 取第一个有效号码，多个号码存在 extra_data
    _first_phone = phones_text.split("\n")[0].strip() if phones_text else ""
    c = conn.execute(
        """INSERT INTO customers (name, phone, company, tags, pool, owner_id, extra_data)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        [ld["company"], _first_phone, ld["company"],
         "企业查询", "private", uid, extra],
    )
    conn.execute("UPDATE leads SET status='converted', updated_at=CURRENT_TIMESTAMP WHERE id=?", [lead_id])
    safe_commit(conn)  # retry-safe commit
    customer = conn.execute("SELECT * FROM customers WHERE id=?", [c.lastrowid]).fetchone()
    conn.close()
    return ApiResponse(data=_row(customer), message="已录入客户管理").model_dump()
