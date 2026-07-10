"""知识库 API — 销售话术 / 产品资料 / FAQ 管理 / FTS5 全文检索 / 文件上传"""

import os
import uuid
from fastapi import APIRouter, Query, UploadFile, File, Form, Request, HTTPException
from fastapi.responses import FileResponse
from backend.database import get_db
from backend.schemas import ApiResponse, PaginatedData, KnowledgeCreate, KnowledgeUpdate, KnowledgeSearch
from backend.api.auth import require_admin

router = APIRouter()
KNOWLEDGE_FILES_DIR = os.path.join(os.path.dirname(__file__), "..", "..", "knowledge_files")
os.makedirs(KNOWLEDGE_FILES_DIR, exist_ok=True)


def row_to_dict(row) -> dict:
    return dict(row) if row else {}


@router.get("/")
def list_knowledge(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    search: str = Query(""),
    category: str = Query(""),
):
    """List knowledge items with search and filters."""
    conn = get_db()
    where = ["1=1"]
    params = []

    if search:
        where.append("k.id IN (SELECT rowid FROM knowledge_fts WHERE knowledge_fts MATCH ?)")
        params.append(search)
    if category:
        where.append("k.category = ?")
        params.append(category)

    where_sql = " AND ".join(where)
    total = conn.execute(
        f"SELECT COUNT(*) as total FROM knowledge k WHERE {where_sql}", params
    ).fetchone()["total"]

    items = conn.execute(
        f"SELECT * FROM knowledge k WHERE {where_sql} ORDER BY k.updated_at DESC LIMIT ? OFFSET ?",
        params + [page_size, (page - 1) * page_size],
    ).fetchall()
    conn.close()

    return ApiResponse(
        data=PaginatedData(
            items=[row_to_dict(r) for r in items],
            total=total,
            page=page,
            page_size=page_size,
        ).model_dump()
    ).model_dump()


@router.post("/")
def create_knowledge(request: Request, body: KnowledgeCreate):
    """Create a knowledge entry. Admin only."""
    require_admin(request)
    conn = get_db()
    cursor = conn.execute(
        "INSERT INTO knowledge (title, content, category, tags, team_id, file_url) VALUES (?, ?, ?, ?, ?, ?)",
        [body.title, body.content, body.category, body.tags, body.team_id, body.file_url],
    )
    conn.commit()
    item = conn.execute("SELECT * FROM knowledge WHERE id = ?", [cursor.lastrowid]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(item)).model_dump()


@router.get("/{knowledge_id}")
def get_knowledge(knowledge_id: int):
    """Get a knowledge entry."""
    conn = get_db()
    item = conn.execute("SELECT * FROM knowledge WHERE id = ?", [knowledge_id]).fetchone()
    conn.close()
    if not item:
        return {"code": 4004, "message": "Knowledge not found", "data": None}
    return ApiResponse(data=row_to_dict(item)).model_dump()


@router.put("/{knowledge_id}")
def update_knowledge(request: Request, knowledge_id: int, body: KnowledgeUpdate):
    """Update a knowledge entry. Admin only."""
    require_admin(request)
    conn = get_db()
    updates = {k: v for k, v in body.model_dump(exclude_none=True).items()}
    if not updates:
        conn.close()
        return {"code": 4000, "message": "No fields to update", "data": None}
    set_clause = ", ".join(f"{k} = ?" for k in updates)
    values = list(updates.values()) + [knowledge_id]
    conn.execute(f"UPDATE knowledge SET {set_clause}, updated_at = CURRENT_TIMESTAMP WHERE id = ?", values)
    conn.commit()
    item = conn.execute("SELECT * FROM knowledge WHERE id = ?", [knowledge_id]).fetchone()
    conn.close()
    return ApiResponse(data=row_to_dict(item)).model_dump()


@router.delete("/{knowledge_id}")
def delete_knowledge(request: Request, knowledge_id: int):
    """Delete a knowledge entry. Admin only."""
    require_admin(request)
    conn = get_db()
    conn.execute("DELETE FROM knowledge WHERE id = ?", [knowledge_id])
    conn.commit()
    conn.close()
    return ApiResponse(message="Knowledge deleted").model_dump()


@router.post("/search")
def search_knowledge(body: KnowledgeSearch):
    """Search knowledge base (RAG retrieval)."""
    conn = get_db()
    items = conn.execute(
        """SELECT id, title, content, category, tags
           FROM knowledge
           WHERE id IN (SELECT rowid FROM knowledge_fts WHERE knowledge_fts MATCH ?)
           LIMIT ?""",
        [body.query, body.top_k],
    ).fetchall()
    conn.close()
    return ApiResponse(data=[row_to_dict(r) for r in items]).model_dump()


@router.post("/upload")
async def upload_knowledge_file(file: UploadFile = File(...)):
    """Upload a file attachment for knowledge base. Returns the file URL."""
    ext = os.path.splitext(file.filename or "")[1]
    fname = f"{uuid.uuid4().hex}{ext}"
    fpath = os.path.join(KNOWLEDGE_FILES_DIR, fname)
    content = await file.read()
    with open(fpath, "wb") as f:
        f.write(content)
    file_url = f"/api/knowledge/file/{fname}"
    return ApiResponse(data={"file_url": file_url, "filename": file.filename, "size": len(content)}).model_dump()


@router.get("/file/{filename}")
def serve_knowledge_file(filename: str):
    """Serve an uploaded knowledge file."""
    fpath = os.path.join(KNOWLEDGE_FILES_DIR, filename)
    if os.path.exists(fpath):
        return FileResponse(fpath)
    return {"code": 4004, "message": "File not found", "data": None}
