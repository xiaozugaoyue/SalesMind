/**
 * 风鸟企业搜索模块 — Electron 内置 Chromium 本地执行
 *
 * 核心约束：零外部依赖，仅使用 Electron 内置 API（session / BrowserWindow / executeJavaScript）。
 * Cookie 复用 session.defaultSession（用户在 main.ts 中通过 riskbird:open-login 登录后即持久化）。
 *
 * 搜索流程（对应 backend/api/riskbird_search.py 的 _search_and_extract）：
 *   1. 加载风鸟首页 → 关闭弹窗 → 填搜索框 → 提交搜索
 *   2. 在搜索结果页提取第一个匹配公司的详情链接
 *   3. 进入详情页提取：电话、法人、地址、关联企业入口
 *   4. 如有法人，进入关联企业页提取关联公司列表
 *   5. 销毁 BrowserWindow，返回结构化结果
 */

import { app, BrowserWindow, session } from 'electron'
import { listAccounts, switchAccount, getActiveAccountId } from './riskbird-accounts'
import { join } from 'path'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { logCrash, setSharedState } from './shared-state'

// ── 调试日志（写入 userData/riskbird_debug.log，便于排查） ──
function debugLog(msg: string) {
  try {
    const dir = app.getPath('userData')
    mkdirSync(dir, { recursive: true })
    appendFileSync(join(dir, 'riskbird_debug.log'), `[${new Date().toISOString()}] ${msg}\n`)
  } catch { /* ignore */ }
}
function debugReset() {
  try { appendFileSync(join(app.getPath('userData'), 'riskbird_debug.log'), `\n=== 新搜索 ===\n`) } catch {}
}

// ── 风鸟免费查询配额（本地按自然日计数，帮用户自律，避免白白消耗 50 次/天）──
// 注：此为本地估算计数（每次发起一次公司查询任务计 1 次），与风鸟服务端口径可能略有出入，
// 但足以让用户清楚"今天还剩多少次"，并在接近/达到上限时明确提示，而非一直空跑。
const DAILY_FREE_LIMIT = 50
const LIMIT_KEYWORDS = ['开通会员', '会员专享', '免费查询次数', '免费次数', '次数已用完', '升级会员', '升级VIP', '购买套餐', '查询次数已用尽', '今日查询次数']

function quotaFile(): string {
  return join(app.getPath('userData'), 'riskbird_quota.json')
}
function getQuotaState(): { date: string; perAccount: Record<string, number> } {
  const today = new Date().toISOString().slice(0, 10)
  try {
    const raw = JSON.parse(readFileSync(quotaFile(), 'utf-8'))
    if (raw && raw.date === today && raw.perAccount) return { date: today, perAccount: raw.perAccount }
  } catch { /* 文件不存在或格式错 → 视为新的一天 */ }
  return { date: today, perAccount: {} }
}
function saveQuotaState(state: { date: string; perAccount: Record<string, number> }): void {
  try { writeFileSync(quotaFile(), JSON.stringify(state)) } catch { /* 忽略写入失败 */ }
}

/** 当前生效的风鸟账号 id（由 accounts 模块切换时通过 setCurrentAccount 写入） */
let currentAccountId: string | null = null
export function setCurrentAccount(id: string | null): void {
  currentAccountId = id
  refreshSelfExclude()
}

/** 当前登录的 SalesMind 用户 id —— 风鸟账号按此隔离，切换用户自动切换风鸟登录态 */
let currentSalesUser: string | null = null
export function getCurrentSalesUser(): string | null { return currentSalesUser }
/** 设置当前 SalesMind 用户并自动切换其绑定的风鸟账号（注入 cookie 到 session） */
export async function setCurrentSalesUser(uid: string | null): Promise<void> {
  currentSalesUser = uid
  if (!uid) { setCurrentAccount(null); return }
  const aid = getActiveAccountId(uid)
  if (aid) {
    try { await switchAccount(aid, uid); setCurrentAccount(aid) }
    catch { setCurrentAccount(null) }
  } else {
    setCurrentAccount(null)
  }
}

function activeAccountName(): string | undefined {
  if (!currentAccountId) return undefined
  return listAccounts(currentSalesUser || '').accounts.find(a => a.id === currentAccountId)?.name
}

/** 读取当前账号配额（自动按自然日重置；按账号独立计数，每个账号 50 次/天） */
export function getQuota(): { date: string; used: number; limit: number; remaining: number; accountId: string | null; accountName?: string } {
  const s = getQuotaState()
  const used = currentAccountId ? (s.perAccount[currentAccountId] || 0) : 0
  return { date: s.date, used, limit: DAILY_FREE_LIMIT, remaining: Math.max(0, DAILY_FREE_LIMIT - used), accountId: currentAccountId, accountName: activeAccountName() }
}
/** 读取指定账号的当日剩余次数（供前端账号列表展示） */
export function getQuotaForAccount(id: string | null): number {
  const s = getQuotaState()
  const used = id ? (s.perAccount[id] || 0) : 0
  return Math.max(0, DAILY_FREE_LIMIT - used)
}
/** 消耗 1 次配额（自动按自然日重置后 +1，按当前账号独立计数） */
export function incQuota(): { date: string; used: number; limit: number; remaining: number; accountId: string | null; accountName?: string } {
  const s = getQuotaState()
  if (currentAccountId) {
    s.perAccount[currentAccountId] = (s.perAccount[currentAccountId] || 0) + 1
    saveQuotaState(s)
  }
  return getQuota()
}
/** 判断页面文本是否像风鸟「会员墙/限流页」（免费额度耗尽的典型表现） */
export function isQuotaWallPage(text: string): boolean {
  if (!text) return false
  return LIMIT_KEYWORDS.some(k => text.includes(k))
}

// ── 常量 ──

const RISKBIRD_BASE = 'https://www.riskbird.com'

/** 风鸟官方客服/需过滤的固定号码（历史遗留，作为安全网始终排除） */
const BASE_OFFICIAL_PHONES = ['15113134613', '18911918041']
/**
 * 采集时动态排除的手机号集合：始终含官方号 + 当前登录风鸟账号自己的手机号，
 * 避免把「登录账号的手机号」误采进企业数据（之前只硬编码两个测试号，换用户就漏）。
 */
let selfExcludePhones: Set<string> = new Set(BASE_OFFICIAL_PHONES)
/** 刷新排除集合：保留官方号，并加入当前激活账号的手机号（如 forcePhone 给定则优先用其）。 */
function refreshSelfExclude(forcePhone?: string | null): void {
  selfExcludePhones = new Set(BASE_OFFICIAL_PHONES)
  const p = (forcePhone != null ? forcePhone : activeAccountName()) || ''
  if (/^1[3-9]\d{9}$/.test(p)) selfExcludePhones.add(p)
}

/** 各步骤超时（毫秒）—— 风鸟本身加载较慢（广告/追踪脚本多），需预留充足时间 */
const TIMEOUT = {
  PAGE_LOAD: 40000,   // 首页/详情页加载（放宽到 40s，且 interactive 即放行）
  SEARCH: 18000,      // 搜索结果等待（原 12s → 18s）
  EXTRACT: 8000,
  RELATED: 15000,     // 关联企业页加载（原 10s → 15s）
}

// ── 类型 ──

export interface RelatedCompany {
  name: string
  phone: string
  relation: string
}

export interface SearchResult {
  phones: string[]
  address: string
  legal_rep: string
  related: RelatedCompany[]
  /** 风鸟免费额度可能已耗尽（详情页返回会员墙/限流页） */
  quotaExhausted?: boolean
}

// ── 工具函数 ──

/** 等待指定毫秒 */
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/** 带超时的 Promise 竞速 */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`超时: ${label} (${ms}ms)`)), ms)
    ),
  ])
}

/** 等待页面真正就绪（轮询 readyState，React 应用 interactive 即可交互，无需等 complete） */
function waitForLoad(win: BrowserWindow, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const startTime = Date.now()
    // 超时兜底：不再直接 reject，而是放行让后续脚本自行判断（搜索框检测交给 DO_SEARCH_SCRIPT）
    const timer = setTimeout(() => {
      clearInterval(poll)
      debugLog(`[waitForLoad] 超过 ${timeoutMs}ms 仍未就绪，兜底放行（让后续步骤尝试）`)
      resolve()
    }, timeoutMs)

    // 每 800ms 轮询一次：只判断 readyState 是否可交互，不强制搜索框可见
    const poll = setInterval(async () => {
      try {
        const url = win.webContents.getURL()
        // 错误页提前失败
        if (url.includes('/login') || url.includes('/verify') || url.includes('/captcha') || url.includes('/block')) {
          clearInterval(poll)
          clearTimeout(timer)
          const hint = url.includes('/login') ? '风鸟 cookie 已过期，请重新登录' : `被风鸟拦截（${url}），请检查网络或稍后重试`
          reject(new Error(hint))
          return
        }
        const state: any = await win.webContents.executeJavaScript(
          `(() => ({ readyState: document.readyState, url: window.location.href }))()`
        ).catch(() => ({ readyState: 'unknown' }))
        // React SPA 在 interactive 时 DOM 已挂载、搜索框已可交互，无需等 complete（风鸟资源多，complete 很慢）
        if (state.readyState === 'interactive' || state.readyState === 'complete') {
          clearInterval(poll)
          clearTimeout(timer)
          debugLog(`页面就绪 (耗时 ${Date.now() - startTime}ms): ${state.readyState} ${state.url}`)
          setTimeout(resolve, 500)
        }
      } catch { /* ignore */ }
    }, 800)
  })
}

/** 等待 DOMContentLoaded（比 did-finish-load 更快，不等待图片/广告） */
function waitForDOMContent(win: BrowserWindow, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error(`页面加载超时 (${timeoutMs}ms)`))
    }, timeoutMs)

    // 同样做错误页面检测
    const checkInterval = setInterval(() => {
      try {
        const url = win.webContents.getURL()
        if (url.includes('/login') || url.includes('/verify') || url.includes('/captcha')) {
          clearInterval(checkInterval)
          clearTimeout(timer)
          cleanup()
          reject(new Error(url.includes('/login') ? '风鸟 cookie 已过期，请重新登录' : `被风鸟拦截（${url}）`))
        }
      } catch { /* ignore */ }
    }, 2000)

    const onFinish = () => {
      clearInterval(checkInterval)
      clearTimeout(timer)
      cleanup()
      setTimeout(resolve, 300) // DOM 就绪后稍等即可提取数据
    }

    const cleanup = () => {
      win.webContents.removeListener('did-finish-load', onFinish)
    }

    // 注意：Electron 的 webContents 没有原生的 domcontentloaded 事件，
    // 但 did-finish-load 在大多数情况下是第一个可靠的事件。
    // 我们通过 executeJavaScript 检查 document.readyState 来实现更早的触发：
    const readyCheck = setInterval(async () => {
      try {
        const ready = await win.webContents.executeJavaScript('document.readyState')
        if (ready === 'interactive' || ready === 'complete') {
          clearInterval(readyCheck)
          onFinish()
        }
      } catch { /* ignore */ }
    }, 300)

    // 同时保留 did-finish-load 作为兜底
    win.webContents.on('did-finish-load', () => {
      clearInterval(readyCheck)
      onFinish()
    })
  })
}

/** 等待 webContents 导航到新 URL（用于检测搜索跳转） */
function waitForNavigate(win: BrowserWindow, currentUrl: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error(`导航超时 (${timeoutMs}ms)`))
    }, timeoutMs)

    const onNavigate = (_event: any, url: string) => {
      if (url !== currentUrl && !url.includes('/login')) {
        clearTimeout(timer)
        cleanup()
        resolve(url)
      }
    }

    const cleanup = () => {
      win.webContents.removeListener('did-navigate', onNavigate)
    }

    win.webContents.on('did-navigate', onNavigate)
  })
}

// ── 注入脚本：DOM 操作（在浏览器上下文中执行） ──

/** 关闭弹窗 */
const CLOSE_POPUPS_SCRIPT = `
(async () => {
  const btns = ['知道了', '确定', '关闭', 'X', '×'];
  for (const text of btns) {
    const els = document.querySelectorAll('button, span, a, div[role="button"]');
    for (const el of els) {
      if ((el.textContent || '').trim() === text && el.offsetParent !== null) {
        el.click();
        await new Promise(r => setTimeout(r, 300));
      }
    }
  }
})()
`

/** 在风鸟首页执行搜索（V2 — 兼容 React 受控组件 + 多重提交策略） */
const DO_SEARCH_SCRIPT = (companyName: string) => `
(async () => {
  const company = ${JSON.stringify(companyName)};

  // ── 1. 找搜索框（多种选择器） ──
  const selectors = [
    'input[placeholder*="搜索"]', 'input[type="search"]',
    'input[placeholder*="公司"]', 'input[name*="search"]',
    'input[name*="keyword"]', 'input[id*="search"]', 'input[id*="keyword"]',
    '.search-input input', '.search-box input', '[class*="search"] input',
  ];
  let input = null;
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el && el.offsetParent !== null) { input = el; break; }
  }
  if (!input) {
    const allInputs = document.querySelectorAll('input');
    for (const inp of allInputs) {
      if (inp.offsetParent !== null && (inp.type === 'text' || inp.type === 'search' || inp.type === undefined)) { input = inp; break; }
    }
  }
  if (!input) return { error: '未找到搜索框' };

  // ── 2. 聚焦搜索框（先关闭可能弹出的下拉历史） ──
  input.focus();
  await new Promise(r => setTimeout(r, 500));

  // ── 3. 用 React 兼容方式设值（绕过受控组件限制）──
  // 原生 input.value = xxx 对 React 受控组件无效，必须用 nativeInputValueSetter
  const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype, 'value'
  )?.set;
  
  if (nativeInputValueSetter) {
    // React 16+ 方式：通过原型链 setter 触发内部状态更新
    nativeInputValueSetter.call(input, company);
  } else {
    // 降级：直接赋值
    input.value = company;
  }

  // 连续触发完整事件链，确保 React/Vue/Most 框架都能捕获
  input.dispatchEvent(new Event('input',           { bubbles: true, cancelable: true }));
  input.dispatchEvent(new Event('change',          { bubbles: true, cancelable: true }));
  input.dispatchEvent(new KeyboardEvent('keydown',  { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keyup',    { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));

  await new Promise(r => setTimeout(r, 1000));

  // 检查是否跳转到登录页
  if (window.location.href.includes('/login')) {
    return { error: '搜索时跳转到登录页，cookie 可能已过期' };
  }

  // ── 4. 检查 URL 是否已变化（说明 Enter 生效了）──
  const currentUrl = window.location.href;
  let submitMethod = 'enter';
  const isStillHomepage = currentUrl === ${JSON.stringify(RISKBIRD_BASE)} ||
                          currentUrl === ${JSON.stringify(RISKBIRD_BASE + '/')} ||
                          !currentUrl.includes('/search') && !currentUrl.includes('/result') && !currentUrl.includes('/ent/');

  if (isStillHomepage) {
    // Enter 没生效 → 尝试多重备选方案

    // 备选 A：点击橙色"搜索"按钮
    let clicked = false;
    const btnSelectors = [
      'button[type="submit"]', '.search-btn', '[class*="search-btn"]',
      '.search button', '.search-box button',
    ];
    for (const sel of btnSelectors) {
      const btn = document.querySelector(sel);
      if (btn && btn.offsetParent !== null) { btn.click(); clicked = true; submitMethod = 'button'; break; }
    }
    
    // 备选 B：按文字找按钮
    if (!clicked) {
      const allBtns = document.querySelectorAll('button, span, a, div[role="button"], [class*="btn"]');
      for (const el of allBtns) {
        const text = (el.textContent || '').trim();
        if ((text === '搜索' || text === '查询') && el.offsetParent !== null) {
          el.click(); clicked = true; submitMethod = 'button-text'; break;
        }
      }
    }

    // 备选 C：找表单 submit
    if (!clicked) {
      const form = input.closest('form');
      if (form) { form.submit(); clicked = true; submitMethod = 'form-submit'; }
    }

    // 备选 D：模拟 HTMLFormElement.requestSubmit()（现代浏览器）
    if (!clicked) {
      const form = input.closest('form');
      if (form && typeof form.requestSubmit === 'function') {
        try { form.requestSubmit(); clicked = true; submitMethod = 'requestSubmit'; } catch(_) {}
      }
    }

    await new Promise(r => setTimeout(r, 2000));

    // 再次检查登录跳转
    if (window.location.href.includes('/login')) {
      return { error: '搜索时跳转到登录页，cookie 可能已过期' };
    }

    // 备选 E：直接 URL 导航（UI 全部失败时的兜底）
    const stillHome = window.location.href === ${JSON.stringify(RISKBIRD_BASE)} ||
                      window.location.href === ${JSON.stringify(RISKBIRD_BASE + '/')} ||
                      (!window.location.href.includes('/search') && !window.location.href.includes('/result') && !window.location.href.includes('/ent/'));
    if (stillHome) {
      const enc = encodeURIComponent(company);
      const candidates = [
        '/search?key=' + enc,
        '/search?q=' + enc,
        '/s?keyword=' + enc,
        '/search?word=' + enc,
        '/search?company=' + enc,
      ];
      for (const path of candidates) {
        try {
          window.location.href = ${JSON.stringify(RISKBIRD_BASE)}.replace(/\\/+$/, '') + path;
          await new Promise(r => setTimeout(r, 2500));
          if (window.location.href.includes('/login')) return { error: '搜索时跳转到登录页，cookie 可能已过期' };
          if (!window.location.href.includes('/search') && !window.location.href.includes('/result') && !window.location.href.includes('/ent/')) continue;
          submitMethod = 'url:' + path;
          break;
        } catch (_) { continue; }
      }
    }
  }

  // 诊断返回（主进程会记录）
  const finalUrl = window.location.href;
  const valueNow = input.value;
  const allInputs = document.querySelectorAll('input').length;
  return {
    ok: true,
    url: finalUrl,
    submitMethod,
    valueSet: valueNow,
    inputCount: allInputs,
    navigated: finalUrl !== currentUrl,
  };
})()
`

/** 从搜索列表页提取第一个公司详情链接 */
const EXTRACT_FIRST_RESULT_SCRIPT = `
(() => {
  const links = document.querySelectorAll('a[href*="/ent/"]');
  for (const a of links) {
    const txt = (a.textContent || '').trim();
    if (txt.length >= 4 && !txt.includes('会员') && !txt.includes('中心')) {
      return { href: a.getAttribute('href') || '', text: txt };
    }
  }
  return { error: '搜索结果中未找到公司链接' };
})()
`

/** 从公司详情页提取电话、法人、地址 */
/** Node 侧兜底：JS 注入失败时用页面文本正则提取（对齐参考版 page.content() 回退） */
function fallbackParseDetail(text: string) {
  const phones = new Set<string>()
  const pre = text.replace(/[- ]/g, '')
  const m = pre.match(/1[3-9]\d{9}/g)
  if (m) m.forEach(p => { if (!selfExcludePhones.has(p)) phones.add(p) })
  const lm = text.match(/法定代表\s*人?\s*[：:：\s]*([\u4e00-\u9fff]{2,4})/)
  const legalRep = lm && lm[1] ? lm[1].trim() : ''
  const am = text.match(/(?:注册地址|公司地址|住所|地址|营业场所|办公地址)\s*[：:：\s]+(.{5,80}?)(?:\n|电话|邮编|$)/)
  const address = am && am[1] ? am[1].trim() : ''
  const hasRelatedEntry = text.indexOf('关联企业') !== -1
  return { phones: Array.from(phones), legalRep, address, hasRelatedEntry }
}

const CLICK_MORE_SCRIPT = `
(() => {
  try {
    // 找电话区「更多」按钮：优先选近亲(2级内)含手机号(1[3-9])的，避免误点邮箱等其他折叠区
    function hasPhoneNearby(el) {
      var p = el.parentElement;
      if (p && /1[3-9]\\d{9}/.test(p.textContent || '')) return true;
      p = p ? p.parentElement : null;
      if (p && /1[3-9]\\d{9}/.test(p.textContent || '')) return true;
      return false;
    }
    function leafMore() {
      var all = document.querySelectorAll('a, span, button, div, i, em');
      var cand = [], other = [];
      for (var i = 0; i < all.length; i++) {
        var t = (all[i].textContent || '').trim();
        if ((t === '更多' || /^更多\\s*\\d+$/.test(t)) && all[i].offsetParent !== null) {
          if (hasPhoneNearby(all[i])) cand.push(all[i]);
          else other.push(all[i]);
        }
      }
      function byLen(a, b) { return (a.textContent||'').trim().length - (b.textContent||'').trim().length; }
      if (cand.length) { cand.sort(byLen); return cand[0]; }
      if (other.length) { other.sort(byLen); return other[0]; }
      return null;
    }
    var b = leafMore();
    if (b) {
      try { b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); } catch (_) {}
      try { b.click(); } catch (_) {}
      return true;
    }
  } catch (_) {}
  return false;
})()
`

function buildExtractDetailScript(exclude: string[]): string {
  const OFFICIAL_MAP = Object.fromEntries(exclude.map(p => [p, 1]))
  return `
(async () => {
  try {
    var OFFICIAL_PHONES = ${JSON.stringify(OFFICIAL_MAP)};
    var phoneRegex = /1[3-9]\\d{9}/g;
    // 幂等展开：仅当电话区「更多」叶子按钮仍存在时才点（优先选近亲2级内含手机号的，
    // 避免误点邮箱等其他折叠区）
    try {
      function hasPhoneNearby(el) {
        var p = el.parentElement;
        if (p && /1[3-9]\\d{9}/.test(p.textContent || '')) return true;
        p = p ? p.parentElement : null;
        if (p && /1[3-9]\\d{9}/.test(p.textContent || '')) return true;
        return false;
      }
      function leafMore() {
        var all = document.querySelectorAll('a, span, button, div, i, em');
        var cand = [], other = [];
        for (var i = 0; i < all.length; i++) {
          var t = (all[i].textContent || '').trim();
          if ((t === '更多' || /^更多\\s*\\d+$/.test(t)) && all[i].offsetParent !== null) {
            if (hasPhoneNearby(all[i])) cand.push(all[i]);
            else other.push(all[i]);
          }
        }
        function byLen(a, b) { return (a.textContent||'').trim().length - (b.textContent||'').trim().length; }
        if (cand.length) { cand.sort(byLen); return cand[0]; }
        if (other.length) { other.sort(byLen); return other[0]; }
        return null;
      }
      var mbtn = leafMore();
      if (mbtn) {
        try { mbtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); } catch (_) {}
        try { mbtn.click(); } catch (_) {}
      }
    } catch (_) {}
    // 等待折叠区异步展开，确保全部号码进入 DOM 后再扫描
    await new Promise(function(r){ setTimeout(r, 800); });
    var EXCLUDE_TAGS = {'SCRIPT':1,'STYLE':1,'NOSCRIPT':1,'IFRAME':1,'SVG':1,'TEMPLATE':1,'TEXTAREA':1};
    var phones = new Set();
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    var node;
    while (node = walker.nextNode()) {
      var el = node.parentElement;
      if (!el || EXCLUDE_TAGS[el.tagName]) continue;
      // 跳过隐藏元素（CSS 折叠/display:none）
      var hidden = false, hx = el;
      while (hx && hx !== document.body) {
        if (EXCLUDE_TAGS[hx.tagName]) { hidden = true; break; }
        try { var csx = getComputedStyle(hx); if (csx.display === 'none' || csx.visibility === 'hidden') { hidden = true; break; } } catch (_) {}
        hx = hx.parentElement;
      }
      if (hidden) continue;
      // 仅收录可见文本节点（hidden/script 等标签已在上面排除）。JSON 数据块的噪音号
      // (如 19249631990) 因处于隐藏或 <script> 标签内已被剔除，无需再做区域限制——
      // 区域限制会误杀真实号码（成都潮我看案例：8 个真实号码所在区块无 电话/联系 语义
      // class，被区域限制一刀切掉，导致只采到 1 个）。
      var m = (node.textContent || '').match(phoneRegex);
      if (m) for (var j = 0; j < m.length; j++) { if (!OFFICIAL_PHONES[m[j]]) phones.add(m[j]); }
    }
    var phoneList = Array.from(phones);
    var legalRep = '';
    var lwalker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
    var lnode;
    while (lnode = lwalker.nextNode()) {
      if (lnode.textContent.indexOf('法定代表人') !== -1) {
        var lel = lnode.parentElement;
        for (var depth = 0; depth < 8 && lel && lel !== document.body; depth++) {
          var ltxt = lel.innerText || '';
          if (ltxt.indexOf('法定代表人') !== -1) {
            var rest = ltxt.replace('法定代表人', '');
            if (/[\\u4e00-\\u9fff]{2,4}/.test(rest)) { var nm = rest.match(/^[^\\u4e00-\\u9fff]*([\\u4e00-\\u9fff]{2,4})/); legalRep = nm ? nm[1].trim() : ''; break; }
          }
          lel = lel.parentElement;
        }
        if (legalRep) break;
      }
    }
    if (!legalRep) {
      var bm = (document.body.innerText || '').match(/法定代表\\s*人?\\s*[：:：\\s]*([\\u4e00-\\u9fff]{2,4})/);
      if (bm && bm[1]) legalRep = bm[1].trim();
    }
    var address = '';
    var am = (document.body.innerText || '').match(/(?:注册地址|公司地址|住所|地址|营业场所|办公地址)\\s*[：:：\\s]+(.{4,80}?)(?:\\n|电话|邮编|复制|$)/);
    if (am && am[1]) {
      address = am[1].trim();
      // 去掉地址后可能混入的"复制"按钮文字（风鸟地址旁有复制按钮）
      address = address.replace(/复制|点击复制|复制点击复制/g, '').trim();
    }
    var hasRelatedEntry = (document.body.innerText || '').indexOf('关联企业') !== -1 || !!document.querySelector('a[href*="/person/"]');
    return { phones: phoneList, legalRep: legalRep, address: address, hasRelatedEntry: hasRelatedEntry };
  } catch (e) {
    return { error: String((e && e.message) || e), phones: [], legalRep: '', address: '', hasRelatedEntry: false };
  }
})()

`
}

/**
 * 从法人页(/person/)表格提取关联企业列表。
 * 关键：公司名直接从 /ent/xxx.html 的 URL 解码得到，避免单元格里"简称+全称"
 * 拼接导致的重复（如 "源石兄弟成都源石兄弟企业管理有限公司"），并通过 href 去重。
 */
const EXTRACT_RELATED_SCRIPT = `
(() => {
  var STATUS = ['在营','存续','注销','吊销','迁出','停业','清算','正常','登记','营业执照','经营'];
  var skipWords = ['更多','查看','下载','登录','注册','首页','详情','返回','关联企业','关联','企业名称','序号'];
  var companies = [];
  var seenHref = {};
  var rows = document.querySelectorAll('table tbody tr');
  for (var r = 0; r < rows.length; r++) {
    var cells = rows[r].querySelectorAll('td');
    if (cells.length < 2) continue;
    var nameCell = cells[1];
    var a = nameCell.querySelector('a[href*="/ent/"]');
    var href = a ? (a.getAttribute('href') || '') : '';
    if (!href) continue;
    // 公司名从 /ent/xxx.html 的 URL 解码得到（最可靠）
    var name = '';
    var mm = href.match(/\\/ent\\/([^?]+?)\\.html/);
    if (mm) { try { name = decodeURIComponent(mm[1]); } catch(e){ name = mm[1]; } }
    if (!name) {
      name = (nameCell.innerText || '').replace(/\\s+/g, '').trim();
      for (var s = 0; s < STATUS.length; s++) name = name.replace(STATUS[s], '');
      name = name.trim();
    }
    if (!name || name.length < 4 || name.length > 40) continue;
    if (!/[\\u4e00-\\u9fff]/.test(name)) continue;
    if (skipWords.some(function(w){ return name === w; })) continue;
    if (seenHref[href]) continue;
    seenHref[href] = 1;
    companies.push({ name: name, href: href });
  }
  return { companies: companies.slice(0, 8), source: 'person-page' };
})()
`

/** 从单个关联公司详情页提取电话（对齐文档 extract_phones：先点更多展开再全量扫） */
function buildExtractCompanyPhonesScript(exclude: string[]): string {
  return `
(() => {
  const OFFICIAL_PHONES = new Set(${JSON.stringify(exclude)});
  const phoneRegex = /1[3-9]\\d{9}/g;
  // 先点电话区「更多」展开（优先选近亲2级内含手机号的，避免误点邮箱等其他折叠区）
  try {
    function hasPhoneNearby(el) {
      var p = el.parentElement;
      if (p && /1[3-9]\d{9}/.test(p.textContent || '')) return true;
      p = p ? p.parentElement : null;
      if (p && /1[3-9]\d{9}/.test(p.textContent || '')) return true;
      return false;
    }
    var moreBtns = document.querySelectorAll('a,span,button,div,i,em');
    var phoneMore = null, fallback = null;
    for (var i = 0; i < moreBtns.length; i++) {
      var mt = (moreBtns[i].textContent || '').trim();
      if ((mt === '更多' || /^更多\s*\d+$/.test(moreBtns[i].textContent)) && moreBtns[i].offsetParent) {
        if (hasPhoneNearby(moreBtns[i])) { if (!phoneMore) phoneMore = moreBtns[i]; }
        else { if (!fallback) fallback = moreBtns[i]; }
      }
    }
    var target = phoneMore || fallback;
    if (target) { target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); try { target.click(); } catch (_) {} }
  } catch (_) {}
  const EXCLUDE_TAGS = {'SCRIPT':1,'STYLE':1,'NOSCRIPT':1,'IFRAME':1,'SVG':1,'TEMPLATE':1,'TEXTAREA':1};
  const phones = new Set();
  var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  var n;
  while (n = w.nextNode()) {
    var el2 = n.parentElement;
    if (!el2 || EXCLUDE_TAGS[el2.tagName]) continue;
    var hidden2 = false, h2 = el2;
    while (h2 && h2 !== document.body) {
      if (EXCLUDE_TAGS[h2.tagName]) { hidden2 = true; break; }
      try { var cs2 = getComputedStyle(h2); if (cs2.display === 'none' || cs2.visibility === 'hidden') { hidden2 = true; break; } } catch (_) {}
      h2 = h2.parentElement;
    }
    if (hidden2) continue;
    // 仅收录可见文本节点（hidden/script 检查已剔除 JSON 数据块噪音号），不做区域限制
    var m = n.textContent.match(phoneRegex);
    if (m) {
      for (var j = 0; j < m.length; j++) {
        if (!OFFICIAL_PHONES.has(m[j])) phones.add(m[j]);
      }
    }
  }
  return Array.from(phones);
})()
`
}


// ── 受信点击「更多」折叠按钮 ──

/**
 * 用 CDP Input.dispatchMouseEvent 发送「受信」鼠标点击展开电话区「更多/更多 N」。
 *
 * 关键坑：
 * (1) 合成事件（element.click / dispatchEvent）不展开折叠区 → 必须用 CDP
 * (2) sendInputEvent 对隐藏窗口不生效 → 必须用 debugger CDP
 * (3) 页面可能有多个「更多」按钮（电话区 + 邮箱区等），选最短文字会误命中
 *     非电话区的按钮（如美团：「更多8」=邮箱、「更多16」=电话）
 *
 * 解决方案：优先找父元素文本含手机号(1[3-9])的「更多」按钮，确保点到电话区。
 */
async function clickMoreTrusted(win: BrowserWindow): Promise<boolean> {
  // 找电话区「更多」：候选中优先选近亲(2级内)含手机号(1[3-9])的，
  // 避免误点邮箱等其他折叠区（两者可能共享更远祖先）
  const findPhoneMore = `
    (() => {
      var PHONE_RE = /1[3-9]\\d{9}/;
      // 只检查直系父+祖父(2级)，避免远祖同时包含电话和邮箱导致误判
      function hasPhoneNearby(el) {
        var p = el.parentElement;
        if (p && PHONE_RE.test(p.textContent || '')) return true;
        p = p ? p.parentElement : null;
        if (p && PHONE_RE.test(p.textContent || '')) return true;
        return false;
      }
      var all = document.querySelectorAll('a,span,button,div,i,em');
      var cand = [], other = [];
      for (var i = 0; i < all.length;i++) {
        var t = (all[i].textContent || '').trim();
        if ((t === '更多' || /^更多\\s*\\d+$/.test(t)) && all[i].offsetParent !== null) {
          if (hasPhoneNearby(all[i])) cand.push(all[i]);
          else other.push(all[i]);
        }
      }
      // 同组内按文字长度排序（取最短，避开大容器误命中）
      function byLen(a, b) { return (a.textContent||'').trim().length - (b.textContent||'').trim().length; }
      if (cand.length) { cand.sort(byLen); return cand[0]; }
      if (other.length) { other.sort(byLen); return other[0]; }
      return null;
    })()
  `
  // 1) 滚动到可见区域
  const found: any = await win.webContents.executeJavaScript(`
    (() => { var el = ${findPhoneMore}; if (!el) return null; try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (_) {} return (el.textContent || '').trim(); })()
  `)
  if (!found) return false
  await sleep(350)
  // 2) 取视口坐标
  const rect: any = await win.webContents.executeJavaScript(`
    (() => { var el = ${findPhoneMore}; if (!el) return null; var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()
  `)
  if (!rect) return false
  const x = Math.max(0, Math.round(rect.x))
  const y = Math.max(0, Math.round(rect.y))
  // 3) 通过 CDP 发受信鼠标事件（Chromium 内部管线，不依赖窗口可见性）
  try {
    const dbg = win.webContents.debugger
    try { dbg.attach('1.3') } catch (_) { /* 已 attached */ }
    await dbg.sendCommand('Input.dispatchMouseEvent', {
      type: 'mousePressed', x, y, button: 'left', clickCount: 1,
    })
    await dbg.sendCommand('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x, y, button: 'left', clickCount: 1,
    })
    debugLog(`clickMoreTrusted(CDP): 已受信点击「${found}」@(${x},${y})`)
  } catch (e: any) {
    // CDP 不可用时回退 sendInputEvent
    debugLog(`clickMoreTrusted: CDP失败(${e?.message||e})，回退sendInputEvent`)
    win.webContents.sendInputEvent({ type: 'mouseMove', x, y })
    win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
    win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
    debugLog(`clickMoreTrusted(sendInputEvent回退): 「${found}」@(${x},${y})`)
  }
  return true
}

// ── 并发锁 ──

let searchLock = false

// ── 公开 API ──

/** 获取风鸟搜索用的 session（直接复用 defaultSession） */
export function getRiskbirdSession(): Electron.Session {
  return session.defaultSession
}

/**
 * 搜索公司并提取信息
 *
 * 在隐藏的 BrowserWindow 中模拟用户操作，依次完成：
 * 首页 → 搜索 → 结果列表 → 详情页 → (可选)关联企业页。
 */
export async function searchCompany(
  companyName: string,
  options?: { showBrowser?: boolean; onProgress?: (stage: string, text: string, percent: number) => void },
): Promise<SearchResult> {
  // 解构选项参数（避免函数体内裸引用 undefined 变量）
  const { onProgress } = options || {}

  // 并发控制：同一时间只允许一个搜索
  if (searchLock) {
    throw new Error('风鸟搜索正忙，请等待当前搜索完成后再试')
  }
  searchLock = true
  setSharedState({ riskbird: 'searching' })
  debugReset()

  let win: BrowserWindow | null = null

  try {
    // ── 创建窗口 ──
    // 关键：Electron 的 show:false 会导致页面 document.visibilityState='hidden'，
    // 风鸟 React SPA 检测到后会节流/暂停 JS（定时器降频、懒加载不触发、导航延迟），
    // 导致搜索流程卡死。所以必须保证窗口「可见」。
    // 但同时无头模式不能让用户看到窗口闪现——解决：先 show:false 创建，
    // 立刻移到屏幕外(-2000,-2000)，再 show()，这样用户完全看不到任何闪烁。
    const isHeadless = !(options?.showBrowser)
    win = new BrowserWindow({
      width: 1024,
      height: 720,
      show: false,                         // 先不显示，避免 Windows 上闪现默认位置
      skipTaskbar: true,                   // 无头模式不出现在任务栏
      x: isHeadless ? -2000 : undefined,   // 无头模式放到屏幕外
      y: isHeadless ? -2000 : undefined,
      webPreferences: {
        session: session.defaultSession,
        nodeIntegration: false,
        contextIsolation: true,
      },
    })
    // 风鸟搜索窗口加载真实外站（首页/详情/法人/关联页），在软件渲染下易崩。
    // 监听崩溃并写统一 crash.log，便于区分「主窗口崩」vs「风鸟窗口崩」。
    win.webContents.on('render-process-gone', (_e, details) => {
      setSharedState({ riskbird: 'idle' })
      logCrash('render-process-gone', `RISKBIRD-SEARCH reason=${details.reason} | url=${(win && !win.isDestroyed() ? win.webContents.getURL() : '?').slice(0, 70)}`)
    })

    if (options?.showBrowser) {
      // 有头模式：强制置顶 + 聚焦
      try {
        win.setAlwaysOnTop(true)
        win.show()
        win.focus()
        const [x, y] = win.getPosition()
        debugLog(`Step0: 有头窗口已创建并置顶 pos=(${x},${y})`)
      } catch (e: any) {
        debugLog(`Step0: 有头窗口置顶异常: ${e?.message || String(e)}`)
      }
    } else {
      // 无头模式：已在屏幕外，show() 后用户看不到（visibilityState=visible 保证JS正常）
      try { win.show() } catch {}
      debugLog('Step0: 无头模式，窗口离屏运行（visibilityState=visible 保证JS正常）')
    }

    // 调试日志：捕获页面内 console 输出
    win.webContents.on('console-message', (_event, level, msg) => {
      const prefix = level === 1 ? '[Riskbird WARN]' : level === 2 ? '[Riskbird ERR]' : '[Riskbird]'
      console.log(`${prefix} ${msg}`)
    })

    // ── Step 1: 加载风鸟首页 ──
    debugLog(`Step1: 开始加载首页 ${RISKBIRD_BASE} (showBrowser=${options?.showBrowser ?? false})`)
    // 不 await loadURL：风鸟资源多，did-finish-load 可能迟迟不触发会把流程卡死。
    // 交给 waitForLoad 独立轮询 readyState 来判定就绪。
    win.loadURL(RISKBIRD_BASE).catch(e => debugLog(`loadURL 警告: ${e?.message || e}`))
    await waitForLoad(win, TIMEOUT.PAGE_LOAD)
    debugLog('Step1: 首页加载完成')
    if (onProgress) onProgress('home', '风鸟首页已加载', 20)

    // 额外等待：确保 React 应用完全 hydrated（did-finish-load 不代表 JS 执行完毕）
    await sleep(1500)

    // 关闭弹窗（可能有多层）
    await win.webContents.executeJavaScript(CLOSE_POPUPS_SCRIPT)
    await sleep(800)

    // 检查是否被重定向到登录页
    const currentUrl1 = win.webContents.getURL()
    debugLog(`Step1: 当前URL=${currentUrl1}`)
    if (currentUrl1.includes('/login')) {
      throw new Error('风鸟 cookie 已过期，请重新登录')
    }

    // ── Step 2: 执行搜索 ──
    debugLog(`Step2: 开始搜索公司「${companyName}」`)
    const searchResult = await win.webContents.executeJavaScript(DO_SEARCH_SCRIPT(companyName))
    debugLog(`Step2: DO_SEARCH_SCRIPT 返回: ${JSON.stringify(searchResult)}`)
    if (searchResult?.error) {
      throw new Error(searchResult.error)
    }

    // 等待搜索结果页加载（轮询检测 /ent/ 结果链接）
    await withTimeout(
      (async () => {
        const startTime = Date.now()
        let lastUrl = ''
        while (Date.now() - startTime < TIMEOUT.SEARCH) {
          await sleep(600)
          const url = win!.webContents.getURL()
          
          // URL 变化了说明有导航发生
          if (url !== lastUrl) {
            console.log(`[Riskbird] URL 变化: ${lastUrl} → ${url}`)
            lastUrl = url
          }
          
          if (url.includes('/login')) throw new Error('搜索时跳转到登录页，cookie 可能已过期')

          // 检查是否有搜索结果（/ent/ 详情链接出现 = 搜索成功）
          const checkResult: any = await win!.webContents.executeJavaScript(`
            (() => {
              const links = document.querySelectorAll('a[href*="/ent/"]');
              const visibleLinks = Array.from(links).filter(a => a.offsetParent !== null);
              return { total: links.length, visible: visibleLinks.length, url: window.location.href };
            })()
          `)
          
          if (checkResult.visible > 0) {
            debugLog(`Step2: 搜索结果已加载: ${checkResult.visible} 个可见结果, url=${url}`)
            return
          }

          // 即使没有 /ent/ 链接，如果 URL 已离开首页也算导航成功（可能是"无结果"页面）
          if (!url.includes(RISKBIRD_BASE) || 
              (url.includes('/search') || url.includes('/result') || url.includes('/s?')) &&
              checkResult.total === 0) {
            debugLog(`Step2: 搜索页已加载但无结果, url=${url}`)
            // 再等一下看是否懒加载
            await sleep(2000)
            const retry: any = await win!.webContents.executeJavaScript(
              `document.querySelectorAll('a[href*="/ent/"]').length`
            )
            if (retry > 0) return
            throw new Error(`未找到「${companyName}」的搜索结果（可能公司名不准确）`)
          }
        }
        debugLog('Step2: 搜索结果加载超时')
        throw new Error('搜索结果加载超时，页面可能未正确响应')
      })(),
      TIMEOUT.SEARCH,
      '搜索结果页加载'
    )

    // ── Step 3: 提取第一个公司详情链接 ──
    debugLog('Step3: 提取第一个公司详情链接')
    const linkResult = await win.webContents.executeJavaScript(EXTRACT_FIRST_RESULT_SCRIPT)
    debugLog(`Step3: 结果: ${JSON.stringify(linkResult)}`)
    if (linkResult?.error) {
      throw new Error(linkResult.error)
    }

    let detailUrl = linkResult.href
    if (!detailUrl.startsWith('http')) {
      detailUrl = RISKBIRD_BASE.replace(/\/+$/, '') + '/' + detailUrl.replace(/^\/+/, '')
    }

    // ── Step 4: 进入详情页 ──
    debugLog(`Step4: 进入详情页 ${detailUrl}`)
    if (onProgress) onProgress('detail', '正在进入企业详情页...', 55)
    win.loadURL(detailUrl).catch(e => debugLog(`loadURL(detail) 警告: ${e?.message || e}`))
    await waitForDOMContent(win, TIMEOUT.PAGE_LOAD)

    // 关闭弹窗
    await win.webContents.executeJavaScript(CLOSE_POPUPS_SCRIPT)
    await sleep(800)

    // ── 诊断：记录详情页基本信息（判断是否被限流/渲染不全）──
    const pageDiag: any = await win.webContents.executeJavaScript(`
      (() => ({ url: window.location.href, title: document.title, bodyLen: (document.body.innerText || '').length }))()
    `)
    debugLog(`Step4: 详情页诊断 title=${pageDiag.title} bodyLen=${pageDiag.bodyLen} url=${(pageDiag.url || '').slice(0, 100)}`)

    // ── Step 5: 提取详情数据（最多尝试 2 轮：正常 + reload 兜底）──
    let detailData: any = null
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt > 1) {
        // 配额保护：剩余次数紧张时不再 reload 重试（reload 会重新加载风鸟详情页，可能多消耗宝贵额度）
        if (getQuota().remaining <= 5) {
          debugLog(`Step5: 配额紧张(剩余${getQuota().remaining}次)，跳过重试reload，接受本轮已有结果`)
          break
        }
        debugLog(`Step5: 第${attempt}轮 — reload 详情页（第${attempt - 1}轮提取为空，可能页面渲染不全或被限流）`)
        win.loadURL(detailUrl).catch(e => debugLog(`reload(detail) 警告: ${e?.message || e}`))
        await waitForDOMContent(win, TIMEOUT.PAGE_LOAD)
        await sleep(1500)
        // 重新诊断
        const diag2: any = await win.webContents.executeJavaScript(`
          (() => ({ url: window.location.href, title: document.title, bodyLen: (document.body.innerText || '').length }))()
        `)
        debugLog(`Step5: reload后诊断 title=${diag2.title} bodyLen=${diag2.bodyLen}`)
        await win.webContents.executeJavaScript(CLOSE_POPUPS_SCRIPT).catch(() => {})
        await sleep(500)
      }

      // 先展开折叠区（"更多/联系方式/电话"等按钮），再提取——对齐参考版顺序
      debugLog(`Step5: 第${attempt}轮 — 受信点击展开折叠区（更多/联系方式）`)
      try {
        await clickMoreTrusted(win)
      } catch (e: any) {
        debugLog(`Step5: 第${attempt}轮 受信点击展开失败: ${e?.message || String(e)}`)
      }
      await sleep(2500)

      debugLog(`Step5: 第${attempt}轮 — 提取详情数据（电话/法人/地址）`)
      const extracted: any = await win.webContents.executeJavaScript(buildExtractDetailScript([...selfExcludePhones]))
      debugLog(`Step5: 第${attempt}轮 提取结果=${JSON.stringify(extracted).slice(0, 300)}`)

      if (extracted?.error) {
        debugLog(`Step5: 第${attempt}轮 JS提取异常: ${extracted.error}`)
        if (attempt === 2) { detailData = extracted; break }
        continue
      }

      // 兜底：电话为空 → 抓页面文本用 Node 正则补充
      if (!extracted?.phones?.length) {
        try {
          const pageText: string = await win.webContents.executeJavaScript(`document.body.innerText || ''`)
          const fb = fallbackParseDetail(pageText)
          debugLog(`Step5: 第${attempt}轮 电话为空，文本正则兜底: phones=${JSON.stringify(fb.phones)} legalRep=${fb.legalRep}`)
          if (fb.phones.length) extracted.phones = fb.phones
          if (!extracted.legalRep && fb.legalRep) extracted.legalRep = fb.legalRep
          if (!extracted.address && fb.address) extracted.address = fb.address
          extracted.hasRelatedEntry = extracted.hasRelatedEntry || fb.hasRelatedEntry
        } catch (_) {
          debugLog(`Step5: 第${attempt}轮 文本兜底也失败`)
        }
      }

      // 判断本轮是否成功：有电话 或 至少有法人+地址（说明页面内容正常）
      const hasData = (extracted?.phones?.length > 0) || (extracted?.legalRep && extracted?.address)
      if (hasData) {
        detailData = extracted
        debugLog(`Step5: 第${attempt}轮 提取成功（phones=${(extracted.phones||[]).length}, legalRep=${!!extracted.legalRep}）`)
        break
      }

      // 全空 → 记录并进入下一轮（reload）
      debugLog(`Step5: 第${attempt}轮 全空（phones=0, legalRep='${extracted?.legalRep}', address='${extracted?.address}'），${attempt < 2 ? '将reload重试' : '已耗尽重试次数'}`)
      if (attempt === 1) {
        // 第一轮全空时再试一次受信点击 + 更长等待（有时首次点击时机偏早）
        try {
          await clickMoreTrusted(win)
        } catch(_) {}
        await sleep(2000)
        const retryExtract: any = await win.webContents.executeJavaScript(buildExtractDetailScript([...selfExcludePhones]))
        debugLog(`Step5: 第${attempt}轮 额外重试=${JSON.stringify(retryExtract).slice(0,200)}`)
        if ((retryExtract?.phones?.length > 0) || (retryExtract?.legalRep && retryExtract?.address)) {
          detailData = retryExtract
          debugLog(`Step5: 第${attempt}轮 额外重试成功`)
          break
        }
      }
      if (attempt === 1) continue // 进入第2轮 reload
      detailData = extracted // 第2轮仍空就接受
    }

    // 最终安全兜底
    if (!detailData) detailData = { phones: [], legalRep: '', address: '', hasRelatedEntry: false }

    // 限流墙检测：全空且页面含会员墙关键词 → 标记免费额度可能已耗尽（解释"采不到电话"真因）
    if ((!detailData.phones || detailData.phones.length === 0) && !detailData.legal_rep && !detailData.address) {
      try {
        const bodyText: string = await win.webContents.executeJavaScript(`document.body.innerText || ''`)
        if (isQuotaWallPage(bodyText)) {
          detailData.quotaExhausted = true
          debugLog(`Step5: ⚠️ 检测到风鸟会员墙/限流页，标记 quotaExhausted=true（免费额度可能已用完）`)
        }
      } catch { /* 忽略 */ }
    }

    if (onProgress) onProgress('related', '正在提取关联企业...', 88)
    // ── Step 6: 提取关联企业（统一策略：导航到法人页提取） ──
    // 风鸟「关联N家企业>」(a.xs-link-box.fr-entcount) 与法人名链接都指向 /person/ 法人页，
    // 法人页表格列出该法人对外投资/任职的全部关联企业。直接导航到法人页最稳妥
    // （之前在详情页点「关联3家企业>」内联展开，对自动化不稳定：本地验证 table 数不增长）。
    const related: RelatedCompany[] = []
    if (detailData.legalRep && detailData.hasRelatedEntry) {
      try {
        debugLog(`Step6: 提取关联企业入口（法人=${detailData.legalRep}）`)
        // 获取法人页 URL：优先 a.xs-link-box.fr-entcount，回退法人名链接
        const personUrlRaw: string = await win.webContents.executeJavaScript(`
          (() => {
            var a = document.querySelector('a.xs-link-box.fr-entcount');
            if (a && a.getAttribute('href')) return a.getAttribute('href');
            var target = ${JSON.stringify(detailData.legalRep)};
            var links = document.querySelectorAll('a[href*="/person/"]');
            for (var i = 0; i < links.length; i++) {
              if (links[i].textContent.trim() === target) return links[i].getAttribute('href') || '';
            }
            return '';
          })()
        `)
        if (personUrlRaw) {
          let personUrl = personUrlRaw
          if (!personUrl.startsWith('http')) personUrl = RISKBIRD_BASE.replace(/\/+$/, '') + '/' + personUrl.replace(/^\/+/, '')
          debugLog(`Step6: 导航到法人页 ${personUrl.slice(0, 80)}`)
          await win.loadURL(personUrl)
          await waitForLoad(win, TIMEOUT.RELATED)
          await sleep(1200)
          const relResult: any = await win.webContents.executeJavaScript(EXTRACT_RELATED_SCRIPT)
          const comps: any[] = relResult?.companies || []
          debugLog(`Step6: 法人页提取关联企业 ${comps.length} 家: ${JSON.stringify(comps.map((c: any) => c.name)).slice(0, 300)}`)
          // 过滤掉当前公司本身
          const curPrefix = (companyName || '').slice(0, 4)
          const validComps = comps.filter((c: any) => !curPrefix || c.name.indexOf(curPrefix) === -1).slice(0, 3)
          for (const comp of validComps) {
            try {
              let compUrl = comp.href
              if (!compUrl.startsWith('http')) compUrl = RISKBIRD_BASE.replace(/\/+$/, '') + '/' + compUrl.replace(/^\/+/, '')
              // 跳过无效链接（可能是 # 或 javascript:）
              if (!compUrl || compUrl.startsWith('#') || compUrl.startsWith('javascript:')) continue
              await win.loadURL(compUrl)
              await waitForLoad(win, 8000)
              await sleep(800)
              // 关联公司详情页同样可能折叠「更多」，受信点击展开后再提取
              try { await clickMoreTrusted(win) } catch (_) { /* 无折叠可忽略 */ }
              await sleep(2000)
              const compPhones: string[] = await win.webContents.executeJavaScript(buildExtractCompanyPhonesScript([...selfExcludePhones]))
              if (compPhones.length > 0) {
                related.push({ name: comp.name, phones: compPhones, relation: '关联企业' })
                debugLog(`Step6: 关联企业「${comp.name}」电话=${compPhones.join(',')}`)
              }
            } catch { continue }
          }
        } else {
          debugLog('Step6: 未找到法人页入口（该公司可能无关联企业），跳过')
        }
      } catch (e: any) {
        debugLog(`Step6: 关联企业提取异常: ${e?.message || String(e)}`)
      }
    }
    return {
      phones: detailData.phones || [],
      address: detailData.address || '',
      legal_rep: detailData.legalRep || '',
      related,
    }
  } catch (err: any) {
    debugLog(`搜索失败: ${err?.message || String(err)}`)
    throw err
  } finally {
    searchLock = false
    setSharedState({ riskbird: 'idle' })
    // CDP debugger 用完即 detach，避免多次搜索累积 attach 状态泄漏
    try { if (win && !win.isDestroyed() && win.webContents.debugger.isAttached()) win.webContents.debugger.detach() } catch {}
    if (win && !win.isDestroyed()) {
      try {
        win.close()
      } catch {
        // 关闭窗口失败可忽略
      }
    }
    debugLog('搜索流程结束，窗口已关闭')
  }
}

// ═══════════════════════════════════════════════════════════════
//  主进程任务队列（页面切换不中断）
//  核心设计：队列状态和续查逻辑全部在主进程，前端只负责
//  添加任务 + 监听事件。无论用户切到哪个页面，队列照跑。
// ═══════════════════════════════════════════════════════════════

// ── 同公司查询冷却（防止短时间内重复查询同一公司触发风鸟限流）──
const companyCooldown = new Map<string, number>() // companyName → lastQueryTimestamp
const COOLDOWN_MS = 10 * 60 * 1000 // 10 分钟

export interface QueueTaskInfo {
  name: string
  status: 'waiting' | 'searching' | 'done' | 'error'
  error: string | null
  result?: SearchResult | null
}

interface InternalQueueTask extends QueueTaskInfo {
  result?: SearchResult | null
  addedAt: number
}

/** 全局任务队列 */
let taskQueue: InternalQueueTask[] = []
let isProcessingQueue = false
let defaultShowBrowser = false

/**
 * 向所有渲染进程窗口广播消息（替代 event.sender.send）。
 * 切换页面后 sender 会失效，但 mainWindow.webContents 一直存在。
 */
function broadcast(channel: string, data: any): void {
  try {
    BrowserWindow.getAllWindows().forEach(w => {
      if (!w.isDestroyed() && w.webContents) {
        try { w.webContents.send(channel, data) } catch { /* 窗口可能正在关闭 */ }
      }
    })
  } catch { /* 无窗口时静默 */ }
}

function buildQueueSnapshot(): { tasks: QueueTaskInfo[]; isProcessing: boolean } {
  return {
    // done 任务带上 result —— 渲染进程卸载期间完成的搜索结果，回来后靠它补存（按公司名去重，不会重复）
    tasks: taskQueue.map(({ name, status, error, result }) => ({ name, status, error: error ?? null, result: status === 'done' ? result ?? null : undefined })),
    isProcessing: isProcessingQueue,
  }
}

/**
 * 添加公司到队列并自动开始执行。
 * @param companies 公司名称数组
 * @param showBrowser 是否显示浏览器窗口（影响后续所有任务）
 */
export function enqueueTasks(companies: string[], showBrowser?: boolean): void {
  if (showBrowser !== undefined) defaultShowBrowser = showBrowser

  // 配额预警（非硬拦截）：达到上限时仍允许入队，但广播强提示，由用户决定是否切换账号
  // （风鸟按账号限制 50 次/天，切换账号即有新额度，故不硬拦，否则会误伤已切账号的用户）
  const q = getQuota()
  if (q.remaining <= 0) {
    const accName = q.accountName || q.accountId || '当前账号'
    debugLog(`[队列] ${accName} 今日免费额度已用满（used=${q.used}/${q.limit}），广播预警（不硬拦截，允许切账号后继续）`)
    broadcast('riskbird:queue:quota', { ...q, exhausted: true })
  }

  const existingNames = new Set(taskQueue.map(t => t.name))
  // 同公司冷却去重（10分钟内不重复查询同一家公司）
  const now = Date.now()
  const uniqueOnes = companies.filter(n => {
    if (!n || !n.trim()) return false
    const trimmed = n.trim()
    if (existingNames.has(trimmed)) return false
    const lastQuery = companyCooldown.get(trimmed)
    if (lastQuery && (now - lastQuery) < COOLDOWN_MS) {
      debugLog(`[队列] 跳过「${trimmed}」— 距上次查询仅 ${Math.round((now - lastQuery) / 1000)} 秒（冷却 ${COOLDOWN_MS / 1000} 秒）`)
      return false
    }
    return true
  }).map(n => n.trim())

  if (uniqueOnes.length === 0) return

  const newTasks: InternalQueueTask[] = uniqueOnes.map(name => ({
    name,
    status: 'waiting' as const,
    error: null,
    addedAt: Date.now(),
  }))
  taskQueue.push(...newTasks)

  debugLog(`[队列] 入队 ${uniqueOnes.length} 个: ${uniqueOnes.join(', ')}, 队列总长=${taskQueue.length}`)

  broadcast('riskbird:queue:update', buildQueueSnapshot())

  if (!isProcessingQueue) {
    processQueueLoop().catch(e => debugLog(`[队列] 处理循环异常: ${e?.message || e}`))
  }
}

/** 队列处理主循环：依次执行每个 waiting 任务 */
async function processQueueLoop(): Promise<void> {
  if (isProcessingQueue) return
  isProcessingQueue = true

  try {
    while (true) {
      const nextIdx = taskQueue.findIndex(t => t.status === 'waiting')
      if (nextIdx < 0) break

      const task = taskQueue[nextIdx]
      task.status = 'searching'

      debugLog(`[队列] 开始查询: ${task.name} (${nextIdx + 1}/${taskQueue.length})`)
      broadcast('riskbird:queue:update', buildQueueSnapshot())

      try {
        // ── 全局超时防护（120秒）── 防止风鸟挂起导致队列永久死锁
        const SEARCH_TIMEOUT_MS = 120 * 1000
        const result = await Promise.race([
          searchCompany(task.name, {
            showBrowser: defaultShowBrowser,
            onProgress: (stage, text, percent) => {
              broadcast('riskbird:queue:progress', {
                company: task.name,
                stage, text, percent,
                queue: buildQueueSnapshot(),
              })
            },
          }),
          new Promise<never>((_resolve, reject) =>
            setTimeout(() => reject(new Error(`查询超时（${SEARCH_TIMEOUT_MS / 1000}秒）— 风鸟页面可能卡死或网络不通，已自动跳过`)), SEARCH_TIMEOUT_MS)
          ),
        ])

        task.status = 'done'
        task.result = result

        // 记录查询时间（冷却去重用）
        companyCooldown.set(task.name, Date.now())

        debugLog(`[队列] 完成: ${task.name} → ${result.phones?.length || 0} 个电话`)

        // 全空结果警告（可能触发风鸟限流）
        if ((!result.phones || result.phones.length === 0) && !result.legal_rep && !result.address) {
          debugLog(`[队列] ⚠️ ${task.name} 返回全空数据（无电话/法人/地址）— 可能风鸟限流或详情页异常，建议稍后重试`)
        }

        broadcast('riskbird:queue:result', {
          company: task.name,
          data: result,
          queue: buildQueueSnapshot(),
        })

      } catch (err: any) {
        task.status = 'error'
        task.error = err?.message || String(err)

        debugLog(`[队列] 失败: ${task.name} → ${task.error}`)

        broadcast('riskbird:queue:error', {
          company: task.name,
          error: task.error,
          queue: buildQueueSnapshot(),
        })
      }

      // ── 配额计次：每完成一个任务（无论成败）消耗 1 次免费额度 ──
      try { const q = incQuota(); broadcast('riskbird:queue:quota', q) } catch {}

      broadcast('riskbird:queue:update', buildQueueSnapshot())
    }

    // 自动清理已完成/失败的任务（保留最近 20 条避免内存膨胀）
    if (taskQueue.length > 20) {
      taskQueue = taskQueue.filter(t => t.status === 'waiting' || t.status === 'searching')
    }
  } finally {
    isProcessingQueue = false
    broadcast('riskbird:queue:idle', null)
    debugLog('[队列] 全部完成，进入空闲')
  }
}

/** 获取当前队列状态（供前端恢复显示用） */
export function getQueueSnapshot(): { tasks: QueueTaskInfo[]; isProcessing: boolean } {
  return buildQueueSnapshot()
}

/** 清空等待中的任务（不影响正在执行的） */
export function clearWaitingTasks(): number {
  const before = taskQueue.length
  taskQueue = taskQueue.filter(t => t.status === 'searching' || t.status === 'done')
  const removed = before - taskQueue.length
  if (removed > 0) broadcast('riskbird:queue:update', buildQueueSnapshot())
  return removed
}

/** 清空全部队列（含历史记录） */
export function clearAllTasks(): void {
  taskQueue = []
  broadcast('riskbird:queue:update', buildQueueSnapshot())
}
