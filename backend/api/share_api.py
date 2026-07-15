"""共享板块 API — 灵感 / 方法 / 商机分享"""

import json
from fastapi import APIRouter, Query
from pydantic import BaseModel
from backend.database import get_db
from backend.schemas import ApiResponse, PaginatedData

router = APIRouter()


class PostCreate(BaseModel):
    user_id: int = 1
    title: str = ""
    content: str = ""
    category: str = "tips"
    tags: str = "[]"


class CommentCreate(BaseModel):
    user_id: int = 1
    content: str = ""


@router.get("/posts")
def list_posts(page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100), category: str = Query("")):
    conn = get_db()
    where = "1=1"
    params = []
    if category: where += " AND category=?"; params.append(category)
    total = conn.execute(f"SELECT COUNT(*) FROM shared_posts WHERE {where}", params).fetchone()[0]
    items = conn.execute(f"""
        SELECT sp.*, u.name as author_name FROM shared_posts sp
        LEFT JOIN users u ON sp.user_id = u.id
        WHERE {where} ORDER BY sp.created_at DESC LIMIT ? OFFSET ?
    """, params + [page_size, (page-1)*page_size]).fetchall()
    conn.close()
    return ApiResponse(data=PaginatedData(
        items=[dict(r) for r in items], total=total, page=page, page_size=page_size
    ).model_dump()).model_dump()


@router.post("/posts")
def create_post(body: PostCreate):
    conn = get_db()
    c = conn.execute("INSERT INTO shared_posts (user_id,title,content,category,tags) VALUES (?,?,?,?,?)",
                     [body.user_id, body.title, body.content, body.category, body.tags])
    conn.commit(); conn.close()
    return ApiResponse(data={"id": c.lastrowid}, message="分享成功").model_dump()

@router.post("/posts/{post_id}/like")
def like_post(post_id: int):
    conn = get_db()
    conn.execute("UPDATE shared_posts SET likes = likes + 1 WHERE id=?", [post_id])
    conn.commit(); conn.close()
    return ApiResponse(message="点赞成功").model_dump()

@router.get("/wordcloud")
def wordcloud():
    """获取词云数据"""
    conn = get_db()
    words = []
    # Extract tags from all posts
    rows = conn.execute("SELECT tags FROM shared_posts").fetchall()
    for r in rows:
        try:
            tags = json.loads(r["tags"])
            for t in tags: words.append(t)
        except: pass
    # Add some fixed keywords
    words += ["租赁", "销售", "AI", "成交", "客户", "方案", "报价", "跟进", "商机", "合作", "话术", "效率", "转化", "大单"]
    from collections import Counter
    wc = [{"text": w, "weight": c} for w, c in Counter(words).most_common(30)]
    conn.close()
    return ApiResponse(data=wc).model_dump()


@router.get("/posts/{post_id}/comments")
def get_comments(post_id: int):
    conn = get_db()
    items = conn.execute("""
        SELECT pc.*, u.name as author_name FROM post_comments pc
        LEFT JOIN users u ON pc.user_id = u.id
        WHERE pc.post_id = ? ORDER BY pc.created_at
    """, [post_id]).fetchall()
    conn.close()
    return ApiResponse(data=[dict(r) for r in items]).model_dump()


@router.post("/posts/{post_id}/comments")
def add_comment(post_id: int, body: CommentCreate):
    if not body.content.strip():
        return ApiResponse(code=4000, message="内容不能为空").model_dump()
    conn = get_db()
    c = conn.execute("INSERT INTO post_comments (post_id,user_id,content) VALUES (?,?,?)",
                     [post_id, body.user_id, body.content])
    conn.commit(); conn.close()
    return ApiResponse(data={"id": c.lastrowid}, message="评论成功").model_dump()
