import { useState, useMemo, useRef, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  DndContext, closestCorners, pointerWithin, rectIntersection, PointerSensor, useSensor, useSensors,
  DragStartEvent, DragEndEvent, DragOverEvent, useDroppable,
  DragOverlay,
} from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy, useSortable, arrayMove } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Calendar, DollarSign, User } from 'lucide-react'
import { customersApi, usersApi } from '@/app/lib/api'
import { toast } from '@/app/stores/toast-store'
import GradeBadge from '@/app/components/shared/GradeBadge'
import { cn } from '@/lib/utils'

interface Customer { id: number; name: string; company: string; phone?: string; grade: string; pool: string; owner_id?: number; updated_at: string; extra_data: string }

const PIPELINE_STAGES = [
  { id: 'new', label: '新线索', color: '#6B7280', prob: 0.1 },
  { id: 'contacted', label: '已联系', color: '#3B82F6', prob: 0.2 },
  { id: 'qualifying', label: '需求确认', color: '#8B5CF6', prob: 0.4 },
  { id: 'proposal', label: '报价中', color: '#F97316', prob: 0.5 },
  { id: 'negotiation', label: '谈判中', color: '#EAB308', prob: 0.75 },
  { id: 'won', label: '已成交', color: '#22C55E', prob: 1 },
  { id: 'lost', label: '已输单', color: '#EF4444', prob: 0 },
]
const STAGE_IDS = PIPELINE_STAGES.map(s => s.id)
// 业绩预测 tooltip 文案：各阶段「预计成交金额 × 该阶段成交概率」之和
const WIN_RATE_HINT =
  '业绩预测 = 各阶段「预计成交金额 × 该阶段成交概率」之和，是折算后的预计业绩。\n' +
  PIPELINE_STAGES.filter(s => s.id !== 'lost').map(s => `${s.label} ${Math.round(s.prob * 100)}%`).join(' / ')
const defaultGradeForStage = (stage: string) =>
  stage === 'won' ? 'A' : (stage === 'proposal' || stage === 'negotiation') ? 'B' : stage === 'qualifying' ? 'C' : ''

function parseExtra(c: any) {
  try { return JSON.parse(c.extra_data || '{}') } catch { return {} }
}
function fmtMoney(n: number) {
  if (!n || n <= 0) return ''
  if (n >= 10000) return '¥' + (n / 10000).toFixed(n % 10000 === 0 ? 0 : 1) + '万'
  return '¥' + n.toLocaleString()
}

// 碰撞检测：指针优先（落点更准），指针不在任何可放置区时回退 closestCorners
const collisionDetection = (args: any) => {
  const p = pointerWithin(args)
  if (p.length) return p
  const r = rectIntersection(args)
  if (r.length) return r
  return closestCorners(args)
}

export default function KanbanBoard({ onOpenCustomer }: { onOpenCustomer?: (id: number) => void }) {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [sourceFilter, setSourceFilter] = useState('')
  const [gradeFilter, setGradeFilter] = useState('')
  const [ownerFilter, setOwnerFilter] = useState<string>('')
  const [overStage, setOverStage] = useState<string | null>(null)
  const [activeDragId, setActiveDragId] = useState<number | null>(null)
  const [panning, setPanning] = useState(false)
  const skipClick = useRef(false)
  const boardScrollRef = useRef<HTMLDivElement>(null)
  const panState = useRef<{ active: boolean; startX: number; startLeft: number }>({ active: false, startX: 0, startLeft: 0 })

  useEffect(() => { const t = setTimeout(() => setDebounced(search), 300); return () => clearTimeout(t) }, [search])

  // 按住空白处拖动 → 横向滚动看板（左键/右键均可）
  useEffect(() => {
    const move = (e: MouseEvent) => {
      const p = panState.current
      if (!p.active) return
      const el = boardScrollRef.current
      if (!el) return
      el.scrollLeft = p.startLeft - (e.clientX - p.startX)
    }
    const up = () => { if (panState.current.active) { panState.current.active = false; setPanning(false); document.body.style.cursor = '' } }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
    return () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up) }
  }, [])
  const onBoardMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('[data-card]')) return // 卡片交给 dnd-kit
    if (e.button !== 0 && e.button !== 2) return
    const el = boardScrollRef.current
    if (!el) return
    panState.current = { active: true, startX: e.clientX, startLeft: el.scrollLeft }
    setPanning(true)
    document.body.style.cursor = 'grabbing'
  }

  // 当前用户与角色
  const { data: meData } = useQuery({ queryKey: ['users-me'], queryFn: () => usersApi.me(), staleTime: 300_000 })
  const me: any = meData?.data || {}
  const myId = me.id
  const myRole = me.role || 'sales'
  const isManager = myRole === 'admin' || myRole === 'leader'

  // 管理员/主管：拉用户列表做归属人映射
  const { data: usersData } = useQuery({ queryKey: ['users-list'], queryFn: () => usersApi.list(), enabled: isManager })
  const users: any[] = usersData?.data || []
  const ownerNameMap: Record<number, string> = {}
  users.forEach((u: any) => { ownerNameMap[u.id] = u.name })

  // 组装查询参数：看板只展示私海客户
  const params: Record<string, string> = { page_size: '100', pool: 'private' }
  if (debounced) params.search = debounced
  if (sourceFilter) params.source = sourceFilter
  if (gradeFilter) params.grade = gradeFilter
  if (ownerFilter === 'me') params.owner = String(myId)
  else if (ownerFilter) params.owner = ownerFilter

  // 后端 page_size 上限为 100，分页拉取合并
  const fetchKanban = async (): Promise<Customer[]> => {
    const all: Customer[] = []
    let page = 1
    for (;;) {
      const p = { ...params, page: String(page), page_size: '100' }
      const res: any = await customersApi.list(p)
      const dt = res?.data
      const items: Customer[] = (dt?.items as Customer[]) || []
      all.push(...items)
      const total: number = dt?.total ?? 0
      if (items.length === 0 || all.length >= total) break
      page++
    }
    return all
  }
  const { data, isLoading } = useQuery({
    queryKey: ['customers', 'kanban', debounced, sourceFilter, gradeFilter, ownerFilter, isManager],
    queryFn: fetchKanban,
  })
  const customers: Customer[] = data || []

  // id -> 当前阶段
  const stageById: Record<number, string> = {}
  customers.forEach(c => { stageById[c.id] = parseExtra(c).stage || 'new' })

  const getCustomersByStage = (stageId: string) => customers
    .filter(c => (parseExtra(c).stage || 'new') === stageId)
    .sort((a, b) => ((parseExtra(a).stage_order ?? a.id) - (parseExtra(b).stage_order ?? b.id)))

  const activeCard = activeDragId ? customers.find(c => c.id === activeDragId) : null

  // 顶部汇总
  const summary = useMemo(() => {
    let pipeline = 0, weighted = 0, won = 0, lost = 0
    customers.forEach(c => {
      const ex = parseExtra(c)
      const amt = Number(ex.estimated_amount || 0)
      const st = ex.stage || 'new'
      if (st === 'lost') { lost++; return }
      pipeline += amt
      const prob = PIPELINE_STAGES.find(s => s.id === st)?.prob || 0
      weighted += amt * prob
      if (st === 'won') won++
    })
    const winRate = (won + lost) > 0 ? Math.round((won / (won + lost)) * 100) : 0
    return { pipeline, weighted, won, lost, winRate, total: customers.length }
  }, [customers])

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  const updateStage = (cust: any, newStage: string) => {
    const ex = parseExtra(cust)
    const merged = { ...ex, stage: newStage }
    const grade = cust.grade ? cust.grade : defaultGradeForStage(newStage)
    customersApi.update(cust.id, { extra_data: JSON.stringify(merged), grade })
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ['customers', 'kanban'] })
        queryClient.invalidateQueries({ queryKey: ['my-dashboard'] })
        queryClient.invalidateQueries({ queryKey: ['today-progress'] })
        queryClient.invalidateQueries({ queryKey: ['ranking-personal'] })
        const label = PIPELINE_STAGES.find(s => s.id === newStage)?.label || newStage
        toast.success(`已移到「${label}」`)
      })
      .catch(() => toast.error('移动失败，请重试'))
  }

  const applyReorder = async (stageId: string, orderedIds: number[]) => {
    const stageCustomers = getCustomersByStage(stageId)
    const idToCust: Record<number, any> = {}
    stageCustomers.forEach(c => { idToCust[c.id] = c })
    const updates = orderedIds.map((id, idx) => {
      const c = idToCust[id]
      const ex = parseExtra(c)
      const cur = ex.stage_order ?? idx
      if (cur === idx) return null
      const merged = { ...ex, stage_order: idx }
      return customersApi.update(id, { extra_data: JSON.stringify(merged), grade: c.grade || undefined })
    }).filter(Boolean) as Promise<any>[]
    if (updates.length) {
      await Promise.all(updates)
      queryClient.invalidateQueries({ queryKey: ['customers', 'kanban'] })
    }
  }

  const onDragStart = (e: DragStartEvent) => { setActiveDragId(Number(e.active.id)); skipClick.current = true }
  const onDragOver = (e: DragOverEvent) => {
    const over = e.over
    if (!over) { setOverStage(null); return }
    const id = String(over.id)
    if (STAGE_IDS.includes(id)) setOverStage(id)
    else if (stageById[Number(id)]) setOverStage(stageById[Number(id)])
    else setOverStage(null)
  }
  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e
    setActiveDragId(null)
    setOverStage(null)
    setTimeout(() => { skipClick.current = false }, 80)
    if (!over) return
    const custId = Number(active.id)
    const cust = customers.find(c => c.id === custId)
    if (!cust) return
    const srcStage = stageById[custId] || 'new'
    const overId = String(over.id)
    let targetStage: string
    if (STAGE_IDS.includes(overId)) targetStage = overId
    else if (stageById[Number(overId)]) targetStage = stageById[Number(overId)]
    else return
    if (targetStage === srcStage) {
      const colIds = getCustomersByStage(srcStage).map(c => c.id)
      const oldIndex = colIds.indexOf(custId)
      const newIndex = colIds.indexOf(Number(overId))
      if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return
      applyReorder(srcStage, arrayMove(colIds, oldIndex, newIndex))
    } else {
      updateStage(cust, targetStage)
    }
  }

  if (isLoading) return <p className="p-4 text-sm text-[var(--muted-foreground)]">加载中...</p>

  const sources = ['抖音', '小红书', '微信群', '朋友推荐', '展会', '电话营销', '其他']

  return (
    <div className="flex flex-col h-full min-h-0 relative">
      {/* 汇总条 */}
      <div className="px-4 pt-3 flex flex-wrap gap-2.5 shrink-0">
        <SummaryCard label="业绩总额" value={fmtMoney(summary.pipeline) || '—'} hint="不含已输单" />
        <SummaryCard label="业绩预测" value={fmtMoney(summary.weighted) || '—'} hint="按阶段成交概率折算" tooltip={WIN_RATE_HINT} />
        <SummaryCard label="赢单率" value={summary.winRate + '%'} hint={`${summary.won} 成 / ${summary.lost} 输`} />
        <SummaryCard label="私海客户" value={String(summary.total)} hint="仅私海" />
      </div>

      {/* 筛选条 */}
      <div className="px-4 py-2 flex flex-wrap items-center gap-2 shrink-0">
        <input
          value={search} onChange={e => setSearch(e.target.value)} placeholder="搜索客户名 / 公司 / 电话"
          className="text-xs px-3 py-1.5 rounded-xl bg-[var(--card)] border border-[var(--border)] w-52 focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/40 shadow-sm"
        />
        <FilterSelect value={sourceFilter} onChange={setSourceFilter} placeholder="来源" options={sources} />
        <FilterSelect value={gradeFilter} onChange={setGradeFilter} placeholder="等级" options={['A', 'B', 'C', 'D']} />
        {isManager && (
          <FilterSelect
            value={ownerFilter} onChange={setOwnerFilter} placeholder="归属人"
            options={[{ value: '', label: '全团队' }, { value: 'me', label: '只看我' }, ...users.map(u => ({ value: String(u.id), label: u.name }))]}
          />
        )}
        <span className="text-[10px] text-[var(--muted-foreground)] ml-auto hidden sm:block">提示：在空白处按住左键/右键可左右拖动看板</span>
      </div>

      {/* 看板主体 */}
      <DndContext sensors={sensors} collisionDetection={collisionDetection}
        onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd}>
        <div
          ref={boardScrollRef}
          onMouseDown={onBoardMouseDown}
          onContextMenu={e => e.preventDefault()}
          className={cn('flex gap-3.5 px-4 pb-4 overflow-x-auto flex-1 min-h-0',
            panning ? 'cursor-grabbing select-none' : 'cursor-grab',
            activeDragId ? 'kanban-dragging' : '')}
        >
          {PIPELINE_STAGES.map((stage) => {
            const stageCustomers = getCustomersByStage(stage.id)
            const stageAmount = stageCustomers.reduce((s, c) => s + Number(parseExtra(c).estimated_amount || 0), 0)
            const overdueCount = stageCustomers.filter(c => {
              const nf = parseExtra(c).next_follow_up
              if (!nf) return false
              const t = new Date(); t.setHours(0, 0, 0, 0)
              const d = new Date(nf + 'T00:00:00')
              return Math.round((d.getTime() - t.getTime()) / 86400000) < 0
            }).length
            const isOver = overStage === stage.id
            return (
              <Column key={stage.id} stage={stage} isOver={isOver}
                count={stageCustomers.length} amount={stageAmount} overdue={overdueCount}>
                <SortableContext items={stageCustomers.map(c => c.id)} strategy={verticalListSortingStrategy}>
                  <div className="flex-1 space-y-2 overflow-y-auto min-h-[40px] pr-0.5">
                    {stageCustomers.length === 0 && (
                      <div className="text-[10px] text-[var(--muted-foreground)] text-center py-4 opacity-60">拖拽客户到此</div>
                    )}
                    {stageCustomers.map((cust) => {
                      const ownerName = isManager
                        ? (ownerNameMap[cust.owner_id || 0] || (cust.owner_id === myId ? '我' : '未知'))
                        : ''
                      return (
                        <KanbanCard
                          key={cust.id} cust={cust} ownerName={ownerName}
                          onOpen={(id) => { if (skipClick.current) return; onOpenCustomer?.(id) }}
                          isDragging={activeDragId === cust.id}
                          isManager={isManager}
                        />
                      )
                    })}
                  </div>
                </SortableContext>
              </Column>
            )
          })}
        </div>

        {/* 拖拽幽灵 —— 跟随鼠标的毛玻璃副本 */}
        <DragOverlay adjustScale={false} dropAnimation={{ duration: 220, easing: 'cubic-bezier(0.16,1,0.3,1)' }}>
          {activeCard ? (
            <div className="w-52 rounded-xl p-3 border border-[var(--primary)]/40 shadow-2xl bg-white/95 dark:bg-[#1a1a2e]/95 transform rotate-2 kanban-drag-card">
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-semibold truncate">{activeCard.name}</span>
                <GradeBadge grade={activeCard.grade} size="sm" />
              </div>
              {activeCard.company && activeCard.company !== activeCard.name && (
                <p className="text-[10px] text-[var(--muted-foreground)] truncate">{activeCard.company}</p>
              )}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  )
}

function Column({ stage, isOver, count, amount, overdue, children }: any) {
  const { setNodeRef } = useDroppable({ id: stage.id })
  return (
    <div
      ref={setNodeRef}
      className={cn(
        'flex-shrink-0 w-52 rounded-2xl p-2.5 flex flex-col max-h-full transition-all duration-200',
        'bg-[var(--card)] border border-[var(--border)] shadow-xl shadow-black/5',
        isOver ? 'ring-2 ring-[var(--primary)] bg-[var(--primary)]/10 scale-[1.02] shadow-2xl' : 'hover:shadow-2xl hover:border-[var(--primary)]/30',
      )}
      style={{ borderTop: `3px solid ${stage.color}` }}
    >
      <div className="flex items-center justify-between mb-2 px-0.5">
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full shrink-0 shadow-sm" style={{ backgroundColor: stage.color }} />
          <span className="text-[11px] font-medium uppercase tracking-wide">{stage.label}</span>
          {overdue > 0 && (
            <span className="text-[9px] font-semibold text-red-500 bg-red-100 dark:bg-red-950 px-1 py-px rounded-full">{overdue} 逾期</span>
          )}
        </div>
        <span className="text-[10px] text-[var(--muted-foreground)] bg-[var(--card)] px-1.5 py-px rounded-md font-medium">{count}</span>
      </div>
      {children}
      <div className="mt-1.5 pt-1.5 border-t border-[var(--border)] px-0.5 flex items-center justify-between shrink-0">
        <span className="text-[9px] text-[var(--muted-foreground)]">金额</span>
        <span className="text-[10px] font-bold">{fmtMoney(amount) || '—'}</span>
      </div>
    </div>
  )
}

function KanbanCard({ cust, ownerName, onOpen, isDragging, isManager }: any) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: cust.id })
  const ex = parseExtra(cust)
  const nf = ex.next_follow_up
  let nfLabel = ''
  let nfDiff = 999
  if (nf) {
    const t = new Date(); t.setHours(0, 0, 0, 0)
    const d = new Date(nf + 'T00:00:00')
    nfDiff = Math.round((d.getTime() - t.getTime()) / 86400000)
    if (nfDiff < 0) { nfLabel = `逾期 ${Math.abs(nfDiff)}天` }
    else if (nfDiff === 0) { nfLabel = '今天跟进' }
    else { nfLabel = `${nfDiff}天后` }
  }
  // 跟进时间颜色：越近越暖（橙红→橙→黄→黄绿→绿），越远越冷（灰绿）
  const nfColorClass = (() => {
    if (nfDiff < 0) return 'bg-red-100 dark:bg-red-950/50 text-red-600 dark:text-red-400' // 逾期：红
    if (nfDiff === 0) return 'bg-orange-100 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400' // 今天：橙红
    if (nfDiff <= 2) return 'bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400' // 1-2天：橙
    if (nfDiff <= 5) return 'bg-yellow-100 dark:bg-yellow-950/50 text-yellow-700 dark:text-yellow-400' // 3-5天：黄橙
    if (nfDiff <= 14) return 'bg-lime-100 dark:bg-lime-950/50 text-lime-700 dark:text-lime-400' // 6-14天：黄绿
    return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-500/70 dark:text-emerald-400/60' // 15+天：淡绿（低优先感）
  })()
  const amt = Number(ex.estimated_amount || 0)
  const showCompany = cust.company && cust.company !== cust.name
  const overdue = nfDiff < 0
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }
  return (
    <div
      ref={setNodeRef} style={style} {...attributes} {...listeners} data-card data-kanban-card
      onClick={() => onOpen(cust.id)}
      className={cn(
        'group relative rounded-xl p-2.5 cursor-grab active:cursor-grabbing select-none transition-[transform,box-shadow,border-color] duration-200',
        'bg-[var(--card)] border border-[var(--border)] shadow-sm',
        'hover:shadow-xl hover:-translate-y-0.5',
        overdue ? 'border-red-400/70 dark:border-red-500/50 bg-red-50/70 dark:bg-red-950/30' : 'hover:border-[var(--primary)]/50 hover:ring-1 hover:ring-[var(--primary)]/30',
        isDragging && 'shadow-lg ring-1 ring-[var(--primary)]/30',
      )}
    >
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <span className="text-[13px] font-semibold leading-tight truncate">{cust.name}</span>
        <GradeBadge grade={cust.grade} size="sm" />
      </div>
      {showCompany && <p className="text-[10px] text-[var(--muted-foreground)] truncate mb-1.5 leading-tight">{cust.company}</p>}
      <div className="grid grid-cols-2 gap-1.5">
        <div className={cn('flex items-center gap-1 rounded-lg px-1.5 py-1 text-[10px] font-medium truncate', nfColorClass)}>
          <Calendar size={11} className="shrink-0" /> <span className="truncate">{nfLabel || '未排期'}</span>
        </div>
        <div className="flex items-center gap-1 rounded-lg px-1.5 py-1 text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 truncate">
          <DollarSign size={11} className="shrink-0 text-amber-500" /> <span className="truncate">{amt > 0 ? fmtMoney(amt) : '—'}</span>
        </div>
      </div>
      {isManager && ownerName && (
        <div className="mt-1.5 flex items-center gap-1 text-[9px] text-[var(--muted-foreground)]">
          <User size={9} className="shrink-0" /> {ownerName}
        </div>
      )}
    </div>
  )
}

function SummaryCard({ label, value, hint, tooltip }: any) {
  return (
    <div className="group/sum relative rounded-2xl bg-[var(--card)] border border-[var(--border)] px-3.5 py-2 flex flex-col min-w-[110px] shadow-lg shadow-black/5">
      <span className="text-[10px] text-[var(--muted-foreground)] flex items-center gap-1">
        {label}
        {tooltip && <span className="cursor-help text-[var(--muted-foreground)]/70 select-none">ⓘ</span>}
      </span>
      <span className="text-lg font-extrabold leading-tight bg-gradient-to-r from-[var(--primary)] to-emerald-500 bg-clip-text text-transparent">{value}</span>
      <span className="text-[9px] text-[var(--muted-foreground)]">{hint}</span>
      {tooltip && (
        <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-full mb-2 hidden group-hover/sum:block z-50 w-64 rounded-xl glass-strong text-[var(--foreground)] text-[10px] leading-relaxed p-2.5 shadow-xl whitespace-pre-line">
          {tooltip}
        </div>
      )}
    </div>
  )
}

function FilterSelect({ value, onChange, placeholder, options }: any) {
  return (
    <select
      value={value} onChange={e => onChange(e.target.value)}
      className="text-xs px-2.5 py-1.5 rounded-xl bg-[var(--card)] border border-[var(--border)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/40 shadow-sm"
    >
      <option value="">{placeholder}</option>
      {options.map((o: any) => {
        const v = typeof o === 'string' ? o : o.value
        const l = typeof o === 'string' ? o : o.label
        return <option key={v} value={v}>{l}</option>
      })}
    </select>
  )
}
