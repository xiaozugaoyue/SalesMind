"""名片共享 API"""

import json
from fastapi import APIRouter, Query
from pydantic import BaseModel
from backend.database import get_db
from backend.schemas import ApiResponse, PaginatedData

router = APIRouter()


class CardCreate(BaseModel):
    user_id: int = 1
    name: str = ""
    company: str = ""
    position: str = ""
    phone: str = ""
    tags: str = "[]"
    industry: str = ""
    card_type: str = ""
    intro: str = ""
    wechat: str = ""


@router.get("/")
def list_cards(search: str = Query(""), page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100)):
    conn = get_db()
    where = "1=1"; params = []
    if search:
        where += " AND (name LIKE ? OR company LIKE ? OR position LIKE ? OR tags LIKE ? OR phone LIKE ?)"
        params = [f"%{search}%"] * 5
    total = conn.execute(f"SELECT COUNT(*) FROM shared_cards WHERE {where}", params).fetchone()[0]
    items = conn.execute(f"SELECT sc.*, u.name as author_name FROM shared_cards sc LEFT JOIN users u ON sc.user_id=u.id WHERE {where} ORDER BY sc.created_at DESC LIMIT ? OFFSET ?", params + [page_size, (page-1)*page_size]).fetchall()
    conn.close()
    return ApiResponse(data=PaginatedData(items=[dict(r) for r in items], total=total, page=page, page_size=page_size).model_dump()).model_dump()


@router.post("/")
def add_card(body: CardCreate):
    if not body.name.strip():
        return ApiResponse(code=4000, message="姓名不能为空").model_dump()
    conn = get_db()
    c = conn.execute(
        "INSERT INTO shared_cards (user_id,name,company,position,phone,tags,industry,card_type,intro,wechat) VALUES (?,?,?,?,?,?,?,?,?,?)",
        [body.user_id, body.name, body.company, body.position, body.phone, body.tags, body.industry, body.card_type, body.intro, body.wechat])
    conn.commit(); conn.close()
    return ApiResponse(data={"id": c.lastrowid}, message="名片已添加").model_dump()
