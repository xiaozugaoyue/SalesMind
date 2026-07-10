import { useEffect, useState } from 'react'
import { Download, RefreshCw, CheckCircle2, AlertTriangle, X } from 'lucide-react'

type UpdateStatus = {
  status: 'checking' | 'available' | 'up-to-date' | 'downloading' | 'downloaded' | 'error'
  version?: string
  percent?: number
  message?: string
}

export default function UpdateNotification() {
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  const [dismissed, setDismissed] = useState(false)
  const api = window.electronAPI?.update

  useEffect(() => {
    if (!api) return
    api.onStatus((s) => setStatus(s as UpdateStatus))
  }, [api])

  const handleDownload = () => api?.download()
  const handleInstall = () => api?.install()
  const handleCheckAgain = () => { setStatus(null); api?.check() }

  // Auto-dismiss: up-to-date after 3s; downloaded stays visible for user action
  useEffect(() => {
    if (status?.status === 'up-to-date') {
      const t = setTimeout(() => setDismissed(true), 3000)
      return () => clearTimeout(t)
    }
  }, [status?.status])

  if (!api || !status || dismissed) return null
  if (status.status === 'up-to-date') return null  // Silent

  return (
    <div className="mx-6 mt-4 rounded-xl px-4 py-3 flex items-center gap-3 text-sm animate-in slide-in-from-top-2"
      style={{ background: status.status === 'error' ? '#fef2f2' : status.status === 'downloaded' ? '#f0fdf4' : '#eff6ff' }}>
      {/* Icon */}
      {status.status === 'checking' && <RefreshCw size={16} className="text-blue-500 animate-spin" />}
      {status.status === 'available' && <Download size={16} className="text-blue-500" />}
      {status.status === 'downloading' && <Download size={16} className="text-blue-500 animate-pulse" />}
      {status.status === 'downloaded' && <CheckCircle2 size={16} className="text-green-500" />}
      {status.status === 'error' && <AlertTriangle size={16} className="text-red-500" />}

      {/* Message */}
      <span className="flex-1 font-medium" style={{ color: status.status === 'error' ? '#991b1b' : status.status === 'downloaded' ? '#166534' : '#1e40af' }}>
        {status.status === 'checking' && '正在检查更新...'}
        {status.status === 'available' && `发现新版本 v${status.version}，是否下载？`}
        {status.status === 'downloading' && `正在下载更新 ${status.percent || 0}%`}
        {status.status === 'downloaded' && `v${status.version} 下载完成！点击重启安装更新`}
        {status.status === 'error' && `更新检查失败：${status.message || '未知错误'}`}
      </span>

      {/* Progress bar */}
      {status.status === 'downloading' && (
        <div className="w-24 h-2 bg-blue-200 rounded-full overflow-hidden">
          <div className="h-full bg-blue-500 rounded-full transition-all duration-300" style={{ width: `${status.percent || 0}%` }} />
        </div>
      )}

      {/* Actions */}
      {status.status === 'available' && (
        <button onClick={handleDownload} className="px-3 py-1.5 rounded-lg bg-blue-500 text-white text-xs font-medium hover:bg-blue-600 transition-colors">立即下载</button>
      )}
      {status.status === 'downloaded' && (
        <button onClick={handleInstall} className="px-3 py-1.5 rounded-lg bg-green-500 text-white text-xs font-medium hover:bg-green-600 transition-colors">重启安装</button>
      )}
      {status.status === 'error' && (
        <button onClick={handleCheckAgain} className="px-3 py-1.5 rounded-lg bg-red-100 text-red-700 text-xs font-medium hover:bg-red-200 transition-colors">重试</button>
      )}
      {status.status !== 'downloading' && (
        <button onClick={() => { setDismissed(true); setStatus(null) }} className="p-1 rounded-md opacity-50 hover:opacity-100 transition-opacity"><X size={14} /></button>
      )}
    </div>
  )
}
