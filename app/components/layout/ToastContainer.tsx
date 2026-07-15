import { useToastStore } from '@/app/stores/toast-store'
import { X, CheckCircle, AlertCircle, Info, AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'

const ICONS = {
  success: CheckCircle,
  error: AlertCircle,
  info: Info,
  warning: AlertTriangle,
}

const COLORS = {
  success: 'border-green-500/20 bg-green-500/10 dark:border-green-400/20 dark:bg-green-400/8',
  error: 'border-red-500/20 bg-red-500/10 dark:border-red-400/20 dark:bg-red-400/8',
  info: 'border-[var(--primary)]/20 bg-[var(--primary)]/8 dark:border-[var(--primary)]/20 dark:bg-[var(--primary)]/6',
  warning: 'border-yellow-500/20 bg-yellow-500/10 dark:border-yellow-400/20 dark:bg-yellow-400/8',
}

const ICON_COLORS = {
  success: 'text-green-600 dark:text-green-400',
  error: 'text-red-600 dark:text-red-400',
  info: 'text-[var(--primary)]',
  warning: 'text-yellow-600 dark:text-yellow-400',
}

export default function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts)
  const removeToast = useToastStore((s) => s.removeToast)

  if (toasts.length === 0) return null

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
      {toasts.map((toast) => {
        const Icon = ICONS[toast.type]
        return (
          <div
            key={toast.id}
            className={cn(
              'flex items-start gap-3 px-4 py-3 rounded-xl border shadow-lg animate-in slide-in-from-right',
              COLORS[toast.type]
            )}
          >
            <Icon size={18} className={cn('shrink-0 mt-0.5', ICON_COLORS[toast.type])} />
            <p className="text-sm flex-1">{toast.message}</p>
            <button onClick={() => removeToast(toast.id)} className="shrink-0 opacity-60 hover:opacity-100">
              <X size={14} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
