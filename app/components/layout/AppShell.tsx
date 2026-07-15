import { Outlet } from 'react-router-dom'
import Sidebar from './Sidebar'
import TitleBar from './TitleBar'
import UpdateNotification from './UpdateNotification'
import { useUIStore } from '@/app/stores/ui-store'

export default function AppShell() {
  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed)

  return (
    <div className="relative isolate flex flex-col h-screen text-[var(--foreground)] overflow-hidden rounded-[14px] shadow-[0_12px_48px_rgba(0,0,0,0.45)]" style={{ background: 'var(--background)' }}>
      <div className="app-aurora" aria-hidden="true" />
      <div className="relative z-10 flex flex-col h-full min-h-0">
        <TitleBar />
        <UpdateNotification />
        <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <main className="flex-1 flex flex-col min-w-0 transition-[margin] duration-200 ease-panel" style={{ marginLeft: sidebarCollapsed ? 64 : 220 }}>
          <div className="hide-scrollbar h-full overflow-y-auto"><Outlet /></div>
        </main>
        </div>
      </div>
    </div>
  )
}
