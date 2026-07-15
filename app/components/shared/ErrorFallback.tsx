import { AlertCircle, RefreshCw } from 'lucide-react'

interface ErrorFallbackProps { error: Error; onRetry?: () => void }

export default function ErrorFallback({ error, onRetry }: ErrorFallbackProps) {
  return (
    <div className="flex flex-col items-center justify-center py-20 px-6 text-center">
      <div className="w-16 h-16 rounded-2xl bg-red-100 dark:bg-red-900 flex items-center justify-center mb-4">
        <AlertCircle size={28} className="text-red-500" />
      </div>
      <h3 className="text-lg font-semibold mb-2">出错了</h3>
      <p className="text-sm text-[var(--muted-foreground)] max-w-md mb-6 break-all">{error.message || '发生了未知错误'}</p>
      {onRetry && (
        <button onClick={onRetry} className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90">
          <RefreshCw size={16} /> 重试
        </button>
      )}
    </div>
  )
}
