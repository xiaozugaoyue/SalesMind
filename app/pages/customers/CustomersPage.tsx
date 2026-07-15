import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Plus, Users, Columns, ArrowLeftRight, AlertTriangle, Download } from 'lucide-react'
import { customersApi, downloadFile, usersApi } from '@/app/lib/api'
import SearchInput from '@/app/components/shared/SearchInput'
import GradeBadge from '@/app/components/shared/GradeBadge'
import EmptyState from '@/app/components/shared/EmptyState'
import { ListSkeleton } from '@/app/components/shared/Skeleton'
import CustomerDetail from './CustomerDetail'
import KanbanBoard from './KanbanBoard'
import CreateCustomerDialog from './CreateCustomerDialog'
import { toast } from '@/app/stores/toast-store'
import { cn } from '@/lib/utils'

const STAGES = [
  { id: 'new', label: '新线索' }, { id: 'contacted', label: '已联系' },
  { id: 'qualifying', label: '需求确认' }, { id: 'proposal', label: '报价中' },
  { id: 'negotiation', label: '谈判中' }, { id: 'won', label: '已成交' }, { id: 'lost', label: '已输单' },
]
const SOURCES = ['抖音', '小红书', '微信群', '朋友推荐', '展会', '电话营销', '企业查询', '其他']

export default function CustomersPage() {
  const [search, setSearch] = useState('')
  const [gradeFilter, setGradeFilter] = useState('')
  const [poolFilter, setPoolFilter] = useState('private')
  const [stageFilter, setStageFilter] = useState('')
  const [sourceFilter, setSourceFilter] = useState('')
  const [dateRange, setDateRange] = useState('')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('list')
  const [showCreate, setShowCreate] = useState(false)
  const AUTO_FLOW_DAYS = 30 // 未跟进天数阈值（固定，不再暴露设置给用户）
  const [ownerFilter, setOwnerFilter] = useState(0)
  const [showBatchEdit, setShowBatchEdit] = useState(false)
  const [batchStage, setBatchStage] = useState('')
  const [batchTags, setBatchTags] = useState('')
  const [batchOwner, setBatchOwner] = useState(0)
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // 获取当前角色（判断是否管理员）+ 销售列表（用于 owner 筛选）
  const { data: meData } = useQuery({ queryKey: ['users-me'], queryFn: () => usersApi.me(), staleTime: 300_000 })
  const myRole = (meData?.data as Record<string, any>)?.role || 'sales'
  const isAdmin = myRole === 'admin'
  const { data: usersList } = useQuery({
    queryKey: ['users-list'], queryFn: () => usersApi.list(),
    enabled: isAdmin,
    staleTime: 300_000,
  })

  const buildParams = (extra: Record<string, string> = {}): Record<string, string> => {
    const p: Record<string, string> = { search, grade: gradeFilter, pool: poolFilter, page: String(page), page_size: '20', ...extra }
    if (stageFilter) p.stage = stageFilter
    if (sourceFilter) p.source = sourceFilter
    if (dateRange) {
      const d = new Date(); d.setDate(d.getDate() - Number(dateRange))
      p.date_from = d.toISOString().slice(0, 10)
    }
    if (ownerFilter > 0) p.owner = String(ownerFilter)
    return p
  }

  const { data, isLoading } = useQuery({
    queryKey: ['customers', search, gradeFilter, poolFilter, stageFilter, sourceFilter, dateRange, ownerFilter, page],
    queryFn: () => customersApi.list(buildParams()),
  })
  const { data: poolStats } = useQuery({
    queryKey: ['pool-stats'], queryFn: () => customersApi.poolStats(),
  })

  const autoFlowMutation = useMutation({
    mutationFn: (days: number) => customersApi.autoFlow(days),
    onSuccess: (res) => {
      toast.success((res.data as Record<string, unknown>)?.moved + ' 个客户流入公海')
      queryClient.invalidateQueries({ queryKey: ['customers'] })
      queryClient.invalidateQueries({ queryKey: ['pool-stats'] })
    },
  })
  const batchPoolMutation = useMutation({
    mutationFn: (pool: string) => customersApi.batchPool([...selectedIds], pool),
    onSuccess: () => { toast.success(`已批量转移 ${selectedIds.size} 个客户`); setSelectedIds(new Set()); queryClient.invalidateQueries({ queryKey: ['customers'] }); queryClient.invalidateQueries({ queryKey: ['pool-stats'] }) },
  })
  const batchDeleteMutation = useMutation({
    mutationFn: () => customersApi.batchDelete([...selectedIds]),
    // 乐观更新：点了删除立刻从列表移除，后台提交，失败回滚（仅管理员可用）
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ['customers'] })
      const previous = queryClient.getQueriesData({ queryKey: ['customers'] })
      const ids = selectedIds
      queryClient.setQueriesData({ queryKey: ['customers'] }, (old: any) => {
        if (!old?.data?.items) return old
        return { ...old, data: { ...old.data, items: old.data.items.filter((c: any) => !ids.has(c.id)) } }
      })
      return { previous }
    },
    onError: (_e: any, _v: any, ctx: any) => {
      ctx?.previous?.forEach(([k, v]: any) => queryClient.setQueryData(k, v))
      toast.error('删除失败，已恢复列表')
    },
    onSuccess: () => { toast.success(`已批量删除 ${selectedIds.size} 个客户`); setSelectedIds(new Set()); queryClient.invalidateQueries({ queryKey: ['customers'] }); queryClient.invalidateQueries({ queryKey: ['pool-stats'] }) },
  })
  const batchUpdateMutation = useMutation({
    mutationFn: (data: { stage?: string; tags?: string; owner_id?: number }) => customersApi.batchUpdate([...selectedIds], data),
    onSuccess: (res: any) => {
      toast.success((res?.message as string) || `已更新 ${selectedIds.size} 个客户`)
      setShowBatchEdit(false); setBatchStage(''); setBatchTags(''); setBatchOwner(0)
      setSelectedIds(new Set())
      queryClient.invalidateQueries({ queryKey: ['customers'] })
      queryClient.invalidateQueries({ queryKey: ['pool-stats'] })
      queryClient.invalidateQueries({ queryKey: ['my-dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['ranking-personal'] })
    },
    onError: (e: any) => { toast.error(e?.message || '批量更新失败') },
  })
  const toggleSelect = (id: number) => { const next = new Set(selectedIds); if (next.has(id)) next.delete(id); else next.add(id); setSelectedIds(next) }
  const toggleAll = () => { if (selectedIds.size > 0) setSelectedIds(new Set()); else setSelectedIds(new Set((items?.items || []).map((c: any) => c.id))) }

  const handleExport = async (fmt: 'xlsx' | 'csv') => {
    const params = buildParams({ format: fmt })
    const url = customersApi.exportCustomers(params)
    try {
      await downloadFile(url, `客户导出_${new Date().toISOString().slice(0, 10)}.${fmt}`)
      toast.success(`已导出 ${fmt.toUpperCase()}`)
    } catch (e: any) {
      toast.error(e?.message || '导出失败')
    }
  }

  const items = data?.data as { items?: Array<Record<string, unknown>>; total?: number } | undefined
  const stats = poolStats?.data as Record<string, number> | undefined

  if (viewMode === 'kanban') {
    return (
      <div className="flex h-full relative">
        <div className="flex flex-col h-full flex-1 min-w-0">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)] shrink-0">
            <div className="flex items-center gap-3">
              <h1 className="text-lg font-bold">销售看板</h1>
              <button onClick={() => setViewMode('list')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--muted)] hover:bg-[var(--border)]"><Users size={14} /> 列表</button>
            </div>
          </div>
          <KanbanBoard onOpenCustomer={(id: number) => setSelectedId(id)} />
        </div>
        {selectedId && (
          <div className="absolute right-0 top-0 w-[420px] h-full border-l border-[var(--border)] shadow-2xl z-30 overflow-hidden">
            <CustomerDetail
              customerId={selectedId}
              onClose={() => setSelectedId(null)}
              onStartChat={async (id) => {
                const check = await fetch(`/api/chat/by-customer/${id}`).then(r => r.json())
                if (check?.data?.id) {
                  navigate('/chat', { state: { conversationId: check.data.id } })
                } else {
                  const cust = await fetch(`/api/customers/${id}`).then(r => r.json())
                  const chatRes = await fetch('/api/chat/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: id, title: cust?.data?.name ? `与 ${cust.data.name} 的对话` : '新对话' }) }).then(r => r.json())
                  if (chatRes?.data?.conversation?.id) {
                    navigate('/chat', { state: { conversationId: chatRes.data.conversation.id } })
                  }
                }
              }}
            />
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="flex h-full relative">
      <div className="flex-1 border-r border-[var(--border)] flex flex-col">
        {/* Header with pool tabs */}
        <div className="px-4 pt-2.5 pb-3 border-b border-[var(--border)]">
          <div className="flex items-center justify-between mb-2">
            <h1 className="text-lg font-bold">客户管理</h1>
            <div className="flex items-center gap-1">
              <button onClick={() => setViewMode('kanban')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--muted)] hover:bg-[var(--border)]"><Columns size={14} /> 看板</button>
              <button onClick={() => handleExport('xlsx')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--muted)] hover:bg-[var(--border)]"><Download size={14} /> Excel</button>
              <button onClick={() => handleExport('csv')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--muted)] hover:bg-[var(--border)]"><Download size={14} /> CSV</button>
              <button onClick={() => setShowCreate(true)} className="p-2 rounded-xl bg-[var(--primary)] text-white hover:opacity-90"><Plus size={18} /></button>
            </div>
          </div>

          {/* Pool tabs */}
          <div className="flex gap-2 mb-2">
            <button onClick={() => { setPoolFilter('private'); setPage(1) }}
              className={cn('flex-1 py-2 rounded-xl text-sm font-medium transition-colors flex items-center justify-center gap-2', poolFilter === 'private' ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)] hover:bg-[var(--border)]')}>
              私海 <span className="text-xs opacity-70">({stats?.private ?? 0})</span>
            </button>
            <button onClick={() => { setPoolFilter('public'); setPage(1) }}
              className={cn('flex-1 py-2 rounded-xl text-sm font-medium transition-colors flex items-center justify-center gap-2', poolFilter === 'public' ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)] hover:bg-[var(--border)]')}>
              公海池 <span className="text-xs opacity-70">({stats?.public ?? 0})</span>
            </button>
          </div>

          {/* Auto-flow alert */}
          {poolFilter === 'private' && (stats?.stale ?? 0) > 0 && (
            <div className="flex items-center justify-between mb-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800">
              <div className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                <AlertTriangle size={14} />
                {stats?.stale} 个客户超{AUTO_FLOW_DAYS}天未跟进
              </div>
              <button onClick={() => autoFlowMutation.mutate(AUTO_FLOW_DAYS)}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500 text-white text-xs font-medium hover:bg-amber-600">
                <ArrowLeftRight size={12} />转入公海
              </button>
            </div>
          )}

          <div className="flex gap-2 items-center">
            <button onClick={toggleAll} className="text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)]">{selectedIds.size > 0 ? '取消全选' : '全选'}</button>
            <SearchInput placeholder="搜索客户..." value={search} onChange={setSearch} />
          <div className="flex gap-2 mt-2">
            {['', 'A', 'B', 'C', 'D'].map((g) => (
              <button key={g} onClick={() => setGradeFilter(g)} className={cn('px-3 py-1 rounded-lg text-xs font-medium', gradeFilter === g ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)] hover:bg-[var(--border)]')}>{g || '全部'}</button>
            ))}
          </div>

          {/* Stage / Source / Date filters */}
          <div className="flex gap-2 mt-2 flex-wrap">
            <select value={stageFilter} onChange={(e) => { setStageFilter(e.target.value); setPage(1) }} className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs">
              <option value="">全部阶段</option>
              {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            <select value={sourceFilter} onChange={(e) => { setSourceFilter(e.target.value); setPage(1) }} className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs">
              <option value="">全部来源</option>
              {SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select value={dateRange} onChange={(e) => { setDateRange(e.target.value); setPage(1) }} className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs">
              <option value="">全部时间</option>
              <option value="7">近7天</option>
              <option value="30">近30天</option>
              <option value="90">近90天</option>
            </select>
          </div>

          {/* Owner filter — only for admin */}
          {isAdmin && usersList?.data && (
            <div className="flex items-center gap-2 mt-2 text-xs">
              <span className="text-[var(--muted-foreground)]">筛选销售:</span>
              <select value={ownerFilter} onChange={(e) => { setOwnerFilter(Number(e.target.value)); setPage(1) }}
                className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs">
                <option value={0}>全部销售</option>
                {(usersList.data as Array<Record<string, unknown>>).map((u: any) => (
                  <option key={u.id} value={u.id}>{u.name}{u.role === 'admin' ? ' (管理)' : ''}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Customer list */}
        <div className="flex-1 overflow-y-auto">
          {isLoading ? <ListSkeleton rows={8} />
          : items?.items?.length ? items.items.map((c) => (
            <div key={c.id as number} className={cn('px-4 py-3 border-b border-[var(--border)] cursor-pointer transition-colors flex items-center gap-2', selectedId === c.id ? 'bg-[var(--accent)]' : 'hover:bg-[var(--muted)]')}>
              <input type="checkbox" checked={selectedIds.has(c.id as number)} onChange={() => toggleSelect(c.id as number)} onClick={e => e.stopPropagation()} className="w-3.5 h-3.5 rounded accent-[var(--primary)] shrink-0" />
              <div className="flex-1 min-w-0" onClick={() => setSelectedId(c.id as number)}>
              <div className="flex items-center justify-between mb-1">
                <span className="font-medium text-sm">{c.name as string}</span>
                <GradeBadge grade={c.grade as string} size="sm" />
              </div>
              <div className="text-xs text-[var(--muted-foreground)] flex items-center gap-2">
                {(c.company as string) || '无公司'} {c.phone ? `· ${c.phone}` : ''}
              </div>
            </div></div>
          )) : <EmptyState icon={<Users size={28} />} title={poolFilter === 'public' ? '公海池暂无客户' : '暂无客户'} description={poolFilter === 'public' ? '私海超期未跟进的客户会自动流入公海' : '点击 + 按钮创建第一个客户'} />}
        </div>

        {selectedIds.size > 0 && (
          <>
            {showBatchEdit && (
              <div className="px-3 py-2 border-t border-[var(--border)] bg-[var(--muted)] space-y-2">
                <div className="text-[11px] font-medium text-[var(--muted-foreground)]">批量编辑 · 已选 {selectedIds.size} 项（留空表示不改）</div>
                <div className="flex flex-wrap gap-2 items-center">
                  <select value={batchStage} onChange={(e) => setBatchStage(e.target.value)} className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs">
                    <option value="">阶段不改</option>
                    {STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                  <input value={batchTags} onChange={(e) => setBatchTags(e.target.value)} placeholder="标签（逗号分隔）" className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs w-32 outline-none" />
                  {isAdmin && usersList?.data && (
                    <select value={batchOwner} onChange={(e) => setBatchOwner(Number(e.target.value))} className="px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs">
                      <option value={0}>负责人不改</option>
                      {(usersList.data as Array<Record<string, unknown>>).map((u: any) => (
                        <option key={u.id} value={u.id}>{u.name}</option>
                      ))}
                    </select>
                  )}
                  <button onClick={() => batchUpdateMutation.mutate({ stage: batchStage || undefined, tags: batchTags, owner_id: batchOwner || undefined })} disabled={batchUpdateMutation.isPending} className="px-3 py-1 rounded-lg bg-[var(--primary)] text-white text-xs font-medium hover:opacity-90 disabled:opacity-50">应用修改</button>
                  <button onClick={() => { setShowBatchEdit(false); setBatchStage(''); setBatchTags(''); setBatchOwner(0) }} className="px-2 py-1 rounded-lg text-[var(--muted-foreground)] text-xs hover:bg-[var(--border)]">取消</button>
                </div>
              </div>
            )}
            <div className="px-3 py-2 border-t border-[var(--border)] bg-[var(--accent)] flex items-center justify-between">
              <span className="text-xs font-medium">已选 {selectedIds.size} 项</span>
              <div className="flex gap-1">
                <button onClick={() => setShowBatchEdit(v => !v)} className={cn('px-2 py-1 rounded-lg text-[10px] font-medium', showBatchEdit ? 'bg-[var(--primary)] text-white' : 'bg-violet-100 text-violet-700 hover:bg-violet-200')}>批量编辑</button>
                <button onClick={() => batchPoolMutation.mutate('public')} className="px-2 py-1 rounded-lg bg-orange-100 text-orange-700 text-[10px] font-medium hover:bg-orange-200">转入公海</button>
                <button onClick={() => batchPoolMutation.mutate('private')} className="px-2 py-1 rounded-lg bg-blue-100 text-blue-700 text-[10px] font-medium hover:bg-blue-200">转回私海</button>
                {isAdmin && (
                  <button onClick={() => { if (confirm('确定删除选中的客户？此操作不可恢复')) batchDeleteMutation.mutate() }} className="px-2 py-1 rounded-lg bg-red-100 text-red-700 text-[10px] font-medium hover:bg-red-200">批量删除</button>
                )}
              </div>
            </div>
          </>
        )}
        {items?.total && items.total > 20 && (
          <div className="p-3 border-t border-[var(--border)] flex items-center justify-between">
            <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className="text-sm text-[var(--primary)] disabled:opacity-30">上一页</button>
            <span className="text-xs text-[var(--muted-foreground)]">第 {page} / {Math.ceil((items.total || 0) / 20)} 页</span>
            <button onClick={() => setPage((p) => p + 1)} disabled={page * 20 >= (items.total || 0)} className="text-sm text-[var(--primary)] disabled:opacity-30">下一页</button>
          </div>
        )}
      </div>

      {selectedId && (
        <div className="absolute right-0 top-0 w-[420px] h-full border-l border-[var(--border)] shadow-2xl z-30 overflow-hidden">
          <CustomerDetail
            customerId={selectedId}
            onClose={() => setSelectedId(null)}
            onStartChat={async (id) => {
              const check = await fetch(`/api/chat/by-customer/${id}`).then(r => r.json())
              if (check?.data?.id) {
                navigate('/chat', { state: { conversationId: check.data.id } })
              } else {
                const cust = await fetch(`/api/customers/${id}`).then(r => r.json())
                const chatRes = await fetch('/api/chat/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: id, title: cust?.data?.name ? `与 ${cust.data.name} 的对话` : '新对话' }) }).then(r => r.json())
                if (chatRes?.data?.conversation?.id) {
                  navigate('/chat', { state: { conversationId: chatRes.data.conversation.id } })
                }
              }
            }}
          />
        </div>
      )}

      <CreateCustomerDialog open={showCreate} onClose={() => setShowCreate(false)} />
    </div></div>
  )
}
