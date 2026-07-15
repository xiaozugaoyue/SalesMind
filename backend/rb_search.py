"""风鸟搜索 CLI — Electron 调用此脚本，传入公司名，返回 JSON 结果"""
import sys, json, os, re

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
RISKBIRD_BASE = "https://www.riskbird.com"
OFFICIAL_PHONES = {"15113134613", "18911918041"}


def search(company_name: str):
    """Search riskbird and return structured data. 100% ported from query.pyw rb_search_and_extract."""
    from playwright.sync_api import sync_playwright

    # Try to find Edge or Chromium
    edge_paths = [
        r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
        r'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
    ]
    executable_path = None
    for p in edge_paths:
        if os.path.exists(p): executable_path = p; break

    pw = sync_playwright().start()
    launch_args = {
        "headless": False,
        "args": ["--disable-blink-features=AutomationControlled", "--no-sandbox", "--disable-gpu"],
    }
    if executable_path:
        launch_args["executable_path"] = executable_path

    browser = pw.chromium.launch(**launch_args)

    # Use persistent profile for cookies
    profile_dir = os.path.join(SCRIPT_DIR, '..', '.browser_profile')
    os.makedirs(profile_dir, exist_ok=True)

    ctx = browser.new_context()
    # Load saved cookies
    cookie_file = os.path.join(profile_dir, 'riskbird_cookies.json')
    if os.path.exists(cookie_file):
        try:
            with open(cookie_file, 'r') as f:
                cookies = json.load(f)
            ctx.add_cookies(cookies)
        except: pass

    page = ctx.new_page()
    result = None
    try:
        # Step 1: Goto homepage
        page.goto(RISKBIRD_BASE, wait_until='domcontentloaded', timeout=10000)
        page.wait_for_timeout(2000)

        # Close popups
        for btn_text in ['知道了', '确定', '关闭', 'X']:
            try:
                btn = page.locator(f'button:has-text("{btn_text}"), span:has-text("{btn_text}")').first
                if btn.is_visible(): btn.click(); page.wait_for_timeout(200)
            except: pass

        # Find search input
        search_input = None
        for sel in ['input[placeholder*="搜索"]', 'input[type="search"]', 'input[placeholder*="公司"]',
                     'input[name*="search"]', 'input[name*="keyword"]', 'input[id*="search"]']:
            try:
                el = page.locator(sel).first
                if el.count() > 0 and el.is_visible(): search_input = el; break
            except: continue
        if not search_input:
            all_inputs = page.locator('input')
            for i in range(min(all_inputs.count(), 20)):
                try:
                    if all_inputs.nth(i).is_visible(): search_input = all_inputs.nth(i); break
                except: continue
        if not search_input:
            result = {"success": False, "error": "未找到搜索框"}
            return

        search_input.click(); search_input.fill(''); page.wait_for_timeout(200)
        search_input.fill(company_name); page.keyboard.press('Enter')
        page.wait_for_timeout(1500)

        # Fallback: click search button
        cur_url = page.url
        if cur_url.rstrip('/') == RISKBIRD_BASE.rstrip('/'):
            for btn_sel in ['button:has-text("搜索")', 'button[type="submit"]', 'span:has-text("搜索")']:
                try:
                    btn = page.locator(btn_sel).first
                    if btn.count() > 0 and btn.is_visible(): btn.click(); page.wait_for_timeout(1500); break
                except: continue

        try: page.wait_for_selector('a[href*="/ent/"]', timeout=8000)
        except: pass

        # Get first detail link and navigate
        links_data = page.evaluate("""() => {
            const links = document.querySelectorAll('a[href*="/ent/"]');
            return Array.from(links).slice(0, 10).map(a => ({
                text: (a.textContent || '').trim(), href: a.getAttribute('href') || ''
            }));
        }""")

        detail_url = ''
        for item in (links_data or []):
            txt, href = item['text'], item['href']
            if len(txt) >= 4 and '会员' not in txt and '中心' not in txt and not detail_url:
                detail_url = href

        if detail_url:
            if not detail_url.startswith('http'):
                detail_url = RISKBIRD_BASE.rstrip('/') + '/' + detail_url.lstrip('/')
            page.goto(detail_url, wait_until='commit', timeout=10000)
        else:
            try:
                page.wait_for_selector('a[href*="/ent/"]', timeout=8000)
                links_data = page.evaluate("""() => {
                    const links = document.querySelectorAll('a[href*="/ent/"]');
                    return Array.from(links).slice(0, 10).map(a => ({
                        text: (a.textContent || '').trim(), href: a.getAttribute('href') || ''
                    }));
                }""")
                for item in (links_data or []):
                    if len(item['text']) >= 4:
                        href = item['href']
                        if not href.startswith('http'): href = RISKBIRD_BASE.rstrip('/') + '/' + href.lstrip('/')
                        page.goto(href, wait_until='commit', timeout=15000)
                        detail_url = href
                        break
            except: pass

        # Check if we're on a detail page
        if '/ent/' not in page.url and '/detail/' not in page.url:
            page_text = page.content()
            if company_name[:4] not in page_text:
                result = {"success": True, "data": {"company": company_name, "phones": [], "legal_rep": "", "related": []}}
                return

        # Click "更多" to expand
        try:
            btn = page.locator('text=更多').first
            if btn: btn.click()
        except: pass

        # Extract phones (TreeWalker + phone label detection)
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
            const phones = new Set();
            let node;
            while (node = walker.nextNode()) {
                let el = node.parentElement;
                if (!el || skipTags[el.tagName]) continue;
                let excluded = false, hasPhoneLabel = false;
                let ancestor = el;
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
                if (matches) matches.forEach(p => phones.add(p));
            }
            return Array.from(phones);
        }""")
        phones = [p for p in (js_phones or []) if p not in OFFICIAL_PHONES]

        # Extract legal rep (TreeWalker + multi-strategy regex)
        legal_name = ''
        page_text = page.content()
        try:
            legal_raw = page.evaluate("""() => {
                const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                let node;
                while (node = walker.nextNode()) {
                    if ((node.textContent||'').includes('法定代表人')) {
                        let el = node.parentElement;
                        for (let d=0; d<8 && el && el!==document.body; d++) {
                            const txt = el.innerText || '';
                            if (txt.includes('法定代表人')) {
                                const rest = txt.replace('法定代表人','');
                                if (/[\\u4e00-\\u9fff]{2,4}/.test(rest)) return txt;
                            }
                            el = el.parentElement;
                        }
                        return node.parentElement.innerText || '';
                    }
                }
                return '';
            }""")
            if legal_raw:
                for pat in [r'法定代表\s*人?\s*[：:：\s]*([一-鿿]{2,4})',
                             r'法定代表\s*人?\s*[：:：\s]*([一-鿿a-zA-Z·]{2,10})']:
                    m = re.search(pat, legal_raw)
                    if m: legal_name = m.group(1); break
            if not legal_name:
                m = re.search(r'法定代表\s*人?\s*[：:]\s*([一-鿿]{2,4})', page_text)
                if m: legal_name = m.group(1)
            if not legal_name:
                m = re.search(r'法定代表\s*人?\s*[：:：\s]*([一-鿿]{2,4})', page_text)
                if m: legal_name = m.group(1)
            # Fallback: /person/ links
            if not legal_name:
                exclude = {'登录','注册','搜索','查看更多','联系我们','首页','会员','个人中心','退出登录','下载报告','关注','更多'}
                candidates = page.evaluate("""() => {
                    const main = document.querySelector('main, article, [class*="content"], [class*="detail"]') || document.body;
                    const links = main.querySelectorAll('a[href*="/person/"]');
                    return Array.from(links).slice(0, 20).map(a => ({
                        text: (a.textContent||'').trim(), href: a.getAttribute('href')||''
                    }));
                }""")
                for item in (candidates or []):
                    t = item['text']
                    if 2 <= len(t) <= 4 and re.match(r'^[一-鿿]+$', t) and t not in exclude:
                        legal_name = t; break
        except: pass

        # Related companies
        related = []
        try:
            has_btn = False
            page.wait_for_timeout(2000)
            for needle in ['关联企业>', '关联企业 >', '关联企业']:
                try:
                    el = page.locator(f'text="{needle}"').first
                    if el.count() > 0 and el.is_visible(): has_btn = True; break
                except: continue
            if has_btn:
                page.wait_for_timeout(3000)
                for needle in ['关联企业>', '关联企业 >', '关联企业']:
                    try:
                        el = page.locator(f'text="{needle}"').first
                        if el.count() > 0: el.click(); page.wait_for_load_state('domcontentloaded', timeout=3000); break
                    except: continue
                try: page.wait_for_selector('table a[href*="/ent/"]', timeout=8000)
                except: pass
                rel_data = page.evaluate("""() => {
                    const table = document.querySelector('table');
                    const links = table ? table.querySelectorAll('a[href*="/ent/"]') : document.querySelectorAll('a[href*="/ent/"]');
                    return Array.from(links).slice(0, 30).map(a => ({
                        name: (a.textContent||'').trim().replace(/\\s+/g,' '), url: a.getAttribute('href')||''
                    }));
                }""")
                seen = set()
                for r in (rel_data or []):
                    n = r.get('name','')
                    if n and n != company_name and 4 <= len(n) <= 30 and re.search(r'[一-鿿]', n) and n not in seen:
                        seen.add(n)
                        related.append({"name": n, "url": r.get('url',''), "phones": []})
                        if len(related) >= 5: break

                # Extract phones for each related company
                for rel in related:
                    try:
                        rurl = rel['url']
                        if not rurl.startswith('http'): rurl = RISKBIRD_BASE.rstrip('/') + '/' + rurl.lstrip('/')
                        page.goto(rurl, wait_until='commit', timeout=10000)
                        page.wait_for_timeout(2000)
                        try:
                            btn = page.locator('text=更多').first
                            if btn: btn.click(); page.wait_for_timeout(300)
                        except: pass
                        r_phones = page.evaluate("""() => {
                            const re = /1[3-9]\\d{9}/g;
                            const t = document.body.innerText || '';
                            return [...new Set(t.match(re)||[])];
                        }""")
                        rel['phones'] = [p for p in (r_phones or []) if p not in OFFICIAL_PHONES]
                    except: pass
        except: pass

        result = {"success": True, "data": {
            "company": company_name,
            "phones": phones or [],
            "legal_rep": legal_name,
            "related": related,
        }}

    except Exception as e:
        result = {"success": False, "error": str(e)}
    finally:
        page.close()
        ctx.close()
        browser.close()
        pw.stop()

    return result


if __name__ == "__main__":
    company = sys.argv[1] if len(sys.argv) > 1 else ""
    if not company:
        print(json.dumps({"success": False, "error": "no company name"}, ensure_ascii=False))
        sys.exit(1)
    r = search(company)
    print(json.dumps(r, ensure_ascii=False))
