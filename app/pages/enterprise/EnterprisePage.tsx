import { useState, useRef, useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Search, Building2, Phone, MapPin, User, Trash2, Edit3, X, Camera, Loader2,
  ScanLine, AlertTriangle, Clipboard, ChevronDown, ChevronRight, Save, UserPlus, Check,
  Globe, Users, Target, MessageCircle, Hash, Briefcase, Gauge, Tags,
} from 'lucide-react'
import { enterpriseApi, leadsApi } from '@/app/lib/api'
import { cn } from '@/lib/utils'
import { toast } from '@/app/stores/toast-store'

// ── CRM field options ──
const GENDER_OPTIONS = ['', '男', '女', '未知']
const DECISION_MAKER_OPTIONS = ['', '是', '否', '待确认']
const COMPANY_SIZE_OPTIONS = ['', '1-10人', '11-50人', '51-200人', '201-500人', '500人以上']
const PROFICIENCY_OPTIONS = ['', '高', '中', '低', '未评估']
const COMM_STYLE_OPTIONS = ['', '直接型', '分析型', '关系型', '表达型', '未评估']
const BIZ_OPTIONS = ['', '直播客户', '短视频客户', '潜在客户', '无效线索']

export default function EnterprisePage() {
  const qc = useQueryClient()
  const [leadTab, setLeadTab] = useState<'pending' | 'converted'>('pending')
  const [leadSearch, setLeadSearch] = useState('')
  const [selectedLead, setSelectedLead] = useState<Record<string, unknown> | null>(null)
  const [editingLead, setEditingLead] = useState(false)

  // ── Left: OCR/search state ──
  const [companyName, setCompanyName] = useState('')
  const [ocrImage, setOcrImage] = useState<string | null>(null)
  const [ocrStatus, setOcrStatus] = useState<'idle' | 'running' | 'done' | 'error'>('idle')
  const [ocrProgress, setOcrProgress] = useState('') // progress phase text
  const [ocrTexts, setOcrTexts] = useState<string[]>([])
  const [queryStatus, setQueryStatus] = useState<'idle' | 'searching' | 'done' | 'error'>('idle')
  const [queryError, setQueryError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  // ── Right: search result (from enterprise API) ──
  const [searchResult, setSearchResult] = useState<Record<string, unknown> | null>(null)
  const [editPhones, setEditPhones] = useState('')
  const [editDouyin, setEditDouyin] = useState('')
  const [editLegal, setEditLegal] = useState('')
  const [editBiz, setEditBiz] = useState('')
  const [editIpLocation, setEditIpLocation] = useState('')        // ★ IP属地
  const [editAddress, setEditAddress] = useState('')              // ★ 地址
  // ★ CRM扩展字段
  const [editGender, setEditGender] = useState('')
  const [editIsDecisionMaker, setEditIsDecisionMaker] = useState('')
  const [editXiaohongshu, setEditXiaohongshu] = useState('')
  const [editWechat, setEditWechat] = useState('')
  const [editCity, setEditCity] = useState('')
  const [editCompanySize, setEditCompanySize] = useState('')
  const [editProficiency, setEditProficiency] = useState('')
  const [editCommStyle, setEditCommStyle] = useState('')
  const [showExtra, setShowExtra] = useState(false)               // 折叠"更多信息"
  const [showRelated, setShowRelated] = useState(false)
  const [importing, setImporting] = useState(false)

  // ── Leads list query ──
  const { data: leadsData, isLoading: leadsLoading } = useQuery({
    queryKey: ['leads', leadTab, leadSearch],
    queryFn: () => leadsApi.list({ status: leadTab, search: leadSearch, page_size: '100' }),
    refetchInterval: 15000,
  })
  const leads = (leadsData?.data?.items || []) as Array<Record<string, unknown>>

  // ── OCR: paste handler with progress ──
  const runOcr = useCallback(async (blob: Blob) => {
    setOcrStatus('running')
    setOcrProgress('正在上传图片...')
    setOcrTexts([])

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
      // Try local first, then cloud
      let j: any = null
      try {
        setOcrProgress('本地OCR识别中...')
        j = await tryOcr('http://127.0.0.1:5199/ocr', false)
      } catch {
        j = null
      }

      if (!j || j.code !== 0) {
        setOcrProgress('云端OCR识别中...')
        j = await tryOcr('/api/enterprise-phone/ocr', true)
      }

      if (j?.code === 0 && j.data) {
        const d = j.data
        setOcrProgress('解析完成')
        if (d.company_name) { setCompanyName(d.company_name) }
        if (d.douyin_id) setEditDouyin(d.douyin_id)
        if (d.ip_location) setEditIpLocation(d.ip_location)     // ★ 填入IP属地
        if (d.address) setEditAddress(d.address)                 // ★ 填入地址
        setOcrTexts(d.all_texts || [])
        setOcrStatus('done')
      } else {
        setOcrStatus('error')
        toast.error(j?.message || 'OCR 识别失败')
      }
    } catch {
      setOcrStatus('error')
      toast.error('OCR 服务不可用')
    }
  }, [])

  const handlePaste = useCallback(async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items; if (!items) return
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        e.preventDefault()
        const blob = item.getAsFile(); if (!blob) continue
        const reader = new FileReader()
        reader.onload = (ev) => setOcrImage(ev.target?.result as string)
        reader.readAsDataURL(blob)
        runOcr(blob); return
      }
    }
  }, [runOcr])

  const handleDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault()
    const file = e.dataTransfer.files[0]; if (!file?.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = (ev) => setOcrImage(ev.target?.result as string)
    reader.readAsDataURL(file)
    runOcr(file)
  }, [runOcr])

  // ── Search with timeout ──
  const handleSearch = async () => {
    const name = companyName.trim(); if (!name) return
    setQueryStatus('searching')
    setQueryError('')
    setSearchResult(null)
    try {
      // 30s timeout to avoid hanging
      const res = await Promise.race([
        enterpriseApi.search(name),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 30000))
      ])
      const d = (res as any)?.data as Record<string, unknown> | undefined
      if (d) {
        setSearchResult(d)
        setEditPhones((d.phone as string) || '')
        setEditLegal((d.legal_name as string) || '')
        if (d.status === 'blocked') {
          setQueryError((d as any)?.dedup?.reason || '该企业已被保护')
          setQueryStatus('error')
        } else {
          setQueryStatus('done')
        }
      } else {
        setQueryError('未查询到结果')
        setQueryStatus('error')
      }
      // Reset CRM fields
      setEditDouyin('')
      setEditIpLocation('')
      setEditAddress('')
      setEditBiz('')
      setEditGender('')
      setEditIsDecisionMaker('')
      setEditXiaohongshu('')
      setEditWechat('')
      setEditCity('')
      setEditCompanySize('')
      setEditProficiency('')
      setEditCommStyle('')
      setShowRelated(false)
      setShowExtra(false)
      setSelectedLead(null)
    } catch (err: any) {
      if (err?.message === 'timeout') {
        setQueryError('查询超时（30秒），风鸟可能响应较慢，请重试')
      } else {
        setQueryError('查询失败：' + (err?.message || '网络异常'))
      }
      setQueryStatus('error')
    }
  }

  // ── Save to leads (extended CRM fields in extra_data) ──
  const handleSaveToLeads = async () => {
    if (!searchResult) return
    setImporting(true)
    try {
      await leadsApi.create({
        company: (searchResult.name as string) || companyName,
        phones: editPhones,
        douyin_id: editDouyin,
        legal_rep: editLegal,
        address: editAddress || (searchResult.address as string) || '',
        biz_judgment: editBiz,
        source: '风鸟查询',
        extra_data: {
          related: searchResult.related || [],
          ip_location: editIpLocation,
          gender: editGender,
          is_decision_maker: editIsDecisionMaker,
          xiaohongshu_id: editXiaohongshu,
          wechat_id: editWechat,
          city: editCity,
          company_size: editCompanySize,
          proficiency: editProficiency,
          communication_style: editCommStyle,
          search_result: {
            phone: searchResult.phone,
            legal_name: searchResult.legal_name,
            status: searchResult.status,
          },
        },
      })
      toast.success('已保存到待清洗列表')
      // Reset all
      setSearchResult(null)
      setCompanyName('')
      setOcrImage(null)
      setOcrTexts([])
      setQueryStatus('idle')
      setEditDouyin('')
      setEditIpLocation('')
      setEditAddress('')
      setEditBiz('')
      setEditGender('')
      setEditIsDecisionMaker('')
      setEditXiaohongshu('')
      setEditWechat('')
      setEditCity('')
      setEditCompanySize('')
      setEditProficiency('')
      setEditCommStyle('')
      qc.invalidateQueries({ queryKey: ['leads'] })
    } catch {
      toast.error('保存失败')
    }
    setImporting(false)
  }

  // ── Select lead from list ──
  const handleSelectLead = (lead: Record<string, unknown>) => {
    setSelectedLead(lead)
    setSearchResult(null)
    setEditingLead(false)
  }

  // ── Convert lead to customer ──
  const handleConvert = async () => {
    if (!selectedLead) return
    try {
      await leadsApi.convert(selectedLead.id as number)
      toast.success('已录入客户管理')
      setSelectedLead(null)
      qc.invalidateQueries({ queryKey: ['leads'] })
      qc.invalidateQueries({ queryKey: ['customers'] })
    } catch { toast.error('录入失败') }
  }

  const handleDeleteLead = async (id: number) => {
    if (!confirm('确定删除？')) return
    try {
      await leadsApi.delete(id)
      if (selectedLead?.id === id) setSelectedLead(null)
      qc.invalidateQueries({ queryKey: ['leads'] })
    } catch { toast.error('删除失败') }
  }

  const handleSaveLeadEdit = async () => {
    if (!selectedLead || !editingLead) return
    try {
      await leadsApi.update(selectedLead.id as number, {
        company: (document.getElementById('lead-edit-company') as HTMLInputElement)?.value || selectedLead.company,
        phones: (document.getElementById('lead-edit-phones') as HTMLTextAreaElement)?.value || selectedLead.phones,
        douyin_id: (document.getElementById('lead-edit-douyin') as HTMLInputElement)?.value,
        biz_judgment: (document.getElementById('lead-edit-biz') as HTMLSelectElement)?.value,
      })
      toast.success('已更新')
      setEditingLead(false)
      qc.invalidateQueries({ queryKey: ['leads'] })
    } catch { toast.error('更新失败') }
  }

  // ── Get extra_data safely ──
  const getExtra = (lead: Record<string, unknown>) => {
    try { return (lead.extra_data as Record<string, unknown>) || {} } catch { return {} }
  }

  // ── Render ──
  return (
    <div className="flex h-full overflow-hidden" onPaste={handlePaste}>
      {/* ═══ LEFT PANE 40% ═══ */}
      <div className="w-[40%] min-w-[340px] border-r border-[var(--border)] flex flex-col overflow-hidden">
        {/* Search/OCR area */}
        <div className="p-3 border-b border-[var(--border)] shrink-0 space-y-2">
          <div
            className={cn('rounded-xl border-2 border-dashed transition-all cursor-pointer min-h-[120px] flex flex-col items-center justify-center p-3',
              'border-[var(--border)] bg-[var(--card)] hover:border-[var(--primary)]/50',
              ocrStatus === 'running' && 'border-[var(--primary)]/60 bg-[var(--primary)]/5')}
            onDragOver={(e) => { e.preventDefault() }}
            onDrop={handleDrop}
            onClick={() => inputRef.current?.focus()}
          >
            {ocrImage && ocrStatus !== 'running' ? (
              <img src={ocrImage} alt="" className="max-h-[140px] rounded-lg object-contain" />
            ) : ocrStatus === 'running' ? (
              <div className="text-center space-y-1.5">
                <Loader2 size={24} className="animate-spin mx-auto text-[var(--primary)]" />
                <p className="text-xs text-[var(--primary)] font-medium">OCR {ocrProgress}</p>
                <div className="w-32 h-1 bg-[var(--muted)] rounded-full overflow-hidden mx-auto">
                  <div className="h-full bg-[var(--primary)] rounded-full animate-pulse w-[60%]" />
                </div>
              </div>
            ) : (
              <div className="text-center space-y-1">
                <Camera size={22} className="mx-auto text-[var(--muted-foreground)]" />
                <p className="text-xs font-medium">粘贴截图或拖拽图片</p>
                <p className="text-[10px] text-[var(--muted-foreground)]">Ctrl+V / 拖放</p>
              </div>
            )}
          </div>
          {ocrTexts.length > 0 && (
            <div className="text-[10px] text-[var(--muted-foreground)] max-h-[60px] overflow-y-auto bg-[var(--muted)] rounded-lg p-2 space-y-0.5">
              {ocrTexts.map((t, i) => <div key={i} className="font-mono">{t}</div>)}
            </div>
          )}
          <div className="flex gap-2">
            <input ref={inputRef} type="text" value={companyName} onChange={e => setCompanyName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSearch()}
              placeholder="输入企业名称..." className="flex-1 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs outline-none focus:ring-1 focus:ring-[var(--ring)]" />
            <button onClick={handleSearch} disabled={!companyName.trim() || queryStatus === 'searching'}
              className="px-4 py-2 rounded-lg bg-[var(--primary)] text-white text-xs font-medium hover:opacity-90 disabled:opacity-50 flex items-center gap-1 min-w-[40px] justify-center">
              {queryStatus === 'searching' ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
              <span className="hidden sm:inline">{queryStatus === 'searching' ? '查询中' : '搜索'}</span>
            </button>
          </div>
          {queryStatus === 'error' && queryError && (
            <div className="flex items-center gap-1 text-[10px] text-red-500 bg-red-50 rounded px-2 py-1">
              <AlertTriangle size={12} />{queryError}
            </div>
          )}
        </div>

        {/* Tab bar */}
        <div className="flex gap-1 px-3 pt-2 shrink-0">
          {[
            { key: 'pending' as const, label: '待清洗' },
            { key: 'converted' as const, label: '已录入' },
          ].map(t => (
            <button key={t.key} onClick={() => setLeadTab(t.key)}
              className={cn('px-3 py-1.5 rounded-lg text-xs font-medium transition-colors',
                leadTab === t.key ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)] hover:bg-[var(--border)]')}>
              {t.label}
            </button>
          ))}
        </div>
        <input value={leadSearch} onChange={e => setLeadSearch(e.target.value)} placeholder="搜索公司/电话..."
          className="mx-3 mt-2 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs outline-none focus:ring-1 focus:ring-[var(--ring)]" />

        {/* Leads list */}
        <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
          {leadsLoading ? (
            <p className="text-xs text-[var(--muted-foreground)] p-4 text-center">加载中...</p>
          ) : leads.length === 0 ? (
            <p className="text-xs text-[var(--muted-foreground)] p-4 text-center">
              {leadTab === 'pending' ? '暂无待清洗客户' : '暂无已录入客户'}
            </p>
          ) : (
            leads.map((l: any) => (
              <div key={l.id}
                onClick={() => handleSelectLead(l)}
                className={cn('p-2.5 rounded-lg border cursor-pointer transition-all text-xs',
                  selectedLead?.id === l.id ? 'border-[var(--primary)] bg-[var(--primary)]/5' : 'border-[var(--border)] bg-[var(--card)] hover:border-[var(--ring)]/50')}>
                <div className="font-medium truncate">{l.company}</div>
                <div className="text-[10px] text-[var(--muted-foreground)] truncate mt-0.5">{(l.phones || '').split('\n')[0] || '无电话'}</div>
                <div className="flex items-center gap-2 mt-1">
                  {l.biz_judgment && <span className="px-1.5 py-0.5 rounded-full bg-[var(--muted)] text-[10px]">{l.biz_judgment}</span>}
                  <span className="text-[10px] text-[var(--muted-foreground)] ml-auto">{(l.created_at || '').slice(0, 10)}</span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* ═══ RIGHT PANE 60% ═══ */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {(searchResult || selectedLead) ? (
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {/* Header */}
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[var(--primary)]/10 flex items-center justify-center">
                <Building2 size={16} className="text-[var(--primary)]" />
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="font-bold text-sm truncate">
                  {selectedLead ? (selectedLead.company as string) : (searchResult?.name as string)}
                </h2>
                <p className="text-[10px] text-[var(--muted-foreground)]">
                  {selectedLead ? `来源: ${selectedLead.source || '风鸟查询'}` : `风鸟查询结果 · ${(searchResult?.status === 'success' ? '成功' : searchResult?.status === 'partial' ? '部分信息' : searchResult?.status === 'blocked' ? '已保护' : '待确认')}`}
                </p>
              </div>
              <button onClick={() => { setSelectedLead(null); setSearchResult(null); setEditingLead(false) }}
                className="p-1.5 rounded-lg hover:bg-[var(--muted)]"><X size={14} /></button>
            </div>

            {/* Search result fields */}
            {searchResult && !selectedLead && (
              <>
                <Field label="公司名称" icon={<Building2 size={12} />}>
                  <input value={searchResult.name as string || ''} readOnly
                    className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--muted)] text-xs outline-none" />
                </Field>
                <Field label="电话（多行, 换行分隔）" icon={<Phone size={12} />}>
                  <textarea value={editPhones} onChange={e => setEditPhones(e.target.value)}
                    rows={4} placeholder="多行, 换行分隔"
                    className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none focus:ring-1 focus:ring-[var(--ring)] resize-none font-mono" />
                </Field>

                {/* ★ Row 1: Douyin + IP Location */}
                <div className="grid grid-cols-2 gap-3">
                  <Field label="抖音号" icon={<Hash size={12} />}>
                    <input value={editDouyin} onChange={e => setEditDouyin(e.target.value)} placeholder="OCR自动提取"
                      className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none focus:ring-1 focus:ring-[var(--ring)]" />
                  </Field>
                  <Field label="IP属地" icon={<Globe size={12} />}>
                    <input value={editIpLocation} onChange={e => setEditIpLocation(e.target.value)} placeholder="OCR自动提取"
                      className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none focus:ring-1 focus:ring-[var(--ring)]" />
                  </Field>
                </div>

                {/* Row 2: Legal + Address */}
                <div className="grid grid-cols-2 gap-3">
                  <Field label="法人" icon={<User size={12} />}>
                    <input value={editLegal} onChange={e => setEditLegal(e.target.value)} placeholder="风鸟查询"
                      className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none focus:ring-1 focus:ring-[var(--ring)]" />
                  </Field>
                  <Field label="地址" icon={<MapPin size={12} />}>
                    <input value={editAddress} onChange={e => setEditAddress(e.target.value)} placeholder="OCR自动提取"
                      className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none focus:ring-1 focus:ring-[var(--ring)]" />
                  </Field>
                </div>

                {/* ★ CRM extended fields: 业务判断 always visible */}
                <Field label="业务判断" icon={<Target size={12} />}>
                  <select value={editBiz} onChange={e => setEditBiz(e.target.value)}
                    className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none">
                    {BIZ_OPTIONS.map(o => <option key={o} value={o}>{o || '-- 选择 --'}</option>)}
                  </select>
                </Field>

                {/* ★ Collapsible: More CRM fields */}
                <div>
                  <button onClick={() => setShowExtra(!showExtra)}
                    className="flex items-center gap-1 text-xs font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
                    {showExtra ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                    更多客户信息（客户管理字段）
                  </button>
                  {showExtra && (
                    <div className="mt-2 space-y-2 p-3 rounded-lg bg-[var(--muted)]/50 border border-[var(--border)]">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-0.5">
                          <span className="text-[10px] text-[var(--muted-foreground)]">性别</span>
                          <select value={editGender} onChange={e => setEditGender(e.target.value)}
                            className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none">
                            {GENDER_OPTIONS.map(o => <option key={o} value={o}>{o || '-- 选择 --'}</option>)}
                          </select>
                        </div>
                        <div className="space-y-0.5">
                          <span className="text-[10px] text-[var(--muted-foreground)]">决策人</span>
                          <select value={editIsDecisionMaker} onChange={e => setEditIsDecisionMaker(e.target.value)}
                            className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none">
                            {DECISION_MAKER_OPTIONS.map(o => <option key={o} value={o}>{o || '-- 选择 --'}</option>)}
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="微信号" icon={<MessageCircle size={12} />}>
                          <input value={editWechat} onChange={e => setEditWechat(e.target.value)}
                            className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none" />
                        </Field>
                        <Field label="小红书号" icon={<Hash size={12} />}>
                          <input value={editXiaohongshu} onChange={e => setEditXiaohongshu(e.target.value)}
                            className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none" />
                        </Field>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="城市" icon={<MapPin size={12} />}>
                          <input value={editCity} onChange={e => setEditCity(e.target.value)}
                            className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none" />
                        </Field>
                        <div className="space-y-0.5">
                          <span className="text-[10px] text-[var(--muted-foreground)]">公司规模</span>
                          <select value={editCompanySize} onChange={e => setEditCompanySize(e.target.value)}
                            className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none">
                            {COMPANY_SIZE_OPTIONS.map(o => <option key={o} value={o}>{o || '-- 选择 --'}</option>)}
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-0.5">
                          <span className="text-[10px] text-[var(--muted-foreground)]">意向度</span>
                          <select value={editProficiency} onChange={e => setEditProficiency(e.target.value)}
                            className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none">
                            {PROFICIENCY_OPTIONS.map(o => <option key={o} value={o}>{o || '-- 选择 --'}</option>)}
                          </select>
                        </div>
                        <div className="space-y-0.5">
                          <span className="text-[10px] text-[var(--muted-foreground)]">沟通风格</span>
                          <select value={editCommStyle} onChange={e => setEditCommStyle(e.target.value)}
                            className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none">
                            {COMM_STYLE_OPTIONS.map(o => <option key={o} value={o}>{o || '-- 选择 --'}</option>)}
                          </select>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Related companies */}
                {searchResult?.related && (searchResult.related as any[])?.length > 0 && (
                  <div>
                    <button onClick={() => setShowRelated(!showRelated)}
                      className="flex items-center gap-1 text-xs font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
                      {showRelated ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      关联公司 ({(searchResult.related as any[]).length}家, 辅助核实电话)
                    </button>
                    {showRelated && (
                      <div className="mt-1 space-y-1">
                        {(searchResult.related as any[]).map((r: any, i: number) => (
                          <div key={i} className="flex items-center justify-between px-2 py-1 rounded bg-[var(--muted)] text-[10px]">
                            <span>{r.name}</span>
                            <span className="text-[var(--muted-foreground)] font-mono">{r.phone || '无电话'}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <button onClick={handleSaveToLeads} disabled={importing}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--primary)] text-white text-xs font-medium hover:opacity-90 disabled:opacity-50">
                  <Save size={14} />{importing ? '保存中...' : '保存到待清洗'}
                </button>
              </>
            )}

            {/* Selected lead detail */}
            {selectedLead && (
              <>
                {editingLead ? (
                  <>
                    <Field label="公司名称" icon={<Building2 size={12} />}>
                      <input id="lead-edit-company" defaultValue={selectedLead.company as string || ''}
                        className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none" />
                    </Field>
                    <Field label="电话" icon={<Phone size={12} />}>
                      <textarea id="lead-edit-phones" defaultValue={selectedLead.phones as string || ''} rows={4}
                        className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none resize-none font-mono" />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="抖音号" icon={<Clipboard size={12} />}>
                        <input id="lead-edit-douyin" defaultValue={selectedLead.douyin_id as string || ''}
                          className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none" />
                      </Field>
                      <Field label="业务判断" icon={<Clipboard size={12} />}>
                        <select id="lead-edit-biz" defaultValue={selectedLead.biz_judgment as string || ''}
                          className="w-full px-2 py-1.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs outline-none">
                          {BIZ_OPTIONS.map(o => <option key={o} value={o}>{o || '-- 选择 --'}</option>)}
                        </select>
                      </Field>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={handleSaveLeadEdit}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-green-600 text-white text-xs font-medium hover:bg-green-700">
                        <Check size={12} />保存
                      </button>
                      <button onClick={() => setEditingLead(false)}
                        className="px-3 py-1.5 rounded-lg bg-[var(--muted)] text-xs hover:bg-[var(--border)]">取消</button>
                    </div>
                  </>
                ) : (
                  <>
                    <InfoRow label="公司名称" value={selectedLead.company as string} />
                    <InfoRow label="电话">
                      <pre className="text-xs font-mono whitespace-pre-wrap bg-[var(--muted)] rounded p-2 mt-0.5">{selectedLead.phones as string || '无'}</pre>
                    </InfoRow>
                    <InfoRow label="抖音号" value={selectedLead.douyin_id as string || '-'} />
                    <InfoRow label="法人" value={selectedLead.legal_rep as string || '-'} />
                    <InfoRow label="IP属地" value={(getExtra(selectedLead).ip_location as string) || '-'} />
                    <InfoRow label="地址" value={selectedLead.address as string || '-'} />
                    <InfoRow label="业务判断" value={selectedLead.biz_judgment as string || '-'} />
                    <InfoRow label="性别 / 决策人" value={`${(getExtra(selectedLead).gender as string) || '-'} / ${(getExtra(selectedLead).is_decision_maker as string) || '-'}`} />
                    <InfoRow label="微信 / 小红书" value={`${(getExtra(selectedLead).wechat_id as string) || '-'} / ${(getExtra(selectedLead).xiaohongshu_id as string) || '-'}`} />
                    <InfoRow label="城市 / 规模" value={`${(getExtra(selectedLead).city as string) || '-'} / ${(getExtra(selectedLead).company_size as string) || '-'}`} />
                    <InfoRow label="意向度 / 沟通风格" value={`${(getExtra(selectedLead).proficiency as string) || '-'} / ${(getExtra(selectedLead).communication_style as string) || '-'}`} />
                    <InfoRow label="创建时间" value={(selectedLead.created_at as string || '').slice(0, 16)} />
                    <div className="flex gap-2 pt-2">
                      <button onClick={() => setEditingLead(true)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--muted)] text-xs hover:bg-[var(--border)]">
                        <Edit3 size={12} />编辑
                      </button>
                      <button onClick={() => handleDeleteLead(selectedLead.id as number)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--muted)] text-xs hover:bg-red-50 text-red-500">
                        <Trash2 size={12} />删除
                      </button>
                      <button onClick={handleConvert}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-green-600 text-white text-xs font-medium hover:bg-green-700 ml-auto">
                        <UserPlus size={12} />录入客户管理
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center text-xs text-[var(--muted-foreground)]">
            <div className="text-center space-y-2">
              <Building2 size={32} className="mx-auto opacity-20" />
              <p>输入企业名称搜索，或粘贴截图 OCR 识别</p>
              <p className="text-[10px]">搜索结果显示在此处 · 保存后进入待清洗列表</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ── Shared components ──

function Field({ label, icon, children }: { label: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      <span className="text-[10px] text-[var(--muted-foreground)] flex items-center gap-1">{icon}{label}</span>
      {children}
    </div>
  )
}

function InfoRow({ label, value, children }: { label: string; value?: string; children?: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      <span className="text-[10px] text-[var(--muted-foreground)]">{label}</span>
      {children || <p className="text-xs">{value}</p>}
    </div>
  )
}
