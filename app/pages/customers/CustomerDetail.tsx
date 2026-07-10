import { useState, useRef, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { X, Camera, Bell, DollarSign, ArrowLeftRight } from 'lucide-react'
import { customersApi } from '@/app/lib/api'
import { cn } from '@/lib/utils'

interface Props { customerId: number; onClose: () => void; onStartChat: (id: number) => void }
const AV_COLORS = ['#4F6EF7','#7C5CFC','#F97316','#22C55E','#EAB308','#EF4444','#06B6D4','#EC4899']

export default function CustomerDetail({ customerId, onClose, onStartChat }: Props) {
  const qc = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)
  const { data, isLoading } = useQuery({ queryKey: ['customer', customerId], queryFn: () => customersApi.get(customerId), enabled: !!customerId })
  const { data: dealsData } = useQuery({ queryKey: ['customer-deals', customerId], queryFn: () => customersApi.getDeals(customerId), enabled: !!customerId })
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


  const refresh = () => qc.invalidateQueries({ queryKey: ['customer', customerId] })
  // Save extra_data field individually (avoids stale-closure overwrites)
  const save = (k: string, v: string) => {
    fetch(`/api/customers/${customerId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [k]: v }) })
      .then(() => refresh())
      .catch(() => {})
  }
  const updateField = (field: string, value: string) => { fetch(`/api/customers/${customerId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [field]: value }) }) }
  const switchPool = () => { const np = c.pool === 'public' ? 'private' : 'public'; fetch(`/api/customers/${customerId}/pool`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pool: np }) }).then(() => { qc.invalidateQueries({ queryKey: ['customers'] }); qc.invalidateQueries({ queryKey: ['pool-stats'] }); qc.removeQueries({ queryKey: ['customer', customerId] }); onClose() }) }
  const handleAvatar = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = () => { const ex = JSON.parse(c.extra_data || '{}'); ex.avatar = r.result as string; fetch(`/api/customers/${customerId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ extra_data: JSON.stringify(ex) }) }) }; r.readAsDataURL(f) }
  return (
    <div className="h-full flex flex-col bg-[var(--card)]">
      <div className="flex items-center justify-between p-3 border-b border-[var(--border)] shrink-0"><h2 className="font-semibold text-sm">客户详情</h2><button onClick={onClose} className="p-1 rounded-lg hover:bg-[var(--muted)]"><X size={16}/></button></div>
      <div className="flex-1 overflow-y-auto overflow-x-hidden break-all">
        <div className="px-4 py-4 flex items-center gap-4 border-b border-[var(--border)]">
          <div className="relative group cursor-pointer shrink-0" onClick={()=>fileRef.current?.click()}>
            {avatarUrl?<img src={avatarUrl} className="w-14 h-14 rounded-2xl object-cover ring-2 ring-[var(--border)]"/>:<div className="w-14 h-14 rounded-2xl flex items-center justify-center text-white text-lg font-bold ring-2 ring-[var(--border)]" style={{backgroundColor:avatarColor}}>{initials}</div>}
            <Camera size={12} className="absolute -bottom-0.5 -right-0.5 bg-[var(--card)] rounded-full p-0.5 text-[var(--muted-foreground)]"/><input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleAvatar}/>
          </div>
          <div className="flex-1 min-w-0"><h3 className="font-bold text-base">{name}</h3><div className="flex flex-wrap gap-1.5 mt-1">
            <select defaultValue={String(c.grade||'C')} onChange={e=>fetch(`/api/customers/${customerId}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({grade:e.target.value})}).then(refresh)} className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--muted)] border border-[var(--border)] outline-none"><option value="A">A 高意向</option><option value="B">B 有兴趣</option><option value="C">C 潜在</option><option value="D">D 无意向</option></select>
            <select defaultValue={String(extra.stage||'new')} onChange={e=>{const ex=JSON.parse(c.extra_data||'{}');ex.stage=e.target.value;fetch(`/api/customers/${customerId}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({extra_data:JSON.stringify(ex)})}).then(refresh)}} className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--muted)] border border-[var(--border)] outline-none"><option value="new">新线索</option><option value="contacted">已联系</option><option value="qualifying">需求确认</option><option value="proposal">报价中</option><option value="negotiation">谈判中</option><option value="won">已成交</option><option value="lost">已输单</option></select>
            <button onClick={switchPool} className="text-[10px] px-2 py-1 rounded-full bg-[var(--muted)] border border-[var(--border)] hover:bg-[var(--border)] flex items-center gap-1">{c.pool==='public' ? <><ArrowLeftRight size={10} />转私海</> : <><ArrowLeftRight size={10} />转公海</>}</button>
            <button onClick={() => { const ex = JSON.parse(c.extra_data as string||'{}'); ex.favorite = !ex.favorite; fetch(`/api/customers/${customerId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ extra_data: JSON.stringify(ex) }) }).then(refresh) }} className="text-sm ml-1">{extra.favorite ? '⭐' : '☆'}</button>
          </div>
          <div className="flex items-center gap-3 text-[10px] text-[var(--muted-foreground)] mt-1">
            <span>📅 {(c.created_at||'').slice(0,16)}</span>
            {c.owner_name && <span>👤 {c.owner_name}{c.owner_role==='admin'?'(管理)':'(销售)'}</span>}
          </div>
          </div>
        </div>
        <div className="p-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
          {[['电话','phone'],['公司','company'],['职位','position']].map(([l,k],i)=>(<div key={i} className="flex items-center gap-1.5 py-0.5"><span className="text-[var(--muted-foreground)] shrink-0 text-[10px] w-8">{l}</span><input defaultValue={String(c[k]||'')} onBlur={e=>e.target.value!==String(c[k]||'')&&updateField(k,e.target.value)} placeholder="未填写" className="flex-1 px-1.5 py-0.5 rounded border border-transparent hover:border-[var(--border)] focus:border-[var(--ring)] bg-transparent text-xs outline-none"/></div>))}
          {[['性别','gender'],['城市','city'],['规模','company_size'],['来源','source'],['需求','requirement']].map(([l,k],i)=>(<div key={i} className="flex items-center gap-1.5 py-0.5"><span className="text-[var(--muted-foreground)] shrink-0 text-[10px] w-8">{l}</span><input defaultValue={String(extra[k]||'')} onBlur={e=>e.target.value!==String(extra[k]||'')&&save(k,e.target.value)} placeholder="未填写" className="flex-1 px-1.5 py-0.5 rounded border border-transparent hover:border-[var(--border)] focus:border-[var(--ring)] bg-transparent text-xs outline-none"/></div>))}
        </div>
        {extra.douyin_id?<a href={`https://www.douyin.com/search/${encodeURIComponent(String(extra.douyin_id))}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 mx-3 px-2.5 py-2 rounded-lg bg-pink-50 dark:bg-pink-950 text-pink-600 text-[11px]"><span className="text-base">🎵</span>抖音：{String(extra.douyin_id)}</a>:<div className="flex items-center gap-2 mx-3 px-2.5 py-2 rounded-lg bg-[var(--muted)] text-[11px] text-[var(--muted-foreground)]"><span className="text-base">🎵</span>未绑定抖音</div>}
        {extra.xiaohongshu_id?<a href={`https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(String(extra.xiaohongshu_id))}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 mx-3 px-2.5 py-2 rounded-lg bg-red-50 dark:bg-red-950 text-red-600 text-[11px]"><span className="text-base">📕</span>小红书：{String(extra.xiaohongshu_id)}</a>:<div className="flex items-center gap-2 mx-3 px-2.5 py-2 rounded-lg bg-[var(--muted)] text-[11px] text-[var(--muted-foreground)]"><span className="text-base">📕</span>未绑定小红书</div>}
        {extra.wechat_id?<div className="flex items-center gap-2 mx-3 px-2.5 py-2 rounded-lg bg-green-50 dark:bg-green-950 text-green-600 text-[11px]"><span className="text-base">💬</span>微信：{String(extra.wechat_id)}</div>:<div className="flex items-center gap-2 mx-3 px-2.5 py-2 rounded-lg bg-[var(--muted)] text-[11px] text-[var(--muted-foreground)]"><span className="text-base">💬</span>未绑定微信</div>}
        <div className="px-3 pt-1 space-y-1.5">
          <FollowNoteInput value={String(extra.follow_notes||'')} onSave={v=>save('follow_notes',v)} />
        </div>
        <div className="px-3 pt-1 pb-2 space-y-1.5">
          <FUInput label="下次跟进" icon={<Bell size={12} className="text-amber-500"/>} value={String(extra.next_follow_up||'')} onSave={v=>save('next_follow_up',v)} type="date" />
          <EAInput label="预计成交" icon={<DollarSign size={12} className="text-green-500"/>} amount={String(extra.estimated_amount||'')} date={String(extra.estimated_close_date||'')} onSaveAmt={v=>save('estimated_amount',v)} onSaveDate={v=>save('estimated_close_date',v)} />
        </div>
        {/* Revenue Summary */}
        {(totalRevenue > 0 || dealCount > 0) && (
          <div className="px-3 pb-2">
            <div className="flex gap-3 p-3 rounded-xl bg-[var(--muted)]">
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
                <div key={i} className="flex items-center justify-between p-2 rounded-lg bg-[var(--muted)] text-[11px]">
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
                <div key={i} className="flex items-center gap-2 p-2 rounded-lg bg-[var(--muted)] text-[11px]">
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

function FUInput({ label, icon, value, onSave, type }: { label: string; icon: React.ReactNode; value: string; onSave: (v: string) => void; type?: string }) {
  const [v, setV] = useState(String(value || ''))
  const vRef = useRef(v)
  useEffect(() => { setV(String(value || '')); vRef.current = String(value || '') }, [value])
  return <div className="flex items-center gap-2 p-2 rounded-xl bg-[var(--muted)]">{icon}<span className="text-[10px] text-[var(--muted-foreground)] w-14">{label}</span><input type={type || 'text'} value={v} onChange={e => { setV(e.target.value); vRef.current = e.target.value }} onBlur={() => { if (vRef.current !== String(value || '')) onSave(vRef.current) }} className="flex-1 px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs outline-none" /></div>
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

function FollowNoteInput({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(String(value || ''))
  const vRef = useRef(v)
  useEffect(() => { setV(String(value || '')); vRef.current = String(value || '') }, [value])
  return (
    <div className="p-2 rounded-xl bg-[var(--muted)] space-y-1">
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] text-[var(--muted-foreground)]">📝 跟进记录</span>
      </div>
      <textarea value={v} onChange={e => { setV(e.target.value); vRef.current = e.target.value }}
        onBlur={() => { if (vRef.current !== String(value || '')) onSave(vRef.current) }}
        placeholder="记录本次跟进情况..."
        className="w-full px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] text-[11px] outline-none resize-none"
        rows={2} />
    </div>
  )
}
