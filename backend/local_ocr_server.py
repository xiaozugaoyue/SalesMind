"""本地 OCR + 风鸟搜索服务 — Electron 启动时自动运行在 localhost:5199"""
import json, os, sys, logging, threading, queue

from fastapi import FastAPI, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware

logging.basicConfig(level=logging.INFO, format='%(asctime)s [%(levelname)s] %(message)s')
log = logging.getLogger("local-ocr")

app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

# ── Lazy-init OCR ──
_ocr = None
_ocr_lock = threading.Lock()

def _get_ocr():
    global _ocr
    if _ocr is not None:
        return _ocr
    with _ocr_lock:
        if _ocr is not None:
            return _ocr
        try:
            from paddleocr import PaddleOCR
            _ocr = PaddleOCR(lang='ch', enable_mkldnn=False)
            log.info("PaddleOCR ready")
            return _ocr
        except Exception as e:
            log.error(f"PaddleOCR init failed: {e}")
            _ocr = None
            return None

# ── Lazy-init Browser (Playwright + Edge) ──
_browser_worker = None
_browser_lock = threading.Lock()

class BrowserWorker:
    def __init__(self):
        self._q = queue.Queue()
        self._out = queue.Queue()
        self._ready = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()
        if not self._ready.wait(timeout=60):
            raise RuntimeError("Browser init timeout")

    def _run(self):
        from playwright.sync_api import sync_playwright
        edge = None
        for p in [r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
                   r'C:\Program Files\Microsoft\Edge\Application\msedge.exe']:
            if os.path.exists(p): edge = p; break
        if not edge: self._ready.set(); return
        pw = sync_playwright().start()
        ctx = pw.chromium.launch_persistent_context(
            user_data_dir=os.path.join(os.path.dirname(__file__), '..', '.browser_profile'),
            executable_path=edge, headless=False,
            args=['--disable-blink-features=AutomationControlled', '--no-sandbox', '--disable-gpu'],
            viewport={'width': 1280, 'height': 800})
        self._pw, self._ctx = pw, ctx
        self._ready.set()
        while True:
            try:
                fn, result_q = self._q.get(timeout=300)
                if fn is None: break
                try: result_q.put(('ok', fn(self._ctx)))
                except Exception as e: result_q.put(('err', str(e)))
            except queue.Empty: pass
        ctx.close(); pw.stop()

    def run(self, fn, timeout=30):
        q = queue.Queue()
        self._q.put((fn, q))
        status, val = q.get(timeout=timeout)
        if status == 'err': raise Exception(val)
        return val


def _get_browser():
    global _browser_worker
    if _browser_worker is not None:
        return _browser_worker
    with _browser_lock:
        if _browser_worker is not None:
            return _browser_worker
        _browser_worker = BrowserWorker()
        return _browser_worker


# ── OCR endpoint ──

@app.post("/ocr")
async def ocr(image: UploadFile = File(None), image_base64: str = Form(None)):
    ocr_engine = _get_ocr()
    if ocr_engine is None:
        return {"code": 5000, "message": "OCR engine not available. Install: pip install paddleocr paddlepaddle", "data": None}
    from PIL import Image
    import io
    if image:
        img = Image.open(io.BytesIO(await image.read()))
    elif image_base64:
        import base64
        img = Image.open(io.BytesIO(base64.b64decode(image_base64)))
    else:
        return {"code": 4000, "message": "No image", "data": None}
    result = ocr_engine.ocr(img, cls=True)
    texts = []
    company_name = ""
    douyin_id = ""
    if result and result[0]:
        for line in result[0]:
            txt = line[1][0] if len(line) > 1 and line[1] else ''
            if txt:
                texts.append(txt)
                if not company_name and len(txt) >= 4 and any(kw in txt for kw in ['公司', '科技', '有限', '文化', '传媒', '贸易']):
                    company_name = txt
                if not douyin_id and '抖音' in txt:
                    import re
                    m = re.search(r'抖音[：:号]?\s*([A-Za-z0-9_]+)', txt)
                    if m: douyin_id = m.group(1)
    all_texts = '\n'.join(texts)
    import re
    m = re.search(r'抖音号?[：:]\s*(\S+)', all_texts) or re.search(r'抖音[：:]\s*(\S+)', all_texts)
    if m and not douyin_id: douyin_id = m.group(1)
    return {"code": 0, "data": {"company_name": company_name, "douyin_id": douyin_id, "all_texts": texts}}


# ── Search endpoint (Playwright → 风鸟) ──

@app.post("/search")
async def search(body: dict):
    company = body.get("company_name", "").strip()
    if not company:
        return {"code": 4000, "message": "No company name", "data": None}
    try:
        bw = _get_browser()
        result = bw.run(lambda ctx: _rb_search(ctx, company), timeout=30)
        return {"code": 0, "data": {"name": company, "phone": result[0] or "", "legal_name": result[2] or "",
                "related": result[3] or [], "status": "success" if result[4] else "partial"}}
    except Exception as e:
        return {"code": 5000, "message": str(e), "data": None}


RISKBIRD_BASE = "https://www.riskbird.com"

def _rb_search(ctx, company: str):
    page = ctx.new_page()
    try:
        page.goto(RISKBIRD_BASE, wait_until="domcontentloaded", timeout=10000)
        page.wait_for_timeout(2000)
        for btn_text in ["知道了", "确定", "关闭"]:
            try:
                btn = page.locator(f'button:has-text("{btn_text}"), span:has-text("{btn_text}")').first
                if btn.count() > 0 and btn.is_visible(): btn.click(); page.wait_for_timeout(200)
            except: pass
        search_input = None
        for sel in ['input[placeholder*="搜索"]', 'input[type="search"]', 'input[placeholder*="公司"]']:
            try:
                el = page.locator(sel).first
                if el.count() > 0 and el.is_visible(): search_input = el; break
            except: continue
        if not search_input:
            all_in = page.locator("input")
            for i in range(min(all_in.count(), 10)):
                try:
                    if all_in.nth(i).is_visible(): search_input = all_in.nth(i); break
                except: continue
        if not search_input: return ("", "", "", [], False)
        search_input.click(); search_input.fill(""); page.wait_for_timeout(200)
        search_input.fill(company); page.keyboard.press("Enter"); page.wait_for_timeout(1500)
        try: page.wait_for_selector('a[href*="/ent/"]', timeout=8000)
        except: pass
        detail_url = ""
        links_data = page.evaluate("""() => {
            const a = document.querySelectorAll('a[href*="/ent/"]');
            return Array.from(a).slice(0,10).map(x=>({t:x.textContent.trim(),h:x.getAttribute('href')}));
        }""")
        for item in (links_data or []):
            if len(item['t']) >= 4 and '会员' not in item['t']: detail_url = item['h']; break
        phone = ""; legal_name = ""; related = []; detail_ok = False
        if detail_url:
            detail_url = RISKBIRD_BASE.rstrip("/") + "/" + detail_url.lstrip("/")
            page.goto(detail_url, wait_until="domcontentloaded", timeout=10000)
            page.wait_for_timeout(2000)
            detail_ok = True
            js_phones = page.evaluate("""() => {
                const re = /1[3-9]\\d{9}/g;
                const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                const ph = new Set(); let n;
                while(n=w.nextNode()){const m=(n.textContent||'').match(re);if(m)m.forEach(p=>ph.add(p));}
                return Array.from(ph);
            }""")
            if js_phones: phone = js_phones[0] if js_phones else ""
            # Legal rep
            legal_raw = page.evaluate("""() => {
                const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
                while(n=w.nextNode()){if(n.textContent.includes('法定代表人')){return n.parentElement.innerText||'';}}
                return '';
            }""")
            import re
            if legal_raw:
                m = re.search(r'法定代表人?\s*[：:]\s*([一-鿿]{2,4})', legal_raw)
                if m: legal_name = m.group(1)
            # Related
            try:
                for needle in ["关联企业>", "关联企业 >", "关联企业"]:
                    el = page.locator(f'text="{needle}"').first
                    if el.count() > 0:
                        el.click(); page.wait_for_timeout(2000)
                        rel_data = page.evaluate("""() => {
                            const a = document.querySelectorAll('a[href*="/ent/"]');
                            return Array.from(a).slice(0,15).map(x=>({n:x.textContent.trim(),u:x.getAttribute('href')}));
                        }""")
                        for r in (rel_data or []):
                            if r['n'] and r['n'] != company and len(r['n']) >= 4:
                                related.append({"name": r['n'], "url": r['u'], "phone": ""})
                        break
            except: pass
        return (phone, "", legal_name, related, detail_ok)
    finally:
        page.close()


# ── Health ──

@app.get("/health")
def health():
    return {"ok": True, "ocr": _ocr is not None}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=5199, log_level="info")
