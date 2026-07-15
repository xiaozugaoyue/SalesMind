"""简易权限中间件 — 检查用户角色"""

from fastapi import Request, HTTPException
from backend.database import get_db

def require_role(role: str):
    """检查当前用户是否具备指定角色权限"""
    async def checker(request: Request):
        user_id = int(request.query_params.get("user_id", 1))
        conn = get_db()
        user = conn.execute("SELECT role FROM users WHERE id=?", [user_id]).fetchone()
        conn.close()
        if not user: raise HTTPException(403, "User not found")
        roles = {"admin": 3, "manager": 2, "sales": 1}
        if roles.get(user["role"], 0) < roles.get(role, 0):
            raise HTTPException(403, f"需要{role}权限，当前角色: {user['role']}")
        return True
    return checker

def is_admin(user_id: int = 1) -> bool:
    conn = get_db()
    user = conn.execute("SELECT role FROM users WHERE id=?", [user_id]).fetchone()
    conn.close()
    return user and user["role"] == "admin"
