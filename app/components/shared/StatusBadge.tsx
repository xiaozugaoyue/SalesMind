import { cn } from '@/lib/utils'

const STATUS_MAP: Record<string, { color: string; label: string }> = {
  active: { color: '#22C55E', label: '活跃中' },
  hung_up: { color: '#F97316', label: '已挂起' },
  won: { color: '#4F6EF7', label: '已成交' },
  lost: { color: '#EF4444', label: '已输单' },
}

interface StatusBadgeProps { status: string; size?: 'sm' | 'md' }

export default function StatusBadge({ status, size = 'md' }: StatusBadgeProps) {
  const s = STATUS_MAP[status] || { color: '#6B7280', label: status }
  return (
    <span className={cn('inline-flex items-center gap-1.5 font-medium', size === 'sm' ? 'text-xs' : 'text-sm')} style={{ color: s.color }}>
      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: s.color }} />{s.label}
    </span>
  )
}
