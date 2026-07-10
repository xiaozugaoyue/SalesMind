import { NavLink, useNavigate } from 'react-router-dom'
import { useState, useEffect, useRef, useMemo } from 'react'
import {
  LayoutDashboard, Users, MessageSquareText, BookOpen,
  Package, Search, Settings, Shield, Trophy, ChevronLeft, ChevronRight, Command, Sparkles, TrendingUp,
} from 'lucide-react'
import { useUIStore } from '@/app/stores/ui-store'
import NotificationBell from './NotificationBell'
import { cn } from '@/lib/utils'
import { BASE_URL } from '@/app/lib/api'
import { usePermissions } from '@/app/lib/permissions'

// Icon map for nav items
const ICONS: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  LayoutDashboard, Users, MessageSquareText, BookOpen, Package, Search, Settings, Shield,
  Trophy, Sparkles, TrendingUp,
}

export default function Sidebar() {
  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed)
  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const toggleCommandPalette = useUIStore((s) => s.toggleCommandPalette)
  const { role, is } = usePermissions()

  // Filter nav items by role
  const NavItemDefs = useMemo(() => [
    { to: '/', icon: LayoutDashboard, label: '仪表盘', minRole: 'sales' as const },
    { to: '/customers', icon: Users, label: '客户管理', minRole: 'sales' as const },
    { to: '/chat', icon: MessageSquareText, label: 'AI 对话', minRole: 'sales' as const },
    { to: '/knowledge', icon: BookOpen, label: '知识库', minRole: 'sales' as const },
    { to: '/learning', icon: BookOpen, label: '学习成长', minRole: 'sales' as const },
    { to: '/share', icon: Sparkles, label: '灵感共享', minRole: 'sales' as const },
    { to: '/cards', icon: Users, label: '名片共享', minRole: 'sales' as const },
    { to: '/media', icon: Package, label: '素材库', minRole: 'sales' as const },
    { to: '/performance', icon: TrendingUp, label: '业绩统计', minRole: 'sales' as const },
    { to: '/products', icon: Package, label: '商品库', minRole: 'sales' as const },
    { to: '/enterprise', icon: Search, label: '企业查询', minRole: 'sales' as const },
    { to: '/settings', icon: Settings, label: '个人中心', minRole: 'sales' as const },
    { to: '/ranking', icon: Trophy, label: '排行榜', minRole: 'sales' as const },
    { to: '/team-data', icon: TrendingUp, label: '团队数据', minRole: 'leader' as const },
    { to: '/admin', icon: Shield, label: '管理后台', minRole: 'admin' as const },
  ].filter(item => is(item.minRole)), [role])

  return (
    <aside
      className={cn(
        'fixed left-0 top-0 h-full flex flex-col z-40 transition-all duration-300 glass rounded-r-3xl shadow-xl',
        sidebarCollapsed ? 'w-[56px]' : 'w-[220px]'
      )}
    >
      <div className="flex items-center h-14 px-4 border-b border-[var(--border)] shrink-0">
        {!sidebarCollapsed && (
          <span className="font-bold text-lg text-[var(--primary)] tracking-tight">Love SalesWork</span>
        )}
        {sidebarCollapsed && (
          <span className="font-bold text-lg text-[var(--primary)] mx-auto">LS</span>
        )}
      </div>

      {!sidebarCollapsed && <SearchBar />}
      <nav className="flex-1 py-2 px-2 space-y-1 overflow-y-auto">
        {NavItemDefs.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors',
                isActive
                  ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
                  : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]'
              )
            }
          >
            <Icon size={20} className="shrink-0" />
            {!sidebarCollapsed && <span>{label}</span>}
          </NavLink>
        ))}
      </nav>

      {/* Role badge */}
      {!sidebarCollapsed && (
        <div className="px-3 pb-2">
          <span className={cn(
            'inline-block text-[10px] px-2 py-0.5 rounded-full font-medium',
            role === 'admin' ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400' :
            role === 'leader' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400' :
            'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
          )}>
            {role === 'admin' ? '管理员' : role === 'leader' ? '组长' : '销售员'}
          </span>
        </div>
      )}

      <div className="p-2 border-t border-[var(--border)] space-y-1">
        {!sidebarCollapsed && <NotificationBell />}
        <button
          onClick={toggleCommandPalette}
          className="flex items-center gap-2 w-full px-3 py-2 rounded-xl text-sm text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)] transition-colors"
        >
          <Command size={18} />
          {!sidebarCollapsed && (
            <>
              <span className="flex-1 text-left">快捷命令</span>
              <kbd className="text-xs px-1.5 py-0.5 rounded bg-[var(--muted)] border border-[var(--border)]">⌘K</kbd>
            </>
          )}
        </button>
      </div>

      <button
        onClick={toggleSidebar}
        className="absolute -right-3 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-[var(--card)] border border-[var(--border)] flex items-center justify-center hover:bg-[var(--muted)] transition-colors"
      >
        {sidebarCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
      </button>
    </aside>
  )
}

function SearchBar() {
  const [q, setQ] = useState(''); const [results, setResults] = useState<any[]>([]); const [open, setOpen] = useState(false)
  const nav = useNavigate()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (q.length < 2) { setResults([]); setOpen(false); return }
    const t = setTimeout(() => { fetch(`${BASE_URL}/api/search?q=${encodeURIComponent(q)}`).then(r => r.json()).then(d => { setResults(d.data || []); setOpen(true) }) }, 200)
    return () => clearTimeout(t)
  }, [q])
  useEffect(() => { const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }; document.addEventListener('click', h); return () => document.removeEventListener('click', h) }, [])
  const icon = (t: string) => t === 'customer' ? '👤' : t === 'conversation' ? '💬' : t === 'knowledge' ? '📚' : '📦'
  return (
    <div ref={ref} className="relative px-3 pt-2">
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="搜索..." className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs outline-none focus:ring-1 focus:ring-[var(--ring)]" />
      {open && results.length > 0 && (
        <div className="absolute top-full left-2 right-2 mt-1 bg-[var(--card)] rounded-xl border border-[var(--border)] shadow-xl z-50 max-h-64 overflow-y-auto">
          {results.map((r, i) => (
            <button key={i} onClick={() => { nav(r.url); setOpen(false); setQ('') }} className="w-full text-left px-3 py-2 hover:bg-[var(--muted)] flex items-center gap-2 text-xs">
              <span>{icon(r.type)}</span><span className="font-medium truncate">{r.title}</span><span className="text-[var(--muted-foreground)] truncate ml-auto">{r.subtitle}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
