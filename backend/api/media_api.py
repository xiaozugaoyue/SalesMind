"""素材库 API — 上传 / 下载 / 预览 / 搜索"""

import os, uuid, json
from datetime import date
from fastapi import APIRouter, UploadFile, File, Query, Request, HTTPException
from fastapi.responses import FileResponse, StreamingResponse, Response
from pydantic import BaseModel
from backend.database import get_db
from backend.schemas import ApiResponse, PaginatedData
from backend.api.auth import require_admin, get_current_user

router = APIRouter()
MEDIA_DIR = os.path.join(os.path.dirname(__file__), '..', '..', 'media')
os.makedirs(MEDIA_DIR, exist_ok=True)

CATEGORIES = {"recording": "直播录屏", "image": "图片素材", "video": "视频素材"}


class MediaUpdate(BaseModel):
    display_name: str = ""
    tags: str = ""

@router.get("/")
def list_assets(category: str = Query(""), search: str = Query(""), page: int = Query(1,ge=1), page_size: int = Query(30,ge=1,le=100)):
    conn = get_db()
    where = "1=1"; params = []
    if category: where += " AND category=?"; params.append(category)
    if search: where += " AND (original_name LIKE ? OR display_name LIKE ? OR tags LIKE ?)"; params.extend([f"%{search}%", f"%{search}%", f"%{search}%"])
    total = conn.execute(f"SELECT COUNT(*) FROM media_assets WHERE {where}", params).fetchone()[0]
    items = conn.execute(f"SELECT * FROM media_assets WHERE {where} ORDER BY created_at DESC LIMIT ? OFFSET ?", params + [page_size, (page-1)*page_size]).fetchall()
    conn.close()
    return ApiResponse(data=PaginatedData(items=[dict(r) for r in items], total=total, page=page, page_size=page_size).model_dump()).model_dump()

@router.post("/upload")
async def upload_asset(request: Request, file: UploadFile = File(...), category: str = "image", tags: str = "[]"):
    ext = file.filename.rsplit('.', 1)[-1] if '.' in (file.filename or '') else ''
    fname = f"{uuid.uuid4().hex}.{ext}"
    fpath = os.path.join(MEDIA_DIR, fname)
    content = await file.read()
    with open(fpath, 'wb') as f: f.write(content)
    # Get real user_id from token
    user = get_current_user(request)
    uid = user.get("id", 1) if user else 1
    conn = get_db()
    c = conn.execute("INSERT INTO media_assets (user_id,filename,original_name,display_name,category,file_size,tags) VALUES (?,?,?,?,?,?,?)",
                     [uid, fname, file.filename, file.filename, category, len(content), tags])
    conn.commit(); conn.close()
    return ApiResponse(data={"id": c.lastrowid, "filename": fname}, message="上传成功").model_dump()

@router.get("/file/{filename}")
def serve_file(filename: str, request: Request):
    import mimetypes
    # Path traversal protection: reject paths with .. or /
    safe_name = os.path.basename(filename)  # strips any directory components
    if ".." in filename or "/" in filename or "\\" in filename or safe_name != filename:
        return Response(content=b'{"code":4003,"message":"Forbidden"}', status_code=403, media_type="application/json")
    fpath = os.path.join(MEDIA_DIR, safe_name)
    if not os.path.isfile(fpath) or not os.path.realpath(fpath).startswith(os.path.realpath(MEDIA_DIR)):
        return {"code": 4004, "message": "File not found"}
    # Determine MIME type
    media_type, _ = mimetypes.guess_type(fpath)
    if not media_type:
        media_type = "application/octet-stream"
    # Support Range requests for video streaming
    file_size = os.path.getsize(fpath)
    range_header = request.headers.get("Range")
    if range_header:
        start, end = 0, file_size - 1
        range_match = range_header.replace("bytes=", "").split("-")
        if range_match[0]:
            start = int(range_match[0])
        if range_match[1]:
            end = int(range_match[1])
        if end >= file_size:
            end = file_size - 1
        chunk_size = end - start + 1
        with open(fpath, "rb") as f:
            f.seek(start)
            data = f.read(chunk_size)
        headers = {
            "Content-Range": f"bytes {start}-{end}/{file_size}",
            "Accept-Ranges": "bytes",
            "Content-Length": str(chunk_size),
            "Content-Type": media_type,
        }
        return Response(content=data, status_code=206, headers=headers)
    return FileResponse(fpath, media_type=media_type)

@router.delete("/{asset_id}")
def delete_asset(request: Request, asset_id: int):
    """Delete an asset. Admin only."""
    require_admin(request)
    conn = get_db()
    r = conn.execute("SELECT filename FROM media_assets WHERE id=?", [asset_id]).fetchone()
    if r:
        fpath = os.path.join(MEDIA_DIR, r["filename"])
        if os.path.exists(fpath): os.remove(fpath)
        conn.execute("DELETE FROM media_assets WHERE id=?", [asset_id])
        conn.commit()
    conn.close()
    return ApiResponse(message="已删除").model_dump()


@router.put("/{asset_id}")
def update_asset(request: Request, asset_id: int, body: MediaUpdate):
    """Update an asset's display name and tags. Admin only."""
    require_admin(request)
    conn = get_db()
    updates = {}
    if body.display_name:
        updates["display_name"] = body.display_name
    if body.tags:
        updates["tags"] = body.tags
    if updates:
        set_clause = ", ".join(f"{k} = ?" for k in updates)
        values = list(updates.values()) + [asset_id]
        conn.execute(f"UPDATE media_assets SET {set_clause} WHERE id = ?", values)
        conn.commit()
    r = conn.execute("SELECT * FROM media_assets WHERE id=?", [asset_id]).fetchone()
    conn.close()
    return ApiResponse(data=dict(r) if r else None, message="已更新").model_dump()
