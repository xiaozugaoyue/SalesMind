#!/bin/bash
# Run on Alibaba Cloud server to update backend files
# Copy each section and paste into the web terminal

echo "=== Updating SalesMind backend ==="

# 1. Update users.py (login + token system)
sudo tee /opt/salesmind/backend/api/users.py << 'PYEOF'
"""用户管理 API — 登录 / 个人信息 / 团队"""

import hashlib
import hmac
import time
import base64
from fastapi import APIRouter, Request, HTTPException
from backend.database import get_db
from backend.schemas import ApiResponse, LoginRequest, UserUpdate

router = APIRouter()

SECRET = "salesmind-secret-2026"


def row_to_dict(row) -> dict:
    return dict(row) if row else {}


def hash_password(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()


def create_token(user_id: int) -> str:
    ts = int(time.time())
    payload = f"{user_id}:{ts}"
    sig = hmac.new(SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()[:16]
    return base64.b64encode(f"{payload}:{sig}".encode()).decode()


def verify_token(token: str) -> int | None:
    try:
        decoded = base64.b64decode(token).decode()
        parts = decoded.split(":")
        if len(parts) != 3:
            return None
        user_id_str, ts_str, sig = parts
        payload = f"{user_id_str}:{ts_str}"
        expected_sig = hmac.new(SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()[:16]
        if sig != expected_sig:
            return None
        if int(time.time()) - int(ts_str) > 30 * 86400:
            return None
        return int(user_id_str)
    except Exception:
        return None


def get_current_user_id(request: Request) -> int:
    auth = request.headers.get("Authorization", "")
    if auth.startswith("Bearer "):
        uid = verify_token(auth[7:])
        if uid is not None:
            return uid
    qp = request.query_params.get("user_id")
    if qp:
        return int(qp)
    return 1


@router.post("/login")
def login(body: LoginRequest):
    conn = get_db()
    user = conn.execute("SELECT * FROM users WHERE email = ?", [body.email]).fetchone()
    conn.close()
    if not user:
        return {"code": 4001, "message": "账号不存在", "data": None}
    pw_hash = hash_password(body.password)
    if user["password_hash"]:
        if user["password_hash"] != pw_hash:
            return {"code": 4001, "message": "密码错误", "data": None}
    else:
        conn = get_db()
        conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", [pw_hash, user["id"]])
        conn.commit()
        conn.close()
    token = create_token(user["id"])
    return ApiResponse(
        data={"user": row_to_dict(user), "token": token},
        message="Login successful"
    ).model_dump()


@router.get("/me")
def get_current_user(request: Request):
    uid = get_current_user_id(request)
    conn = get_db()
    user = conn.execute("SELECT * FROM users WHERE id = ?", [uid]).fetchone()
    conn.close()
    if not user:
        return {"code": 4004, "message": "User not found", "data": None}
    return ApiResponse(data=row_to_dict(user)).model_dump()


@router.get("/team")
def get_team():
    conn = get_db()
    members = conn.execute("SELECT * FROM users ORDER BY name").fetchall()
    conn.close()
    return ApiResponse(data=[row_to_dict(m) for m in members]).model_dump()


@router.put("/{user_id}")
def update_user(user_id: int, body: UserUpdate):
    conn = get_db()
    updates = {k: v for k, v in body.model_dump(exclude_none=True).items()}
    if not updates:
        conn.close()
        return {"code": 4000, "message": "No fields to update", "data": None}
    set_clause = ", ".join(f"{k} = ?" for k in updates)
    values = list(updates.values()) + [user_id]
    conn.execute(f"UPDATE users SET {set_clause}, updated_at = CURRENT_TIMESTAMP WHERE id = ?", values)
    conn.commit()
    user = conn.execute("SELECT * FROM users WHERE id = ?", [user_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(user)).model_dump()
PYEOF
echo "[OK] users.py updated"

# 2. Update enterprise.py (better error handling)
sudo tee /opt/salesmind/backend/api/enterprise.py << 'PYEOF'
"""企业查询主逻辑 — Playwright 风鸟搜索 + 查重 + 手动导入"""

import json
from fastapi import APIRouter
from backend.database import get_db
from backend.schemas import ApiResponse, EnterpriseImport

router = APIRouter()


def row_to_dict(row):
    return dict(row) if row else {}


def _check_dedup(company_name: str, owner: str = ""):
    """Check dedup status for a company name.
    Returns: {blocked: bool, status: str, reason: str, history: [...]}
    """
    conn = get_db()
    existing = conn.execute(
        "SELECT * FROM enterprise_dedup WHERE company = ?", [company_name]
    ).fetchone()
    if existing:
        from datetime import datetime, timedelta
        status = existing["status"]
        if status in ("已成交", "意向成交", "成交中"):
            return {
                "blocked": True,
                "status": status,
                "reason": f"该企业已被 {existing['owner']} 标记为「{status}」，永久保护",
                "existing": row_to_dict(existing),
            }
        protect_until = existing["protect_until"]
        if protect_until and protect_until > datetime.now().isoformat():
            if owner and owner == existing["owner"]:
                return {"blocked": False, "status": "own", "reason": "你之前查询过该企业，可直接导入", "existing": row_to_dict(existing)}
            return {
                "blocked": True,
                "status": status or "protected",
                "reason": f"该企业在 {protect_until} 前由 {existing['owner']} 保护",
                "existing": row_to_dict(existing),
            }
        if status == "已删除":
            return {"blocked": False, "status": "已删除", "reason": "该企业曾被删除，可重新查询导入", "existing": row_to_dict(existing)}
    return {"blocked": False, "status": None, "reason": "该企业未被收录，可以跟进"}


@router.post("/search")
def search_enterprise(body: dict):
    """搜索企业信息（风鸟 + 查重）"""
    company_name = body.get("company_name", "").strip()
    if not company_name:
        return {"code": 4000, "message": "请输入企业名称", "data": None}

    owner = body.get("owner_name", "")
    dedup_result = _check_dedup(company_name, owner)
    conn = get_db()
    existing_records = conn.execute(
        "SELECT * FROM enterprise_records WHERE company LIKE ? ORDER BY created_at DESC LIMIT 5",
        [company_name],
    ).fetchall()
    history = [row_to_dict(r) for r in existing_records]
    conn.close()

    phone = None
    address = None
    status = None
    search_error = None
    try:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page()
            page.goto(f"https://www.riskbird.com/search?q={company_name}", wait_until="domcontentloaded")
            page.wait_for_timeout(1500)
            try:
                result_element = page.query_selector(".search-result, .company-card, .result-item")
                if result_element:
                    result_text = result_element.inner_text()
                    lines = result_text.split("\n")
                    for line in lines:
                        if "电话" in line or "tel" in line.lower():
                            phone = line.split("：")[-1].split(":")[-1].strip()
                        if "地址" in line or "address" in line.lower():
                            address = line.split("：")[-1].split(":")[-1].strip()
                else:
                    search_error = "风鸟未收录该企业信息，请手动填写电话和地址"
            except Exception:
                search_error = "风鸟页面解析失败，请手动填写"
            finally:
                browser.close()
            status = "success" if not search_error else "partial"
    except Exception:
        search_error = "企业查询服务暂不可用，请手动填写信息"

    if search_error:
        status = status or "error"

    return ApiResponse(data={
        "name": company_name,
        "phone": phone or '',
        "address": address or '',
        "status": status or '',
        "error": search_error or '',
        "dedup": dedup_result,
        "history": history,
    }).model_dump()


@router.post("/import")
def import_enterprise(body: EnterpriseImport):
    conn = get_db()
    from datetime import datetime, timedelta
    now = datetime.now().isoformat()

    # Insert into customers
    extra = {
        "douyin_id": body.douyin_id,
        "source": "企业查询",
    }
    cursor = conn.execute(
        """INSERT INTO customers (name, phone, company, tags, pool, owner_id, extra_data)
           VALUES (?, ?, ?, ?, 'private', ?, ?)""",
        [body.name, body.phone, body.name, "企业查询", 1, json.dumps(extra, ensure_ascii=False)],
    )
    customer_id = cursor.lastrowid

    # Insert into enterprise_records
    conn.execute(
        """INSERT INTO enterprise_records (company, phone, address, owner, owner_name, douyin_id, biz_judgment, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        [body.name, body.phone, body.address, "current_user", body.owner_name, body.douyin_id, body.biz_judgment, now],
    )

    # Upsert dedup table
    existing = conn.execute("SELECT * FROM enterprise_dedup WHERE company = ?", [body.name]).fetchone()
    protect_until = (datetime.now() + timedelta(days=15)).isoformat()
    if existing:
        conn.execute(
            "UPDATE enterprise_dedup SET phone=?, status=?, owner=?, updated_at=? WHERE company=?",
            [body.phone, "跟进中", body.owner_name or "current_user", now, body.name],
        )
    else:
        conn.execute(
            """INSERT INTO enterprise_dedup (company, phone, status, owner, created_at, protect_until)
               VALUES (?, ?, ?, ?, ?, ?)""",
            [body.name, body.phone, "跟进中", body.owner_name or "current_user", now, protect_until],
        )

    conn.commit()
    conn.close()
    return ApiResponse(message="已成功导入到客户系统", data={"customer_id": customer_id}).model_dump()
PYEOF
echo "[OK] enterprise.py updated"

# 3. Restart
sudo systemctl restart salesmind && sleep 3 && echo "[OK] Backend restarted" && curl -s http://localhost:8000/api/users/login -X POST -H 'Content-Type: application/json' -d '{"email":"admin@salesmind.local","password":"admin123"}' && echo ""
