import { useState, useEffect, useCallback } from 'react'
import { cn } from '@/lib/utils'

interface MenuItem { label: string; icon?: string; danger?: boolean; action: () => void }

export function useContextMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)
  const close = useCallback(() => setMenu(null), [])
  const open = useCallback((e: React.MouseEvent, items: MenuItem[]) => {
    e.preventDefault(); e.stopPropagation()
    setMenu({ x: e.clientX, y: e.clientY, items })
  }, [])
  useEffect(() => { document.addEventListener('click', close); return () => document.removeEventListener('click', close) }, [close])
  return { menu, open, close }
}

export function ContextMenuOverlay({ menu }: { menu: { x: number; y: number; items: MenuItem[] } | null }) {
  if (!menu) return null
  return (
    <div className="fixed inset-0 z-50" onClick={e => e.stopPropagation()}>
      <div className="absolute bg-[var(--card)] rounded-xl border border-[var(--border)] shadow-2xl py-1 min-w-[140px]" style={{ left: menu.x, top: menu.y }}>
        {menu.items.map((item, i) => (
          <button key={i} onClick={item.action}
            className={cn('w-full text-left px-4 py-2 text-sm hover:bg-[var(--muted)] transition-colors flex items-center gap-2',
              item.danger && 'text-red-500 hover:bg-red-50')}>
            {item.icon && <span>{item.icon}</span>}{item.label}
          </button>
        ))}
      </div>
    </div>
  )
}
