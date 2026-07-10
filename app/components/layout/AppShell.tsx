import { Outlet } from 'react-router-dom'
import Sidebar from './Sidebar'
import TitleBar from './TitleBar'
import UpdateNotification from './UpdateNotification'
import { useUIStore } from '@/app/stores/ui-store'

export default function AppShell() {
  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed)

  return (
    <div className="flex flex-col h-screen bg-[var(--background)] text-[var(--foreground)] overflow-hidden">
      <TitleBar />
      <UpdateNotification />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <main className="flex-1 flex flex-col min-w-0 transition-all duration-300" style={{ marginLeft: sidebarCollapsed ? 56 : 220 }}>
          <div className="hide-scrollbar h-full overflow-y-auto"><Outlet /></div>
        </main>
      </div>
    </div>
  )
}
