import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Bell, Check, Clock, X } from 'lucide-react'
import { followupsApi } from '@/app/lib/api'
import EmptyState from '@/app/components/shared/EmptyState'
import { cn } from '@/lib/utils'

export default function FollowupsPage() {
  const [page] = useState(1)
  const queryClient = useQueryClient()

  const { data, isLoading } = useQuery({
    queryKey: ['followups', page], queryFn: () => followupsApi.list({ page: String(page), page_size: '50' }),
  })
  const dueQuery = useQuery({
    queryKey: ['followups-due'], queryFn: () => followupsApi.due(), refetchInterval: 30000,
  })

  const completeMutation = useMutation({
    mutationFn: (id: number) => followupsApi.complete(id),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['followups'] }); queryClient.invalidateQueries({ queryKey: ['followups-due'] }) },
  })
  const snoozeMutation = useMutation({
    mutationFn: ({ id, minutes }: { id: number; minutes: number }) => followupsApi.snooze(id, minutes),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['followups'] }); queryClient.invalidateQueries({ queryKey: ['followups-due'] }) },
  })

  const items = data?.data as { items?: Array<Record<string, unknown>> } | undefined
  const dueItems = dueQuery.data?.data as Array<Record<string, unknown>> | undefined

  return (
    <div className="p-6 space-y-6 h-full overflow-y-auto">
      <h1 className="text-2xl font-bold">跟进提醒</h1>

      {dueItems && dueItems.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-red-500 flex items-center gap-1.5"><Bell size={14} /> 即将到期 ({dueItems.length})</h2>
          {dueItems.map((f: Record<string, unknown>) => (
            <div key={f.id as number} className="bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <p className="font-medium text-sm">{f.customer_name as string}</p>
                <p className="text-xs text-[var(--muted-foreground)]">{new Date(f.reminder_time as string).toLocaleString('zh-CN')} — {f.note as string || '无备注'}</p>
              </div>
              <div className="flex gap-2">
                {[30, 60, 1440].map((m) => (
                  <button key={m} onClick={() => snoozeMutation.mutate({ id: f.id as number, minutes: m })} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-gray-800 border border-[var(--border)] hover:bg-[var(--muted)]">
                    +{m >= 1440 ? '1天' : `${m}分钟`}
                  </button>
                ))}
                <button onClick={() => completeMutation.mutate(f.id as number)} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-green-500 text-white hover:bg-green-600"><Check size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      )}

      {isLoading ? <p className="text-sm text-[var(--muted-foreground)]">加载中...</p>
      : items?.items?.length ? (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold">全部提醒</h2>
          {(items.items as Array<Record<string, unknown>>).map((f) => (
            <div key={f.id as number} className={cn('bg-[var(--card)] rounded-2xl p-4 border flex items-center justify-between', f.status === 'completed' ? 'opacity-50' : 'border-[var(--border)]')}>
              <div className="flex items-center gap-3">
                <Clock size={18} className={f.status === 'completed' ? 'text-green-500' : 'text-[var(--primary)]'} />
                <div>
                  <p className="font-medium text-sm">{f.customer_name as string}</p>
                  <p className="text-xs text-[var(--muted-foreground)]">{new Date(f.reminder_time as string).toLocaleString('zh-CN')} — {f.note as string || '无备注'}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className={cn('text-xs px-2 py-1 rounded-lg', f.status === 'pending' ? 'bg-yellow-100 text-yellow-700' : 'bg-green-100 text-green-700')}>
                  {f.status === 'pending' ? '待跟进' : '已完成'}
                </span>
                {f.status !== 'completed' && (
                  <button onClick={() => completeMutation.mutate(f.id as number)} className="p-1.5 rounded-lg hover:bg-[var(--muted)] text-green-500"><Check size={16} /></button>
                )}
                <button className="p-1.5 rounded-lg hover:bg-[var(--muted)] text-red-400"><X size={16} /></button>
              </div>
            </div>
          ))}
        </div>
      ) : <EmptyState icon={<Bell size={32} />} title="暂无跟进提醒" description="为客户设置跟进提醒，不错过任何成交机会" />}
    </div>
  )
}
