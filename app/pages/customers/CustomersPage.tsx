import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Plus, Users, Columns, ArrowLeftRight, RefreshCw, AlertTriangle } from 'lucide-react'
import { customersApi } from '@/app/lib/api'
import SearchInput from '@/app/components/shared/SearchInput'
import GradeBadge from '@/app/components/shared/GradeBadge'
import EmptyState from '@/app/components/shared/EmptyState'
import { ListSkeleton } from '@/app/components/shared/Skeleton'
import CustomerDetail from './CustomerDetail'
import KanbanBoard from './KanbanBoard'
import CreateCustomerDialog from './CreateCustomerDialog'
import { toast } from '@/app/stores/toast-store'
import { cn } from '@/lib/utils'

export default function CustomersPage() {
  const [search, setSearch] = useState('')
  const [gradeFilter, setGradeFilter] = useState('')
  const [poolFilter, setPoolFilter] = useState('private')
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('list')
  const [showCreate, setShowCreate] = useState(false)
  const [autoFlowDays, setAutoFlowDays] = useState(30)
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const { data, isLoading } = useQuery({
    queryKey: ['customers', search, gradeFilter, poolFilter, page],
    queryFn: () => customersApi.list({ search, grade: gradeFilter, pool: poolFilter, page: String(page), page_size: '20' }),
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
    mutationFn: async () => { for (const id of selectedIds) { await fetch(`/api/customers/${id}`, { method: 'DELETE' }) } },
    onSuccess: () => { toast.success(`已批量删除 ${selectedIds.size} 个客户`); setSelectedIds(new Set()); queryClient.invalidateQueries({ queryKey: ['customers'] }) },
  })
  const toggleSelect = (id: number) => { const next = new Set(selectedIds); if (next.has(id)) next.delete(id); else next.add(id); setSelectedIds(next) }
  const toggleAll = () => { if (selectedIds.size > 0) setSelectedIds(new Set()); else setSelectedIds(new Set((items?.items || []).map((c: any) => c.id))) }

  const items = data?.data as { items?: Array<Record<string, unknown>>; total?: number } | undefined
  const stats = poolStats?.data as Record<string, number> | undefined

  if (viewMode === 'kanban') {
    return (
      <div className="flex flex-col h-full">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)] bg-[var(--card)] shrink-0">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-bold">销售管道</h1>
            <button onClick={() => setViewMode('list')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--muted)] hover:bg-[var(--border)]"><Users size={14} /> 列表</button>
          </div>
        </div>
        <KanbanBoard />
      </div>
    )
  }

  return (
    <div className="flex h-full relative">
      <div className="flex-1 border-r border-[var(--border)] flex flex-col bg-[var(--card)]">
        {/* Header with pool tabs */}
        <div className="p-4 border-b border-[var(--border)]">
          <div className="flex items-center justify-between mb-3">
            <h1 className="text-lg font-bold">客户管理</h1>
            <div className="flex items-center gap-1">
              <button onClick={() => setViewMode('kanban')} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--muted)] hover:bg-[var(--border)]"><Columns size={14} /> 看板</button>
              <button onClick={() => setShowCreate(true)} className="p-2 rounded-xl bg-[var(--primary)] text-white hover:opacity-90"><Plus size={18} /></button>
            </div>
          </div>

          {/* Pool tabs */}
          <div className="flex gap-2 mb-3">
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
                {stats?.stale} 个客户超{autoFlowDays}天未跟进
              </div>
              <button onClick={() => autoFlowMutation.mutate(autoFlowDays)}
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

          {/* Auto-flow settings */}
          <div className="flex items-center gap-2 mt-2 text-xs text-[var(--muted-foreground)]">
            <RefreshCw size={12} />
            <span>超过</span>
            <select value={autoFlowDays} onChange={(e) => setAutoFlowDays(Number(e.target.value))}
              className="px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs">
              <option value={7}>7天</option><option value={15}>15天</option><option value={30}>30天</option><option value={60}>60天</option>
            </select>
            <span>未跟进自动流入公海</span>
          </div>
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
          <div className="px-3 py-2 border-t border-[var(--border)] bg-[var(--accent)] flex items-center justify-between">
            <span className="text-xs font-medium">已选 {selectedIds.size} 项</span>
            <div className="flex gap-1">
              <button onClick={() => batchPoolMutation.mutate('public')} className="px-2 py-1 rounded-lg bg-orange-100 text-orange-700 text-[10px] font-medium hover:bg-orange-200">转入公海</button>
              <button onClick={() => batchPoolMutation.mutate('private')} className="px-2 py-1 rounded-lg bg-blue-100 text-blue-700 text-[10px] font-medium hover:bg-blue-200">转回私海</button>
              <button onClick={() => { if (confirm('确定删除选中的客户？')) batchDeleteMutation.mutate({} as any) }} className="px-2 py-1 rounded-lg bg-red-100 text-red-700 text-[10px] font-medium hover:bg-red-200">批量删除</button>
            </div>
          </div>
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
        <div className="absolute right-0 top-0 w-[420px] h-full border-l border-[var(--border)] bg-[var(--card)] shadow-2xl z-30 overflow-hidden">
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
