import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { DndContext, closestCorners, DragEndEvent, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { customersApi } from '@/app/lib/api'
import GradeBadge from '@/app/components/shared/GradeBadge'
import { cn } from '@/lib/utils'

interface Customer { id: number; name: string; company: string; grade: string; pool: string; updated_at: string; extra_data: string }

const PIPELINE_STAGES = [
  { id: 'new', label: '新线索', color: '#6B7280' },
  { id: 'contacted', label: '已联系', color: '#3B82F6' },
  { id: 'qualifying', label: '需求确认', color: '#8B5CF6' },
  { id: 'proposal', label: '报价中', color: '#F97316' },
  { id: 'negotiation', label: '谈判中', color: '#EAB308' },
  { id: 'won', label: '已成交', color: '#22C55E' },
  { id: 'lost', label: '已输单', color: '#EF4444' },
]

export default function KanbanBoard() {
  const [search] = useState('')
  const queryClient = useQueryClient()

  const { data, isLoading } = useQuery({
    queryKey: ['customers', search, '', ''],
    queryFn: () => customersApi.list({ search, page_size: '100' }),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: Record<string, unknown> }) => customersApi.update(id, data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['customers'] }),
  })

  const items = data?.data as { items?: Customer[] } | undefined
  const customers = items?.items || []

  const getCustomersByStage = (stageId: string) => customers.filter((c) => {
    try { const extra = JSON.parse(c.extra_data || '{}'); return (extra.stage || 'new') === stageId } catch { return stageId === 'new' }
  })

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const custId = Number(active.id)
    const newStage = String(over.id)
    const customer = customers.find((c) => c.id === custId)
    if (!customer) return
    let extra = {}
    try { extra = JSON.parse(customer.extra_data || '{}') } catch {}
    extra = { ...extra, stage: newStage }
    let grade = customer.grade
    if (newStage === 'won') grade = 'A'
    else if (newStage === 'proposal' || newStage === 'negotiation') grade = 'B'
    else if (newStage === 'qualifying') grade = 'C'
    updateMutation.mutate({ id: custId, data: { extra_data: JSON.stringify(extra), grade } })
  }

  if (isLoading) return <p className="p-4 text-sm text-[var(--muted-foreground)]">加载中...</p>

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={handleDragEnd}>
      <div className="flex gap-3 p-6 overflow-x-auto h-full">
        {PIPELINE_STAGES.map((stage) => {
          const stageCustomers = getCustomersByStage(stage.id)
          return (
            <div key={stage.id} className="flex-shrink-0 w-64 rounded-2xl bg-[var(--muted)] p-3 flex flex-col max-h-full">
              <div className="flex items-center justify-between mb-3 px-1">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: stage.color }} />
                  <span className="text-sm font-semibold">{stage.label}</span>
                </div>
                <span className="text-xs text-[var(--muted-foreground)] bg-[var(--card)] px-2 py-0.5 rounded-lg">{stageCustomers.length}</span>
              </div>
              <SortableContext id={stage.id} items={stageCustomers.map((c) => c.id)} strategy={verticalListSortingStrategy}>
                <div className="flex-1 space-y-2 overflow-y-auto">
                  {stageCustomers.map((cust) => {
                    const days = Math.floor((Date.now() - new Date(cust.updated_at).getTime()) / (1000 * 60 * 60 * 24))
                    return (
                      <div key={cust.id} className={cn('bg-[var(--card)] rounded-xl p-3 border transition-colors cursor-grab active:cursor-grabbing', days > 3 ? 'border-red-300' : 'border-[var(--border)]')}>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-sm font-medium truncate">{cust.name}</span>
                          <GradeBadge grade={cust.grade} size="sm" />
                        </div>
                        {cust.company && <p className="text-xs text-[var(--muted-foreground)] truncate mb-1">{cust.company}</p>}
                        <div className="flex items-center justify-between">
                          <span className={cn('text-xs', days > 3 ? 'text-red-500' : 'text-[var(--muted-foreground)]')}>{days === 0 ? '今天' : `${days}天前`}</span>
                          <span className="text-xs text-[var(--muted-foreground)]">{cust.pool === 'public' ? '公海' : '私海'}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </SortableContext>
            </div>
          )
        })}
      </div>
    </DndContext>
  )
}
