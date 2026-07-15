"""企业电话查询 API — OCR识别 / 查重 / 客户记录 / 归档 / 通知

移植自 server.py + query.pyw 的完整功能,适配 FastAPI + SalesMind 数据库模式.
"""

import json
import re
import os
import base64
import logging
import threading
from datetime import datetime, timedelta
from io import BytesIO
from fastapi import APIRouter, Request, UploadFile, File, Form, HTTPException
from backend.database import get_db, safe_commit
from backend.config import enterprise_protect_days
from backend.schemas import ApiResponse
from backend.api.auth import get_current_user, require_admin

log = logging.getLogger(__name__)

router = APIRouter()
PROTECT_DAYS = enterprise_protect_days()

# PaddleOCR lazy init (heavy, init once in background)
_ocr_engine = None
_ocr_lock = threading.Lock()
_ocr_ready = False


def _get_ocr():
    global _ocr_engine, _ocr_ready
    if _ocr_engine is not None:
        return _ocr_engine if _ocr_ready else None
    with _ocr_lock:
        if _ocr_engine is not None:
            return _ocr_engine if _ocr_ready else None
        try:
            from paddleocr import PaddleOCR
            # ponytail: PaddlePaddle 3.3+ ONEDNN bug, env var无效, 必须传参
            _ocr_engine = PaddleOCR(lang='ch', enable_mkldnn=False)
            _ocr_ready = True
            log.info("PaddleOCR initialized OK")
        except Exception as e:
            log.error(f"PaddleOCR init failed: {e}")
            _ocr_engine = None
            _ocr_ready = False
    return _ocr_engine if _ocr_ready else None


def _now_str():
    return datetime.now().isoformat()


def _protect_until_str():
    return (datetime.now() + timedelta(days=PROTECT_DAYS)).isoformat()


def _parse_dt(s):
    """Tolerant datetime parse: handle both isoformat and legacy strftime('%Y-%m-%d %H:%M:%S')."""
    if not s:
        return None
    s = s.strip()
    try:
        return datetime.fromisoformat(s)
    except ValueError:
        pass
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt)
        except ValueError:
            continue
    return None


def _row_to_dict(row) -> dict:
    return dict(row) if row else {}


def _archive_record(db, record_row, reason, replaced_by=''):
    """将客户记录移入归档表"""
    db.execute(
        'INSERT INTO enterprise_archive (company, legal_rep, phone_source, parent_company, '
        'douyin_id, ip_location, phone, biz_judgment, follower, query_date, '
        'owner, owner_id, created_at, protect_until, legal_phone_confirmed, '
        'archived_at, archive_reason, replaced_by) '
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        (
            record_row['company'],
            record_row['legal_rep'] or '',
            record_row['phone_source'] or '',
            record_row['parent_company'] or '',
            record_row['douyin_id'] or '',
            record_row['ip_location'] or '',
            record_row['phone'] or '',
            record_row['biz_judgment'] or '',
            record_row['follower'] or '',
            record_row['query_date'] or '',
            record_row['owner'] or '',
            record_row.get('owner_id') or 0,
            record_row['created_at'] or '',
            record_row['protect_until'] or '',
            record_row['legal_phone_confirmed'] or 0,
            _now_str(),
            reason,
            replaced_by
        ))


# ═══════════════════════════════════════════════════════════════
# 查重 API
# ═══════════════════════════════════════════════════════════════

@router.get("/health")
def health():
    return {"ok": True}


def _parse_ocr_fields(ocr_texts):
    """Parse OCR results to extract structured fields.
    Ported from query.pyw OCREngine.parse_fields().
    """
    lines = [(t, 1.0) for t in ocr_texts] if isinstance(ocr_texts, list) else []
    full_text = '\n'.join(ocr_texts) if isinstance(ocr_texts, list) else str(ocr_texts)

    # Company name keywords
    company_kw = [
        '有限公司', '有限责任公司', '文化传媒', '网络科技', '科技有限',
        '传媒有限', '贸易有限', '实业有限', '集团有限', '电子商务',
        '信息技术', '建筑工程', '装饰工程', '餐饮管理', '教育科技',
        '生物科技', '医疗器械', '投资有限', '房地产', '物业有限',
    ]

    # Method 1: match by keyword, take longest
    company_name = ''
    for text in ocr_texts:
        if any(kw in text for kw in company_kw):
            if len(text) > len(company_name):
                company_name = text

    # Method 2: try merging adjacent lines
    if not company_name:
        for i in range(len(ocr_texts) - 1):
            merged = ocr_texts[i] + ocr_texts[i + 1]
            if any(kw in merged for kw in company_kw):
                company_name = merged
                break

    # Method 3: fallback — longest line with >= 6 Chinese chars
    if not company_name:
        for text in ocr_texts:
            chinese = sum(1 for c in text if '一' <= c <= '鿿')
            if chinese >= 6 and chinese > sum(1 for c in company_name if '一' <= c <= '鿿'):
                company_name = text

    # Douyin ID
    douyin_id = ''
    m = re.search(r'抖音号[::]\s*(\S+)', full_text)
    if m:
        douyin_id = m.group(1).strip()
    else:
        m = re.search(r'抖音[::]\s*(\S+)', full_text)
        if m:
            douyin_id = m.group(1).strip()

    # IP location
    ip_location = ''
    m = re.search(r'(?:IP)?属地[::]\s*(\S+)', full_text)
    if m:
        ip_location = m.group(1).strip()
    else:
        m = re.search(r'IP[::]\s*(\S+)', full_text)
        if m:
            ip_location = m.group(1).strip()

    # Legal representative (法人)
    legal_rep = ''
    m = re.search(r'(?:法定代表人|法人)[::]\s*(\S+)', full_text)
    if m:
        legal_rep = m.group(1).strip()

    return {
        'company_name': company_name.strip(),
        'douyin_id': douyin_id,
        'ip_location': ip_location,
        'legal_rep': legal_rep,
        'all_texts': ocr_texts if isinstance(ocr_texts, list) else [],
    }


@router.post("/ocr")
async def ocr_recognize(request: Request, image: UploadFile = File(None), image_base64: str = Form(None)):
    """OCR recognize from pasted screenshot. Requires auth.

    Accepts either multipart file upload or base64-encoded image.
    Returns structured fields: company_name, douyin_id, ip_location, legal_rep.
    """
    ocr = _get_ocr()
    if ocr is None:
        return ApiResponse(code=5000, message="OCR engine not available. Install: pip install paddleocr paddlepaddle", data=None).model_dump()

    # Load image
    try:
        from PIL import Image
        if image is not None:
            img_bytes = await image.read()
            img = Image.open(BytesIO(img_bytes))
        elif image_base64 is not None:
            # Strip data:image/...;base64, prefix if present
            b64 = image_base64.split(',', 1)[-1] if ',' in image_base64 else image_base64
            img_bytes = base64.b64decode(b64)
            img = Image.open(BytesIO(img_bytes))
        else:
            return ApiResponse(code=4000, message="No image provided", data=None).model_dump()
    except Exception as e:
        return ApiResponse(code=4000, message=f"Invalid image: {e}", data=None).model_dump()

    # Run OCR
    try:
        # Save to temp for PaddleOCR (requires file path)
        import tempfile
        with tempfile.NamedTemporaryFile(suffix='.png', delete=False) as tmp:
            img.save(tmp.name)
            tmp_path = tmp.name

        try:
            result = ocr.ocr(tmp_path)
        finally:
            # Always cleanup temp file
            try:
                os.unlink(tmp_path)
            except OSError:
                pass

        if not result or not result[0]:
            return ApiResponse(code=4000, message='OCR 未识别到文字,请确认图片清晰且有文字内容', data=None).model_dump()

        # Extract texts
        texts = []
        r0 = result[0]
        if isinstance(r0, dict) or hasattr(r0, 'keys'):
            texts = list(r0.get('rec_texts', []))
        else:
            for line in r0:
                texts.append(line[1][0])

        parsed = _parse_ocr_fields(texts)
        return ApiResponse(data=parsed).model_dump()

    except Exception as e:
        log.error(f"OCR error: {e}")
        return ApiResponse(code=5000, message=f"OCR failed: {e}", data=None).model_dump()


@router.post("/dedup/check")
async def dedup_check(request: Request):
    """批量查重: 传入公司名数组, 返回每条的保护状态"""
    data = await request.json()
    companies = data.get('companies', [])
    conn = get_db()
    now = _now_str()
    results = {}
    for c in companies:
        row = conn.execute(
            'SELECT id, status, protect_until, owner FROM enterprise_dedup WHERE company=?',
            (c,)
        ).fetchone()
        if row:
            status = row['status'] or ''
            protect_until = row['protect_until'] or ''
            owner = row['owner'] or ''
            if status == '已删除':
                results[c] = {
                    'found': True, 'id': row['id'], 'blocked': False,
                    'reason': f'该客户被{owner}主动删除', 'status': status,
                }
            elif status in ('已成交', '意向成交', '成交中'):
                results[c] = {
                    'found': True, 'id': row['id'], 'blocked': True,
                    'reason': f'已被{owner}标记为"{status}"(永久保护)', 'status': status,
                }
            elif protect_until and _parse_dt(protect_until) and _parse_dt(protect_until) > datetime.now():
                results[c] = {
                    'found': True, 'id': row['id'], 'blocked': True,
                    'reason': f'保护期至{protect_until}(归属{owner})', 'status': status,
                }
            else:
                results[c] = {
                    'found': True, 'id': row['id'], 'blocked': False,
                    'reason': f'该客户上一个跟进人是{owner}',
                    'protect_until': protect_until, 'status': status,
                }
        else:
            results[c] = {'found': False, 'id': None, 'blocked': False}
    conn.close()
    return ApiResponse(data={'results': results}).model_dump()


@router.post("/dedup/insert")
async def dedup_insert(request: Request):
    """写入查重记录(UPSERT)"""
    data = await request.json()
    company = data['company']
    phone = data.get('phone', '')
    owner = data.get('owner', 'unknown')
    # 规范归属：owner 为整型 uid 字符串时存 owner_id，人性化展示仍保留 owner
    owner_id = int(owner) if str(owner).isdigit() else 0
    now = _now_str()
    protect = _protect_until_str()

    conn = get_db()
    existing = conn.execute(
        'SELECT id, owner, protect_until FROM enterprise_dedup WHERE company=?', (company,)
    ).fetchone()

    if existing:
        conn.execute(
            'UPDATE enterprise_dedup SET phone=?, status=?, owner_id=? WHERE company=?',
            (phone, '', owner_id, company))
        safe_commit(conn)  # retry-safe commit
        conn.close()
        return ApiResponse(data={
            'id': existing['id'],
            'protect_until': existing['protect_until'],
            'existed': True
        }).model_dump()
    else:
        conn.execute(
            'INSERT INTO enterprise_dedup (company, phone, status, owner, owner_id, created_at, protect_until) '
            'VALUES (?, ?, ?, ?, ?, ?, ?)',
            (company, phone, '', owner, owner_id, now, protect))
        safe_commit(conn)  # retry-safe commit
        new_id = conn.execute('SELECT last_insert_rowid()').fetchone()[0]
        conn.close()
        return ApiResponse(data={'id': new_id, 'protect_until': protect, 'existed': False}).model_dump()


@router.get("/dedup/list")
def dedup_list(request: Request):
    """查询所有查重记录. 兼容 query.pyw 客户端格式."""
    conn = get_db()
    rows = conn.execute("SELECT * FROM enterprise_dedup ORDER BY created_at DESC").fetchall()
    conn.close()
    # ponytail: query.pyw expects {"items": [...]} at top level
    return {"items": [dict(r) for r in rows]}


@router.post("/dedup/update-status")
async def dedup_update_status(request: Request):
    """更新成交状态"""
    data = await request.json()
    company = data['company']
    status = data.get('status', '')
    conn = get_db()
    conn.execute('UPDATE enterprise_dedup SET status=? WHERE company=?', (status, company))
    safe_commit(conn)  # retry-safe commit
    conn.close()
    return ApiResponse(data={'ok': True}).model_dump()


# ═══════════════════════════════════════════════════════════════
# 客户记录 API
# ═══════════════════════════════════════════════════════════════

@router.get("/records/list")
def records_list(request: Request, search: str = '', owner: str = ''):
    """企业记录列表(支持搜索 + 按 owner 过滤).非管理员只看自己的."""
    user = get_current_user(request)
    is_admin = user.get("role", "") == "admin" if user else False
    conn = get_db()
    if search:
        like = f'%{search}%'
        rows = conn.execute(
            'SELECT * FROM enterprise_records WHERE company LIKE ? OR phone LIKE ? '
            'OR douyin_id LIKE ? OR legal_rep LIKE ? ORDER BY id DESC',
            (like, like, like, like)
        ).fetchall()
    else:
        rows = conn.execute('SELECT * FROM enterprise_records ORDER BY id DESC').fetchall()
    # Scope: admin sees all, others see own.
    # 归属判定优先用规范 owner_id(整数 uid)；旧行 owner_id=0/空时回退到 owner 文本兼容。
    if is_admin and owner:
        rows = [r for r in rows if r['owner'] == owner]
    elif not is_admin:
        uid = user.get("id", 1) if user else 1
        uid_str = str(uid)
        rows = [r for r in rows
                if r['owner_id'] == uid or (r['owner_id'] in (0, None) and r['owner'] == uid_str)]
    conn.close()
    return ApiResponse(data={'items': [_row_to_dict(r) for r in rows]}).model_dump()


@router.post("/records/insert")
async def records_insert(request: Request):
    """新增企业记录(自动查重 + 保护期逻辑)

    规则:
    - 同一归属人 -> 直接插入
    - 不同归属人 + 保护期内 -> 409 拒绝
    - 不同归属人 + 保护期已过 -> 转移归属(归档旧记录 -> 插新记录 -> 发通知)
    - 永久保护(已成交/成交中/意向成交)-> 409 拒绝
    """
    data = await request.json()
    company = data['company']
    owner = data.get('owner', 'unknown')
    owner_id = int(owner) if str(owner).isdigit() else 0
    now = _now_str()
    protect = _protect_until_str()

    conn = get_db()

    # 永久保护检查
    dedup_row = conn.execute(
        'SELECT status, owner FROM enterprise_dedup WHERE company=?', (company,)
    ).fetchone()
    if dedup_row and dedup_row['status'] in ('已成交', '意向成交', '成交中'):
        conn.close()
        return {
            "code": 4009,
            "message": f"该客户已被 [{dedup_row['owner']}] 成交,永久保护,不可转移",
            "data": None
        }

    # 保护期检查
    existing = conn.execute(
        'SELECT * FROM enterprise_records WHERE company=? ORDER BY id DESC LIMIT 1',
        (company,)
    ).fetchone()

    transferred = False
    transferred_from = None

    if existing:
        existing_owner_id = existing.get('owner_id') or 0
        same_owner = (existing_owner_id and owner_id and existing_owner_id == owner_id) or existing['owner'] == owner
        if same_owner:
            # 同一归属人,允许重复插入
            pass
        elif _parse_dt(existing['protect_until']) and _parse_dt(existing['protect_until']) > datetime.now():
            conn.close()
            return {
                "code": 4009,
                "message": f"该客户在 [{existing['owner']}] 的保护期内,截止 {existing['protect_until']}",
                "data": None
            }
        else:
            # 保护期已过,转移归属（归档旧记录 + 删除，独立事务）
            transferred = True
            transferred_from = existing['owner']
            conn.execute("BEGIN")
            try:
                _archive_record(conn, existing, 'transfer', owner)
                conn.execute('DELETE FROM enterprise_records WHERE id=?', (existing['id'],))
                conn.commit()
            except Exception:
                try:
                    conn.execute("ROLLBACK")
                except Exception:
                    pass
                conn.close()
                raise

    # 写入新记录 + dedup upsert + 通知：包事务保证原子性（任一步失败整体回滚）
    conn.execute("BEGIN")
    try:
        conn.execute(
            'INSERT INTO enterprise_records (company, legal_rep, phone_source, parent_company, '
            'douyin_id, ip_location, phone, biz_judgment, follower, query_date, '
            'owner, owner_id, created_at, protect_until, legal_phone_confirmed) '
            'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            (
                company,
                data.get('legal_rep', ''),
                data.get('phone_source', ''),
                data.get('parent_company', ''),
                data.get('douyin_id', ''),
                data.get('ip_location', ''),
                data.get('phone', ''),
                data.get('biz_judgment', ''),
                data.get('follower', ''),
                data.get('query_date', ''),
                owner, owner_id, now, protect,
                data.get('legal_phone_confirmed', 0)
            ))

        # Also upsert dedup record
        ex_dedup = conn.execute(
            'SELECT id FROM enterprise_dedup WHERE company=?', (company,)
        ).fetchone()
        if ex_dedup:
            conn.execute(
                'UPDATE enterprise_dedup SET phone=?, status=?, owner=?, owner_id=? WHERE company=?',
                (data.get('phone', ''), '', owner, owner_id, company))
        else:
            conn.execute(
                'INSERT INTO enterprise_dedup (company, phone, status, owner, owner_id, created_at, protect_until) '
                'VALUES (?, ?, ?, ?, ?, ?, ?)',
                (company, data.get('phone', ''), '', owner, owner_id, now, protect))

        # 转移发生时插入通知
        if transferred and transferred_from:
            conn.execute(
                "INSERT INTO enterprise_notifications (owner, type, company, related_owner, created_at) "
                "VALUES (?, 'transferred_out', ?, ?, ?)",
                (transferred_from, company, owner, now))
            conn.execute(
                "INSERT INTO enterprise_notifications (owner, type, company, related_owner, created_at) "
                "VALUES (?, 'transferred_in', ?, ?, ?)",
                (owner, company, transferred_from, now))

        safe_commit(conn)  # retry-safe commit
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        conn.close()
        raise

    new_id = conn.execute('SELECT last_insert_rowid()').fetchone()[0]
    conn.close()

    return ApiResponse(data={
        'id': new_id,
        'protect_until': protect,
        'transferred': transferred,
        'transferred_from': transferred_from
    }).model_dump()


@router.post("/records/update")
async def records_update(request: Request):
    """更新记录(电话/抖音号/法人确认)"""
    data = await request.json()
    row_id = data['id']
    conn = get_db()

    if 'phone' in data:
        conn.execute('UPDATE enterprise_records SET phone=? WHERE id=?', (data['phone'], row_id))
    if 'douyin_id' in data:
        conn.execute('UPDATE enterprise_records SET douyin_id=? WHERE id=?', (data['douyin_id'], row_id))
    if 'biz_judgment' in data:
        conn.execute('UPDATE enterprise_records SET biz_judgment=? WHERE id=?', (data['biz_judgment'], row_id))
    if 'legal_phone_confirmed' in data:
        conn.execute('UPDATE enterprise_records SET legal_phone_confirmed=? WHERE id=?',
                     (data['legal_phone_confirmed'], row_id))
    safe_commit(conn)  # retry-safe commit
    conn.close()
    return ApiResponse(data={'ok': True}).model_dump()


@router.post("/records/delete")
async def records_delete(request: Request):
    """批量删除(自动归档 + 更新 dedup 状态)"""
    data = await request.json()
    ids = data.get('ids', [])
    conn = get_db()
    deleted = 0
    for rid in ids:
        row = conn.execute('SELECT * FROM enterprise_records WHERE id=?', (rid,)).fetchone()
        if row:
            _archive_record(conn, row, 'delete')
            company = row['company']
            conn.execute("UPDATE enterprise_dedup SET status='已删除' WHERE company=?", (company,))
        conn.execute('DELETE FROM enterprise_records WHERE id=?', (rid,))
        deleted += 1
    safe_commit(conn)  # retry-safe commit
    conn.close()
    return ApiResponse(data={'deleted': deleted}).model_dump()


# ═══════════════════════════════════════════════════════════════
# 归档 API
# ═══════════════════════════════════════════════════════════════

@router.get("/archive/list")
def archive_list(request: Request, search: str = '', owner: str = ''):
    """归档列表(搜索 + owner 过滤).非管理员只看自己的."""
    user = get_current_user(request)
    is_admin = user.get("role", "") == "admin" if user else False
    conn = get_db()
    uid_str = str(user.get("id", 1)) if user else "1"
    if search:
        like = f'%{search}%'
        if is_admin:
            rows = conn.execute(
                'SELECT * FROM enterprise_archive WHERE company LIKE ? OR phone LIKE ? '
                'OR owner LIKE ? ORDER BY archived_at DESC', (like, like, like)).fetchall()
        else:
            rows = conn.execute(
                'SELECT * FROM enterprise_archive WHERE (company LIKE ? OR phone LIKE ?) '
                'AND owner=? ORDER BY archived_at DESC', (like, like, uid_str)).fetchall()
    elif is_admin and owner:
        rows = conn.execute(
            'SELECT * FROM enterprise_archive WHERE owner=? ORDER BY archived_at DESC', (owner,)).fetchall()
    elif is_admin:
        rows = conn.execute('SELECT * FROM enterprise_archive ORDER BY archived_at DESC').fetchall()
    else:
        rows = conn.execute(
            'SELECT * FROM enterprise_archive WHERE owner=? ORDER BY archived_at DESC', (uid_str,)).fetchall()
    conn.close()
    return ApiResponse(data={'items': [_row_to_dict(r) for r in rows]}).model_dump()


@router.get("/archive/stats")
def archive_stats(request: Request):
    """归档统计.非管理员只看自己的."""
    user = get_current_user(request)
    is_admin = user.get("role", "") == "admin" if user else False
    conn = get_db()
    uid_str = str(user.get("id", 1)) if user else "1"
    if is_admin:
        total = conn.execute('SELECT COUNT(*) FROM enterprise_archive').fetchone()[0]
    else:
        total = conn.execute('SELECT COUNT(*) FROM enterprise_archive WHERE owner=?', (uid_str,)).fetchone()[0]
    by_reason = conn.execute(
        'SELECT archive_reason, COUNT(*) as cnt FROM enterprise_archive GROUP BY archive_reason'
    ).fetchall()
    conn.close()
    return ApiResponse(data={
        'total_archived': total,
        'by_reason': [{r['archive_reason']: r['cnt']} for r in by_reason]
    }).model_dump()


# ═══════════════════════════════════════════════════════════════
# 通知 API
# ═══════════════════════════════════════════════════════════════

@router.get("/notifications")
def notifications(request: Request, owner: str = ''):
    """获取未读通知"""
    user = get_current_user(request)
    uid_str = str(user.get("id", 1)) if user else (owner or "1")
    effective_owner = owner if (user and user.get("role") == "admin") and owner else uid_str
    conn = get_db()
    rows = conn.execute(
        'SELECT id, owner, type, company, related_owner, created_at, read '
        'FROM enterprise_notifications WHERE owner=? AND read=0 ORDER BY id ASC',
        (effective_owner,)
    ).fetchall()
    conn.close()
    return ApiResponse(data={'items': [_row_to_dict(r) for r in rows]}).model_dump()


@router.post("/notifications/mark-read")
async def notifications_mark_read(request: Request):
    """标记通知已读"""
    data = await request.json()
    ids = data.get('ids', [])
    conn = get_db()
    for nid in ids:
        conn.execute('UPDATE enterprise_notifications SET read=1 WHERE id=?', (nid,))
    safe_commit(conn)  # retry-safe commit
    conn.close()
    return ApiResponse(data={'ok': True}).model_dump()
