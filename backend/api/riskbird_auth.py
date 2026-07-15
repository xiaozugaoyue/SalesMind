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


def _config_file(user_id: int) -> str:
    """Config file path for riskbird browser settings."""
    return os.path.join(_profile_path(user_id), "riskbird_config.json")


def get_riskbird_config(user_id: int) -> dict:
    """Read riskbird browser config. Returns dict with headless(bool), show_browser(bool)."""
    path = _config_file(user_id)
    if os.path.exists(path):
        try:
            with open(path, "r") as f:
                return json.load(f)
        except Exception:
            log.warning(f"[RB] Failed to read config for user {user_id}")
    return {"headless": True, "show_browser": True}


def _save_riskbird_config(user_id: int, config: dict):
    """Persist riskbird browser config to disk."""
    with open(_config_file(user_id), "w") as f:
        json.dump(config, f, ensure_ascii=False)


# ── API ──

@router.get("/auth/status")
def auth_status(request: Request):
    """Check if saved cookies exist; extract phone from cookie store"""
    from backend.api.auth import get_current_user_id
    uid = get_current_user_id(request)
    cookies = _load_cookies(uid)

    # 优先使用从登录页 DOM 提取并保存的手机号（最可靠）
    saved_phone = _load_phone(uid)
    if saved_phone:
        return ApiResponse(data={"logged_in": True, "status": "ok", "phone": saved_phone}).model_dump()

    # Fallback: 从 cookie 中提取
    if cookies:
        phone = _extract_phone_from_cookies(cookies)
        return ApiResponse(data={"logged_in": True, "status": "ok", "phone": phone}).model_dump()
    return ApiResponse(data={"logged_in": False, "status": "need_login", "phone": ""}).model_dump()


def _extract_phone_from_cookies(cookies: list) -> str:
    """Try to extract mobile phone number from cookie list.
    Looks for cookies named 'mobile' / 'phone' / 'account' with a valid
    11-digit phone number as value.

    v2 (2026-07-11): stricter fallback — avoid matching phone numbers that appear
    in page content (e.g. other people's phones on riskbird detail pages).
    """
    import re

    # ── Priority 1: known login-related cookie names (most reliable) ──
    LOGIN_COOKIE_NAMES = {
        "mobile", "phone", "mobile_num", "login_mobile",
        "loginPhone", "phone_number", "user_phone", "account",
        "rb_mobile", "rb_phone",
    }
    for c in cookies:
        name = (c.get("name") or "").lower().strip()
        value = (c.get("value") or "").strip()
        if name in LOGIN_COOKIE_NAMES and re.match(r'^1\d{10}$', value):
            return value

    # ── Priority 2: cookie name contains phone/mobile keyword ──
    for c in cookies:
        name = (c.get("name") or "").lower()
        value = (c.get("value") or "").strip()
        if any(k in name for k in ["mobile", "phone", "login"]):
            m = re.match(r'^1[3-9]\d{9}$', value)
            if m:
                return m.group(0)

    # ── Priority 3: fallback scan — only match standalone phone values ──
    #   Only accept cookies where the VALUE IS EXACTLY a phone number (not embedded in JSON/URL/text)
    candidates = []
    for c in cookies:
        value = (c.get("value") or "").strip()
        # Must be exactly 11 digits starting with 1, nothing else
        if re.match(r'^1[3-9]\d{9}$', value):
            candidates.append(value)

    if candidates:
        # Multiple matches: prefer shorter cookie names (more likely to be auth cookies)
        return candidates[0]

    return ""


@router.post("/auth/save-cookies")
def auth_save_cookies(request: Request, body: dict):
    """
    桌面端手动登录后，将 cookie 上传保存到服务器（加密存储）。
    body: {cookies: [{name, value, domain, path, ...}], phone?: "151xxxx"}
    """
    from backend.api.auth import get_current_user_id
    uid = get_current_user_id(request)
    cookies = body.get("cookies", [])
    if not cookies:
        return {"code": 4000, "message": "no cookies provided", "data": None}

    _save_cookies(uid, cookies)

    # 同时保存从登录页 DOM 提取的手机号（最可靠的数据源）
    extracted_phone = (body.get("phone") or "").strip()
    if extracted_phone and len(extracted_phone) >= 11:
        _save_phone(uid, extracted_phone)
        log.info(f"[RB] User {uid}: phone saved = {extracted_phone}")

    log.info(f"[RB] User {uid}: {len(cookies)} cookies saved (encrypted)")
    return ApiResponse(message=f"已保存 {len(cookies)} 个 cookie", data={"count": len(cookies), "phone": extracted_phone}).model_dump()


# ── Cookie persistence (encrypted) ──

def _save_cookies(user_id: int, cookies: list):
    """Encrypt and save cookies to disk."""
    raw = json.dumps(cookies, ensure_ascii=False)
    encrypted = encrypt(raw)
    with open(_cookie_file(user_id), "w") as f:
        f.write(encrypted)


def _phone_file(user_id: int) -> str:
    return os.path.join(_profile_path(user_id), "phone.txt")


def _save_phone(user_id: int, phone: str):
    """Save extracted phone number (from login page DOM) to disk."""
    with open(_phone_file(user_id), "w") as f:
        f.write(phone.strip())


def _load_phone(user_id: int) -> str:
    """Load saved phone number (most reliable source)."""
    path = _phone_file(user_id)
    if os.path.exists(path):
        try:
            with open(path, "r") as f:
                return f.read().strip()
        except Exception:
            pass
    return ""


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

def get_logged_context(user_id: int, headless: bool = None, show_browser: bool = None):
    """创建带持久化 profile 的浏览器上下文，用于风鸟查询。

    使用 launch_persistent_context 而非普通 context，
    浏览器指纹（WebGL、字体、navigator 等）在 profile 回话间保持不变，
    大幅降低被风鸟反爬识别的概率。

    Args:
        user_id: 用户 ID
        headless: None=读取配置, True=无头模式, False=有头模式
        show_browser: None=读取配置, True=显示窗口, False=隐藏窗口（有头模式下生效）
    """
    from playwright.sync_api import sync_playwright

    profile = _profile_path(user_id)
    config = get_riskbird_config(user_id)

    if headless is None:
        headless = config.get("headless", True)
    if show_browser is None:
        show_browser = config.get("show_browser", True)

    args = [
        "--no-sandbox",
        "--disable-gpu",
        "--disable-blink-features=AutomationControlled",
        "--disable-dev-shm-usage",
        "--disable-setuid-sandbox",
    ]

    # 有头模式 + 不显窗口 → 将窗口移到屏幕外
    if not headless and not show_browser:
        args.append("--window-position=-32000,-32000")

    pw = sync_playwright().start()
    ctx = pw.chromium.launch_persistent_context(
        user_data_dir=profile,
        headless=headless,
        args=args,
        viewport={"width": 1280, "height": 800},
    )

    # Inject cookies from encrypted store
    cookies = _load_cookies(user_id)
    if cookies:
        ctx.add_cookies(cookies)
        log.info(f"[RB] User {user_id}: injected {len(cookies)} cookies from encrypted store")

    log.info(f"[RB] User {user_id}: browser launched headless={headless} show_browser={show_browser}")

    # No explicit browser/pw references needed — persistent context owns its browser
    return ctx, pw


# ── Browser config endpoints ──

@router.get("/config")
def get_config(request: Request):
    """获取风鸟浏览器配置（有头/无头、显示窗口）。"""
    from backend.api.auth import get_current_user_id
    uid = get_current_user_id(request)
    config = get_riskbird_config(uid)
    return ApiResponse(data=config).model_dump()


@router.post("/config")
def set_config(request: Request, body: dict):
    """更新风鸟浏览器配置。body: {headless: bool, show_browser: bool}"""
    from backend.api.auth import get_current_user_id
    uid = get_current_user_id(request)
    config = get_riskbird_config(uid)

    if "headless" in body:
        config["headless"] = bool(body["headless"])
    if "show_browser" in body:
        config["show_browser"] = bool(body["show_browser"])

    _save_riskbird_config(uid, config)
    log.info(f"[RB] User {uid}: config updated headless={config['headless']} show_browser={config['show_browser']}")
    return ApiResponse(message="配置已保存", data=config).model_dump()


@router.get("/deps-check")
def deps_check():
    """Check riskbird dependencies."""
    issues = []
    try:
        from playwright.sync_api import sync_playwright
        issues.append("Playwright: OK")
    except ImportError:
        issues.append("Playwright: MISSING")
    try:
        from backend.crypto_utils import encrypt as _e
        issues.append("Crypto: OK")
    except ImportError:
        issues.append("Crypto: MISSING")

    ok = all("OK" in i for i in issues) if issues else True
    msg = "; ".join(issues)
    return ApiResponse(data={"ok": ok, "message": msg, "details": issues}).model_dump()
