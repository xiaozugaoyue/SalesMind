import { cn } from '@/lib/utils'

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse bg-[var(--muted)] rounded-xl', className)} />
}

export function CardSkeleton() {
  return <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-4 space-y-3">
    <Skeleton className="h-4 w-3/4" />
    <Skeleton className="h-3 w-full" />
    <Skeleton className="h-3 w-5/6" />
  </div>
}

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return <div className="space-y-1">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="flex items-center gap-3 px-4 py-3">
        <Skeleton className="w-8 h-8 rounded-full shrink-0" />
        <div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-2.5 w-1/3" /></div>
      </div>
    ))}
  </div>
}

export function GridSkeleton({ cols = 4, rows = 2 }: { cols?: number; rows?: number }) {
  return <div className={cn('grid gap-3', `grid-cols-${cols}`)}>
    {Array.from({ length: cols * rows }).map((_, i) => <CardSkeleton key={i} />)}
  </div>
}

export function PageSkeleton() {
  return <div className="p-6 space-y-4 animate-pulse">
    <Skeleton className="h-8 w-48" />
    <div className="grid grid-cols-4 gap-3">{Array.from({length:4}).map((_,i)=><Skeleton key={i} className="h-20" />)}</div>
    <div className="grid grid-cols-2 gap-3">{Array.from({length:4}).map((_,i)=><Skeleton key={i} className="h-40" />)}</div>
  </div>
}
