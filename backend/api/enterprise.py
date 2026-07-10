"""企业查询 — 风鸟搜索 + 法人关联 + 查重 + 导入"""
import json, re, logging
from datetime import datetime, timedelta
from fastapi import APIRouter, Request
from backend.database import get_db
from backend.schemas import ApiResponse, EnterpriseImport
from backend.api.auth import get_current_user

router = APIRouter()
log = logging.getLogger(__name__)

RISKBIRD_BASE = "https://www.riskbird.com"
OFFICIAL_PHONES = {"15113134613", "18911918041"}
PROTECT_DAYS_ENTERPRISE = 20
PROTECT_DAYS_MANUAL = 30


def row_to_dict(row):
    return dict(row) if row else {}


# ── Dedup utils ──
def check_dedup(company_name: str, owner: str = "") -> dict:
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
                pu = datetime.fromisoformat(protect_until)
                if pu > now:
                    if owner and owner == dedup["owner"]:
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
    cursor = conn.execute(
        """INSERT INTO customers (name, phone, company, tags, pool, owner_id, extra_data)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        [body.name, body.phone, body.name, "企业查询", "private", uid, extra],
    )
    customer_id = cursor.lastrowid

    # Insert into enterprise_records
    conn.execute(
        """INSERT INTO enterprise_records (company, phone, address, owner, owner_name, douyin_id, biz_judgment, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        [body.name, body.phone, body.address or "", str(uid),
         owner_name, body.douyin_id or "", body.biz_judgment or "", now],
    )

    # Upsert enterprise_dedup
    existing = conn.execute("SELECT * FROM enterprise_dedup WHERE company=?", [body.name]).fetchone()
    if existing:
        conn.execute(
            "UPDATE enterprise_dedup SET phone=?, status=?, owner=?, protect_until=?, updated_at=? WHERE company=?",
            [body.phone, "跟进中", body.owner_name or "", protect_until, now, body.name],
        )
    else:
        conn.execute(
            """INSERT INTO enterprise_dedup (company, phone, status, owner, created_at, protect_until)
               VALUES (?, ?, ?, ?, ?, ?)""",
            [body.name, body.phone, "跟进中", body.owner_name or "", now, protect_until],
        )

    conn.commit()
    conn.close()
    return ApiResponse(message="已成功导入到客户系统", data={"customer_id": customer_id}).model_dump()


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

    # 1. Dedup check (global — avoid sales collision)
    dedup_result = check_dedup(company_name, owner)

    # 2. Get history
    conn = get_db()
    history = [row_to_dict(r) for r in conn.execute(
        "SELECT * FROM enterprise_records WHERE company LIKE ? ORDER BY created_at DESC LIMIT 5",
        [company_name],
    ).fetchall()]
    conn.close()

    # 3. If blocked by dedup, skip riskbird
    if dedup_result.get("blocked"):
        return ApiResponse(data={
            "name": company_name, "phone": "", "address": "",
            "status": "blocked", "error": "",
            "dedup": dedup_result, "history": history,
            "related": [],
        }).model_dump()

    # 4. Riskbird search using persistent browser context
    phone = ""
    address = ""
    status = "pending"
    search_error = ""
    legal_name = ""
    related = []

    try:
        from backend.api.riskbird_auth import get_logged_context

        ctx, pw = get_logged_context(uid)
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

        # ── Step 4: Navigate to first matching /ent/ detail ──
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
        related = _search_related(page, legal_name)

        return (phone, "", legal_name, related, bool(detail_url))

    except Exception as e:
        log.exception(f"[RB] search exception: {e}")
        return f"风鸟查询异常: {e}"
    finally:
        page.close()


def _search_related(page, legal_name: str):
    """Port of related company search from query.pyw"""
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

        # Extract related company names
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
            for item in (related_data or []):
                related.append({"name": item["name"], "url": item.get("url", "")})
        except Exception:
            pass

    except Exception:
        pass

    return related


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
        "UPDATE enterprise_dedup SET protect_until=?, updated_at=? WHERE company=?",
        [protect_until, now.isoformat(), cust["name"]],
    )
    conn.commit()
    conn.close()
