import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Command } from 'cmdk'
import {
  Users, MessageSquareText, BookOpen, Package, Search,
  LayoutDashboard, Settings, Shield, Plus, Bell, Sun, Moon,
} from 'lucide-react'
import { useUIStore } from '@/app/stores/ui-store'
import { cn } from '@/lib/utils'

interface CmdItem {
  id: string
  label: string
  icon: React.ComponentType<{ size?: number }>
  action: () => void
  category: string
}

export default function CommandPalette() {
  const open = useUIStore((s) => s.commandPaletteOpen)
  const toggleCommandPalette = useUIStore((s) => s.toggleCommandPalette)
  const setTheme = useUIStore((s) => s.setTheme)
  const navigate = useNavigate()

  const items: CmdItem[] = [
    { id: 'nav-dashboard', label: '仪表盘', icon: LayoutDashboard, action: () => navigate('/'), category: '页面导航' },
    { id: 'nav-customers', label: '客户管理', icon: Users, action: () => navigate('/customers'), category: '页面导航' },
    { id: 'nav-chat', label: 'AI 对话', icon: MessageSquareText, action: () => navigate('/chat'), category: '页面导航' },
    { id: 'nav-knowledge', label: '知识库', icon: BookOpen, action: () => navigate('/knowledge'), category: '页面导航' },
    { id: 'nav-products', label: '商品库', icon: Package, action: () => navigate('/products'), category: '页面导航' },
    { id: 'nav-enterprise', label: '企业查询', icon: Search, action: () => navigate('/enterprise'), category: '页面导航' },
    { id: 'nav-settings', label: '系统设置', icon: Settings, action: () => navigate('/settings'), category: '页面导航' },
    { id: 'nav-admin', label: '管理后台', icon: Shield, action: () => navigate('/admin'), category: '页面导航' },
    { id: 'new-customer', label: '新建客户', icon: Plus, action: () => navigate('/customers'), category: '快捷创建' },
    { id: 'new-chat', label: '新建对话', icon: MessageSquareText, action: () => navigate('/chat'), category: '快捷创建' },
    { id: 'new-followup', label: '新建跟进提醒', icon: Bell, action: () => navigate('/customers'), category: '快捷创建' },
    { id: 'theme-light', label: '浅色主题', icon: Sun, action: () => setTheme('light'), category: '主题切换' },
    { id: 'theme-dark', label: '深色主题', icon: Moon, action: () => setTheme('dark'), category: '主题切换' },
  ]

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        toggleCommandPalette()
      }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [toggleCommandPalette])

  return (
    <Command.Dialog
      open={open}
      onOpenChange={toggleCommandPalette}
      label="全局命令菜单"
      className={cn('fixed inset-0 z-50 bg-black/50 flex items-start justify-center pt-[20vh]')}
    >
      <div className="w-full max-w-lg bg-[var(--card)] rounded-2xl shadow-2xl border border-[var(--border)] overflow-hidden">
        <Command.Input
          placeholder="搜索或执行命令..."
          className="w-full px-4 py-4 text-lg bg-transparent border-b border-[var(--border)] outline-none text-[var(--foreground)] placeholder:text-[var(--muted-foreground)]"
        />
        <Command.List className="max-h-72 overflow-y-auto p-2">
          <Command.Empty className="py-6 text-center text-sm text-[var(--muted-foreground)]">
            未找到结果
          </Command.Empty>
          {['页面导航', '快捷创建', '主题切换'].map((category) => (
            <Command.Group key={category} heading={category} className="text-xs font-medium text-[var(--muted-foreground)] px-2 py-1.5">
              {items.filter((item) => item.category === category).map((item) => (
                <Command.Item
                  key={item.id}
                  onSelect={item.action}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm cursor-pointer hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)] transition-colors"
                >
                  <item.icon size={18} />
                  {item.label}
                </Command.Item>
              ))}
            </Command.Group>
          ))}
        </Command.List>
        <div className="border-t border-[var(--border)] px-4 py-2 text-xs text-[var(--muted-foreground)] flex gap-4">
          <span>↑↓ 导航</span>
          <span>↵ 选择</span>
          <span>Esc 关闭</span>
        </div>
      </div>
    </Command.Dialog>
  )
}
