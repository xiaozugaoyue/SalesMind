import { useState, useRef, useCallback, useEffect, type ClipboardEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Search, Building2, Phone, MapPin, User, Trash2, Edit3, X, Loader2,
  ScanLine, AlertTriangle, Clipboard, ChevronDown, ChevronRight, Save, UserPlus, Check,
  Globe, Settings, Target, MessageCircle, Hash, Briefcase, Gauge, Tags, Monitor,
} from 'lucide-react'
import { enterpriseApi, leadsApi, riskbirdApi, enterprisePhoneApi } from '@/app/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/app/stores/toast-store'
import ConfirmDialog from '@/app/components/shared/ConfirmDialog'

// ── Utility: mask phone ──
function maskPhone(phone: string): string {
  if (!phone || phone.length < 8) return phone
  return phone.slice(0, 3) + '****' + phone.slice(7)
}

// ── CRM field options ──
const GENDER_OPTIONS = ['', '男', '女', '未知']
const DECISION_MAKER_OPTIONS = ['', '是', '否', '待确认']
const COMPANY_SIZE_OPTIONS = ['', '1-10人', '11-50人', '51-200人', '201-500人', '500人以上']
const PROFICIENCY_OPTIONS = ['', '高', '中', '低', '未评估']
const COMM_STYLE_OPTIONS = ['', '直接型', '分析型', '关系型', '表达型', '未评估']
const SOURCE_OPTIONS = ['抖音', '小红书', '微信群', '朋友推荐', '展会', '电话营销', '企业查询', '其他']

// ── 公司名提取（从 OCR 整页文字里挑出公司名候选） ──
// 强后缀：基本可判定为公司；弱关键词：需配合品牌前缀，仅在前两者无果时兜底
const COMPANY_STRONG = ['有限公司', '有限责任公司', '股份有限公司', '股份公司', '集团', '企业集团', '企业', '合伙企业', '专业合作社', '商行', '工厂', '公司']
const COMPANY_WEAK = ['科技', '文化', '传媒', '贸易', '商贸', '实业', '网络', '信息', '电子', '生物', '医疗', '能源', '环境', '教育', '咨询', '建设', '工程', '装饰', '物流', '食品', '服饰', '汽车', '机械', '电气', '软件', '智能', '通信', '光电', '新材料', '投资', '控股', '发展', '服务']

function extractCompanyNames(texts: string[]): string[] {
  const found: string[] = []
  const seen = new Set<string>()
  const push = (raw: string) => {
    // 去掉常见前缀（"企业名称："、"公司名称" 等）与括号内容，避免把标签一起带进去
    let t = raw.replace(/^(企业|公司|单位)?名称[:：\s]*/, '').trim()
    t = t.replace(/[（(].*?[)）]/g, '').replace(/[\s·•・]+/g, '')
    if (t.length >= 4 && t.length <= 30 && !seen.has(t)) { seen.add(t); found.push(t) }
  }
  for (const line of texts) {
    const clean = line.trim()
    if (clean && COMPANY_STRONG.some(k => clean.includes(k))) push(clean)
  }
  if (found.length === 0) {
    for (const line of texts) {
      const clean = line.trim()
      if (clean && COMPANY_WEAK.some(k => clean.includes(k))) push(clean)
    }
  }
  return found
}

// ── OCR 请求（本地 5199 优先，失败回退云端） ──
async function postOcr(blob: Blob): Promise<{ company_name?: string; douyin_id?: string; ip_location?: string; address?: string; all_texts?: string[] } | null> {
  const tryOcr = async (url: string, needAuth: boolean) => {
    const formData = new FormData()
    formData.append('image', blob, 'screenshot.png')
    const headers: Record<string, string> = {}
    if (needAuth) {
      const token = localStorage.getItem('lovesaleswork-auth')
      if (token) { try { const p = JSON.parse(token); if (p.token) headers['Authorization'] = 'Bearer ' + p.token } catch {} }
    }
    const resp = await fetch(url, { method: 'POST', body: formData, headers })
    return resp.json()
  }
  try {
    let j: any = null
    try { j = await tryOcr('http://127.0.0.1:5199/ocr', false) } catch { j = null }
    if (!j || j.code !== 0) { try { j = await tryOcr('/api/enterprise-phone/ocr', true) } catch { j = null } }
    if (j?.code === 0 && j.data) return j.data
    return null
  } catch { return null }
}

export default function EnterprisePage() {
  const qc = useQueryClient()
  const [leadTab, setLeadTab] = useState<'pending' | 'converted'>('pending')
  const [leadSearch, setLeadSearch] = useState('')
  const [selectedLead, setSelectedLead] = useState<Record<string, unknown> | null>(null)
  const [editingLead, setEditingLead] = useState(false)

  // ── Left: search state ──
  const [companyName, setCompanyName] = useState('')

  // ── 贴图识别公司名（独立入口，入主进程队列） ──
  const [imgRecStatus, setImgRecStatus] = useState<'idle' | 'running' | 'done' | 'error'>('idle')
  const [imgRecText, setImgRecText] = useState('')
  const imgInputRef = useRef<HTMLInputElement>(null)
  const imgZoneRef = useRef<HTMLDivElement>(null)

  // ── Search progress state ──
  const [searching, setSearching] = useState(false)

  // ── Progress state (风鸟查询步骤) ──
  const [progress, setProgress] = useState<{ stage: string; text: string; percent: number }>({ stage: '', text: '', percent: 0 })
  const [currentCompany, setCurrentCompany] = useState('')

  // ── Task queue (多公司排队查询) ──
  const [queue, setQueue] = useState<Array<{ name: string; status: 'waiting' | 'searching' | 'done' | 'error' }>>([])

  // ── OCR 提取字段（供自动落库，用 ref 避免队列续查闭包串味） ──
  const ocrMetaRef = useRef<Record<string, string>>({})
  // 用 ref 持有最新的 handleQueueResult，避免 effect 依赖它导致 TDZ / 频繁重订阅
  const handleQueueResultRef = useRef<((company: string, data: any) => void) | null>(null)

  // ── Login status ──
  const [rbLoggedIn, setRbLoggedIn] = useState(false)
  const [rbPhone, setRbPhone] = useState('')

  // ── Original values for cancel reset ──
  const [originalValues, setOriginalValues] = useState<{
    phones: string; douyin: string; legal: string; ipLocation: string; address: string
    gender: string; isDecisionMaker: string; xiaohongshu: string; wechat: string
    city: string; companySize: string; proficiency: string; commStyle: string
  } | null>(null)

  // ── Delete confirmation ──
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [deleteTargetLead, setDeleteTargetLead] = useState<Record<string, unknown> | null>(null)

  // ── Right: selected result ──
  const [editPhones, setEditPhones] = useState('')
  const [editDouyin, setEditDouyin] = useState('')
  const [editLegal, setEditLegal] = useState('')
  const [editIpLocation, setEditIpLocation] = useState('')
  const [editAddress, setEditAddress] = useState('')
  const [editGender, setEditGender] = useState('')
  const [editIsDecisionMaker, setEditIsDecisionMaker] = useState('')
  const [editXiaohongshu, setEditXiaohongshu] = useState('')
  const [editWechat, setEditWechat] = useState('')
  const [editCity, setEditCity] = useState('')
  const [editCompanySize, setEditCompanySize] = useState('')
  const [editProficiency, setEditProficiency] = useState('')
  const [editCommStyle, setEditCommStyle] = useState('')
  const [editPosition, setEditPosition] = useState('')
  const [editSource, setEditSource] = useState('风鸟查询')
  const [editNeeds, setEditNeeds] = useState('')
  const [showRelated, setShowRelated] = useState(false)
  const [importing, setImporting] = useState(false)
  const [showSettingsPopover, setShowSettingsPopover] = useState(false)
  // 有头/无头（显示浏览器窗口）本地持久化到 localStorage，避免被云端 config 覆盖导致"切了又跳回"
  const [rbHeadless, setRbHeadless] = useState<boolean>(() => { try { const v = localStorage.getItem('rb_headless'); return v === null ? false : v === '1' } catch { return false } })
  const [rbShowBrowser, setRbShowBrowser] = useState<boolean>(() => { try { const v = localStorage.getItem('rb_show_browser'); return v === null ? true : v === '1' } catch { return true } })
  const [quota, setQuota] = useState<{ date: string; used: number; limit: number; remaining: number; accountId?: string | null; accountName?: string }>({ date: '', used: 0, limit: 50, remaining: 50 })
  // ── 配额（只读显示，用户手动去风鸟网页切换账号） ──
  const [depsStatus, setDepsStatus] = useState<'idle' | 'checking' | 'ok' | 'error'>('idle')
  const [depsMsg, setDepsMsg] = useState('')

  // ── 去重查询弹窗 ──
  const [dedupDialog, setDedupDialog] = useState<{
    open: boolean
    company: string
    hits: Array<Record<string, unknown>>
    canQuery: boolean
    hasClaimable: boolean
    pendingAction: 'search' | 'queue'
    pendingNames: string[]
  }>({ open: false, company: '', hits: [], canQuery: true, hasClaimable: false, pendingAction: 'search', pendingNames: [] })

  // ── Poll login status & auto-sync cookies ──
  useEffect(() => {
    // 兜底：确保主进程知道当前登录的 SalesMind 用户，风鸟账号才不会串号
    try {
      const authRaw = localStorage.getItem('lovesaleswork-auth')
      if (authRaw) {
        const au = JSON.parse(authRaw)
        if (au?.user?.id) (window as any).electronAPI?.riskbird?.setSalesUser?.(String(au.user.id))
      }
    } catch {}
    const syncCookies = async () => {
      try {
        const cookies = await window.electronAPI?.riskbird.getCookies()
        const localPhone = await (window as any).electronAPI?.riskbird.getPhone()
        if (cookies && cookies.length > 0) {
          await enterprisePhoneApi.authSaveCookies(cookies as Record<string, unknown>[], localPhone as string)
        }
      } catch { /* silent */ }
    }
    syncCookies().then(async () => {
      // 优先使用本地从登录页 DOM 提取的手机号（最可靠），fallback 到服务端 cookie 解析
      let localPhone = ''
      try { localPhone = await (window as any).electronAPI?.riskbird.getPhone() } catch {}
      riskbirdApi.loginStatus().then(r => {
        if (r?.code === 0) {
          const loggedIn = r.data?.logged_in ?? false
          setRbLoggedIn(loggedIn)
          // 本地提取优先（从风鸟页面DOM获取），否则用服务端返回
          const phone = localPhone || (r.data?.phone ?? '')
          setRbPhone(phone)
          // 自动持久化：风鸟已登录且拿到手机号，但本机还没保存过该账号时静默保存，
          // 使配额能按账号独立计数（解决"剩余次数不变"），并消除首页红字误报。
          // saveCurrentAccount 同名同用户会覆盖更新，不会重复建账号。
          if (loggedIn && phone) {
            try {
              (window as any).electronAPI?.riskbird?.accounts?.saveCurrent?.(phone)
                .then(() => { try { (window as any).electronAPI?.riskbird?.getQuota?.().then((q: any) => q && setQuota(q)).catch(() => {}) } catch {} })
                .catch(() => {})
            } catch {}
          }
        }
      }).catch(() => {})
      // 注意：本地有头/无头为前端本地持久化（localStorage），不读云端 config
      // 云端 config.headless 仅给云端 Playwright 用，若读它会把本地设置覆盖成云端值导致"切了又跳回"
      riskbirdApi.getConfig().catch(() => {})
    })
  }, [])

  // ── 监听风鸟查询进度事件 ──
  useEffect(() => {
    const unsub = (window as any).electronAPI?.riskbird.onProgress?.((data: { stage: string; text: string; percent: number }) => {
      setProgress({ stage: data.stage, text: data.text, percent: data.percent })
    })
    return () => { try { unsub?.() } catch {} }
  }, [])

  // ── 主进程队列事件监听（页面切换不中断的核心） ──
  useEffect(() => {
    try {
      const api = (window as any).electronAPI?.riskbird?.queue
      if (!api) return

      // 初始化时读取今日配额
      try { (window as any).electronAPI?.riskbird?.getQuota?.().then((q: any) => { if (q) setQuota(q) }).catch(() => {}) } catch {}

      const unsubs: Array<() => void> = []

      // 页面挂载时恢复队列状态（含搜索中状态）
      api.status().then((status: any) => {
        if (status?.tasks) {
          setQueue(status.tasks)
          // 主进程还在跑 → 恢复 searching 状态，避免"卡在查询中"但没进度条
          if (status.isProcessing) {
            setSearching(true)
            setProgress({ stage: 'queue', text: '队列查询中...', percent: 0 })
          }
          // 切页回来时：把卸载期间已完成(done)但 IPC 事件没被接收、未存库的结果补处理
          // （buildQueueSnapshot 已带 done 任务的 result；按公司名去重，不会重复存）
          for (const t of status.tasks) {
            if (t.status === 'done' && t.result) {
              try { handleQueueResultRef.current?.(t.name, t.result) } catch {}
            }
          }
        }
        // 切页回来时，刷新一次待清洗列表——把离开期间主进程已存进库的结果捞回来显示
        // （结果通过 autoSaveToLeads 入库，但离开时 IPC 事件无人监听，回来需主动拉取）
        try { qc.invalidateQueries({ queryKey: ['leads'] }) } catch {}
      }).catch(() => {})

      // 队列进度推送
      unsubs.push(api.onProgress((data: any) => {
        try { setProgress({ stage: data.stage || '', text: data.text || '', percent: data.percent || 0 }) } catch {}
        try { setCurrentCompany(data.company || '') } catch {}
        try { if (data.queue) setQueue(data.queue.tasks) } catch {}
      }))

      // 单个任务完成
      unsubs.push(api.onResult((data: any) => {
        try { handleQueueResultRef.current?.(data.company, data.data) } catch {}
        try { if (data.queue) setQueue(data.queue.tasks) } catch {}
        try { if (data.data?.quotaExhausted) toast.warning(`${data.company}：风鸟免费额度可能已用完，本次未返回数据`) } catch {}
      }))

      // 单个任务失败（不关闭 searching，可能还有其他任务在跑）
      unsubs.push(api.onError((data: any) => {
        toast.error(`${data.company || ''}: ${data.error || '未知错误'}`)
        setProgress({ stage: 'error', text: `${data.company || ''} 查询失败`, percent: 0 })
        try { if (data.queue) setQueue(data.queue.tasks) } catch {}
        // 注意：这里不 setSearching(false)，由 onIdle 统一关
      }))

      // 队列状态变更（任务状态切换等）
      unsubs.push(api.onUpdate((data: any) => {
        try { setQueue(data.tasks || []) } catch {}
      }))

      // 全部完成
      unsubs.push(api.onIdle(() => {
        setSearching(false)
        setProgress({ stage: 'done', text: '全部查询完成', percent: 100 })
      }))

      // 配额变更（每次查询后主进程广播最新剩余；耗尽时提示）
      try {
        const unsubQuota = api.onQuota?.((data: any) => {
          if (data) {
            setQuota(data)
            if (data.exhausted) toast.warning('今日风鸟免费查询额度已用完（50次/天），请明日再试')
          }
        })
        if (unsubQuota) unsubs.push(unsubQuota)
      } catch {}

      return () => unsubs.forEach(u => { try { u() } catch {} })
    } catch (e) {
      console.error('[Queue useEffect] 初始化失败:', e)
    }
  }, [])

  // ── Leads list query ──
  const { data: leadsData, isLoading: leadsLoading } = useQuery({
    queryKey: ['leads', leadTab, leadSearch],
    queryFn: () => leadsApi.list({ status: leadTab, search: leadSearch, page_size: '100' }),
    refetchInterval: searching ? 15000 : false, // 仅在查企业中才轮询刷新列表，空闲时不无谓重渲染
  })
  const leads = (leadsData?.data?.items || []) as Array<Record<string, unknown>>

  // ── OCR → 提取公司名 → 去重 → 入主进程队列（自动查风鸟，切页不中断） ──
  const runOcrToQueue = useCallback(async (blob: Blob) => {
    setImgRecStatus('running')
    setImgRecText('OCR 识别中...')
    try {
      const d = await postOcr(blob)
      if (!d) { setImgRecStatus('error'); setImgRecText('OCR 失败'); toast.error('OCR 识别失败'); return }
      // 把 OCR 识别出的结构化字段（抖音号/IP属地/地址）暂存，供后续建 lead 使用
      // —— 之前这里漏了赋值，导致图片识别的抖音号永远传不进待清洗/客户
      ocrMetaRef.current = {
        douyin_id: d.douyin_id || '',
        ip_location: d.ip_location || '',
        address: d.address || '',
        company_name: d.company_name || '',
      }
      let names = extractCompanyNames(d.all_texts || [])
      if (names.length === 0 && d.company_name) names = [d.company_name]
      if (names.length === 0) {
        setImgRecStatus('error'); setImgRecText('未识别到公司名')
        toast.error('图片中未识别到公司名')
        return
      }
      // 去重检查后再入队（命中则弹窗确认）
      await dedupAndQueue(names, 'queue')
      setImgRecStatus('done')
      setImgRecText(`识别到 ${names.length} 家公司`)
    } catch {
      setImgRecStatus('error'); setImgRecText('OCR 服务不可用')
      toast.error('OCR 服务不可用')
    }
  }, [])

  // ── 粘贴图片 → OCR 识别公司名 → 去重 → 入队（与「📷 贴图识别公司名」同一流程） ──
  const handlePaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const items = e.clipboardData?.items
    if (!items) return
    for (const it of items) {
      if (it.kind === 'file' && it.type.startsWith('image/')) {
        const file = it.getAsFile()
        if (file) { e.preventDefault(); runOcrToQueue(file); break }
      }
    }
  }

  // ── 统一结果处理：查询结果 → 存待清洗 + 自动选中 ──
  // runSearch 和 handleQueueResult 都调用此函数
  const applySearchResult = useCallback(async (company: string, data: any) => {
    const ocrMeta = ocrMetaRef.current || {}
    // 抖音号优先级：图片 OCR 识别 > 风鸟查询结果（直接对应用户反馈：图片识别的抖音号没进客户）
    const meta = {
      ...ocrMeta,
      douyin_id: ocrMeta.douyin_id || (data.douyin_id || '') || '',
      ip_location: (data.ip_location || '') || ocrMeta.ip_location || '',
    }
    // 1. 存待清洗（去重+关联企业）
    await autoSaveToLeads({ company, phones: data.phones || [], legal_rep: data.legal_rep || '', address: data.address || ocrMeta.address || '', source: '企业查询', meta, related: data.related || [] })
    // 1.5 等 React Query 缓存刷新完，确保左侧列表立刻出现该企业（不等 15s 自动轮询）
    try { await qc.refetchQueries({ queryKey: ['leads'] }) } catch {}
    // 2. 历史记录（异步不阻塞）
    enterpriseApi.saveSearchResult({ company, ...data }).catch(() => {})
    // 3. 从 leads 列表查出刚存的记录 → 自动选中（右侧展示详情）
    try {
      const r = await leadsApi.list({ search: company, page_size: '1' })
      const items = (r?.data?.items || []) as Array<Record<string, unknown>>
      const justSaved = items.find(i => (i.company || '') === company)
      if (justSaved) setSelectedLead(justSaved)
    } catch { /* 选中失败不阻断 */ }
    // 结果提示：全空时给限流预警
    const phoneCount = (data.phones || []).length
    const isEmpty = phoneCount === 0 && !data.legal_rep && !data.address
    if (isEmpty) {
      toast.warning(`${company} 查询返回空数据（可能风鸟限流，建议5-10分钟后重试）`, { duration: 6000 })
    } else {
      toast.success(`${company} 查询完成 (${phoneCount} 个电话)`)
    }
  }, [])

  // ── Search via Electron IPC（直接搜索，不入队列） ──
  const runSearch = async (company: string) => {
    setSearching(true)
    setCurrentCompany(company)
    // 显式算出本次搜索的窗口模式，便于排查「有头模式」开关是否真生效
    const showBrowser = rbShowBrowser && !rbHeadless
    if (!showBrowser) {
      toast.warning('⚠️ 当前为无头模式（窗口隐藏），如需看到浏览器请先开启「有头模式」', { duration: 4000 })
    } else {
      toast.success('✅ 有头模式（将显示浏览器窗口）', { duration: 2000 })
    }
    console.log(`[runSearch] showBrowser=${showBrowser} rbShowBrowser=${rbShowBrowser} rbHeadless=${rbHeadless}`)
    setProgress({ stage: 'init', text: showBrowser ? '正在打开风鸟浏览器窗口...' : '正在后台查询...', percent: 8 })
    try {
      const result = await (window as any).electronAPI.riskbird.search(company, { showBrowser })
      if (result.success && result.data) {
        await applySearchResult(company, result.data)
      } else {
        toast.error(result.error || '未找到结果')
      }
    } catch (e: any) {
      toast.error(e.message || '搜索出错')
    } finally {
      setSearching(false)
      setProgress({ stage: 'done', text: '查询完成', percent: 100 })
    }
  }

  /** 队列模式：主进程推送回单个任务完成 */
  const handleQueueResult = useCallback((company: string, data: any) => {
    applySearchResult(company, data)
    setProgress({ stage: 'done', text: `${company} 查询完成`, percent: 100 })
  }, [applySearchResult])
  // 同步最新 handleQueueResult 到 ref（供队列 useEffect 调用，避免 TDZ）
  handleQueueResultRef.current = handleQueueResult

  // 自动存待清洗（按公司名去重）
  const autoSaveToLeads = async (p: {
    company: string; phones: string[]; legal_rep: string; address: string; source: string; meta: Record<string, string>; related?: any[]
  }) => {
    try {
      const existing = await leadsApi.list({ search: p.company, page_size: '20' })
      const items = (existing?.data?.items || []) as Array<Record<string, unknown>>
      const match = items.find(i => (i.company || '') === p.company)
      const extra = {
        douyin_id: p.meta.douyin_id || undefined,
        xiaohongshu_id: p.meta.xiaohongshu_id || undefined,
        wechat_id: p.meta.wechat_id || undefined,
        ip_location: p.meta.ip_location || undefined,
        city: p.meta.city || undefined,
        company_size: p.meta.company_size || undefined,
        proficiency: p.meta.proficiency || undefined,
        communication_style: p.meta.communication_style || undefined,
        gender: p.meta.gender || undefined,
        is_decision_maker: p.meta.is_decision_maker === '是' || undefined,
        position: p.meta.position || undefined,
        needs: p.meta.needs || undefined,
        // 关联企业（仅展示参考）：随查询结果一起存进待清洗，重开照样能看到
        related: p.related && p.related.length ? p.related : undefined,
      }
      if (match) {
        // 合并而非覆盖 extra_data，避免重查时把已存的 OCR/关联企业字段冲掉
        const definedExtra = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined))
        const mergedExtra = { ...getExtra(match), ...definedExtra }
        await leadsApi.update(match.id as number, {
          company: p.company, phones: p.phones.join('\n'), legal_rep: p.legal_rep, address: p.address, source: p.source, douyin_id: p.meta.douyin_id || '', extra_data: mergedExtra,
        })
      } else {
        await leadsApi.create({
          company: p.company, phones: p.phones.join('\n'), legal_rep: p.legal_rep, address: p.address, source: p.source, status: 'pending', douyin_id: p.meta.douyin_id || '', extra_data: extra,
        })
      }
      qc.invalidateQueries({ queryKey: ['leads'] })
    } catch {}
  }

  // ── 去重查询 → 确认 → 入队（核心流程） ──
  const doAddToQueue = async (names: string[]) => {
    try {
      const api = (window as any).electronAPI?.riskbird?.queue
      if (!api) { toast.error('队列接口不可用，请重启应用'); return }

      // 入队前配额提示（不硬拦截：风鸟每个账号独立 50 次/天，用户可切换账号继续）
      try {
        const qInfo = await (window as any).electronAPI?.riskbird?.getQuota?.()
        if (qInfo && qInfo.remaining <= 0) {
          toast.warning(`当前风鸟账号「${qInfo.accountName || '该账号'}」今日免费额度已用满，切换账号后可继续`)
        }
      } catch {}

      // ← 关键：入队前清旧选中状态，避免"卡在查询中"
      setSelectedLead(null)
      setSearching(true)
      setProgress({ stage: 'queue', text: `队列查询中 (${names.length} 家)...`, percent: 0 })
      setCurrentCompany('')
      
      const result = await api.add(names, rbShowBrowser && !rbHeadless)
      if (result.success) {
        if (names.length > 1) toast.info(`已添加 ${names.length} 家公司到查询队列`)
        else toast.info(`正在查询: ${names[0]}`)
        setQueue(result.queue?.tasks || [])
      } else {
        // 入队失败 → 回退搜索状态
        setSearching(false)
        setProgress({ stage: 'error', text: result.error || '加入队列失败', percent: 0 })
        toast.error(result.error || '加入队列失败')
      }
    } catch (e: any) {
      setSearching(false)
      toast.error(e.message || '操作失败')
    }
    setCompanyName('')
  }

  // 去重检查：对每个公司名查重，有命中的弹确认
  const dedupAndQueue = async (names: string[], action: 'search' | 'queue' = 'search') => {
    if (names.length === 0) return
    // 逐个公司去重（取第一个有命中的结果弹窗；如果多个公司分别命中，优先处理第一个）
    for (const name of names) {
      try {
        const res = await enterpriseApi.dedupCheck(name)
        const data = res?.data as any
        if (data?.hit_count > 0) {
          // 有命中 → 弹窗确认
          setDedupDialog({
            open: true,
            company: name,
            hits: data.hits || [],
            canQuery: data.can_query,
            hasClaimable: data.has_claimable,
            pendingAction: action,
            pendingNames: names,
          })
          return // 等用户操作弹窗
        }
      } catch { /* 去重失败不阻塞，直接入队 */ }
    }
    // 全部无命中 → 直接入队
    await doAddToQueue(names)
  }

  // 去重弹窗：用户确认继续查询
  const handleDedupConfirm = async () => {
    const { pendingNames } = dedupDialog
    setDedupDialog(prev => ({ ...prev, open: false }))
    await doAddToQueue(pendingNames)
  }

  // 去重弹窗：取消
  const handleDedupCancel = () => {
    setDedupDialog(prev => ({ ...prev, open: false }))
    toast.info('已取消查询')
  }

  // 去重弹窗：捡回公海池记录
  const handleDedupClaim = async (customerId: number) => {
    try {
      await enterpriseApi.claimFromPublic(customerId)
      toast.success('已从公海池捡回到你的名下')
      qc.invalidateQueries({ queryKey: ['customers'] })
      // 捡回后关闭弹窗，不入队查询（因为已有记录）
      setDedupDialog(prev => ({ ...prev, open: false }))
    } catch { toast.error('捡回失败') }
  }

  // ── 清空队列（同步主进程 + 重置全部搜索状态） ──
  const handleClearQueue = async () => {
    const api = (window as any).electronAPI?.riskbird?.queue
    if (api) {
      try { await api.clearAll() } catch { /* 主进程可能无运行中任务 */ }
    }
    setQueue([])
    setSearching(false)
    setProgress({ stage: 'idle', text: '', percent: 0 })
    setCurrentCompany('')
  }

  const handleSearch = async () => {
    const raw = companyName.trim(); if (!raw) return
    const names = raw.split(/[,，、\n]+/).map(s => s.trim()).filter(Boolean)
    if (names.length === 0) return
    // 先去重再入队
    await dedupAndQueue(names, 'search')
  }

  // ── Browser config toggle handlers ──
  const handleToggleHeadless = () => {
    const newHeadless = !rbHeadless
    setRbHeadless(newHeadless)
    try { localStorage.setItem('rb_headless', newHeadless ? '1' : '0') } catch {}
    // 纯本地持久化，不调云端 setConfig（避免被云端值覆盖回写）
    toast.info(newHeadless ? '已切换为无头模式（窗口隐藏运行）' : '已切换为有头模式（将显示浏览器窗口）')
  }

  const handleToggleShowBrowser = (checked: boolean) => {
    setRbShowBrowser(checked)
    try { localStorage.setItem('rb_show_browser', checked ? '1' : '0') } catch {}
    // 纯本地持久化，不调云端
  }

  // ── Dependency check ──
  const handleCheckDeps = async () => {
    setDepsStatus('checking')
    setDepsMsg('')
    try {
      const r = await riskbirdApi.depsCheck()
      if (r?.code === 0) {
        setDepsStatus('ok')
        setDepsMsg(r.data?.message || '所有依赖正常')
        toast.success('依赖检查通过')
      } else {
        setDepsStatus('error')
        setDepsMsg(r?.message || r.data?.message || '依赖检查失败')
        toast.error(r?.message || '依赖检查失败')
      }
    } catch {
      setDepsStatus('error')
      setDepsMsg('依赖检查不可用')
      toast.error('依赖检查不可用')
    }
  }

  // ── Reset search form ──
  const handleResetSearch = () => {
    if (originalValues) {
      setEditPhones(originalValues.phones)
      setEditLegal(originalValues.legal)
      setEditIpLocation(originalValues.ipLocation)
      setEditAddress(originalValues.address)
      setEditDouyin(originalValues.douyin)
      setEditGender(originalValues.gender)
      setEditIsDecisionMaker(originalValues.isDecisionMaker)
      setEditXiaohongshu(originalValues.xiaohongshu)
      setEditWechat(originalValues.wechat)
      setEditCity(originalValues.city)
      setEditCompanySize(originalValues.companySize)
      setEditProficiency(originalValues.proficiency)
      setEditCommStyle(originalValues.commStyle)
      setEditPosition('')
      setEditSource('风鸟查询')
      setEditNeeds('')
    }
  }

  // ── Select lead from list ──
  const handleSelectLead = (lead: Record<string, unknown>) => {
    setSelectedLead(lead)
    setEditingLead(false)
  }

  // ── Convert lead to customer ──
  const handleConvert = async () => {
    if (!selectedLead) return
    try {
      console.log('[convert] selectedLead.id =', selectedLead.id, 'type =', typeof selectedLead.id)
      await leadsApi.convert(selectedLead.id as number)
      toast.success('已录入客户管理')
      setSelectedLead(null)
      qc.invalidateQueries({ queryKey: ['leads'] })
      qc.invalidateQueries({ queryKey: ['customers'] })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('[convert] failed:', err)
      toast.error(`录入失败: ${msg}`)
    }
  }

  const handleDeleteLead = async (id: number) => {
    try {
      await leadsApi.delete(id)
      if (selectedLead?.id === id) setSelectedLead(null)
      qc.invalidateQueries({ queryKey: ['leads'] })
      toast.success('已删除')
    } catch { toast.error('删除失败') }
  }

  const handleConfirmDelete = async () => {
    if (!deleteTargetLead) return
    await handleDeleteLead(deleteTargetLead.id as number)
    setShowDeleteConfirm(false)
    setDeleteTargetLead(null)
  }

  const handleSaveLeadEdit = async () => {
    if (!selectedLead || !editingLead) return
    const mergedExtra = {
      ...getExtra(selectedLead),
      ip_location: (document.getElementById('lead-edit-ip') as HTMLInputElement)?.value,
      gender: (document.getElementById('lead-edit-gender') as HTMLSelectElement)?.value,
      is_decision_maker: (document.getElementById('lead-edit-decision') as HTMLSelectElement)?.value,
      wechat_id: (document.getElementById('lead-edit-wechat') as HTMLInputElement)?.value,
      xiaohongshu_id: (document.getElementById('lead-edit-xiaohongshu') as HTMLInputElement)?.value,
      city: (document.getElementById('lead-edit-city') as HTMLInputElement)?.value,
      company_size: (document.getElementById('lead-edit-size') as HTMLSelectElement)?.value,
      proficiency: (document.getElementById('lead-edit-proficiency') as HTMLSelectElement)?.value,
      communication_style: (document.getElementById('lead-edit-comm') as HTMLSelectElement)?.value,
    }
    const payload = {
      company: (document.getElementById('lead-edit-company') as HTMLInputElement)?.value || selectedLead.company,
      phones: (document.getElementById('lead-edit-phones') as HTMLTextAreaElement)?.value || selectedLead.phones,
      douyin_id: (document.getElementById('lead-edit-douyin') as HTMLInputElement)?.value,
      legal_rep: (document.getElementById('lead-edit-legal') as HTMLInputElement)?.value,
      address: (document.getElementById('lead-edit-address') as HTMLInputElement)?.value,
      source: (document.getElementById('lead-edit-source') as HTMLSelectElement)?.value || selectedLead.source,
      extra_data: mergedExtra,
    }
    try {
      await leadsApi.update(selectedLead.id as number, payload)
      setSelectedLead({ ...selectedLead, ...payload })
      toast.success('已更新')
      setEditingLead(false)
      qc.invalidateQueries({ queryKey: ['leads'] })
    } catch (e: any) { toast.error('更新失败: ' + (e?.message || e)) }
  }

  const getExtra = (lead: Record<string, unknown>): Record<string, unknown> => {
    try {
      const ed = lead.extra_data
      if (!ed) return {}
      // 后端 _row() 用 dict(r) 返回原始行，extra_data 存的是 json.dumps 字符串
      if (typeof ed === 'string') return JSON.parse(ed) || {}
      return ed as Record<string, unknown>
    } catch { return {} }
  }

  // 关联企业区块（查询结果 & 待清洗详情共用，保证两边一模一样）
  const renderRelatedSection = (relatedList: any[]) => {
    if (!relatedList || relatedList.length === 0) return null
    return (
      <div className="border border-indigo-500/[.08] rounded-[14px] overflow-hidden">
        <button onClick={() => setShowRelated(!showRelated)}
          className="w-full px-4 py-2.5 bg-indigo-500/[.03] text-[11px] font-semibold text-gray-500 flex items-center gap-2 hover:bg-indigo-500/[.06] transition-colors">
          <Building2 size={12} className="text-indigo-400 dark:text-indigo-300" />
          关联企业 · {relatedList.length} 家 · 仅展示参考
          {showRelated ? <ChevronDown size={12} className="ml-auto" /> : <ChevronRight size={12} className="ml-auto" />}
        </button>
        {showRelated && (
          <div className="p-4 border-t border-[var(--border)] bg-[var(--muted)]/20 space-y-2.5">
            {relatedList.map((r, i) => {
              const firstChar = (r.name || '?')[0]
              const relation = r.relation || ''
              const isSameLegal = /法人/.test(relation)
              const isBranch = /分支|子公|母公/.test(relation)
              const isInvest = /投资|股东|控股/.test(relation)
              const avatarCls = cn(
                'w-8 h-8 rounded-[10px] flex items-center justify-center text-[13px] font-bold shrink-0 border',
                isSameLegal && 'bg-indigo-500/10 text-indigo-400 dark:text-indigo-300 border-indigo-500/20',
                isBranch && 'bg-pink-500/10 text-pink-600 dark:text-pink-400 border-pink-500/20',
                isInvest && 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
                !isSameLegal && !isBranch && !isInvest && 'bg-gray-100 dark:bg-slate-700/50 text-gray-500 dark:text-gray-400 border-gray-200 dark:border-[var(--border)]',
              )
              const tagCls = cn(
                'text-[9px] px-2.5 py-0.5 rounded-[10px] font-semibold tracking-[.5px] shrink-0 border',
                isSameLegal && 'bg-amber-500/[.08] text-amber-700 dark:text-amber-400 border-amber-500/[.15]',
                isBranch && 'bg-pink-500/[.08] text-pink-700 dark:text-pink-400 border-pink-500/[.15]',
                isInvest && 'bg-green-500/[.08] text-green-700 dark:text-green-400 border-green-500/[.15]',
                !isSameLegal && !isBranch && !isInvest && 'bg-gray-100 dark:bg-slate-700/50 text-gray-500 dark:text-gray-400 border-gray-200 dark:border-[var(--border)]',
              )
              return (
                <div key={i}
                  className="group flex items-center gap-3 px-4 py-3.5 bg-[var(--muted)] border border-[var(--border)] rounded-[14px] transition-colors duration-200 hover:border-[var(--primary)]/20 relative overflow-hidden">
                  <div className={avatarCls}>{firstChar}</div>
                  {relation && <span className={tagCls}>{relation}</span>}
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-semibold text-[var(--foreground)] truncate">{r.name}</div>
                    <div className="text-[9px] text-[#c4c4cd] mt-0.5 flex flex-wrap items-center gap-1.5">
                      {(r.phones && r.phones.length > 0 ? r.phones : (r.phone ? [r.phone] : [])).map((p: string, pi: number) => (
                        <span key={pi}
                          onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(p); toast.success('已复制: ' + p) }}
                          className="text-indigo-400/80 dark:text-indigo-300/70 font-medium bg-indigo-500/[.06] px-1.5 py-0.5 rounded-[6px] border border-indigo-500/10 cursor-pointer hover:bg-indigo-500/15 transition-colors"
                          title={`点击复制: ${p}`}>{p}</span>
                      ))}
                      {r.representative ? <span className="ml-0.5">法人: {r.representative}</span> : ''}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  // ── 顶部状态派生值（简化：只用当前风鸟登录态） ──
  const displayPhone = rbPhone || ''
  const connected = rbLoggedIn

  // ── Render ──
  return (
    <div className="flex h-full overflow-hidden" onPaste={handlePaste}>
      {/* ═══ LEFT PANE ═══ */}
      <div className="w-[420px] min-w-[340px] border-r border-indigo-500/[.08] flex flex-col overflow-hidden relative">
        {/* Top bar — 状态显示（用户手动去风鸟网页切换账号） */}
        <div className="flex items-center gap-2 px-4 py-3 bg-[var(--muted)]/30 border-b border-[var(--border)] shrink-0">
          <div className="flex items-center gap-1.5">
            <span className={cn('w-2.5 h-2.5 rounded-full shadow-[0_0_12px_rgba(34,197,94,.35)]', connected ? 'bg-green-500' : 'bg-red-400')} style={{ animation: 'pulse-dot 2s ease-in-out infinite' }} />
            <span className="text-xs font-semibold text-gray-500 tracking-[.5px]">
              {connected
                ? `已连接 ${maskPhone(displayPhone)} · 剩余 ${quota.remaining}/${quota.limit}`
                : '风鸟未登录'}
            </span>
          </div>
          <span className="flex-1" />
          {/* Config toggle */}
          <div className="relative">
            <button onClick={() => setShowSettingsPopover(v => !v)}
              className={cn(
                'w-7 h-7 rounded-lg flex items-center justify-center transition-all',
                showSettingsPopover || !rbHeadless ? 'bg-indigo-500 text-white' : 'bg-indigo-500/10 text-indigo-400 dark:text-indigo-300 hover:bg-indigo-500/20'
              )} title="切换面板">
              <Monitor size={13} />
            </button>
            {showSettingsPopover && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowSettingsPopover(false)} />
                <div className="absolute right-0 top-8 z-50 w-52 rounded-lg border border-indigo-500/10 glass-strong shadow-lg p-3 space-y-3 text-xs">
                  {/* 有头模式 toggle */}
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-gray-600 dark:text-gray-300">有头模式</span>
                    <button
                      role="switch"
                      aria-checked={!rbHeadless}
                      onClick={() => handleToggleHeadless()}
                      className={cn(
                        'relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors',
                        !rbHeadless ? 'bg-indigo-500' : 'bg-gray-300 dark:bg-slate-600/50',
                      )}
                    >
                      <span className={cn(
                        'pointer-events-none inline-block h-4 w-4 rounded-full bg-[var(--background)] shadow transform ring-0 transition-transform',
                        !rbHeadless ? 'translate-x-4' : 'translate-x-0',
                      )} />
                    </button>
                  </label>

                  {/* 显示浏览器窗口 toggle */}
                  <label className={cn(
                    'flex items-center justify-between',
                    rbHeadless ? 'cursor-not-allowed opacity-40' : 'cursor-pointer',
                  )}>
                    <span className="text-gray-600 dark:text-gray-300">显示浏览器窗口</span>
                    <button
                      role="switch"
                      aria-checked={rbShowBrowser}
                      disabled={rbHeadless}
                      onClick={() => { if (!rbHeadless) handleToggleShowBrowser(!rbShowBrowser) }}
                      className={cn(
                        'relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors',
                        rbHeadless ? 'bg-gray-200' : rbShowBrowser ? 'bg-indigo-500' : 'bg-gray-300 dark:bg-slate-600/50',
                      )}
                    >
                      <span className={cn(
                        'pointer-events-none inline-block h-4 w-4 rounded-full bg-[var(--background)] shadow transform ring-0 transition-transform',
                        rbShowBrowser ? 'translate-x-4' : 'translate-x-0',
                      )} />
                    </button>
                  </label>

                  {rbHeadless && (
                    <p className="text-[10px] text-gray-400">无头模式下此选项不可用</p>
                  )}

                  <hr className="border-indigo-500/10" />
                  <button onClick={handleCheckDeps}
                    className={cn('w-full text-left px-2 py-1 rounded hover:bg-[var(--muted)]', depsStatus === 'error' && 'text-red-400')}>
                    检查依赖
                  </button>
                </div>
              </>
            )}
          </div>
          {/* Deps indicator */}
          {depsStatus === 'error' && (
            <span className="w-1.5 h-1.5 rounded-full bg-red-400" title={depsMsg || '依赖异常'} />
          )}
        </div>

        {/* 仅当风鸟完全未登录时提示（已连接则不再误报，账号由登录时自动保存） */}
        {!connected && (
          <div className="mx-3 mt-2 mb-1 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-700 dark:text-amber-400 flex items-start gap-2 leading-relaxed">
            <span className="mt-px shrink-0">⚠️</span>
            <span>风鸟尚未登录。点击右上角设置图标 → 「打开风鸟登录」登录后，本机将自动保存账号并独立统计每日查询次数。</span>
          </div>
        )}

        {/* 搜索框 + 贴图识别公司名 */}
        <div className="p-3.5 border-b border-[var(--border)] shrink-0 space-y-2.5">
          <div className="flex gap-2">
            <input type="text" value={companyName} onChange={e => setCompanyName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSearch()}
              placeholder="输入企业名称（多家用、分隔）..."
              className="flex-1 px-3 py-2 rounded-[10px] border border-[var(--border)] bg-[var(--muted)] text-xs outline-none focus:border-[var(--primary)]/40 focus:shadow-[0_0_0_3px_rgba(99,102,241,.06)] placeholder:text-[var(--muted-foreground)] text-[var(--foreground)]" />
            <button onClick={handleSearch} disabled={!companyName.trim() || searching || queue.some(q => q.status === 'searching' || q.status === 'waiting')}
              className="px-4 py-2 rounded-[10px] bg-gradient-to-r from-indigo-500 to-violet-600 text-white text-xs font-semibold hover:shadow-lg hover:shadow-indigo-500/25 hover:-translate-y-px disabled:opacity-50 flex items-center gap-1 min-w-[56px] justify-center transition-all whitespace-nowrap">
              {searching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
              <span className="hidden sm:inline">{searching ? '...' : '搜索'}</span>
            </button>
          </div>

          {/* 贴图识别公司名 → 入队（独立入口，与上方联系方式贴图区分） */}
          <div
            ref={imgZoneRef}
            tabIndex={0}
            className={cn(
              'mt-2 rounded-[12px] border-2 border-dashed transition-all cursor-pointer px-3 py-2.5 flex items-center gap-2.5 outline-none',
              'border-violet-500/[.22] bg-gradient-to-r from-violet-500/[.04] to-fuchsia-500/[.02] hover:border-violet-500/40 focus:border-violet-500/50',
              imgRecStatus === 'running' && 'border-violet-500/60',
            )}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault(); e.stopPropagation()
              const file = e.dataTransfer.files[0]
              if (file?.type.startsWith('image/')) { runOcrToQueue(file); imgZoneRef.current?.focus() }
            }}
            onPaste={(e) => {
              const items = e.clipboardData?.items
              if (!items) return
              for (const item of Array.from(items)) {
                if (item.type.startsWith('image/')) {
                  e.preventDefault(); e.stopPropagation()
                  const blob = item.getAsFile()
                  if (blob) { runOcrToQueue(blob); imgZoneRef.current?.focus() }
                  return
                }
              }
            }}
            onClick={() => imgInputRef.current?.click()}
          >
            {imgRecStatus === 'running' ? (
              <Loader2 size={16} className="animate-spin text-violet-500 shrink-0" />
            ) : (
              <ScanLine size={16} className="text-violet-500/80 shrink-0" />
            )}
            <div className="flex-1 min-w-0">
              <p className="text-[12px] font-semibold text-gray-700 dark:text-gray-200">
                {imgRecStatus === 'idle' ? '📷 贴图识别公司名（Ctrl+V / 拖拽 / 点选）' : (imgRecText || '识别中...')}
              </p>
              <p className="text-[10px] text-gray-400 truncate">识别后自动加入队列查风鸟 · 切页不中断</p>
            </div>
            <input ref={imgInputRef} type="file" accept="image/*" multiple className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files || [])
                files.forEach(f => runOcrToQueue(f))
                e.target.value = ''
              }} />
          </div>

          {/* 风鸟查询进度条（搜索中 or 队列有活跃任务时显示） */}
          {(searching || queue.some(q => q.status === 'searching' || q.status === 'waiting')) && (
            <div className="mt-2.5 px-3 py-2 rounded-[10px] bg-[var(--muted)] border border-[var(--border)]">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[10px] font-medium text-indigo-400 dark:text-indigo-300 flex items-center gap-1.5">
                  <Loader2 size={11} className="animate-spin" />{progress.text || '正在查询...'}
                </span>
                <span className="text-[10px] font-semibold text-gray-400 tabular-nums">{progress.percent}%</span>
              </div>
              <div className="h-1.5 bg-gray-100 dark:bg-slate-700/50 rounded-full overflow-hidden">
                <div className="h-full bg-gradient-to-r from-indigo-500 to-violet-600 rounded-full transition-all duration-500 ease-out"
                  style={{ width: `${progress.percent || 0}%` }} />
              </div>
              {currentCompany && (
                <div className="text-[9px] text-gray-400 mt-1 truncate">当前：{currentCompany}</div>
              )}
            </div>
          )}
        </div>

        {/* 风鸟账号切换已整合到顶部状态栏（下拉切换 + 剩余次数） */}

        {/* 查询队列 */}
        {queue.length > 0 && (
          <div className="mx-4 mt-2.5 rounded-[12px] border border-[var(--border)] bg-[var(--muted)] p-2.5 shrink-0">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1.5">
                <Hash size={11} className="text-indigo-400 dark:text-indigo-300" />查询队列 · {queue.filter(q => q.status !== 'done').length}
              </span>
              <div className="flex items-center gap-2">
                <span className={cn('text-[9px] px-1.5 py-0.5 rounded-full font-medium',
                  quota.remaining <= 0 ? 'bg-red-500/10 text-red-500 dark:text-red-400' :
                  quota.remaining <= 10 ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400' : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400')}>
                  今日剩余 {quota.remaining}/{quota.limit}
                </span>
                <button onClick={handleClearQueue} className="text-[9px] text-gray-400 hover:text-red-400 transition-colors">清空</button>
              </div>
            </div>
            <div className="space-y-1 max-h-[132px] overflow-y-auto">
              {queue.map((q, i) => (
                <div key={i} className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-[var(--muted)] border border-[var(--border)] text-[10px] text-[var(--muted-foreground)]">
                  <span className={cn('w-1.5 h-1.5 rounded-full shrink-0',
                    q.status === 'searching' ? 'bg-indigo-500 animate-pulse' :
                    q.status === 'done' ? 'bg-green-500' :
                    q.status === 'error' ? 'bg-red-400' : 'bg-gray-300 dark:bg-slate-600/50')} />
                  <span className="flex-1 truncate text-gray-700 dark:text-gray-200">{q.name}</span>
                  <span className="text-[9px] text-gray-400 shrink-0">
                    {q.status === 'searching' ? '查询中' : q.status === 'done' ? '完成' : q.status === 'error' ? '失败' : '排队中'}
                  </span>
                  {q.status === 'waiting' && (
                    <button onClick={() => setQueue(prev => prev.filter(x => x.name !== q.name))}
                      className="text-gray-300 hover:text-red-400 transition-colors shrink-0"><X size={10} /></button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Leads tabs */}
        <div className="flex gap-1.5 px-4 pt-2.5 shrink-0">
          {[
            { key: 'pending' as const, label: '待清洗' },
            { key: 'converted' as const, label: '已录入' },
          ].map(t => (
            <button key={t.key} onClick={() => setLeadTab(t.key)}
              className={cn('px-4 py-1.5 rounded-lg text-[11px] font-semibold transition-all',
                leadTab === t.key
                  ? 'bg-gradient-to-r from-indigo-500 to-violet-600 text-white shadow-[0_4px_16px_rgba(99,102,241,.2)]'
                  : 'bg-[var(--muted)] text-[var(--muted-foreground)] hover:bg-indigo-500/[.08] hover:text-[var(--primary)]')}>
              {t.label}
            </button>
          ))}
        </div>
        <input value={leadSearch} onChange={e => setLeadSearch(e.target.value)} placeholder="搜索公司 / 电话..."
          className="mx-4 mt-2.5 px-3 py-1.5 rounded-[9px] border border-[var(--border)] bg-[var(--muted)] text-[11px] outline-none placeholder:text-[var(--muted-foreground)] text-[var(--foreground)]" />

        {/* Leads list */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2">
          {leadsLoading ? (
            <p className="text-xs text-gray-400 p-4 text-center">加载中...</p>
          ) : leads.length === 0 ? (
            <p className="text-xs text-gray-400 p-4 text-center">
              {leadTab === 'pending' ? '暂无待清洗客户' : '暂无已录入客户'}
            </p>
          ) : (
            leads.map((l: any) => (
              <div key={l.id}
                onClick={() => handleSelectLead(l)}
                className={cn(
'group relative p-3 rounded-xl border cursor-pointer transition-colors text-xs bg-[var(--muted)]',
                  'hover:shadow-[0_4px_16px_rgba(0,0,0,.06)] hover:border-indigo-500/20',
                  'before:absolute before:inset-0 before:rounded-xl before:bg-gradient-to-br before:from-indigo-500/[.06] before:to-transparent before:opacity-0 hover:before:opacity-100 before:transition-opacity',
                  selectedLead?.id === l.id
                    ? 'border-[var(--primary)]/35 bg-gradient-to-br from-[var(--primary)]/8 to-[var(--muted)] shadow-[0_0_24px_rgba(99,102,241,.06),0_4px_12px_rgba(0,0,0,.04)]'
                    : 'border-[var(--border)]',
                )}>
                {/* Fix 10: Delete button — group hover */}
                <button
                  onClick={(e) => { e.stopPropagation(); setDeleteTargetLead(l); setShowDeleteConfirm(true) }}
                  className="absolute top-2.5 right-2.5 w-5 h-5 rounded-md flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-red-500/10 hover:text-red-400 text-[#c4c4cd] dark:text-gray-500 transition-colors"
                  title="删除"
                ><X size={11} /></button>
                <div className="font-semibold text-[var(--foreground)] truncate pr-5">{l.company}</div>
                <div className="text-[10px] text-[#9ca3af] truncate mt-0.5">{(l.phones || '').split('\n')[0] || '无电话'}</div>
                <div className="flex items-center justify-between mt-1.5">
{l.biz_judgment ? <span className="px-2 py-0.5 rounded-lg bg-violet-500/[.08] dark:bg-violet-500/12 text-[9px] text-violet-600 dark:text-violet-400">{l.biz_judgment}</span> : <span />}
                  <span className="text-[9px] text-[#c4c4cd]">{(l.created_at || '').slice(0, 10)}</span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* ═══ RIGHT PANE ═══ */}
      <div className="flex-1 flex flex-col overflow-hidden relative before:absolute before:top-0 before:right-0 before:w-[260px] before:h-[260px] before:rounded-full before:pointer-events-none before:content-[''] before:bg-[radial-gradient(circle,rgba(99,102,241,.04),transparent)]">
        {selectedLead ? (
          <>
            <div className="flex-1 overflow-y-auto px-7 py-6 space-y-0 relative z-10">
              {/* Right header — gradient icon + title + source line */}
              <div className="flex items-center gap-3.5 mb-6">
                <div className="w-11 h-11 rounded-[14px] bg-gradient-to-br from-[var(--primary)]/10 to-purple-500/6 border border-[var(--primary)]/15 flex items-center justify-center shadow-lg shadow-[var(--primary)]/10 shrink-0">
                  <Building2 size={20} className="text-[var(--primary)] dark:text-[var(--primary)]/70" />
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="text-base font-bold text-gray-800 dark:text-gray-100 truncate tracking-[.2px]">
                    {selectedLead.company as string}
                  </h2>
                  <div className="text-[10px] text-[var(--muted-foreground)] mt-0.5 flex items-center gap-1.5">
                    来源: {selectedLead.source || '风鸟查询'}
                  </div>
                </div>
                <button onClick={() => { setSelectedLead(null); setEditingLead(false) }}
                  className="text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"><X size={16} /></button>
              </div>

              {/* 待清洗详情 */}

              {editingLead ? (
                    <>
<div className="bg-[var(--muted)] border border-[var(--border)] rounded-[14px] p-4 shadow-sm mb-2 space-y-2">
                        <div className="text-[10px] font-bold text-[var(--primary)] dark:text-[var(--primary)]/70 uppercase tracking-wider flex items-center gap-1.5 mb-3">
                          编辑信息
                          <span className="flex-1 h-px bg-gradient-to-r from-indigo-500/12 to-transparent" />
                        </div>
                        <div>
                          <label className="text-[10px] text-gray-400 block mb-1">公司名称</label>
                          <input id="lead-edit-company" defaultValue={selectedLead.company as string || ''} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none focus:border-[var(--primary)]/35 transition-colors" />

                        </div>
                        <div>
                          <label className="text-[10px] text-gray-400 block mb-1">电话</label>
                          <textarea id="lead-edit-phones" defaultValue={selectedLead.phones as string || ''} rows={4} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none resize-none font-mono focus:border-[var(--primary)]/35 transition-colors" />

                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1">抖音号</label>
                            <input id="lead-edit-douyin" defaultValue={selectedLead.douyin_id as string || ''} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none" />
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1">法人</label>
                            <input id="lead-edit-legal" defaultValue={selectedLead.legal_rep as string || ''} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none" />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1">IP属地</label>
                            <input id="lead-edit-ip" defaultValue={(getExtra(selectedLead).ip_location as string) || ''} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none" />
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1">地址</label>
                            <input id="lead-edit-address" defaultValue={selectedLead.address as string || ''} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none" />
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1">来源渠道</label>
                            <select id="lead-edit-source" defaultValue={selectedLead.source as string || '企业查询'} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none">

                              {['企业查询', '抖音', '小红书', '微信群', '朋友推荐', '展会', '电话营销', '其他'].map(s => (
                                <option key={s} value={s}>{s}</option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1">性别</label>
                            <select id="lead-edit-gender" defaultValue={(getExtra(selectedLead).gender as string) || ''} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none appearance-none" style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='%239ca3af'/%3E%3C/svg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 10px center' }}>
                              {GENDER_OPTIONS.map(o => <option key={o} value={o}>{o || '--'}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1">决策人</label>
                            <select id="lead-edit-decision" defaultValue={(getExtra(selectedLead).is_decision_maker as string) || ''} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none appearance-none" style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='%239ca3af'/%3E%3C/svg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 10px center' }}>
                              {DECISION_MAKER_OPTIONS.map(o => <option key={o} value={o}>{o || '--'}</option>)}
                            </select>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1">微信号</label>
                            <input id="lead-edit-wechat" defaultValue={(getExtra(selectedLead).wechat_id as string) || ''} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none" />
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1">小红书号</label>
                            <input id="lead-edit-xiaohongshu" defaultValue={(getExtra(selectedLead).xiaohongshu_id as string) || ''} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none" />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1">城市</label>
                            <input id="lead-edit-city" defaultValue={(getExtra(selectedLead).city as string) || ''} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none" />
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1">公司规模</label>
                            <select id="lead-edit-size" defaultValue={(getExtra(selectedLead).company_size as string) || ''} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none appearance-none" style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='%239ca3af'/%3E%3C/svg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 10px center' }}>
                              {COMPANY_SIZE_OPTIONS.map(o => <option key={o} value={o}>{o || '--'}</option>)}
                            </select>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1">意向度</label>
                            <select id="lead-edit-proficiency" defaultValue={(getExtra(selectedLead).proficiency as string) || ''} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none appearance-none" style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='%239ca3af'/%3E%3C/svg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 10px center' }}>
                              {PROFICIENCY_OPTIONS.map(o => <option key={o} value={o}>{o || '--'}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1">沟通风格</label>
                            <select id="lead-edit-comm" defaultValue={(getExtra(selectedLead).communication_style as string) || ''} className="w-full px-2.5 py-[7px] rounded-[9px] border border-[var(--border)] text-[11px] text-[var(--foreground)] bg-[var(--background)] outline-none appearance-none" style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0l5 6 5-6z' fill='%239ca3af'/%3E%3C/svg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 10px center' }}>
                              {COMM_STYLE_OPTIONS.map(o => <option key={o} value={o}>{o || '--'}</option>)}
                            </select>
                          </div>
                        </div>
                      </div>
                      <div className="flex gap-2 pt-2">
                        <button onClick={() => {
                          const phones = (document.getElementById('lead-edit-phones') as HTMLTextAreaElement)?.value || selectedLead.phones || ''
                          const related = getExtra(selectedLead).related as any[] || []
                          const allPhones = [phones, ...related.flatMap((r: any) => r.phones || (r.phone ? [r.phone] : []))].filter(Boolean).join('\n')
                          if (!allPhones) { toast.info('没有电话号码'); return }
                          navigator.clipboard.writeText(allPhones)
                          toast.success('已复制所有号码（含关联企业）')
                        }}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500/10 text-indigo-500 dark:text-indigo-400 text-xs font-medium hover:bg-indigo-500/20">
                          <Clipboard size={12} />复制所有号码
                        </button>
                        <button onClick={handleSaveLeadEdit}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-green-600 text-white text-xs font-medium hover:bg-green-700">
                          <Check size={12} />保存
                        </button>
                        <button onClick={async () => {
                          try {
                            const r = await leadsApi.list({ search: selectedLead.company as string, page_size: '1' })
                            const items = (r?.data?.items || []) as Array<Record<string, unknown>>
                            const refreshed = items.find((i: any) => i.id === selectedLead.id)
                            if (refreshed) setSelectedLead(refreshed)
                          } catch { /* keep current */ }
                          setEditingLead(false)
                        }}
                          className="px-3 py-1.5 rounded-lg bg-[var(--muted)] text-xs hover:bg-[var(--border)] text-[var(--foreground)]">取消</button>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* 基本信息 */}
<div className="bg-[var(--muted)] border border-[var(--border)] rounded-[14px] p-4 shadow-sm mb-2">
                        <div className="text-[10px] font-bold text-[var(--primary)] dark:text-[var(--primary)]/70 uppercase tracking-wider flex items-center gap-1.5 mb-3">
                          基本信息
                          <span className="flex-1 h-px bg-gradient-to-r from-indigo-500/12 to-transparent" />
                        </div>
                        <div className="grid grid-cols-2 gap-x-3.5 gap-y-2">
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">公司名称</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200 font-medium">{selectedLead.company as string || '-'}</div>
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">法人</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200">{selectedLead.legal_rep as string || '-'}</div>
                          </div>
                          <div className="col-span-2">
                            <div className="flex items-center justify-between mb-1">
                              <label className="text-[10px] text-gray-400 tracking-[.5px]">电话</label>
                              <button onClick={() => {
                                const mainPhones = (selectedLead.phones as string) || ''
                                const related = getExtra(selectedLead).related as any[] || []
                                const relatedPhones = related.flatMap((r: any) => r.phones || (r.phone ? [r.phone] : []))
                                const allPhones = [mainPhones, ...relatedPhones].filter(Boolean).join('\n')
                                if (!allPhones) { toast.info('没有电话号码'); return }
                                navigator.clipboard.writeText(allPhones)
                                toast.success('已复制所有号码（含关联企业）')
                              }}
                                className="text-[10px] text-indigo-400 dark:text-indigo-300 hover:text-indigo-600 dark:hover:text-indigo-200 font-medium flex items-center gap-0.5 transition-colors"
                                title="复制所有号码（含关联企业）"><Clipboard size={10} /> 复制所有号码</button>
                            </div>
                            <pre className="text-[11px] font-mono whitespace-pre-wrap text-[var(--foreground)] bg-[var(--background)] rounded-[9px] p-2.5">{selectedLead.phones as string || '无'}</pre>
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">地址</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200">{selectedLead.address as string || '-'}</div>
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">来源渠道</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200">{selectedLead.source as string || '-'}</div>
                          </div>
                        </div>
                      </div>

                      {/* 社交账号 */}
<div className="bg-[var(--muted)] border border-[var(--border)] rounded-[14px] p-4 shadow-sm mb-2">
                        <div className="text-[10px] font-bold text-[var(--primary)] dark:text-[var(--primary)]/70 uppercase tracking-wider flex items-center gap-1.5 mb-3">
                          社交账号
                          <span className="flex-1 h-px bg-gradient-to-r from-indigo-500/12 to-transparent" />
                        </div>
                        <div className="grid grid-cols-3 gap-x-3.5 gap-y-2">
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">抖音号</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200">{selectedLead.douyin_id as string || '-'}</div>
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">小红书号</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200">{(getExtra(selectedLead).xiaohongshu_id as string) || '-'}</div>
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">微信号</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200">{(getExtra(selectedLead).wechat_id as string) || '-'}</div>
                          </div>
                        </div>
                      </div>

                      {/* 客户画像 */}
<div className="bg-[var(--muted)] border border-[var(--border)] rounded-[14px] p-4 shadow-sm mb-2">
                        <div className="text-[10px] font-bold text-[var(--primary)] dark:text-[var(--primary)]/70 uppercase tracking-wider flex items-center gap-1.5 mb-3">
                          客户画像
                          <span className="flex-1 h-px bg-gradient-to-r from-indigo-500/12 to-transparent" />
                        </div>
                        <div className="grid grid-cols-2 gap-x-3.5 gap-y-2">
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">性别</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200">{(getExtra(selectedLead).gender as string) || '-'}</div>
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">决策人</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200">{(getExtra(selectedLead).is_decision_maker as string) || '-'}</div>
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">城市</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200">{(getExtra(selectedLead).city as string) || '-'}</div>
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">公司规模</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200">{(getExtra(selectedLead).company_size as string) || '-'}</div>
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">专业程度</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200">{(getExtra(selectedLead).proficiency as string) || '-'}</div>
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">沟通风格</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200">{(getExtra(selectedLead).communication_style as string) || '-'}</div>
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">IP属地</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200">{(getExtra(selectedLead).ip_location as string) || '-'}</div>
                          </div>
                          <div>
                            <label className="text-[10px] text-gray-400 block mb-1 tracking-[.5px]">创建时间</label>
                            <div className="text-[11px] text-gray-800 dark:text-gray-200">{(selectedLead.created_at as string || '').slice(0, 16)}</div>
                          </div>
                        </div>
                      </div>

                      {/* 关联企业（与查询结果一致，重开待清洗照样显示） */}
                      {renderRelatedSection(getExtra(selectedLead).related as any[])}

                      <div className="flex gap-2 pt-1">
                        <button onClick={() => setEditingLead(true)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--muted)] text-xs hover:bg-[var(--border)] text-[var(--foreground)]">
                          <Edit3 size={12} />编辑
                        </button>
                        <button onClick={() => { setDeleteTargetLead(selectedLead); setShowDeleteConfirm(true) }}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--muted)] text-xs hover:bg-red-500/10 text-red-400">
                          <Trash2 size={12} />删除
                        </button>
                        <button onClick={handleConvert}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-green-600 text-white text-xs font-medium hover:bg-green-700 ml-auto">
                          <UserPlus size={12} />导入到客户管理
                        </button>
                      </div>
                    </>
          )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-xs text-gray-400">
            <div className="text-center space-y-2">
              <Building2 size={32} className="mx-auto opacity-20" />
              <p>输入企业名称搜索，或粘贴截图 OCR 识别</p>
              <p className="text-[10px]">查询结果自动保存到待清洗列表，点击查看详情</p>
            </div>
          </div>
        )}
      </div>

      {/* Delete Confirm Dialog */}
      <ConfirmDialog
        open={showDeleteConfirm}
        title="确认删除"
        message={`确定要删除「${deleteTargetLead?.company || ''}」吗？此操作不可撤销。`}
        variant="danger"
        confirmLabel="删除"
        onConfirm={handleConfirmDelete}
        onCancel={() => { setShowDeleteConfirm(false); setDeleteTargetLead(null) }}
      />

      {/* ── 去重确认弹窗 ── */}
      {dedupDialog.open && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="glass-strong rounded-2xl shadow-2xl w-full max-w-lg mx-4 overflow-hidden">
            {/* Header */}
            <div className="px-5 py-4 border-b border-[var(--border)] flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/10 flex items-center justify-center shrink-0">
                <AlertTriangle size={18} className="text-amber-500" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-800 dark:text-gray-200">查重提醒</h3>
                <p className="text-[11px] text-gray-400">「{dedupDialog.company}」已存在相关记录</p>
              </div>
            </div>

            {/* Hits list */}
            <div className="px-5 py-3 max-h-[260px] overflow-y-auto space-y-2">
              {dedupDialog.hits.map((hit, idx) => (
                <div key={idx} className={`rounded-xl p-3 text-xs border ${
                  hit.is_claimable ? 'border-green-500/20 bg-green-500/10 dark:border-green-400/20 dark:bg-green-400/8' :
                  hit.is_own ? 'border-blue-500/20 bg-blue-500/10 dark:border-[var(--primary)]/20 dark:bg-[var(--primary)]/8' :
                  'border-red-500/20 bg-red-500/10 dark:border-red-400/20 dark:bg-red-400/8'
                }`}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-semibold text-gray-700 dark:text-gray-200">{hit.company as string}</span>
                    <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-medium ${
                      hit.is_claimable ? 'bg-green-500/10 text-green-600 dark:text-green-400' :
                      hit.is_own ? 'bg-blue-500/10 text-blue-600 dark:text-[var(--primary)]' :
                      'bg-red-500/10 text-red-600 dark:text-red-400'
                    }`}>
                      {hit.source_label as string}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-gray-500">
                    <div>归属：<strong className="text-gray-700 dark:text-gray-200">{hit.owner_name as string}</strong></div>
                    <div>时间：{(hit.created_at as string || '').slice(0, 16)}</div>
                    {(hit.phones as string) && <div className="col-span-2">电话：<span className="font-mono text-gray-600">{hit.phones as string}</span></div>}
                  </div>
                  {hit.is_claimable && (
                    <button
                      onClick={() => handleDedupClaim(hit.customer_id as number)}
                      className="mt-2 w-full px-3 py-1.5 rounded-lg bg-green-500 text-white text-[11px] font-semibold hover:bg-green-600 transition-colors"
                    >
                      📥 捡回到我的名下
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Footer actions */}
            <div className="px-5 py-4 bg-[var(--muted)] flex items-center justify-end gap-2.5 border-t border-[var(--border)]">
              <button
                onClick={handleDedupCancel}
                className="px-4 py-2 rounded-lg text-xs font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--border)] transition-colors"
              >
                取消查询
              </button>
              <button
                onClick={handleDedupConfirm}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-gradient-to-r from-indigo-500 to-violet-600 hover:shadow-lg hover:shadow-indigo-500/25 transition-all"
              >
                确认，继续查询
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}