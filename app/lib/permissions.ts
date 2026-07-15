import { useAuthStore } from '@/app/stores/auth-store'

export type Role = 'admin' | 'leader' | 'sales'

const ROLE_LEVEL: Record<Role, number> = { admin: 3, leader: 2, sales: 1 }

export function usePermissions() {
  const user = useAuthStore((s) => s.user)
  const role: Role = (user?.role as Role) || 'sales'

  const is = (min: Role) => (ROLE_LEVEL[role] || 0) >= (ROLE_LEVEL[min] || 0)
  const isAdmin = role === 'admin'
  const isLeader = is('leader')
  const isSales = role === 'sales'

  return { role, is, isAdmin, isLeader, isSales }
}

/** Navigation items with role-based visibility */
export interface NavItem {
  to: string
  icon: string // lucide icon name
  label: string
  minRole: Role // minimum role required to see this item
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', icon: 'LayoutDashboard', label: '仪表盘', minRole: 'sales' },
  { to: '/customers', icon: 'Users', label: '客户管理', minRole: 'sales' },
  { to: '/chat', icon: 'MessageSquareText', label: 'AI 对话', minRole: 'sales' },
  { to: '/knowledge', icon: 'BookOpen', label: '知识库', minRole: 'sales' },
  { to: '/learning', icon: 'BookOpen', label: '学习成长', minRole: 'sales' },
  { to: '/share', icon: 'Sparkles', label: '灵感共享', minRole: 'sales' },
  { to: '/cards', icon: 'Users', label: '名片共享', minRole: 'sales' },
  { to: '/media', icon: 'Package', label: '素材库', minRole: 'sales' },
  { to: '/performance', icon: 'TrendingUp', label: '业绩统计', minRole: 'sales' },
  { to: '/products', icon: 'Package', label: '商品库', minRole: 'sales' },
  { to: '/enterprise', icon: 'Search', label: '企业查询', minRole: 'sales' },
  { to: '/settings', icon: 'Settings', label: '个人中心', minRole: 'sales' },
  { to: '/ranking', icon: 'Trophy', label: '排行榜', minRole: 'sales' },
  { to: '/team-data', icon: 'TrendingUp', label: '团队数据', minRole: 'leader' },
  { to: '/admin', icon: 'Shield', label: '管理后台', minRole: 'admin' },
]
