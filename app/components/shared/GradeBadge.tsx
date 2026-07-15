import { GRADE_COLORS } from '@/app/lib/constants'
import { cn } from '@/lib/utils'

const GRADE_LABELS: Record<string, string> = {
  A: 'A 级 · 高意向',
  B: 'B 级 · 有兴趣',
  C: 'C 级 · 潜在',
  D: 'D 级 · 无意向',
}

interface GradeBadgeProps { grade: string; size?: 'sm' | 'md' }

export default function GradeBadge({ grade, size = 'md' }: GradeBadgeProps) {
  const g = GRADE_COLORS[grade] || GRADE_COLORS.C
  return (
    <span
      className={cn('inline-flex items-center gap-1.5 font-medium rounded-full border', size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-sm')}
      style={{ backgroundColor: g.bg, color: g.text, borderColor: g.text + '40' }}
    >
      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: g.text }} />
      {size === 'sm' ? grade : GRADE_LABELS[grade] || grade}
    </span>
  )
}
