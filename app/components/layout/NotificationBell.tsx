import { useState, useEffect } from 'react'
import { Bell } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { followupsApi } from '@/app/lib/api'

export default function NotificationBell() {
  const [count, setCount] = useState(0)
  const [showList, setShowList] = useState(false)
  const [items, setItems] = useState<any[]>([])
  const nav = useNavigate()

  useEffect(() => {
    const check = () => {
      followupsApi.due().then(d => {
        const due = Array.isArray(d.data) ? d.data : []
        setCount(due.length)
        setItems(due.slice(0, 5))
        // Browser notification for new due items
        if (due.length > 0 && Notification.permission === 'granted') {
          due.slice(0, 1).forEach((f: any) => {
            new Notification('跟进提醒', { body: `${f.customer_name}: ${f.note || '请及时跟进'}`, icon: '/icon-192.png' })
          })
        }
      })
    }
    check()
    const i = setInterval(check, 60000)
    // Request permission
    if (Notification.permission === 'default') Notification.requestPermission()
    return () => clearInterval(i)
  }, [])

  return (
    <div className="relative">
      <button onClick={() => setShowList(!showList)} className="relative p-2 rounded-lg hover:bg-[var(--muted)] transition-colors">
        <Bell size={18} className="text-[var(--muted-foreground)]" />
        {count > 0 && <span className="absolute -top-0.5 -right-0.5 w-5 h-5 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">{count}</span>}
      </button>
      {showList && items.length > 0 && (
        <div className="absolute right-0 top-full mt-1 bg-[var(--card)] rounded-xl border border-[var(--border)] shadow-xl z-50 w-72 max-h-80 overflow-y-auto">
          <div className="p-3 border-b border-[var(--border)]"><h3 className="text-sm font-semibold">跟进提醒</h3></div>
          {items.map((f: any, i: number) => (
            <button key={i} onClick={() => { nav(`/customers?customer=${f.customer_id}`); setShowList(false) }}
              className="w-full text-left px-4 py-2.5 hover:bg-[var(--muted)] border-b border-[var(--border)] last:border-0">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-red-400 to-red-600 flex items-center justify-center text-white text-[10px] font-bold">{(f.customer_name || '?').slice(0,2)}</div>
                <div className="flex-1 min-w-0"><div className="text-xs font-medium truncate">{f.customer_name}</div><div className="text-[10px] text-[var(--muted-foreground)] truncate">{f.note}</div></div>
                <span className="text-[10px] text-red-500 font-bold">!</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
