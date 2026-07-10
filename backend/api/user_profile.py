"""个人中心 API — 用户资料 / 头像上传"""
import os, uuid
from fastapi import APIRouter, UploadFile, File, Request, HTTPException
from fastapi.responses import FileResponse
from backend.database import get_db
from backend.schemas import ApiResponse, UserUpdate
from backend.api.users import router as users_router
from backend.api.auth import get_current_user

AVATAR_DIR = os.path.join(os.path.dirname(__file__), "..", "..", "avatars")
os.makedirs(AVATAR_DIR, exist_ok=True)


@users_router.post("/{user_id}/avatar")
async def upload_avatar(request: Request, user_id: int, file: UploadFile = File(...)):
    """Upload a user avatar image. Requires auth."""
    current = get_current_user(request)
    if not current:
        raise HTTPException(403, "未登录")
    # Only admin or the user themselves can upload avatar
    if current.get("role", "") != "admin" and current.get("id") != user_id:
        raise HTTPException(403, "权限不足")
    ext = os.path.splitext(file.filename or ".png")[1] or ".png"
    fname = f"avatar_{user_id}_{uuid.uuid4().hex[:8]}{ext}"
    fpath = os.path.join(AVATAR_DIR, fname)
    content = await file.read()
    with open(fpath, "wb") as f:
        f.write(content)
    avatar_url = f"/api/users/avatar/{fname}"
    conn = get_db()
    conn.execute("UPDATE users SET avatar = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [avatar_url, user_id])
    conn.commit()
    conn.close()
    return ApiResponse(data={"avatar_url": avatar_url}).model_dump()


@users_router.get("/avatar/{filename}")
def serve_avatar(filename: str):
    fpath = os.path.join(AVATAR_DIR, filename)
    if os.path.exists(fpath):
        return FileResponse(fpath)
    return {"code": 4004, "message": "Not found"}
