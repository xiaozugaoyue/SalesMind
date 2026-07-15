import { useState, useEffect } from 'react'
import { Minus, Square, X } from 'lucide-react'

export default function TitleBar() {
  const [isMaximized, setIsMaximized] = useState(false)

  useEffect(() => {
    window.electronAPI?.window.onMaximized((maximized: boolean) => {
      setIsMaximized(maximized)
    })
  }, [])

  const api = window.electronAPI?.window

  return (
    <div className="window-titlebar flex items-center justify-between h-14 glass-strong select-none shrink-0" style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}>
      {/* Left: Logo + brand — now at the very top */}
      <div
        className="flex items-center gap-2 pl-3 w-[200px] shrink-0"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        <div className="w-6 h-6 rounded-lg holo-gradient flex items-center justify-center shadow-sm shrink-0">
          <span className="text-white text-[11px] font-bold">L</span>
        </div>
        <span className="font-semibold text-[13px] text-[var(--foreground)] tracking-tight whitespace-nowrap">
          Love SalesWork
        </span>
      </div>

      {/* Right: Window controls */}
      <div className="flex items-center h-full" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
        {api && (
          <>
            <button onClick={api.minimize} className="titlebar-controlButton flex items-center justify-center w-11 h-full hover:bg-black/5 dark:hover:bg-white/10 transition-colors" aria-label="Minimize">
              <Minus size={14} />
            </button>
            <button onClick={api.maximize} className="titlebar-controlButton flex items-center justify-center w-11 h-full hover:bg-black/5 dark:hover:bg-white/10 transition-colors" aria-label="Maximize">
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
