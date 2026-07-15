import { create } from 'zustand'
import { usersApi, setMemoryToken, setMemoryUser } from '@/app/lib/api'

export interface AuthUser {
  id: number
  name: string
  email: string
  role: string
  team_id: number
  avatar?: string
}

interface AuthState {
  user: AuthUser | null
  token: string | null
  isLoggedIn: boolean
  isLoading: boolean
  login: (email: string, password: string) => Promise<{ ok: boolean; message: string }>
  logout: () => void
  restoreSession: () => void
}

function loadSession(): { user: AuthUser | null; token: string | null } {
  try {
    const raw = localStorage.getItem('lovesaleswork-auth')
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed.user && parsed.token) {
        return { user: parsed.user, token: parsed.token }
      }
    }
  } catch { /* corrupt session */ }
  return { user: null, token: null }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  isLoggedIn: false,
  isLoading: true,

  login: async (email: string, password: string) => {
    try {
      const res = await usersApi.login(email, password)
      const data = res.data as { user?: AuthUser; token?: string } | null
      if (res.code === 0 && data?.token && data?.user) {
        const session = { user: data.user, token: data.token }
        localStorage.setItem('lovesaleswork-auth', JSON.stringify(session))
        // 内存缓存：会话内请求签名的权威来源，规避 file:// localStorage 读取异常
        setMemoryToken(data.token)
        setMemoryUser(String(data.user.id))
        set({ user: data.user, token: data.token, isLoggedIn: true })
        try { (window as any).electronAPI?.riskbird?.setSalesUser?.(String(data.user.id)) } catch {}
        return { ok: true, message: '登录成功' }
      }
      return { ok: false, message: res.message || '登录失败' }
    } catch {
      return { ok: false, message: '无法连接服务器' }
    }
  },

  logout: () => {
    localStorage.removeItem('lovesaleswork-auth')
    setMemoryToken(null)
    setMemoryUser(null)
    try { (window as any).electronAPI?.riskbird?.setSalesUser?.(null) } catch {}
    set({ user: null, token: null, isLoggedIn: false })
  },

  restoreSession: () => {
    const { user, token } = loadSession()
    setMemoryToken(token)
    setMemoryUser(user ? String(user.id) : null)
    try { (window as any).electronAPI?.riskbird?.setSalesUser?.(user ? String(user.id) : null) } catch {}
    set({ user, token, isLoggedIn: !!user, isLoading: false })
  },
}))
