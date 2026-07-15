import { NavLink, useNavigate } from 'react-router-dom'
import { useState, useEffect, useRef, useMemo } from 'react'
import {
  LayoutDashboard, Users, MessageSquareText, BookOpen,
  Package, Search, Settings, Shield, Trophy, ChevronLeft, ChevronRight, Sparkles, TrendingUp,
  User, LogOut, ChevronUp,
} from 'lucide-react'
import { useUIStore } from '@/app/stores/ui-store'
import { useAuthStore } from '@/app/stores/auth-store'
import { usePermissions } from '@/app/lib/permissions'
import { cn } from '@/lib/utils'
import { BASE_URL } from '@/app/lib/api'

// Icon map for nav items
const ICONS: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  LayoutDashboard, Users, MessageSquareText, BookOpen, Package, Search, Settings, Shield,
  Trophy, Sparkles, TrendingUp,
}

export default function Sidebar() {
  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed)
  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const { role, is } = usePermissions()
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)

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
    { to: '/ranking', icon: Trophy, label: '排行榜', minRole: 'sales' as const },
  ].filter(item => is(item.minRole)), [role])

  return (
    <aside
      className={cn(
        'fixed left-0 top-10 h-[calc(100%-40px)] flex flex-col z-40 transition-[width] duration-200 ease-panel rounded-r-3xl border border-[var(--border)]',
        sidebarCollapsed ? 'w-[64px]' : 'w-[220px]'
      )}
      style={{ background: 'var(--glass-bg)', boxShadow: 'var(--glass-shadow-soft)' }}
    >
      {/* Search bar right under sidebar top edge */}
      {!sidebarCollapsed && <SearchBar />}
      <nav className="flex-1 py-1.5 px-2 space-y-0.5 overflow-y-auto">
        {NavItemDefs.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium transition-colors',
                isActive
                  ? 'bg-[var(--accent)] text-[var(--primary)] shadow-[inset_2px_0_0_0_var(--holo-2)]'
                  : 'text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]'
              )
            }
          >
            <Icon size={17} className="shrink-0" />
            {!sidebarCollapsed && <span>{label}</span>}
          </NavLink>
        ))}
      </nav>

      {/* User menu — bottom left */}
      {!sidebarCollapsed && user && <UserMenu />}
      {sidebarCollapsed && user && (
        <div className="px-2 pb-1.5 flex justify-center">
          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[var(--holo-1)] to-[var(--holo-2)] flex items-center justify-center shadow-md">
            <User size={13} className="text-white" />
          </div>
        </div>
      )}

        <button
          onClick={toggleSidebar}
          className="absolute -right-3 top-1/2 -translate-y-1/2 w-5.5 h-5.5 rounded-full border border-[var(--border)] flex items-center justify-center hover:bg-[var(--muted)] transition-colors"
          style={{ background: 'var(--glass-bg-strong)' }}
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
    <div ref={ref} className="relative px-2.5 pt-2.5 pb-1.5">
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="搜索..." className="w-full px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--glass-bg-soft)] text-xs outline-none focus:ring-1 focus:ring-[var(--ring)]" />
      {open && results.length > 0 && (
        <div className="absolute top-full left-2 right-2 mt-1 glass-strong rounded-xl border border-[var(--border)] shadow-xl z-50 max-h-64 overflow-y-auto">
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

/* ─── User Menu (bottom of sidebar) ─── */
function UserMenu() {
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const { is } = usePermissions()
  const nav = useNavigate()

  useEffect(() => {
    const h = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [])

  const handleAction = (fn: () => void) => { fn(); setOpen(false) }

  return (
    <div ref={menuRef} className="px-2.5 pb-2 relative">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-2 px-2 py-1.5 rounded-xl hover:bg-[var(--muted)] transition-colors group"
      >
        {(user?.avatar) ? (
          <img src={user.avatar.startsWith('http') ? user.avatar : `${BASE_URL}${user.avatar}`} className="w-6 h-6 rounded-full object-cover shadow-md shrink-0" onError={(e)=>{e.currentTarget.style.display='none'}} />
        ) : (
          <div className="w-6 h-6 rounded-full bg-gradient-to-br from-[var(--holo-1)] to-[var(--holo-2)] flex items-center justify-center shadow-md shrink-0">
            <User size={12} className="text-white" />
          </div>
        )}
        <span className="text-xs font-medium text-[var(--foreground)] truncate flex-1 text-left">{user?.name}</span>
        <ChevronUp size={14} className={`text-[var(--muted-foreground)] transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {/* Popover menu — upward */}
      {open && (
        <div className="absolute bottom-full left-3 right-3 mb-1 glass-strong rounded-xl border border-[var(--border)] shadow-xl z-50 overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-150">
          <div className="py-1.5">
            <button onClick={() => handleAction(() => nav('/settings'))} className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-[var(--foreground)] hover:bg-[var(--muted)] transition-colors">
              <Settings size={14} className="text-[var(--muted-foreground)]" />个人中心
            </button>
            {is('admin') && (
              <>
                <button onClick={() => handleAction(() => nav('/team-data'))} className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-[var(--foreground)] hover:bg-[var(--muted)] transition-colors">
                  <Users size={14} className="text-[var(--muted-foreground)]" />团队管理
                </button>
                <button onClick={() => handleAction(() => nav('/admin'))} className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-[var(--foreground)] hover:bg-[var(--muted)] transition-colors">
                  <Sparkles size={14} className="text-[var(--muted-foreground)]" />AI 配置
                </button>
              </>
            )}
            <div className="my-1.5 border-t border-[var(--border)]" />
            <button onClick={() => handleAction(logout)} className="w-full flex items-center gap-2.5 px-3 py-2 text-xs text-red-400 hover:bg-red-500/10 transition-colors">
              <LogOut size={14} />退出登录
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
