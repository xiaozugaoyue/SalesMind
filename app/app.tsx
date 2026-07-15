import { useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { HashRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { followupsApi } from './lib/api'
import { useAuthStore } from './stores/auth-store'
import { reportRoute, installLastActionTracker } from './lib/crash-telemetry'
import AppShell from './components/layout/AppShell'
import { useUIStore } from './stores/ui-store'
import ToastContainer from './components/layout/ToastContainer'
import SplashScreen from './components/layout/SplashScreen'
import LoginPage from './pages/login/LoginPage'
import DashboardPage from './pages/dashboard/DashboardPage'
import CustomersPage from './pages/customers/CustomersPage'
import ChatPage from './pages/chat/ChatPage'
import KnowledgePage from './pages/knowledge/KnowledgePage'
import LearningPage from './pages/learning/LearningPage'
import SharePage from './pages/share/SharePage'
import CardsPage from './pages/cards/CardsPage'
import MediaPage from './pages/media/MediaPage'
import PerformancePage from './pages/performance/PerformancePage'
import ProductsPage from './pages/products/ProductsPage'
import EnterprisePage from './pages/enterprise/EnterprisePage'
import SettingsPage from './pages/settings/SettingsPage'
import AdminPage from './pages/admin/AdminPage'
import TeamDataPage from './pages/admin/TeamDataPage'
import LeaderboardPage from './pages/leaderboard/LeaderboardPage'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30000 },
  },
})

function TitleBadge() {
  useEffect(() => {
    const check = () => { followupsApi.due().then(d => { const n = (d.data && Array.isArray(d.data) ? d.data.length : 0); document.title = n > 0 ? `(${n}) Love SalesWork` : 'Love SalesWork' }).catch(() => {}) }
    check(); const i = setInterval(check, 60000); return () => clearInterval(i)
  }, [])
  return null
}

// 路由变更上报：定位闪退发生在哪个页面
function RouteTracker() {
  const location = useLocation()
  useEffect(() => {
    reportRoute(location.pathname)
  }, [location.pathname])
  return null
}

// Route guard: redirect to login if not authenticated
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const isLoading = useAuthStore((s) => s.isLoading)
  if (isLoading) return null
  if (!isLoggedIn) return <Navigate to="/login" replace />
  return <>{children}</>
}

export default function App() {
  const [splashDone, setSplashDone] = useState(false)
  const restoreSession = useAuthStore((s) => s.restoreSession)
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn)
  const isLoading = useAuthStore((s) => s.isLoading)

  useEffect(() => {
    // Restore saved session on mount
    restoreSession()
  }, [restoreSession])

  // 全局「最后操作」上报（崩溃定位用）
  useEffect(() => {
    const uninstall = installLastActionTracker()
    return uninstall
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => setSplashDone(true), 2500)
    return () => clearTimeout(timer)
  }, [])

  // 全局主题应用：明暗（light/dark/system）+ 配色预设（data-theme on <html>）
  const theme = useUIStore((s) => s.theme)
  const themePreset = useUIStore((s) => s.themePreset)
  useEffect(() => {
    const root = document.documentElement
    const mql = window.matchMedia('(prefers-color-scheme: dark)')
    const applyDark = () => {
      const isDark = theme === 'dark' || (theme === 'system' && mql.matches)
      root.classList.toggle('dark', isDark)
    }
    applyDark()
    const onChange = () => { if (theme === 'system') applyDark() }
    mql.addEventListener('change', onChange)
    root.setAttribute('data-theme', themePreset)
    return () => mql.removeEventListener('change', onChange)
  }, [theme, themePreset])

  // 登录态失效（任意 API 返回 401）时，清除无效 session 并跳回登录页
  useEffect(() => {
    const onUnauthorized = () => {
      try { useAuthStore.getState().logout() } catch { /* ignore */ }
    }
    window.addEventListener('auth:unauthorized', onUnauthorized)
    return () => window.removeEventListener('auth:unauthorized', onUnauthorized)
  }, [])

  // During splash, show only splash (login/main render underneath but hidden)
  const showSplash = !splashDone

  return (
    <QueryClientProvider client={queryClient}>
      {showSplash && <SplashScreen />}
      <TitleBadge />
      <HashRouter>
        <RouteTracker />
        <Routes>
          {/* Login route - always accessible */}
          <Route path="/login" element={isLoggedIn ? <Navigate to="/" replace /> : <LoginPage />} />

          {/* All other routes are protected */}
          <Route element={<ProtectedRoute><AppShell /></ProtectedRoute>}>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/customers" element={<CustomersPage />} />
            <Route path="/chat" element={<ChatPage />} />
            <Route path="/knowledge" element={<KnowledgePage />} />
            <Route path="/learning" element={<LearningPage />} />
            <Route path="/share" element={<SharePage />} />
            <Route path="/cards" element={<CardsPage />} />
            <Route path="/media" element={<MediaPage />} />
            <Route path="/performance" element={<PerformancePage />} />
            <Route path="/products" element={<ProductsPage />} />
            <Route path="/enterprise" element={<EnterprisePage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/team-data" element={<TeamDataPage />} />
            <Route path="/ranking" element={<LeaderboardPage />} />
          </Route>
        </Routes>
        <ToastContainer />
      </HashRouter>
    </QueryClientProvider>
  )
}
