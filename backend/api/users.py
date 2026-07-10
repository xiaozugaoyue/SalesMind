"""用户管理 API — 登录 / 个人信息 / 团队"""

from fastapi import APIRouter, Request, HTTPException
from pydantic import BaseModel
from backend.database import get_db
from backend.schemas import ApiResponse, LoginRequest, UserUpdate
from backend.api.auth import (
    get_current_user, get_current_user_id, verify_token,
    hash_password, create_token, row_to_dict, ROLE_LEVEL,
)

router = APIRouter()


class PasswordUpdate(BaseModel):
    current_password: str
    new_password: str


class CreateUserBody(BaseModel):
    name: str
    email: str = ""
    password: str = ""
    role: str = "sales"
    team_id: int = 1


@router.post("/login")
def login(body: LoginRequest):
    """Login with email + password. Returns user info + auth token."""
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
def me_endpoint(request: Request):
    """Get current user from Authorization token."""
    uid = get_current_user_id(request)
    conn = get_db()
    user = conn.execute("SELECT * FROM users WHERE id = ?", [uid]).fetchone()
    conn.close()
    if not user:
        return {"code": 4004, "message": "User not found", "data": None}
    return ApiResponse(data=row_to_dict(user)).model_dump()


@router.get("/team")
def get_team():
    """Get team members."""
    conn = get_db()
    members = conn.execute("SELECT * FROM users ORDER BY name").fetchall()
    conn.close()
    return ApiResponse(data=[row_to_dict(m) for m in members]).model_dump()


@router.put("/{user_id}")
def update_user(user_id: int, body: UserUpdate):
    """Update user profile."""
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


@router.post("/create")
def create_user(body: CreateUserBody, request: Request = None):
    """Create a new user. Requires admin or leader role."""
    from backend.api.auth import get_current_user as gcu, ROLE_LEVEL as rl
    current = gcu(request) if request else None
    if not current or rl.get(current.get("role", ""), 0) < rl["leader"]:
        raise HTTPException(403, "权限不足")
    conn = get_db()
    existing = conn.execute("SELECT id FROM users WHERE email = ?", [body.email]).fetchone()
    if existing:
        conn.close()
        return {"code": 4001, "message": "邮箱已存在", "data": None}
    pw_hash = hash_password(body.password) if body.password else ""
    c = conn.execute(
        "INSERT INTO users (name, email, role, team_id, password_hash) VALUES (?,?,?,?,?)",
        [body.name, body.email, body.role, body.team_id, pw_hash]
    )
    conn.commit()
    user = conn.execute("SELECT * FROM users WHERE id = ?", [c.lastrowid]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(user), message="创建成功").model_dump()


@router.get("/list")
def list_users(request: Request):
    """List all users. Admin sees all, leader sees team, sales sees self."""
    user = get_current_user(request)
    if not user:
        raise HTTPException(403, "未登录")
    conn = get_db()
    role = user.get("role", "sales")
    if role == "admin":
        rows = conn.execute("SELECT id, name, email, role, team_id, avatar FROM users ORDER BY id").fetchall()
    elif role == "leader":
        rows = conn.execute(
            "SELECT id, name, email, role, team_id, avatar FROM users WHERE team_id = ? ORDER BY id",
            [user.get("team_id", 1)]
        ).fetchall()
    else:
        rows = [user]
    conn.close()
    import json as _json
    from fastapi.responses import Response
    items = [row_to_dict(r) for r in rows]
    return Response(content=_json.dumps({"code": 0, "message": "success", "data": items}, ensure_ascii=False), media_type="application/json")


@router.put("/{user_id}/password")
def change_password(user_id: int, body: PasswordUpdate):
    """Change user password (requires current password verification)."""
    conn = get_db()
    user = conn.execute("SELECT * FROM users WHERE id = ?", [user_id]).fetchone()
    if not user:
        conn.close()
        return {"code": 4004, "message": "User not found", "data": None}
    current_hash = hash_password(body.current_password)
    if user["password_hash"] and user["password_hash"] != current_hash:
        conn.close()
        return {"code": 4001, "message": "当前密码错误", "data": None}
    new_hash = hash_password(body.new_password)
    conn.execute("UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [new_hash, user_id])
    conn.commit()
    conn.close()
    return ApiResponse(message="密码修改成功").model_dump()
