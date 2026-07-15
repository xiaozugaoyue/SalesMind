import { AlertTriangle } from 'lucide-react'

interface ConfirmDialogProps {
  open: boolean; title: string; message: string
  confirmLabel?: string; cancelLabel?: string
  variant?: 'danger' | 'default'
  onConfirm: () => void; onCancel: () => void
}

export default function ConfirmDialog({
  open, title, message, confirmLabel = '确认', cancelLabel = '取消', variant = 'default', onConfirm, onCancel,
}: ConfirmDialogProps) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center">
      <div className="bg-[var(--card)] rounded-2xl w-full max-w-sm shadow-2xl border border-[var(--border)] p-6">
        <div className="flex items-start gap-4 mb-4">
          {variant === 'danger' && (
            <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-900 flex items-center justify-center shrink-0">
              <AlertTriangle size={20} className="text-red-500" />
            </div>
          )}
          <div>
            <h3 className="font-semibold text-lg">{title}</h3>
            <p className="text-sm text-[var(--muted-foreground)] mt-1">{message}</p>
          </div>
        </div>
        <div className="flex gap-3 justify-end">
          <button onClick={onCancel} className="px-4 py-2 rounded-xl bg-[var(--muted)] text-sm font-medium hover:bg-[var(--border)]">{cancelLabel}</button>
          <button onClick={onConfirm} className={`px-4 py-2 rounded-xl text-sm font-medium text-white ${variant === 'danger' ? 'bg-red-500 hover:bg-red-600' : 'bg-[var(--primary)] hover:opacity-90'}`}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}
