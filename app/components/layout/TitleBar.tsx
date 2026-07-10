import { useState, useEffect } from 'react'
import { Minus, Square, X, LogOut, User } from 'lucide-react'
import { useAuthStore } from '@/app/stores/auth-store'

export default function TitleBar() {
  const [isMaximized, setIsMaximized] = useState(false)
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)

  useEffect(() => {
    window.electronAPI?.window.onMaximized((maximized: boolean) => {
      setIsMaximized(maximized)
    })
  }, [])

  const api = window.electronAPI?.window

  return (
    <div className="window-titlebar flex items-center justify-between h-10 bg-[#0f172a] text-slate-300 select-none shrink-0" style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}>
      {/* Left: Logo + Title */}
      <div className="flex items-center gap-2.5 pl-3">
        <div className="window-titlebar-icon flex items-center justify-center w-6 h-6 rounded-md bg-gradient-to-br from-blue-500 to-indigo-600">
          <span className="text-white text-[11px] font-bold">S</span>
        </div>
        <span className="window-titlebar-title text-xs font-medium tracking-wide text-slate-400">SalesMind</span>
      </div>

      {/* Center: drag region */}
      <div className="flex-1" />

      {/* Right: User info + Window controls */}
      <div className="flex items-center h-full" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        {user && (
          <div className="flex items-center gap-2 pr-2 border-r border-white/10 mr-1">
            <div className="flex items-center gap-1.5 px-2">
              <div className="w-5 h-5 rounded-full bg-gradient-to-br from-blue-400 to-indigo-500 flex items-center justify-center">
                <User size={10} className="text-white" />
              </div>
              <span className="text-[11px] text-slate-400">{user.name}</span>
            </div>
            <button
              onClick={logout}
              className="p-1 rounded hover:bg-white/10 transition-colors text-slate-500 hover:text-red-400"
              title="退出登录"
            >
              <LogOut size={12} />
            </button>
          </div>
        )}

        {/* Window controls */}
        {api && (
          <>
            <button onClick={api.minimize} className="titlebar-controlButton flex items-center justify-center w-11 h-full hover:bg-white/10 transition-colors" aria-label="Minimize">
              <Minus size={14} />
            </button>
            <button onClick={api.maximize} className="titlebar-controlButton flex items-center justify-center w-11 h-full hover:bg-white/10 transition-colors" aria-label="Maximize">
              <Square size={12} />
            </button>
            <button onClick={api.close} className="titlebar-controlButton flex items-center justify-center w-11 h-full hover:bg-red-500 hover:text-white transition-colors" aria-label="Close">
              <X size={14} />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
