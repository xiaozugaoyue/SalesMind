"""统一权限模块 — 所有 API 共用这一个文件，不再各自实现

Security:
- JWT_SECRET 优先从环境变量读取，未设置时自动生成随机值并警告
- Token 有效期 24 小时
- 鉴权走 Bearer Token，不再接受 user_id 查询参数作为身份来源
"""
import hashlib, hmac, time, base64, os, secrets, logging
from fastapi import Request, HTTPException
from backend.database import get_db

log = logging.getLogger(__name__)

# SECRET: env var → auto-generate
SECRET = os.environ.get("JWT_SECRET", "")
if not SECRET:
    SECRET = secrets.token_hex(32)
    log.warning(
        "JWT_SECRET 未设置，已自动生成临时密钥。"
        "请在生产环境设置环境变量 JWT_SECRET，否则服务重启后所有 Token 将失效。"
    )

TOKEN_TTL = 24 * 3600  # 24 小时

ROLE_LEVEL = {"admin": 3, "leader": 2, "sales": 1}


# ── Token ──

def create_token(user_id: int) -> str:
    ts = int(time.time())
    payload = f"{user_id}:{ts}"
    sig = hmac.new(SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()[:16]
    return base64.b64encode(f"{payload}:{sig}".encode()).decode()


def verify_token(token: str) -> int | None:
    try:
        decoded = base64.b64decode(token).decode()
        user_id_str, ts_str, sig = decoded.split(":")
        payload = f"{user_id_str}:{ts_str}"
        expected = hmac.new(SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()[:16]
        if sig != expected:
            return None
        if int(time.time()) - int(ts_str) > TOKEN_TTL:
            return None
        return int(user_id_str)
    except Exception:
        return None


# ── User extraction (Token only, no fallback) ──

def row_to_dict(row) -> dict:
    return dict(row) if row else {}


def get_current_user_id(request: Request) -> int:
    """从 Authorization Bearer Token 中提取 user_id。无效 Token 直接 401。"""
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(401, "未登录：缺少 Authorization Token")
    uid = verify_token(auth[7:])
    if uid is None:
        raise HTTPException(401, "Token 无效或已过期，请重新登录")
    return uid


def get_current_user(request: Request):
    """从 Token 获取当前用户完整记录。"""
    uid = get_current_user_id(request)
    conn = get_db()
    user = conn.execute("SELECT * FROM users WHERE id = ?", [uid]).fetchone()
    conn.close()
    if not user:
        raise HTTPException(401, "用户不存在")
    return row_to_dict(user)


# ── Role checks ──

def is_admin(request: Request) -> bool:
    user = get_current_user(request)
    return user.get("role", "") == "admin" if user else False


def require_admin(request: Request):
    """Raise 403 if user is not admin."""
    user = get_current_user(request)
    if ROLE_LEVEL.get(user.get("role", ""), 0) < ROLE_LEVEL["admin"]:
        raise HTTPException(403, "权限不足：仅管理员可操作")
    return user


# ── Data scope ──

def user_scope(request: Request, user_id_param: int = 0):
    """Return (effective_user_id, org_wide).
    Admin with user_id_param=0 → org-wide. Others → own data.
    user_id_param > 0 is only allowed for admin (view as other user).
    """
    user = get_current_user(request)
    role = user.get("role", "sales")
    uid = user.get("id")
    if role == "admin":
        if user_id_param == 0:
            return (0, True)
        # admin wants to view specific user → allow
        return (user_id_param, False)
    # non-admin: always own data, ignore user_id_param
    return (uid, False)


# ── Hash ──

def hash_password(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()
