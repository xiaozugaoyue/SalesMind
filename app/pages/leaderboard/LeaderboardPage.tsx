import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Users, Zap, Calendar } from 'lucide-react'
import { rankingApi } from '@/app/lib/api'
import { cn } from '@/lib/utils'
import { BASE_URL } from '@/app/lib/api'

function fmt(n: number): string {
  if (n >= 10000) return `¥${(n / 10000).toFixed(1)}万`
  return `¥${n.toLocaleString()}`
}

// ── Avatar with initials ──
function Avatar({ name, avatar, size = 'md' }: { name: string; avatar?: string; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const dims = { sm: 'w-8 h-8 text-[10px]', md: 'w-10 h-10 text-xs', lg: 'w-14 h-14 text-sm', xl: 'w-20 h-20 text-lg' }
  const nameStr = name || '?'
  const initials = nameStr.length >= 2 ? nameStr.slice(0, 2) : nameStr
  const src = avatar
    ? (avatar.startsWith('data:') ? avatar : (avatar.startsWith('http') ? avatar : `${BASE_URL}${avatar}`))
    : ''
  if (src) {
    return <img src={src} alt={name} className={cn('rounded-full object-cover border-2 border-white shadow mx-auto', dims[size])} onError={(e) => { e.currentTarget.style.display = 'none' }} />
  }
  return (
    <div className={cn('rounded-full flex items-center justify-center font-bold text-white shadow mx-auto', dims[size])}
      style={{ background: `linear-gradient(135deg, var(--primary), var(--secondary))` }}>
      {initials}
    </div>
  )
}

// ── Fireworks particle effect ──
function FireworksBg({ active }: { active: boolean }) {
  if (!active) return null
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden">
      {Array.from({ length: 30 }).map((_, i) => {
        const colors = ['#FFD700','#FF6B6B','#4F6EF7','#22C55E','#FF9500','#E879F9','#06B6D4']
        const cx = 20 + Math.random() * 60
        const cy = 20 + Math.random() * 60
        return (
          <div key={i} className="absolute w-1 h-1 rounded-full"
            style={{
              backgroundColor: colors[i % colors.length],
              left: `${cx}%`, top: `${cy}%`,
              animation: `firework ${1 + Math.random() * 2}s ease-out ${Math.random() * 2}s infinite`,
            }} />
        )
      })}
    </div>
  )
}

// ── Danmaku bullet screen ──
function Danmaku({ person }: { person: Record<string, unknown> }) {
  const name = person.name as string
  const sig = person.signature as string || ''
  const msgs = [
    `🏆 ${name} 登顶榜首！`, `${name} 业绩第一！`, `🔥 ${name} 势不可挡！`,
    `💎 ${name} 遥遥领先！`, `⚡ ${name} 无人能敌！`, `🎯 ${name} 一骑绝尘！`,
    sig ? `「${sig}」— ${name}` : '',
  ].filter(Boolean)
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden z-20">
      {msgs.map((msg, i) => (
        <div key={i} className="absolute font-bold whitespace-nowrap rounded-lg bg-black/40 backdrop-blur text-[#FFD700]"
          style={{
            left: '100%', top: `${8 + (i % 4) * 22}%`,
            animation: `danmaku ${10 + i * 3}s linear ${i * 2}s infinite`,
            fontSize: `${18 - (i % 2) * 3}px`,
            padding: '6px 16px',
            fontWeight: 800,
          }}>
          {msg}
        </div>
      ))}
    </div>
  )
}

// ── Podium avatar with gold/silver/bronze spinning frame ──
function PodiumAvatar({ person, rank }: { person: Record<string, unknown>; rank: number }) {
  const gradients = [
    'from-yellow-300 via-amber-400 to-yellow-500',
    'from-gray-200 via-slate-300 to-gray-400',
    'from-orange-300 via-amber-400 to-orange-500',
  ]
  const glows = [
    '0 0 40px rgba(255,215,0,0.7), 0 0 80px rgba(255,215,0,0.3), 0 0 120px rgba(255,215,0,0.15)',
    '0 0 25px rgba(192,192,192,0.5), 0 0 50px rgba(192,192,192,0.2)',
    '0 0 25px rgba(205,127,50,0.5), 0 0 50px rgba(205,127,50,0.2)',
  ]
  return (
    <div className="flex flex-col items-center" style={{ animation: `podiumFloat ${4 + rank * 1}s ease-in-out infinite` }}>
      <div className="relative">
        {/* Outer glow */}
        <div className="absolute -inset-4 rounded-full" style={{ boxShadow: glows[rank] }} />
        {/* Spinning ring */}
        <div className={cn('absolute -inset-2 rounded-full bg-gradient-to-r animate-spin opacity-80', gradients[rank])}
          style={{ animationDuration: `${3 + rank}s`, filter: 'blur(2px)' }} />
        <div className={cn('absolute -inset-1.5 rounded-full bg-gradient-to-r animate-spin', gradients[rank])}
          style={{ animationDuration: `${2 + rank * 0.5}s`, animationDirection: 'reverse' }} />
        {/* Avatar */}
        <div className="relative z-10">
          <Avatar name={person.name as string} avatar={person.avatar as string} size="xl" />
        </div>
      </div>
      <div className={cn('font-bold mt-2 text-center', rank === 0 && 'shimmer-text text-lg')}>
        {person.name as string}
      </div>
      {person.signature ? <div className="text-[10px] text-[var(--muted-foreground)] mt-0.5 italic">「{String(person.signature)}」</div> : null}
      <div className="text-sm font-semibold text-[var(--primary)] mt-1">{fmt(person.revenue as number)}</div>
    </div>
  )
}

export default function LeaderboardPage() {
  const [tab, setTab] = useState<'personal' | 'team' | 'monthly'>('personal')
  const { data: pData } = useQuery({ queryKey: ['ranking-personal'], queryFn: () => rankingApi.personal() })
  const { data: tData } = useQuery({ queryKey: ['ranking-team'], queryFn: () => rankingApi.team() })
  const { data: mData } = useQuery({ queryKey: ['ranking-monthly'], queryFn: () => rankingApi.monthly() })

  const personal = (pData?.data || []) as Array<Record<string, unknown>>
  const teams = (tData?.data || []) as Array<Record<string, unknown>>
  const monthly = (mData?.data || []) as Array<Record<string, unknown>>
  const activeList = tab === 'personal' ? personal : tab === 'monthly' ? monthly : personal
  const top3 = activeList.slice(0, 3)
  const rest = activeList.slice(3)
  const hasLeader = top3.length >= 3

  return (
    <div className="p-6 space-y-6 h-full overflow-y-auto">
      <style>{`
        @keyframes podiumFloat { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-10px); } }
        @keyframes firework { 0% { transform: scale(0) translate(0,0); opacity: 1; } 100% { transform: scale(4) translate(${10-Math.random()*20}px, ${10-Math.random()*20}px); opacity: 0; } }
        @keyframes danmaku { 0% { left: 100%; } 100% { left: -120%; } }
        @keyframes shimmer { 0% { background-position: -200% center; } 100% { background-position: 200% center; } }
        .shimmer-text { background: linear-gradient(90deg, #FFD700 0%, #FFF 40%, #FFD700 60%, #FFF 100%); background-size: 300% auto; -webkit-background-clip: text; -webkit-text-fill-color: transparent; animation: shimmer 3s linear infinite; font-weight: 800; }
      `}</style>

      <div>
        <h1 className="text-2xl font-bold">业绩排行榜</h1>
        <div className="flex gap-2 mt-4">
          {[{ key: 'personal' as const, label: '个人排行', icon: Users },
            { key: 'team' as const, label: '小组排行', icon: Zap },
            { key: 'monthly' as const, label: '本月排行', icon: Calendar }].map(({ key, label, icon: Icon }) => (
            <button key={key} onClick={() => setTab(key)}
              className={cn('flex-1 py-3 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all',
                tab === key ? 'bg-[var(--primary)] text-white shadow-lg scale-105' : 'bg-[var(--card)] border border-[var(--border)] hover:bg-[var(--muted)] text-[var(--muted-foreground)]')}>
              <Icon size={16} />{label}
            </button>
          ))}
        </div>
      </div>

      {(tab === 'personal' || tab === 'monthly') ? (
        <>
          {/* ── Podium with fireworks ── */}
          {hasLeader && (
            <div className="relative rounded-3xl border-2 border-[#FFD700]/30 p-8 overflow-hidden">
              <FireworksBg active />
              {top3[0] && <Danmaku person={top3[0]} />}
              {/* Rank labels floating */}
              <div className="flex items-end justify-center gap-8 relative z-10">
                {/* 2nd */}
                <div className="flex-1 flex justify-center">
                  <PodiumAvatar person={top3[1]} rank={1} />
                </div>
                {/* 1st */}
                <div className="flex-1 flex justify-center -mt-4">
                  <PodiumAvatar person={top3[0]} rank={0} />
                </div>
                {/* 3rd */}
                <div className="flex-1 flex justify-center">
                  <PodiumAvatar person={top3[2]} rank={2} />
                </div>
              </div>
            </div>
          )}

          {/* ── Grid 4th+ ── */}
          {rest.length > 0 && (
            <div className="grid grid-cols-5 gap-3">
              {rest.map((u) => {
                const maxR = (activeList[0]?.revenue as number) || 1
                const barPct = Math.max(((u.revenue as number) / maxR) * 100, 2)
                return (
                  <div key={u.id as number} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-3 flex flex-col items-center text-center hover:shadow-md transition-all">
                    <Avatar name={u.name as string} avatar={u.avatar as string} size="md" />
                    <div className="font-medium text-xs mt-1.5">{u.name as string}</div>
                    {u.signature ? <div className="text-[9px] text-[var(--muted-foreground)] italic truncate max-w-full">「{String(u.signature)}」</div> : null}
                    <div className="text-[11px] font-bold text-[var(--primary)] mt-0.5">{fmt(u.revenue as number)}</div>
                    <div className="h-1 bg-[var(--muted)] rounded-full mt-1 w-full overflow-hidden">
                      <div className="h-full rounded-full bg-[var(--primary)] opacity-30" style={{ width: `${barPct}%` }} />
                    </div>
                    <div className="flex gap-2 mt-1 text-[9px] text-[var(--muted-foreground)]">
                      <span>{u.won_deals as number}单</span><span>{u.customer_count as number}客</span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      ) : (
        /* Team ranking */
        <div className="grid grid-cols-3 gap-4">
          {teams.map((t, i) => {
            const isLeader = i === 0
            const members = (t.members as string[]) || []
            return (
              <div key={t.team_id as number}
                className={cn('relative bg-[var(--card)] rounded-2xl border p-5 text-center transition-all',
                  isLeader && 'border-[#FFD700] shadow-[0_0_30px_rgba(255,215,0,0.3)]')}>
                {isLeader && <div className="absolute -top-2 left-1/2 -translate-x-1/2 bg-gradient-to-r from-yellow-400 to-amber-500 text-white text-xs font-bold px-3 py-0.5 rounded-full shadow-lg">冠军组</div>}
                <div className="bg-gradient-to-r from-[var(--primary)] to-[var(--secondary)] text-white rounded-xl py-2.5 px-4 mb-4 font-bold">{t.team_name as string}</div>
                <div className="flex justify-center flex-wrap gap-1.5 mb-4">
                  {members.slice(0, 12).map((m, mi) => (
                    <div key={mi} className="w-8 h-8 rounded-full bg-gradient-to-br from-[var(--primary)] to-[var(--secondary)] flex items-center justify-center text-white text-[10px] font-bold shadow">{m.slice(0, 2)}</div>
                  ))}
                </div>
                <div className="flex justify-around text-sm">
                  <div><div className="font-bold text-lg text-[var(--primary)]">{fmt(t.revenue as number)}</div><div className="text-[10px] text-[var(--muted-foreground)]">营收</div></div>
                  <div><div className="font-bold text-lg">{t.won_deals as number}</div><div className="text-[10px] text-[var(--muted-foreground)]">成交</div></div>
                  <div><div className="font-bold text-lg">{t.customer_count as number}</div><div className="text-[10px] text-[var(--muted-foreground)]">客户</div></div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
