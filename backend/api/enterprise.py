"""企业查询 — 风鸟搜索 + 法人关联 + 查重 + 导入"""
import json, re, logging
from datetime import datetime, timedelta
from fastapi import APIRouter, Request, HTTPException
from pydantic import BaseModel
from backend.database import get_db, safe_commit
from backend.config import enterprise_protect_days, manual_protect_days
from backend.schemas import ApiResponse, EnterpriseImport
from backend.api.auth import get_current_user

router = APIRouter()
log = logging.getLogger(__name__)

RISKBIRD_BASE = "https://www.riskbird.com"
OFFICIAL_PHONES = {"15113134613", "18911918041"}
PROTECT_DAYS_ENTERPRISE = enterprise_protect_days()
PROTECT_DAYS_MANUAL = manual_protect_days()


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


def row_to_dict(row):
    return dict(row) if row else {}


# ── Pipeline state tracking (in-memory, for progress polling) ──
_pipeline_state: dict = {}

def _init_pipeline(company: str):
    _pipeline_state[company] = [
        {"step": "成功进入", "status": "pending"},
        {"step": "成功搜索", "status": "pending"},
        {"step": "采集数据", "status": "pending"},
        {"step": "查询关联", "status": "pending"},
        {"step": "采集成功", "status": "pending"},
        {"step": "返回数据", "status": "pending"},
    ]

def _update_pipeline(company: str, step_idx: int, status: str, fail_reason: str = ""):
    if company in _pipeline_state and 0 <= step_idx < len(_pipeline_state[company]):
        _pipeline_state[company][step_idx]["status"] = status
        if fail_reason:
            _pipeline_state[company][step_idx]["fail_reason"] = fail_reason

def _get_pipeline(company: str) -> list:
    return _pipeline_state.get(company, [])

def _cleanup_pipeline(company: str):
    _pipeline_state.pop(company, None)


# ── Dedup utils ──
def check_dedup(company_name: str, owner: str = "", uid: int = 0) -> dict:
    conn = get_db()
    # Check enterprise_dedup table
    dedup = conn.execute("SELECT * FROM enterprise_dedup WHERE company=?", [company_name]).fetchone()
    # Check customers table (private + public pool exact match)
    cust = conn.execute("SELECT * FROM customers WHERE name=? AND pool IN ('private','public')", [company_name]).fetchone()
    conn.close()

    result = {"blocked": False, "status": None, "reason": "", "source": "dedup"}
    now = datetime.now()

    if dedup:
        status = dedup["status"]
        if status in ("已成交", "意向成交", "成交中"):
            result.update(blocked=True, status=status, reason=f"该企业已被 {dedup['owner']} 标记为「{status}」，永久保护")
            return result
        if status == "已删除":
            result.update(blocked=False, status="已删除", reason="该企业曾被删除，可重新查询")
            return result
        protect_until = dedup["protect_until"]
        if protect_until:
            try:
                pu = _parse_dt(protect_until)
                if pu and pu > now:
                    is_own = bool(uid and dedup["owner_id"] and uid == dedup["owner_id"]) or (owner and owner == dedup["owner"])
                    if is_own:
                        result.update(blocked=False, status="own", reason="你之前查询过该企业，可直接导入")
                    else:
                        days_left = (pu - now).days
                        result.update(blocked=True, status="protected",
                                       reason=f"该企业在 {protect_until[:10]} 前由 {dedup['owner']} 保护（剩{days_left}天）")
                    return result
            except ValueError:
                pass

    if cust:
        result.update(blocked=False, status="in_crm",
                       reason=f"该企业已在CRM中（{cust['pool']}海），可直接跟进而无需导入",
                       source="customers")

    if not result["status"]:
        result.update(status=None, reason="可跟进")

    return result


# ── Convert lead to customer (one-step import) ──
@router.post("/convert-lead")
def convert_lead(request: Request, body: dict):
    """One-step: save queue result directly to customers table.
    企业关联信息（电话/法人/地址）不写入客户主字段，仅保留在 extra_data 供参考。"""
    user = get_current_user(request)
    uid = user.get("id", 1) if user else 1
    owner_name = user.get("name", "") if user else ""
    lead_id = body.get("lead_id") or 0
    conn = get_db()
    now = datetime.now().isoformat()
    protect_until = (datetime.now() + timedelta(days=PROTECT_DAYS_ENTERPRISE)).isoformat()

    company = body.get("company", "").strip()
    phones = body.get("phones", "") or ""
    source = body.get("source", "风鸟查询")

    # 企业关联数据只存 extra_data，客户主字段不录入
    extra = json.dumps({
        "douyin_id": body.get("douyin_id", ""),
        "xiaohongshu_id": body.get("xiaohongshu_id", ""),
        "wechat_id": body.get("wechat_id", ""),
        "city": body.get("city", ""),
        "company_size": body.get("company_size", ""),
        "gender": body.get("gender", ""),
        "is_decision_maker": body.get("is_decision_maker"),
        "source": source,
        "proficiency": body.get("professional_level", ""),
        "communication_style": body.get("communication_style", ""),
        "needs": body.get("needs", ""),
        "ip_location": body.get("ip_location", ""),
        # 企业关联（参考用）
        "legal_rep": body.get("legal_rep", ""),
        "address": body.get("address", ""),
        "enterprise_phones": phones,
    }, ensure_ascii=False)

    # 三表写入包事务：customers + enterprise_records + enterprise_dedup 任一张失败整体回滚
    conn.execute("BEGIN")
    try:
        # Check existing customer by name — 命中时只补充 extra_data 企业信息，不覆盖已有 company/phone
        existing = conn.execute("SELECT * FROM customers WHERE name = ?", [company]).fetchone()
        if existing:
            customer_id = existing["id"]
            # 合并 extra_data：保留原有字段，企业信息以新值覆盖
            try:
                old_extra = json.loads(existing["extra_data"] or "{}")
            except Exception:
                old_extra = {}
            new_extra = json.loads(extra)
            merged_extra = {**old_extra, **new_extra}
            # 只更新 extra_data / tags / updated_at；不覆盖 company（避免把人物型客户的 company 静默改错）
            conn.execute(
                "UPDATE customers SET tags=?, extra_data=?, updated_at=? WHERE id=?",
                ["企业查询", json.dumps(merged_extra, ensure_ascii=False), now, customer_id],
            )
        else:
            cursor = conn.execute(
                """INSERT INTO customers (name, phone, company, tags, pool, owner_id, extra_data)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                # phone 留空 — 不录入风鸟电话到客户管理
                [company, "", company, "企业查询", "private", uid, extra],
            )
            customer_id = cursor.lastrowid

        # Insert enterprise_records (owner_id=整数 uid 规范归属；lead_id 关联待清洗线索)
        conn.execute(
            """INSERT INTO enterprise_records
               (company, phone, address, owner, owner_name, owner_id, lead_id, douyin_id, biz_judgment, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            [company, phones, body.get("address", "") or "", str(uid), owner_name, uid, lead_id,
             body.get("douyin_id", "") or "", "", now],
        )

        # Upsert enterprise_dedup
        dedup_existing = conn.execute("SELECT * FROM enterprise_dedup WHERE company=?", [company]).fetchone()
        if dedup_existing:
            conn.execute(
                "UPDATE enterprise_dedup SET phone=?, status=?, owner=?, owner_id=?, protect_until=?, updated_at=? WHERE company=?",
                [phones, "跟进中", owner_name, uid, protect_until, now, company],
            )
        else:
            conn.execute(
                """INSERT INTO enterprise_dedup (company, phone, status, owner, owner_id, created_at, protect_until)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                [company, phones, "跟进中", owner_name, uid, now, protect_until],
            )

        # 若来自待清洗线索，标记该线索已转换，避免重复处理
        if lead_id:
            conn.execute(
                "UPDATE leads SET status='converted', updated_at=CURRENT_TIMESTAMP WHERE id=?",
                [lead_id],
            )

        safe_commit(conn)  # retry-safe commit (handles AI write-back collisions)
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        conn.close()
        raise

    conn.close()
    return ApiResponse(
        message="已导入到客户管理",
        data={"success": True, "customer_id": customer_id, "customer_name": company},
    ).model_dump()


# ── Import ──
@router.post("/import")
def import_enterprise(request: Request, body: EnterpriseImport):
    user = get_current_user(request)
    uid = user.get("id", 1) if user else 1
    owner_name = user.get("name", body.owner_name or "") if user else (body.owner_name or "")
    conn = get_db()
    now = datetime.now().isoformat()
    protect_until = (datetime.now() + timedelta(days=PROTECT_DAYS_ENTERPRISE)).isoformat()

    # Insert into customers
    extra = json.dumps({
        "douyin_id": body.douyin_id,
        "source": "企业查询",
        "biz_judgment": body.biz_judgment,
    }, ensure_ascii=False)

    # 三表写入包事务
    conn.execute("BEGIN")
    try:
        cursor = conn.execute(
            """INSERT INTO customers (name, phone, company, tags, pool, owner_id, extra_data)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            [body.name, body.phone, body.name, "企业查询", "private", uid, extra],
        )
        customer_id = cursor.lastrowid

        # Insert into enterprise_records (owner_id=整数 uid 规范归属)
        conn.execute(
            """INSERT INTO enterprise_records
               (company, phone, address, owner, owner_name, owner_id, douyin_id, biz_judgment, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            [body.name, body.phone, body.address or "", str(uid), owner_name, uid,
             body.douyin_id or "", body.biz_judgment or "", now],
        )

        # Upsert enterprise_dedup
        existing = conn.execute("SELECT * FROM enterprise_dedup WHERE company=?", [body.name]).fetchone()
        if existing:
            conn.execute(
                "UPDATE enterprise_dedup SET phone=?, status=?, owner=?, owner_id=?, protect_until=?, updated_at=? WHERE company=?",
                [body.phone, "跟进中", body.owner_name or "", uid, protect_until, now, body.name],
            )
        else:
            conn.execute(
                """INSERT INTO enterprise_dedup (company, phone, status, owner, owner_id, created_at, protect_until)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                [body.name, body.phone, "跟进中", body.owner_name or "", uid, now, protect_until],
            )

        safe_commit(conn)  # retry-safe commit
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        conn.close()
        raise

    conn.close()
    return ApiResponse(message="已成功导入到客户系统", data={"customer_id": customer_id}).model_dump()


# ── Save search result (for Electron local search) ──
@router.post("/save-search-result")
def save_search_result(request: Request, body: dict):
    """Electron 本地搜索完成后保存结果到 enterprise_records 表。
    body: {company, phones, address, legal_rep, related, ...}
    """
    user = get_current_user(request)
    uid = user.get("id", 1) if user else 1
    owner_name = user.get("name", "") if user else ""
    conn = get_db()
    now = datetime.now().isoformat()
    protect_until = (datetime.now() + timedelta(days=PROTECT_DAYS_ENTERPRISE)).isoformat()

    company = (body.get("company") or "").strip()
    phones = body.get("phones") or []
    if isinstance(phones, list):
        phones = "\n".join(phones)
    address = body.get("address") or ""

    # enterprise_records + enterprise_dedup 两表写入包事务（owner_id=整数 uid 规范归属）
    conn.execute("BEGIN")
    try:
        conn.execute(
            """INSERT INTO enterprise_records
               (company, phone, address, owner, owner_name, owner_id, biz_judgment, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            [company, phones, address, str(uid), owner_name, uid, "", now],
        )

        # Upsert enterprise_dedup
        existing = conn.execute("SELECT * FROM enterprise_dedup WHERE company=?", [company]).fetchone()
        if existing:
            conn.execute(
                "UPDATE enterprise_dedup SET phone=?, owner=?, owner_id=?, updated_at=? WHERE company=?",
                [phones, owner_name, uid, now, company],
            )
        else:
            conn.execute(
                """INSERT INTO enterprise_dedup (company, phone, status, owner, owner_id, created_at, protect_until)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                [company, phones, "跟进中", owner_name, uid, now, protect_until],
            )

        safe_commit(conn)  # retry-safe commit
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        conn.close()
        raise

    record_id = conn.execute(
        "SELECT id FROM enterprise_records WHERE company=? ORDER BY id DESC LIMIT 1", [company]
    ).fetchone()
    conn.close()

    return ApiResponse(
        message="搜索结果已保存",
        data={"saved": True, "record_id": record_id["id"] if record_id else None},
    ).model_dump()


# ── Pipeline status endpoint ──
@router.get("/pipeline/{company_name}")
def get_pipeline(company_name: str):
    """Get pipeline progress for a company search."""
    return ApiResponse(data={"company": company_name, "pipeline": _get_pipeline(company_name)}).model_dump()


# ── Search (original qry.pyw rb_search_and_extract port) ──
@router.post("/search")
def search_enterprise(request: Request, body: dict):
    """搜索企业信息 — 严格按原程序逻辑"""
    company_name = body.get("company_name", "").strip()
    if not company_name:
        return {"code": 4000, "message": "请输入企业名称", "data": None}

    user = get_current_user(request)
    uid = user.get("id", 1) if user else 1
    owner = user.get("name", body.get("owner_name", "")) if user else body.get("owner_name", "")

    # Init pipeline
    _init_pipeline(company_name)

    # 1. Dedup check (global — avoid sales collision)
    dedup_result = check_dedup(company_name, owner, uid)

    # 2. Get history
    conn = get_db()
    history = [row_to_dict(r) for r in conn.execute(
        "SELECT * FROM enterprise_records WHERE company LIKE ? ORDER BY created_at DESC LIMIT 5",
        [company_name],
    ).fetchall()]
    conn.close()

    # 3. If blocked by dedup, skip riskbird
    if dedup_result.get("blocked"):
        _update_pipeline(company_name, 0, "failed", dedup_result.get("reason", ""))
        return ApiResponse(data={
            "name": company_name, "phone": "", "address": "",
            "status": "blocked", "error": "",
            "dedup": dedup_result, "history": history,
            "related": [],
            "pipeline": _get_pipeline(company_name),
        }).model_dump()

    # 4. Riskbird search using persistent browser context
    phone = ""
    address = ""
    status = "pending"
    search_error = ""
    legal_name = ""
    related = []

    try:
        from backend.api.riskbird_auth import get_logged_context, get_riskbird_config

        config = get_riskbird_config(uid)
        ctx, pw = get_logged_context(
            uid,
            headless=config.get("headless", True),
            show_browser=config.get("show_browser", True),
        )
        try:
            result = _rb_search(ctx, company_name)
            if isinstance(result, str):
                search_error = result
                status = "error"
            else:
                phone, address, legal_name, related, detail_ok = result
                status = "success" if detail_ok else "partial"
                if not phone and not detail_ok:
                    search_error = "风鸟未收录该企业"
        finally:
            ctx.close()
            pw.stop()
    except Exception as e:
        search_error = f"风鸟查询失败: {e}"
        status = "error"

    return ApiResponse(data={
        "name": company_name, "phone": phone, "address": address,
        "status": status, "error": search_error,
        "legal_name": legal_name, "related": related,
        "dedup": dedup_result, "history": history,
        "pipeline": _get_pipeline(company_name),
    }).model_dump()


def _rb_search(ctx, company: str):
    """
    Port of query.pyw rb_search_and_extract().
    Returns: (phone, address, legal_name, related_companies, detail_found)
    """
    page = ctx.new_page()
    try:
        log.info(f"[RB] search: {company[:30]}")

        # ── Step 1: Go to homepage ──
        page.goto(RISKBIRD_BASE, wait_until="domcontentloaded", timeout=10000)
        page.wait_for_timeout(2000)

        # ── Step 2: Close popups ──
        for btn_text in ["知道了", "确定", "关闭", "X"]:
            try:
                btn = page.locator(f'button:has-text("{btn_text}"), span:has-text("{btn_text}")').first
                if btn.count() > 0 and btn.is_visible():
                    btn.click()
                    page.wait_for_timeout(200)
            except Exception:
                pass

        # Pipeline: step 0 - 成功进入
        _update_pipeline(company, 0, "done")

        # ── Step 3: Find search box ──
        search_input = None
        for sel in [
            'input[placeholder*="搜索"]', 'input[type="search"]', 'input[placeholder*="公司"]',
            'input[name*="search"]', 'input[name*="keyword"]', 'input[name*="key"]',
            'input[id*="search"]', 'input[id*="keyword"]',
        ]:
            try:
                el = page.locator(sel).first
                if el.count() > 0 and el.is_visible():
                    search_input = el
                    break
            except Exception:
                continue
        if not search_input:
            all_inputs = page.locator("input")
            for i in range(min(all_inputs.count(), 20)):
                inp = all_inputs.nth(i)
                try:
                    if inp.is_visible():
                        search_input = inp
                        break
                except Exception:
                    continue
        if not search_input:
            _update_pipeline(company, 1, "failed", "风鸟搜索框未找到")
            return "风鸟搜索框未找到"

        search_input.click()
        search_input.fill("")
        page.wait_for_timeout(200)
        search_input.fill(company)
        page.keyboard.press("Enter")
        page.wait_for_timeout(1500)

        # If URL didn't change, try clicking search button
        if page.url.rstrip("/") == RISKBIRD_BASE.rstrip("/"):
            for btn_sel in [
                'button:has-text("搜索")', 'button[type="submit"]',
                'span:has-text("搜索")', '.search-btn', '[class*="search"]',
            ]:
                try:
                    btn = page.locator(btn_sel).first
                    if btn.count() > 0 and btn.is_visible():
                        btn.click()
                        page.wait_for_timeout(1500)
                        break
                except Exception:
                    continue

        # Wait for /ent/ results
        try:
            page.wait_for_selector('a[href*="/ent/"]', timeout=8000)
        except Exception:
            pass

        _update_pipeline(company, 1, "done")

        # ── Step 4: Navigate to first matching /ent/ detail ──
        _update_pipeline(company, 2, "active")
        detail_url = ""
        try:
            links_data = page.evaluate("""() => {
                const links = document.querySelectorAll('a[href*="/ent/"]');
                return Array.from(links).slice(0, 10).map(a => ({
                    text: (a.textContent || '').trim(),
                    href: a.getAttribute('href') || ''
                }));
            }""")
            for item in (links_data or []):
                txt, href = item["text"], item["href"]
                if len(txt) >= 4 and "会员" not in txt and "中心" not in txt:
                    detail_url = href
                    break
        except Exception:
            pass

        if not detail_url:
            try:
                page.wait_for_selector('a[href*="/ent/"]', timeout=8000)
                links_data = page.evaluate("""() => {
                    const links = document.querySelectorAll('a[href*="/ent/"]');
                    return Array.from(links).slice(0, 10).map(a => ({
                        text: (a.textContent || '').trim(),
                        href: a.getAttribute('href') || ''
                    }));
                }""")
                for item in (links_data or []):
                    txt, href = item["text"], item["href"]
                    if len(txt) >= 4 and "会员" not in txt and "中心" not in txt:
                        detail_url = href
                        break
            except Exception:
                pass

        if detail_url:
            if not detail_url.startswith("http"):
                detail_url = RISKBIRD_BASE.rstrip("/") + "/" + detail_url.lstrip("/")
            page.goto(detail_url, wait_until="commit", timeout=10000)

        # If still no detail page found
        if "/ent/" not in page.url and "/detail/" not in page.url:
            page_text = page.content()
            if company[:4] not in page_text:
                _update_pipeline(company, 1, "failed", "风鸟未收录该企业")
                return "风鸟未收录该企业"

        # ── Step 5: Extract phones ──
        phones = []
        try:
            js_phones = page.evaluate("""() => {
                const phoneRegex = /1[3-9]\\d{9}/g;
                const phoneLabelRe = /电话|联系|手机|热线|传真|Tel|Phone|Contact|座机/;
                const excludeSel = ['header', 'nav', 'footer', 'aside',
                    '[class*="user"]', '[class*="profile"]', '[class*="account"]',
                    '[class*="sidebar"]', '[class*="header"]', '[class*="nav"]',
                    '[class*="footer"]', '[id*="user"]', '[id*="profile"]',
                    '[class*="login"]', '[class*="top"]', '[class*="menu"]'];
                const skipTags = {'SCRIPT':1, 'STYLE':1, 'NOSCRIPT':1, 'IFRAME':1, 'SVG':1};
                const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                const ph = new Set();
                let node;
                while (node = walker.nextNode()) {
                    let el = node.parentElement;
                    if (!el || skipTags[el.tagName]) continue;
                    let excluded = false, hasPhoneLabel = false, ancestor = el;
                    while (ancestor && ancestor !== document.body) {
                        if (ancestor.tagName in skipTags) { excluded = true; break; }
                        for (const sel of excludeSel) {
                            try { if (ancestor.matches(sel)) { excluded = true; break; } } catch(_) {}
                        }
                        if (excluded) break;
                        try { if (getComputedStyle(ancestor).display === 'none') { excluded = true; break; } } catch(_) {}
                        if (!hasPhoneLabel) {
                            try { if (phoneLabelRe.test(ancestor.textContent || '')) hasPhoneLabel = true; } catch(_) {}
                        }
                        ancestor = ancestor.parentElement;
                    }
                    if (excluded || !hasPhoneLabel) continue;
                    const text = (node.textContent || '').replace(/[- ]/g, '');
                    const matches = text.match(phoneRegex);
                    if (matches) matches.forEach(p => ph.add(p));
                }
                return Array.from(ph);
            }""")
            phones = [p for p in (js_phones or []) if p not in OFFICIAL_PHONES]
        except Exception:
            pass

        phone = phones[0] if phones else ""

        # Pipeline: step 2 - 采集数据 done
        _update_pipeline(company, 2, "done")

        # ── Step 6: Extract legal representative ──
        legal_name = ""
        page_text = page.content()
        try:
            legal_raw = page.evaluate("""() => {
                const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                let node;
                while (node = walker.nextNode()) {
                    if (node.textContent.includes('法定代表人')) {
                        let el = node.parentElement;
                        for (let d=0; d<8 && el && el!==document.body; d++) {
                            const t = el.innerText || '';
                            if (t.includes('法定代表人')) {
                                const rest = t.replace('法定代表人','');
                                if (/[\\u4e00-\\u9fff]{2,4}/.test(rest)) return t;
                            }
                            el = el.parentElement;
                        }
                        return node.parentElement.innerText || '';
                    }
                }
                return '';
            }""")
            if legal_raw:
                for pat in [
                    r'法定代表\s*人?\s*[：:：\s]*([一-鿿]{2,4})',
                    r'法定代表\s*人?\s*[：:：\s]*([一-鿿a-zA-Z·]{2,10})',
                ]:
                    m = re.search(pat, legal_raw)
                    if m:
                        legal_name = m.group(1)
                        break
            if not legal_name:
                m = re.search(r'法定代表\s*人?\s*[：:]\s*([一-鿿]{2,4})', page_text)
                if m:
                    legal_name = m.group(1)
        except Exception:
            pass

        # ── Step 7: Related companies (法人关联) ──
        _update_pipeline(company, 3, "active")
        related = _search_related(page, legal_name)
        _update_pipeline(company, 3, "done")

        # Pipeline: step 4 - 采集成功, step 5 - 返回数据
        _update_pipeline(company, 4, "done")
        _update_pipeline(company, 5, "done")

        return (phone, "", legal_name, related, bool(detail_url))

    except Exception as e:
        log.exception(f"[RB] search exception: {e}")
        _update_pipeline(company, 1, "failed", str(e)[:60]) if isinstance(e, Exception) else None
        return f"风鸟查询异常: {e}"
    finally:
        page.close()


def _search_related(page, legal_name: str):
    """Enhanced related company search — visits each detail page for phone/relation/legal data."""
    related = []
    if not legal_name:
        return related

    try:
        # Wait for AJAX
        page.wait_for_timeout(2000)
        has_btn = False
        for needle in ["关联企业>", "关联企业 >", "关联企业"]:
            try:
                el = page.locator(f'text="{needle}"').first
                if el.count() > 0 and el.is_visible():
                    has_btn = True
                    break
            except Exception:
                continue
        if not has_btn:
            try:
                person_links = page.locator('a[href*="/person/"]')
                for i in range(min(person_links.count(), 5)):
                    if "关联" in (person_links.nth(i).inner_text() or ""):
                        has_btn = True
                        break
            except Exception:
                pass

        if not has_btn:
            return related

        page.wait_for_timeout(3000)
        nav_ok = False

        # Try to click "关联企业>"
        for needle in ["关联企业>", "关联企业 >", "关联企业"]:
            try:
                el = page.locator(f'text="{needle}"').first
                if el.count() > 0:
                    el.click()
                    page.wait_for_load_state("domcontentloaded", timeout=3000)
                    nav_ok = True
                    break
            except Exception:
                continue

        if not nav_ok:
            return related

        # Extract related company names and URLs
        try:
            related_data = page.evaluate("""() => {
                const links = document.querySelectorAll('a');
                const names = [];
                for (const a of links) {
                    const t = (a.textContent || '').trim();
                    const h = a.getAttribute('href') || '';
                    if (t.length >= 4 && (h.includes('/ent/') || h.includes('/person/'))) {
                        if (!['登录','注册','搜索','联系我们','首页','会员'].includes(t)) {
                            names.push({name: t, url: h});
                            if (names.length >= 10) break;
                        }
                    }
                }
                return names;
            }""")
        except Exception:
            related_data = []

        # For each related company, visit detail page for extra data
        for item in (related_data or []):
            entry = {
                "name": item.get("name", ""),
                "relation": "",
                "phone": "",
                "legal_person": "",
                "url": item.get("url", ""),
            }
            detail_page = None
            try:
                # Resolve URL
                detail_url = item.get("url", "")
                if not detail_url.startswith("http"):
                    detail_url = RISKBIRD_BASE.rstrip("/") + "/" + detail_url.lstrip("/")

                detail_page = page.context.new_page()
                detail_page.goto(detail_url, wait_until="commit", timeout=8000)
                detail_page.wait_for_timeout(1500)

                # Extract relation label (look for 股东/投资/法人/控股 etc near company name)
                try:
                    rel_text = detail_page.evaluate("""() => {
                        const keywords = ['股东','投资','法人','控股','子公司','母公司','分支机构','高管','监事','董事','实际控制','受益所有人'];
                        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                        let node;
                        while (node = walker.nextNode()) {
                            const t = node.textContent || '';
                            for (const kw of keywords) {
                                if (t.includes(kw)) return t.trim().substring(0, 50);
                            }
                        }
                        return '';
                    }""")
                    if rel_text:
                        # Try to extract just the relation keyword
                        for kw in ["股东", "投资", "法人", "控股", "子公司", "母公司", "分支机构", "高管", "监事", "董事", "实际控制", "受益所有人"]:
                            if kw in rel_text:
                                entry["relation"] = kw
                                break
                        if not entry["relation"]:
                            entry["relation"] = rel_text[:10]
                except Exception:
                    pass

                # Extract phone from detail page
                try:
                    p = _extract_phones_from_page(detail_page)
                    if p:
                        entry["phone"] = p[0] if isinstance(p, list) else str(p)
                except Exception:
                    pass

                # Extract legal person
                try:
                    legal = detail_page.evaluate("""() => {
                        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                        let node;
                        while (node = walker.nextNode()) {
                            if ((node.textContent || '').includes('法定代表人')) {
                                const el = node.parentElement;
                                if (!el) continue;
                                const t = (el.innerText || el.textContent || '').replace('法定代表人','').trim();
                                const m = t.match(/[\\u4e00-\\u9fff]{2,4}/);
                                if (m) return m[0];
                            }
                        }
                        return '';
                    }""")
                    if legal:
                        entry["legal_person"] = legal
                except Exception:
                    pass

            except Exception as e:
                log.warning(f"[RB] related detail failed for {item.get('name','')}: {e}")
            finally:
                if detail_page:
                    try:
                        detail_page.close()
                    except Exception:
                        pass

            related.append(entry)

    except Exception:
        pass

    return related


def _extract_phones_from_page(page) -> list:
    """Extract phone numbers from a page, excluding official numbers."""
    phones = []
    try:
        js_phones = page.evaluate("""() => {
            const phoneRegex = /1[3-9]\\d{9}/g;
            const phoneLabelRe = /电话|联系|手机|热线|传真|Tel|Phone|Contact|座机/;
            const excludeSel = ['header', 'nav', 'footer', 'aside',
                '[class*="user"]', '[class*="profile"]', '[class*="account"]',
                '[class*="sidebar"]', '[class*="header"]', '[class*="nav"]',
                '[class*="footer"]', '[id*="user"]', '[id*="profile"]',
                '[class*="login"]', '[class*="top"]', '[class*="menu"]'];
            const skipTags = {'SCRIPT':1, 'STYLE':1, 'NOSCRIPT':1, 'IFRAME':1, 'SVG':1};
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            const ph = new Set();
            let node;
            while (node = walker.nextNode()) {
                let el = node.parentElement;
                if (!el || skipTags[el.tagName]) continue;
                let excluded = false, hasPhoneLabel = false, ancestor = el;
                while (ancestor && ancestor !== document.body) {
                    if (ancestor.tagName in skipTags) { excluded = true; break; }
                    for (const sel of excludeSel) {
                        try { if (ancestor.matches(sel)) { excluded = true; break; } } catch(_) {}
                    }
                    if (excluded) break;
                    try { if (getComputedStyle(ancestor).display === 'none') { excluded = true; break; } } catch(_) {}
                    if (!hasPhoneLabel) {
                        try { if (phoneLabelRe.test(ancestor.textContent || '')) hasPhoneLabel = true; } catch(_) {}
                    }
                    ancestor = ancestor.parentElement;
                }
                if (excluded || !hasPhoneLabel) continue;
                const text = (node.textContent || '').replace(/[- ]/g, '');
                const matches = text.match(phoneRegex);
                if (matches) matches.forEach(p => ph.add(p));
            }
            return Array.from(ph);
        }""")
        phones = [p for p in (js_phones or []) if p not in OFFICIAL_PHONES]
    except Exception:
        pass
    return phones


# ── Update protection on follow-up ──
def update_protection_on_followup(customer_id: int):
    """When a follow-up record is created/updated for a customer, reset the protection period."""
    conn = get_db()
    cust = conn.execute("SELECT name, owner_id FROM customers WHERE id=?", [customer_id]).fetchone()
    if not cust:
        conn.close()
        return
    # Update enterprise_dedup protection
    now = datetime.now()
    protect_until = (now + timedelta(days=PROTECT_DAYS_MANUAL)).isoformat()
    conn.execute(
        "UPDATE enterprise_dedup SET protect_until=?, owner_id=?, updated_at=? WHERE company=?",
        [protect_until, cust.get("owner_id") or 0, now.isoformat(), cust["name"]],
    )
    safe_commit(conn)  # retry-safe commit
    conn.close()


# ── 全局去重查询（企业查询页面前置查重） ──

class DedupCheckRequest(BaseModel):
    company_name: str = ""


@router.post("/dedup-check")
def dedup_check(request: Request, body: DedupCheckRequest):
    """按公司名全局去重：查 leads(待清洗) + customers(客户管理+公海池) + enterprise_dedup。
    返回所有命中记录，前端据此弹确认/阻止/提供捡回按钮。"""
    user = get_current_user(request)
    uid = user.get("id", 1) if user else 1
    owner_name = user.get("name", "") if user else ""
    company = (body.company_name or "").strip()
    if not company:
        return ApiResponse(data={"hits": [], "can_query": True}, message="公司名不能为空").model_dump()

    conn = get_db()
    hits = []

    # 1) leads 表（待清洗）— 所有用户的
    lead_rows = conn.execute(
        "SELECT l.id, l.company, l.phones, l.status, l.source, l.created_at, "
        "u.name as owner_name, l.owner_id "
        "FROM leads l LEFT JOIN users u ON l.owner_id = u.id "
        "WHERE l.company = ? AND l.status = 'pending'",
        [company],
    ).fetchall()
    for r in lead_rows:
        rd = dict(r)
        hits.append({
            "source": "leads_pending",
            "source_label": "待清洗",
            "company": rd["company"],
            "owner_id": rd["owner_id"],
            "owner_name": rd.get("owner_name") or f"用户{rd.get('owner_id', '?')}",
            "created_at": rd["created_at"],
            "status": rd["status"],
            "phones": rd.get("phones", "") or "",
            "is_own": rd.get("owner_id") == uid,
            "is_claimable": False,
        })

    # 2) customers 表 — 私海（别人名下的）
    private_rows = conn.execute(
        "SELECT c.id, c.name, c.phone, c.pool, c.created_at, c.owner_id, "
        "u.name as owner_name "
        "FROM customers c LEFT JOIN users u ON c.owner_id = u.id "
        "WHERE c.name = ? AND c.pool = 'private'",
        [company],
    ).fetchall()
    for r in private_rows:
        rd = dict(r)
        hits.append({
            "source": "customers_private",
            "source_label": "客户管理（私海）",
            "company": rd["name"],
            "owner_id": rd["owner_id"],
            "owner_name": rd.get("owner_name") or f"用户{rd.get('owner_id', '?')}",
            "created_at": rd["created_at"],
            "status": "private",
            "phones": rd.get("phone", "") or "",
            "is_own": rd.get("owner_id") == uid,
            "is_claimable": False,
        })

    # 3) customers 表 — 公海池（可捡回）
    public_rows = conn.execute(
        "SELECT c.id, c.name, c.phone, c.pool, c.created_at, c.owner_id, "
        "u.name as owner_name "
        "FROM customers c LEFT JOIN users u ON c.owner_id = u.id "
        "WHERE c.name = ? AND c.pool = 'public'",
        [company],
    ).fetchall()
    for r in public_rows:
        rd = dict(r)
        hits.append({
            "source": "customers_public",
            "source_label": "公海池（可捡回）",
            "company": rd["name"],
            "owner_id": rd["owner_id"],
            "owner_name": rd.get("owner_name") or "公海",
            "created_at": rd["created_at"],
            "status": "public",
            "phones": rd.get("phone", "") or "",
            "is_own": False,
            "is_claimable": True,  # 公海池可直接捡回到当前用户名下
            "customer_id": rd["id"],
        })

    # 4) enterprise_dedup 表（保护期内的）
    dedup_rows = conn.execute(
        "SELECT * FROM enterprise_dedup WHERE company=?",
        [company],
    ).fetchall()
    now = datetime.now()
    for r in dedup_rows:
        rd = dict(r)
        protect_until = rd.get("protect_until")
        still_protected = False
        if protect_until:
            try:
                pu = _parse_dt(protect_until)
                still_protected = bool(pu and pu > now)
            except ValueError:
                pass
        if still_protected and rd.get("status") not in ("已成交", "意向成交", "成交中"):
            dedup_owner_id = rd.get("owner_id") or 0
            is_own = bool(uid and dedup_owner_id and uid == dedup_owner_id) or (rd.get("owner") or "") == owner_name
            hits.append({
                "source": "enterprise_dedup",
                "source_label": "企业去重表（保护中）",
                "company": rd["company"],
                "owner_id": dedup_owner_id or None,
                "owner_name": rd.get("owner") or "",
                "created_at": rd.get("created_at"),
                "status": rd.get("status", ""),
                "phones": rd.get("phone", "") or "",
                "is_own": is_own,
                "is_claimable": False,
                "protect_until": protect_until,
            })

    conn.close()

    can_query = len(hits) == 0
    has_claimable = any(h["is_claimable"] for h in hits)

    return ApiResponse(data={
        "hits": hits,
        "can_query": can_query,
        "has_claimable": has_claimable,
        "hit_count": len(hits),
    }, message=f"查重完成，{'无命中，可继续查询' if can_query else f'命中 {len(hits)} 条记录'}").model_dump()


@router.post("/claim-from-public")
def claim_from_public(request: Request, body: dict):
    """从公海池捡回一条记录到当前用户私海。"""
    user = get_current_user(request)
    if not user:
        raise HTTPException(status_code=403, detail="未登录")
    uid = user.get("id", 1)
    customer_id = body.get("customer_id")
    if not customer_id:
        raise HTTPException(status_code=400, detail="缺少 customer_id")

    conn = get_db()
    cust = conn.execute("SELECT * FROM customers WHERE id=?", [customer_id]).fetchone()
    if not cust:
        conn.close()
        raise HTTPException(status_code=404, detail="记录不存在")

    if dict(cust).get("pool") != "public":
        conn.close()
        raise HTTPException(status_code=400, detail="该记录不在公海池中")

    now = datetime.now().isoformat()
    conn.execute(
        "UPDATE customers SET pool='private', owner_id=?, updated_at=? WHERE id=?",
        [uid, now, customer_id],
    )
    safe_commit(conn)  # retry-safe commit
    conn.close()
    return ApiResponse(message="已从公海池捡回到你的名下", data={"customer_id": customer_id}).model_dump()
