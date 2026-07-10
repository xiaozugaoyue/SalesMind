"""风鸟(riskbird.com)登录态管理

Security:
- Cookie 使用 AES-256-GCM 加密存储
- 使用 persistent browser context（每用户独立 profile）避免风鸟指纹检测
- 密码通过 crypto_utils 加密存储到数据库
"""

import os, json, logging
from fastapi import APIRouter, Request
from backend.schemas import ApiResponse
from backend.crypto_utils import encrypt, decrypt

router = APIRouter()
log = logging.getLogger(__name__)

PROFILE_DIR = "/opt/salesmind/browser_profiles"
COOKIE_FILE = "cookies.enc"  # encrypted within each user profile dir
os.makedirs(PROFILE_DIR, exist_ok=True)


def _profile_path(user_id: int) -> str:
    """Per-user persistent browser profile directory."""
    p = os.path.join(PROFILE_DIR, f"profile_{user_id}")
    os.makedirs(p, exist_ok=True)
    return p


def _cookie_file(user_id: int) -> str:
    """Encrypted cookie file path for a user."""
    return os.path.join(_profile_path(user_id), COOKIE_FILE)


# ── API ──

@router.get("/auth/status")
def auth_status(request: Request):
    """Check if saved cookies exist"""
    from backend.api.auth import get_current_user_id
    uid = get_current_user_id(request)
    cookies = _load_cookies(uid)
    if cookies:
        return ApiResponse(data={"logged_in": True, "status": "ok"}).model_dump()
    return ApiResponse(data={"logged_in": False, "status": "need_login"}).model_dump()


@router.post("/auth/save-cookies")
def auth_save_cookies(request: Request, body: dict):
    """
    桌面端手动登录后，将 cookie 上传保存到服务器（加密存储）。
    body: {cookies: [{name, value, domain, path, ...}]}
    """
    from backend.api.auth import get_current_user_id
    uid = get_current_user_id(request)
    cookies = body.get("cookies", [])
    if not cookies:
        return {"code": 4000, "message": "no cookies provided", "data": None}

    _save_cookies(uid, cookies)
    log.info(f"[RB] User {uid}: {len(cookies)} cookies saved (encrypted)")
    return ApiResponse(message=f"已保存 {len(cookies)} 个 cookie", data={"count": len(cookies)}).model_dump()


# ── Cookie persistence (encrypted) ──

def _save_cookies(user_id: int, cookies: list):
    """Encrypt and save cookies to disk."""
    raw = json.dumps(cookies, ensure_ascii=False)
    encrypted = encrypt(raw)
    with open(_cookie_file(user_id), "w") as f:
        f.write(encrypted)


def _load_cookies(user_id: int) -> list:
    """Load and decrypt cookies from disk."""
    path = _cookie_file(user_id)
    if os.path.exists(path):
        try:
            with open(path, "r") as f:
                encrypted = f.read()
            raw = decrypt(encrypted)
            return json.loads(raw)
        except Exception:
            log.warning(f"[RB] Failed to load/decrypt cookies for user {user_id}")
    return []


# ── Browser context (persistent profile) ──

def get_logged_context(user_id: int):
    """创建带持久化 profile 的浏览器上下文，用于风鸟查询。

    使用 launch_persistent_context 而非普通 context，
    浏览器指纹（WebGL、字体、navigator 等）在 profile 回话间保持不变，
    大幅降低被风鸟反爬识别的概率。
    """
    from playwright.sync_api import sync_playwright

    profile = _profile_path(user_id)

    pw = sync_playwright().start()
    ctx = pw.chromium.launch_persistent_context(
        user_data_dir=profile,
        headless=True,
        args=[
            "--no-sandbox",
            "--disable-gpu",
            "--disable-blink-features=AutomationControlled",
            "--disable-dev-shm-usage",
            "--disable-setuid-sandbox",
        ],
        viewport={"width": 1280, "height": 800},
    )

    # Inject cookies from encrypted store
    cookies = _load_cookies(user_id)
    if cookies:
        ctx.add_cookies(cookies)
        log.info(f"[RB] User {user_id}: injected {len(cookies)} cookies from encrypted store")

    # No explicit browser/pw references needed — persistent context owns its browser
    return ctx, pw
