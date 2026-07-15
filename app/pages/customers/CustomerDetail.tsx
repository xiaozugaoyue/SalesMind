import { useState, useRef, useEffect } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { X, Camera, Bell, DollarSign, ArrowLeftRight } from 'lucide-react'
import { customersApi, followupsApi, usersApi } from '@/app/lib/api'
import { toast } from '@/app/stores/toast-store'
import { cn } from '@/lib/utils'

interface Props { customerId: number; onClose: () => void; onStartChat: (id: number) => void }
// 头像底色跟随主题（切 5 套主题时整页头像变色），保留 8 种区分度
const AV_COLORS = [
  'var(--primary)',
  'var(--secondary)',
  'var(--holo-1)',
  'var(--holo-2)',
  'var(--holo-3)',
  'color-mix(in srgb, var(--primary) 60%, var(--secondary))',
  'color-mix(in srgb, var(--holo-1) 70%, var(--primary))',
  'color-mix(in srgb, var(--holo-3) 70%, var(--secondary))',
]
const FIELD_OPTIONS: Record<string, {label: string; value: string}[]> = {
  gender: [{label:'男',value:'男'},{label:'女',value:'女'},{label:'未知',value:'未知'}],
  company_size: [
    {label:'1-10人',value:'1-10人'},{label:'11-50人',value:'11-50人'},{label:'51-200人',value:'51-200人'},
    {label:'201-500人',value:'201-500人'},{label:'500人以上',value:'500人以上'},{label:'未知',value:'未知'}
  ],
  source: [
    {label:'抖音',value:'抖音'},{label:'小红书',value:'小红书'},{label:'微信群',value:'微信群'},
    {label:'朋友推荐',value:'朋友推荐'},{label:'展会',value:'展会'},{label:'电话营销',value:'电话营销'},
    {label:'其他',value:'其他'}
  ],
  communication_style: [
    {label:'直接果断',value:'直接果断'},{label:'温和谨慎',value:'温和谨慎'},
    {label:'随和热情',value:'随和热情'},{label:'理性分析',value:'理性分析'},{label:'未知',value:'未知'}
  ],
  proficiency: [
    {label:'入门',value:'入门'},{label:'熟练',value:'熟练'},{label:'专家',value:'专家'},{label:'未知',value:'未知'}
  ],
}

export default function CustomerDetail({ customerId, onClose, onStartChat }: Props) {
  const qc = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const { data, isLoading } = useQuery({ queryKey: ['customer', customerId], queryFn: () => customersApi.get(customerId), enabled: !!customerId })
  const { data: dealsData } = useQuery({ queryKey: ['customer-deals', customerId], queryFn: () => customersApi.getDeals(customerId), enabled: !!customerId })
  const { data: meData } = useQuery({ queryKey: ['users-me-detail'], queryFn: () => usersApi.me(), staleTime: 300_000 })
  const currentUserName = (meData?.data as any)?.name || ''
  if (isLoading) return <div className="p-4 text-sm text-[var(--muted-foreground)]">加载中...</div>
  const c = (data as any)?.data
  if (!c || !c.id) return <div className="p-4 text-sm text-[var(--muted-foreground)]">客户不存在</div>

  const name = String(c.name || '?'); const initials = name.slice(0, 2)
  const avatarColor = AV_COLORS[Math.abs(name.charCodeAt(0) || 0) % AV_COLORS.length]
  let extra: any = {}; try { extra = JSON.parse(c.extra_data || '{}') } catch {}
  const avatarUrl = String(extra.avatar || '')
  const deals = (dealsData?.data || []) as Array<Record<string, unknown>>
  const conversations = (c.recent_conversations || []) as Array<Record<string, unknown>>
  const totalRevenue = Number(c.total_revenue || 0)
  const dealCount = Number(c.deal_count || 0)


  const refresh = () => { qc.invalidateQueries({ queryKey: ['customer', customerId] }); qc.invalidateQueries({ queryKey: ['customers'] }) }
  // 让仪表盘相关数据立即失效：客户改状态/预计成交/新增都会联动仪表盘（预计总收入、今日进度、排行榜）
  const touchDashboard = () => {
    qc.invalidateQueries({ queryKey: ['my-dashboard'] })
    qc.invalidateQueries({ queryKey: ['today-progress'] })
    qc.invalidateQueries({ queryKey: ['stage-goal-progress'] })
    qc.invalidateQueries({ queryKey: ['monthly-goal-progress'] })
    qc.invalidateQueries({ queryKey: ['ranking-personal'] })
  }
  // Save extra_data field individually (avoids stale-closure overwrites)
  const save = (k: string, v: string | boolean) => {
    fetch(`/api/customers/${customerId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [k]: v }) })
      .then(() => { refresh(); touchDashboard() })
      .catch(() => {})
  }
  const updateField = (field: string, value: string) => {
    fetch(`/api/customers/${customerId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [field]: value }) })
      .then(() => { qc.invalidateQueries({ queryKey: ['customer', customerId] }); qc.invalidateQueries({ queryKey: ['customers'] }); touchDashboard() })
      .catch(() => {})
  }
  const switchPool = async () => {
    const np = c.pool === 'public' ? 'private' : 'public'
    try {
      const res = await customersApi.updatePool(customerId, np)
      const code = (res as Record<string, any>)?.code ?? 0
      if (code !== 0) {
        toast.error((res as Record<string, any>)?.message || '操作失败')
        return
      }
      toast.success(np === 'private' ? '已转入你的私海' : '已转入公海')
      qc.invalidateQueries({ queryKey: ['customers'] })
      qc.invalidateQueries({ queryKey: ['pool-stats'] })
      qc.removeQueries({ queryKey: ['customer', customerId] })
      onClose()
    } catch (e: any) {
      toast.error(e?.message || '操作失败，请重试')
    }
  }
  const handleAvatar = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = () => { const ex = JSON.parse(c.extra_data || '{}'); ex.avatar = r.result as string; fetch(`/api/customers/${customerId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ extra_data: JSON.stringify(ex) }) }) }; r.readAsDataURL(f) }
  return (
    <div className="h-full flex flex-col glass-strong">
      <div className="flex items-center justify-between p-3 border-b border-[var(--border)] shrink-0"><h2 className="font-semibold text-sm">客户详情</h2><button onClick={onClose} className="p-1 rounded-lg hover:bg-[var(--muted)]"><X size={16}/></button></div>
      <div className="flex-1 overflow-y-auto overflow-x-hidden break-all">
        <div className="px-4 py-4 flex items-center gap-4 border-b border-[var(--border)]">
          <div className="relative group cursor-pointer shrink-0" onClick={()=>fileRef.current?.click()}>
            {avatarUrl?<img src={avatarUrl} className="w-14 h-14 rounded-2xl object-cover ring-2 ring-[var(--border)]" onError={(e)=>{e.currentTarget.style.display='none'}}/>:<div className="w-14 h-14 rounded-2xl flex items-center justify-center text-white text-lg font-bold ring-2 ring-[var(--border)]" style={{backgroundColor:avatarColor}}>{initials}</div>}
            <Camera size={12} className="absolute -bottom-0.5 -right-0.5 bg-[var(--card)] rounded-full p-0.5 text-[var(--muted-foreground)]"/><input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleAvatar}/>
          </div>
          <div className="flex-1 min-w-0"><h3 className="font-bold text-base">{name}</h3><div className="flex flex-wrap gap-1.5 mt-1">
            <select defaultValue={String(c.grade||'C')} onChange={e=>fetch(`/api/customers/${customerId}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({grade:e.target.value})}).then(() => { refresh(); touchDashboard() })} className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--muted)] border border-[var(--border)] outline-none"><option value="A">A 高意向</option><option value="B">B 有兴趣</option><option value="C">C 潜在</option><option value="D">D 无意向</option></select>
            <select defaultValue={String(extra.stage||'new')} onChange={e=>{const ex=JSON.parse(c.extra_data||'{}');ex.stage=e.target.value;fetch(`/api/customers/${customerId}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({extra_data:JSON.stringify(ex)})}).then(() => { refresh(); touchDashboard() })}} className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--muted)] border border-[var(--border)] outline-none"><option value="new">新线索</option><option value="contacted">已联系</option><option value="qualifying">需求确认</option><option value="proposal">报价中</option><option value="negotiation">谈判中</option><option value="won">已成交</option><option value="lost">已输单</option></select>
            <button onClick={switchPool} className="text-[10px] px-2 py-1 rounded-full bg-[var(--muted)] border border-[var(--border)] hover:bg-[var(--border)] flex items-center gap-1">{c.pool==='public' ? <><ArrowLeftRight size={10} />转私海</> : <><ArrowLeftRight size={10} />转公海</>}</button>
            <button onClick={() => { const ex = JSON.parse(c.extra_data as string||'{}'); ex.favorite = !ex.favorite; fetch(`/api/customers/${customerId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ extra_data: JSON.stringify(ex) }) }).then(refresh) }} className="text-sm ml-1 transition-transform hover:scale-110 active:scale-90">{extra.favorite ? '⭐' : '☆'}</button>
          </div>
          <div className="flex items-center gap-3 text-[10px] text-[var(--muted-foreground)] mt-1">
            <span>📅 {(c.created_at||'').slice(0,16)}</span>
            {c.owner_name && <span>👤 {c.owner_name}{c.owner_role==='admin'?'(管理)':'(销售)'}</span>}
          </div>
          </div>
        </div>
        <div className="p-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
          {[['电话','phone'],['公司','company'],['职位','position']].map(([l,k],i)=>(<div key={i} className="flex items-center gap-1.5 py-0.5"><span className="text-[var(--muted-foreground)] shrink-0 text-[10px] w-8">{l}</span><input defaultValue={String(c[k]||'')} onBlur={e=>e.target.value!==String(c[k]||'')&&updateField(k,e.target.value)} placeholder="未填写" className="flex-1 px-1.5 py-0.5 rounded border border-transparent hover:border-[var(--border)] focus:border-[var(--ring)] bg-transparent text-xs outline-none"/></div>))}
          <SelectField label="性别" value={String(extra.gender||'')} options={FIELD_OPTIONS.gender} onChange={v=>save('gender',v)} />
          <SelectField label="规模" value={String(extra.company_size||'')} options={FIELD_OPTIONS.company_size} onChange={v=>save('company_size',v)} />
          {[['城市','city'],['需求','requirement']].map(([l,k],i)=>(<div key={i} className="flex items-center gap-1.5 py-0.5"><span className="text-[var(--muted-foreground)] shrink-0 text-[10px] w-8">{l}</span><input defaultValue={String(extra[k]||'')} onBlur={e=>e.target.value!==String(extra[k]||'')&&save(k,e.target.value)} placeholder="未填写" className="flex-1 px-1.5 py-0.5 rounded border border-transparent hover:border-[var(--border)] focus:border-[var(--ring)] bg-transparent text-xs outline-none"/></div>))}
          <SelectField label="来源" value={String(extra.source||'')} options={FIELD_OPTIONS.source} onChange={v=>save('source',v)} />
          <SelectField label="决策人" value={extra.is_decision_maker===true?'true':extra.is_decision_maker===false?'false':''} options={[{label:'是',value:'true'},{label:'否',value:'false'}]} onChange={v=>{ if(v) save('is_decision_maker', v==='true') }} />
          <SelectField label="沟通" value={String(extra.communication_style||'')} options={FIELD_OPTIONS.communication_style} onChange={v=>save('communication_style',v)} />
          <SelectField label="专业" value={String(extra.proficiency||'')} options={FIELD_OPTIONS.proficiency} onChange={v=>save('proficiency',v)} />
        </div>
        <SocialEditField icon="🎵" label="抖音" value={String(extra.douyin_id||'')} linkPrefix="https://www.douyin.com/search/" emptyBg="bg-pink-500/10 dark:bg-pink-500/8" emptyText="text-pink-600 dark:text-pink-400" onSave={v=>save('douyin_id',v)} />
        <SocialEditField icon="📕" label="小红书" value={String(extra.xiaohongshu_id||'')} linkPrefix="https://www.xiaohongshu.com/search_result?keyword=" emptyBg="bg-red-500/10 dark:bg-red-500/8" emptyText="text-red-600 dark:text-red-400" onSave={v=>save('xiaohongshu_id',v)} />
        <SocialEditField icon="💬" label="微信" value={String(extra.wechat_id||'')} emptyBg="bg-emerald-500/10 dark:bg-emerald-500/8" emptyText="text-emerald-600 dark:text-emerald-400" onSave={v=>save('wechat_id',v)} />
        <div className="px-3 pt-1 pb-2 space-y-1.5">
          <FollowTimeline customerId={customerId} customerName={name} currentUserName={currentUserName} />
          <EAInput label="预计成交" icon={<DollarSign size={12} className="text-green-500"/>} amount={String(extra.estimated_amount||'')} date={String(extra.estimated_close_date||'')} onSaveAmt={v=>save('estimated_amount',v)} onSaveDate={v=>save('estimated_close_date',v)} />
        </div>
        {/* Revenue Summary */}
        {(totalRevenue > 0 || dealCount > 0) && (
          <div className="px-3 pb-2">
            <div className="flex gap-3 p-3 rounded-xl bg-[var(--muted)] border border-[var(--border)]">
              <div className="flex-1 text-center">
                <div className="text-lg font-bold text-green-600">¥{totalRevenue.toLocaleString()}</div>
                <div className="text-[10px] text-[var(--muted-foreground)]">总营收</div>
              </div>
              <div className="flex-1 text-center border-l border-[var(--border)]">
                <div className="text-lg font-bold">{dealCount}</div>
                <div className="text-[10px] text-[var(--muted-foreground)]">成交笔数</div>
              </div>
            </div>
          </div>
        )}
        {/* Deals History */}
        {deals.length > 0 && (
          <div className="px-3 pb-2">
            <div className="text-[10px] font-semibold text-[var(--muted-foreground)] uppercase tracking-wider mb-1.5 px-1">成交记录</div>
            <div className="space-y-1 max-h-[160px] overflow-y-auto">
              {deals.slice(0, 8).map((d: any, i: number) => (
                <div key={i} className="flex items-center justify-between p-2 rounded-lg bg-[var(--muted)] border border-[var(--border)] hover:border-[var(--primary)]/30 transition-colors text-[11px]">
                  <div className="flex-1 min-w-0">
                    <div className="truncate font-medium">{d.title}</div>
                    <div className="text-[10px] text-[var(--muted-foreground)]">
                      {String(d.source === 'performance' ? '业绩登记' : d.status === 'accepted' ? '已成交' : d.status || '报价')} · {(d.deal_date || '').slice(0, 10)}
                      {d.rental_period ? ` · ${Number(d.rental_period) >= 12 ? '一年' : Number(d.rental_period) >= 6 ? '六期' : '三期'}` : ''}
                    </div>
                  </div>
                  <span className="font-bold text-green-600 shrink-0 ml-2">¥{Number(d.amount || 0).toLocaleString()}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        {/* Recent Conversations */}
        {conversations.length > 0 && (
          <div className="px-3 pb-2">
            <div className="text-[10px] font-semibold text-[var(--muted-foreground)] uppercase tracking-wider mb-1.5 px-1">最近对话</div>
            <div className="space-y-1">
              {conversations.slice(0, 3).map((conv: any, i: number) => (
                <div key={i} className="flex items-center gap-2 p-2 rounded-lg bg-[var(--muted)] border border-[var(--border)] hover:border-[var(--primary)]/30 transition-colors text-[11px]">
                  <span className={cn('w-1.5 h-1.5 rounded-full shrink-0',
                    conv.status === 'active' ? 'bg-green-500' : conv.status === 'won' ? 'bg-blue-500' : 'bg-gray-400')} />
                  <span className="flex-1 truncate">{conv.title}</span>
                  <span className="text-[10px] text-[var(--muted-foreground)]">{(conv.updated_at || '').slice(0, 10)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="px-3 pb-3"><button onClick={()=>onStartChat(customerId)} className="w-full py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-medium">发起对话</button></div>
      </div>
    </div>
  )
}

function EAInput({ label, icon, amount, date, onSaveAmt, onSaveDate }: { label: string; icon: React.ReactNode; amount: string; date: string; onSaveAmt: (v: string) => void; onSaveDate: (v: string) => void }) {
  const [a, setA] = useState(String(amount || ''))
  const [d, setD] = useState(String(date || ''))
  const aRef = useRef(a)
  const dRef = useRef(d)
  useEffect(() => { setA(String(amount || '')); aRef.current = String(amount || '') }, [amount])
  useEffect(() => { setD(String(date || '')); dRef.current = String(date || '') }, [date])
  return <div className="flex items-center gap-2 p-2 rounded-xl bg-[var(--muted)]">{icon}<span className="text-[10px] text-[var(--muted-foreground)] w-14">{label}</span><input inputMode="numeric" value={a} onChange={e => { setA(e.target.value); aRef.current = e.target.value }} onBlur={() => { if (aRef.current !== String(amount || '')) onSaveAmt(aRef.current) }} placeholder="金额" className="w-20 px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs font-bold text-green-600 outline-none" /><input type="date" value={d} onChange={e => { setD(e.target.value); dRef.current = e.target.value }} onBlur={() => { if (dRef.current !== String(date || '')) onSaveDate(dRef.current) }} className="flex-1 px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs outline-none" /></div>
}

const FU_TYPES = [
  { label: '电话', value: '电话' },
  { label: '微信', value: '微信' },
  { label: '拜访', value: '拜访' },
  { label: '邮件', value: '邮件' },
  { label: '其他', value: '其他' },
]

function FollowTimeline({ customerId, customerName, currentUserName }: { customerId: number; customerName: string; currentUserName: string }) {
  const qc = useQueryClient()
  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['followups-by-customer', customerId] })
    qc.invalidateQueries({ queryKey: ['my-dashboard'] })
    qc.invalidateQueries({ queryKey: ['today-progress'] })
  }
  const { data: fuData, isLoading: fuLoading } = useQuery({
    queryKey: ['followups-by-customer', customerId],
    queryFn: () => followupsApi.byCustomer(customerId),
  })
  const list = ((fuData as any)?.data || []) as Array<Record<string, unknown>>

  const [type, setType] = useState('微信')
  const [operator, setOperator] = useState(currentUserName)
  const [note, setNote] = useState('')
  const [nextDate, setNextDate] = useState('')
  useEffect(() => { if (currentUserName) setOperator(currentUserName) }, [currentUserName])

  const createMut = useMutation({
    mutationFn: () => followupsApi.create({
      customer_id: customerId,
      reminder_time: nextDate ? `${nextDate} 09:00` : new Date().toISOString().slice(0, 10) + ' 09:00',
      note: note.trim(),
      operator: operator.trim() || currentUserName || '',
      type,
    }),
    onSuccess: () => {
      setNote(''); setNextDate('')
      invalidateAll()
      // 填了「下次跟进」日期时，同步写回客户主字段，让看板卡片不再显示「未排期」
      if (nextDate) {
        customersApi.update(customerId, { next_follow_up: nextDate })
          .then(() => qc.invalidateQueries({ queryKey: ['customers'] }))
          .catch(() => {})
      }
    },
  })
  const deleteMut = useMutation({
    mutationFn: (id: number) => followupsApi.delete(id),
    onSuccess: invalidateAll,
  })

  const today = new Date().toISOString().slice(0, 10)
  return (
    <div className="rounded-xl bg-[var(--muted)] p-2.5 space-y-2">
      <div className="flex items-center gap-1.5 px-0.5">
        <Bell size={12} className="text-amber-500" />
        <span className="text-[10px] font-semibold text-[var(--muted-foreground)] uppercase tracking-wider">跟进时间线</span>
        {list.length > 0 && <span className="text-[10px] text-[var(--muted-foreground)] ml-auto">{list.length} 条</span>}
      </div>

      {/* 添加跟进表单 */}
      <div className="space-y-1.5 rounded-lg bg-[var(--background)] p-2">
        <div className="flex gap-1.5">
          <select value={type} onChange={e => setType(e.target.value)}
            className="text-[10px] px-1.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--muted)] outline-none cursor-pointer">
            {FU_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <input value={operator} onChange={e => setOperator(e.target.value)} placeholder="跟进人"
            className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-[11px] outline-none" />
        </div>
        <textarea value={note} onChange={e => setNote(e.target.value)} placeholder="记录本次跟进内容…"
          className="w-full px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-[11px] outline-none resize-none" rows={2} />
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] text-[var(--muted-foreground)] shrink-0">下次跟进</span>
          <input type="date" value={nextDate} min={today} onChange={e => setNextDate(e.target.value)}
            className="flex-1 px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--muted)] text-[11px] outline-none" />
          <button disabled={createMut.isPending || (!note.trim() && !nextDate)}
            onClick={() => createMut.mutate()}
            className="shrink-0 px-2.5 py-1 rounded-lg bg-[var(--primary)] text-white text-[11px] font-medium disabled:opacity-40 hover:opacity-90">
            记录
          </button>
        </div>
      </div>

      {/* 时间线列表 */}
      {fuLoading ? (
        <div className="text-[10px] text-[var(--muted-foreground)] px-1 py-1">加载中…</div>
      ) : list.length === 0 ? (
        <div className="text-[10px] text-[var(--muted-foreground)] px-1 py-1">暂无{customerName ? `「${customerName}」` : ''}的跟进记录</div>
      ) : (
        <div className="space-y-1.5 max-h-[260px] overflow-y-auto">
          {list.map((f: any) => {
            const created = String(f.created_at || '').slice(0, 16).replace('T', ' ')
            const reminder = String(f.reminder_time || '')
            const remindDate = reminder.slice(0, 10)
            const isFuture = remindDate && remindDate >= today
            const done = f.status === 'completed'
            return (
              <div key={f.id} className="relative flex gap-2 pl-3">
                <span className={cn('absolute left-0 top-1.5 w-2 h-2 rounded-full shrink-0',
                  done ? 'bg-gray-400' : isFuture ? 'bg-amber-500' : 'bg-blue-500')} />
                <div className="flex-1 rounded-lg bg-[var(--background)] border border-[var(--border)] p-2">
                  <div className="flex items-center gap-1.5 text-[10px]">
                    <span className="font-semibold">{f.operator || '—'}</span>
                    {f.type && <span className="px-1 py-0.5 rounded bg-[var(--muted)] text-[var(--muted-foreground)]">{f.type}</span>}
                    <span className="text-[var(--muted-foreground)] ml-auto">{created}</span>
                  </div>
                  {f.note && <div className="text-[11px] mt-1 whitespace-pre-wrap break-all">{f.note}</div>}
                  <div className="flex items-center gap-2 mt-1">
                    {isFuture && <span className="text-[10px] text-amber-600">📅 下次 {remindDate}</span>}
                    {done && <span className="text-[10px] text-gray-400">已完成</span>}
                    <button onClick={() => deleteMut.mutate(Number(f.id))}
                      className="text-[10px] text-[var(--muted-foreground)] hover:text-red-500 ml-auto opacity-60 hover:opacity-100">删除</button>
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

function SocialEditField({ icon, label, value, linkPrefix, emptyBg, emptyText, onSave }: { icon: string; label: string; value: string; linkPrefix?: string; emptyBg: string; emptyText: string; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [v, setV] = useState(String(value || ''))
  const vRef = useRef(v)
  useEffect(() => { setV(String(value || '')); vRef.current = String(value || '') }, [value])
  const hasValue = !!String(value || '').trim()
  if (!editing && hasValue) {
    const content = linkPrefix
      ? <a href={`${linkPrefix}${encodeURIComponent(String(value))}`} target="_blank" rel="noreferrer" className="flex-1 truncate cursor-pointer hover:underline">{String(value)}</a>
      : <span className="flex-1 truncate cursor-pointer" onClick={()=>setEditing(true)}>{String(value)}</span>
    return (
      <div className={`flex items-center gap-2 mx-3 px-2.5 py-2 rounded-lg ${hasValue?emptyBg:'bg-[var(--muted)]'} ${hasValue?emptyText:'text-[var(--muted-foreground)]'} text-[11px] group border border-[var(--border)]`}>
        <span className="text-base shrink-0">{icon}</span><span>{label}：</span>{content}
        <button onClick={(e)=>{e.stopPropagation();setEditing(true)}} className="opacity-0 group-hover:opacity-100 text-[9px] px-1 py-0.5 rounded bg-[var(--muted)] hover:bg-[var(--background)] text-[var(--muted-foreground)] transition-opacity">编辑</button>
      </div>
    )
  }
  return (
    <div className={`flex items-center gap-2 mx-3 px-2.5 py-1.5 rounded-lg ${emptyBg} ${emptyText} text-[11px]`}>
      <span className="text-base shrink-0">{icon}</span><span className="shrink-0">{label}：</span>
      <input
        autoFocus
        type="text"
        value={v}
        onChange={e => { setV(e.target.value); vRef.current = e.target.value }}
        onBlur={() => { setEditing(false); if (vRef.current !== String(value || '')) onSave(vRef.current) }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLElement).blur() } }}
        placeholder={`输入${label}账号`}
        className="flex-1 min-w-0 px-1.5 py-0.5 rounded border border-[var(--border)] bg-white dark:bg-gray-900 text-xs outline-none"
      />
      {!editing && !hasValue ? null : <button onClick={()=>{setEditing(false);setV(String(value||''))}} className="shrink-0 text-[9px] opacity-50 hover:opacity-100">×</button>}
    </div>
  )
}

function SelectField({ label, value, options, onChange }: { label: string; value: string; options: {label: string; value: string}[]; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center gap-1.5 py-0.5">
      <span className="text-[var(--muted-foreground)] shrink-0 text-[10px] w-8">{label}</span>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className="flex-1 px-1.5 py-0.5 rounded border border-transparent hover:border-[var(--border)] focus:border-[var(--ring)] bg-transparent text-xs outline-none cursor-pointer"
      >
        <option value="">未填写</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  )
}
