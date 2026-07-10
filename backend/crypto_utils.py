"""共享加密工具 — AES-256-GCM

用于保护风鸟密码和 Cookie 等敏感数据。
密钥从环境变量 RB_ENCRYPTION_KEY 读取，未设置时自动生成并警告。
"""
import os, secrets, base64, logging
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

log = logging.getLogger(__name__)

_KEY = None
_NONCE_LEN = 12


def _get_key() -> bytes:
    """获取或生成加密密钥。32 字节 raw key from env var (hex) or auto-generate."""
    global _KEY
    if _KEY is not None:
        return _KEY
    hex_key = os.environ.get("RB_ENCRYPTION_KEY", "")
    if hex_key and len(hex_key) == 64:
        try:
            _KEY = bytes.fromhex(hex_key)
            return _KEY
        except ValueError:
            log.warning("RB_ENCRYPTION_KEY 格式无效，将自动生成临时密钥")
    _KEY = secrets.token_bytes(32)
    log.warning(
        "RB_ENCRYPTION_KEY 未设置，已自动生成临时密钥（%s）。"
        "请在生产环境设置环境变量 RB_ENCRYPTION_KEY，否则服务重启后无法解密已有数据。",
        _KEY.hex(),
    )
    return _KEY


def encrypt(plaintext: str) -> str:
    """加密字符串，返回 base64 密文。"""
    key = _get_key()
    nonce = secrets.token_bytes(_NONCE_LEN)
    aesgcm = AESGCM(key)
    ciphertext = aesgcm.encrypt(nonce, plaintext.encode("utf-8"), None)
    return base64.b64encode(nonce + ciphertext).decode("ascii")


def decrypt(ciphertext: str) -> str:
    """解密 base64 密文，返回明文字符串。"""
    key = _get_key()
    raw = base64.b64decode(ciphertext)
    nonce, ct = raw[:_NONCE_LEN], raw[_NONCE_LEN:]
    aesgcm = AESGCM(key)
    return aesgcm.decrypt(nonce, ct, None).decode("utf-8")
