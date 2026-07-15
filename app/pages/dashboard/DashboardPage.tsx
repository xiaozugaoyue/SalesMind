import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Circle, BookOpen, Phone, AlertTriangle, Plus, Trash2, X, Pencil, TrendingUp, DollarSign, Package, PhoneCall, UserPlus, ChevronRight, Target, Flag, Save } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { myDashboardApi, dailyApi, analyticsApi, rankingApi } from '@/app/lib/api'
import { useAuthStore } from '@/app/stores/auth-store'

const MILESTONES = [25, 30, 40, 50, 60, 70]
const EMOJIS = ['💰', '💎', '🎉', '🎊', '✨', '🥇', '💵', '🎯']

function Fireworks({ pct }: { pct: number }) {
  return MILESTONES.filter(m => pct >= m).map(m => (
    <div key={m} className="absolute left-1/2 pointer-events-none z-20" style={{ bottom: `${m}%` }}>
      {EMOJIS.map((e, i) => {
        const a = (i / EMOJIS.length) * 360; const d = 30 + Math.random() * 50
        const bx = Math.cos(a * Math.PI / 180) * d * 0.4; const by = -(d * 0.6)
        const fx = Math.cos(a * Math.PI / 180) * d * 1.2; const fy = -(d * 0.2)
        return <span key={i} className="absolute text-base block" style={{ animation: `burst-out ${1000 + Math.random() * 800}ms ease-out ${i * 80}ms both`, '--bx': `${bx}px`, '--by': `${by}px`, '--fx': `${fx}px`, '--fy': `${fy}px`, left: 0, bottom: 0 } as React.CSSProperties}>{e}</span>
      })}
    </div>
  ))
}

function AnimatedBar({ pct }: { pct: number; milestones?: number[] }) {
  const [h, setH] = useState(0)
  useEffect(() => { setH(0); const t = setTimeout(() => setH(pct), 300); return () => clearTimeout(t) }, [pct])
  const color = h < 20 ? '#22C55E' : h < 40 ? '#4F6EF7' : h < 60 ? '#7C5CFC' : h < 80 ? '#F97316' : h < 97 ? '#EAB308' : '#FFD700'
  return <div className="absolute bottom-0 w-full rounded-full transition-all duration-[2000ms] ease-out" style={{ height: `${h}%`, background: `linear-gradient(to top, ${color}, ${color}44)`, boxShadow: `0 0 24px ${color}80` }} />
}

function CountUp({ v }: { v: number }) {
  const [n, setN] = useState(0)
  useEffect(() => {
    setN(0)
    const easeOut = (t: number) => 1 - Math.pow(1 - t, 3)
    const start = Date.now()
    const iv = setInterval(() => {
      const p = Math.min((Date.now() - start) / 800, 1)
      setN(Math.round(v * easeOut(p)))
      if (p >= 1) clearInterval(iv)
    }, 16)
    return () => clearInterval(iv)
  }, [v])
  return <span>¥{n.toLocaleString()}</span>
}

export default function DashboardPage() {
  const qc = useQueryClient(); const nav = useNavigate()
  const currentUser = useAuthStore((s) => s.user)
  const isAdmin = currentUser?.role === 'admin'
  const currentUserId = currentUser?.id
  const [isOrgWide, setIsOrgWide] = useState(isAdmin) // Admin defaults to org-wide view
  const dashUserId = isOrgWide ? 0 : (currentUserId ?? 1)

  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['my-dashboard', dashUserId], queryFn: () => myDashboardApi.all(dashUserId), staleTime: 0 })
  const { data: rankData } = useQuery({ queryKey: ['ranking-personal'], queryFn: () => rankingApi.personal(), staleTime: 0 })
  const { data: stageData } = useQuery({ queryKey: ['stage-goal-progress', dashUserId], queryFn: () => myDashboardApi.stageGoalProgress(dashUserId), staleTime: 0 })
  const { data: monthlyData } = useQuery({ queryKey: ['monthly-goal-progress', dashUserId], queryFn: () => myDashboardApi.monthlyGoalProgress(dashUserId), staleTime: 0 })
  const d = data?.data as Record<string, unknown> | undefined
  const [modal, setModal] = useState<string | null>(null)

  // Find current user's rank position
  const rankings = (rankData?.data || []) as Array<Record<string, unknown>>
  const myRank = rankings.findIndex((r: any) => r.id === currentUserId) + 1
  const totalRanked = rankings.length

  const doneMut = useMutation({ mutationFn: (id: number) => myDashboardApi.updateTodo(id, 'done'), onSuccess: () => qc.invalidateQueries({ queryKey: ['my-dashboard'] }) })
  const planMut = useMutation({ mutationFn: ({ id, d }: { id: number; d: number }) => myDashboardApi.updateWorkPlan(id, d), onSuccess: () => qc.invalidateQueries({ queryKey: ['my-dashboard'] }) })
  const delPlan = useMutation({ mutationFn: (id: number) => myDashboardApi.deleteWorkPlan(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['my-dashboard'] }) })
  const delTodo = useMutation({ mutationFn: (id: number) => myDashboardApi.deleteTodo(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['my-dashboard'] }) })
  const addTodo = useMutation({ mutationFn: (d: Record<string, string>) => myDashboardApi.createTodo({ title: d.title || '', importance: d.importance || '0', due_time: d.due_time || d.due || '' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['my-dashboard'] }) })
  const addPlan = useMutation({ mutationFn: (d: Record<string, string>) => myDashboardApi.createWorkPlan({ time_period: d.time || '', content: d.content || '', workload: d.workload || '' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['my-dashboard'] }) })

  if (isLoading) return (
    <div className="p-8 space-y-5 animate-pulse">
      <div className="h-8 w-48 bg-slate-200 dark:bg-slate-700 rounded-lg" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[1,2,3].map(i => <div key={i} className="h-28 bg-slate-100 dark:bg-slate-800 rounded-2xl" />)}
      </div>
      <div className="h-64 bg-slate-100 dark:bg-slate-800 rounded-2xl" />
    </div>
  )
  if (isError) return (
    <div className="flex flex-col items-center justify-center h-full gap-3 p-8">
      <div className="text-4xl">🔌</div>
      <h2 className="text-lg font-semibold">无法连接到服务器</h2>
      <p className="text-sm text-[var(--muted-foreground)] text-center max-w-xs">请检查网络连接或确认服务器 <code className="bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-xs">120.25.198.77</code> 是否正常运行</p>
      <p className="text-xs text-[var(--muted-foreground)] text-center max-w-sm break-all opacity-70">{error instanceof Error ? error.message : String(error)}</p>
      <button onClick={() => refetch()} className="mt-2 px-4 py-2 bg-blue-500 text-white rounded-xl text-sm font-medium hover:bg-blue-600 transition-colors">重试连接</button>
    </div>
  )
  if (!d) return (
    <div className="flex flex-col items-center justify-center h-full gap-3 p-8">
      <div className="text-4xl">📊</div>
      <h2 className="text-lg font-semibold">暂无数据</h2>
      <p className="text-sm text-[var(--muted-foreground)] text-center max-w-xs">还没有业绩数据，开始添加客户和报价吧</p>
      <button onClick={() => nav('/customers')} className="mt-2 px-4 py-2 bg-blue-500 text-white rounded-xl text-sm font-medium hover:bg-blue-600 transition-colors">前往客户管理</button>
    </div>
  )
  const c = d.commission as Record<string, unknown>
  const plans = (d.work_plans || []) as Array<Record<string, unknown>>
  const todos = (d.todos || []) as Array<Record<string, unknown>>
  const fus = (d.follow_ups || []) as Array<Record<string, unknown>>
  const lps = (d.learning || []) as Array<Record<string, unknown>>
  const tiers = (c?.tiers || []) as Array<{ threshold: number; rate: number }>
  const nt = c?.next_tier as Record<string, number> | undefined
  const barMax = (c?.bar_max as number) || 30000
  const pct = Math.min(((c?.total_monthly as number) || 0) / barMax * 100, 100)
  const planDone = plans.filter(p => Number(p.done) >= parseFloat(String(p.workload).replace('小时', '') || '1')).length
  const todoDone = todos.filter(t => t.status === 'done').length
  const urgentTodos = todos.filter(t => Number(t.importance) >= 3 && t.status !== 'done')

  return (
    <div className="p-6 space-y-4 h-full overflow-y-auto">
      <style>{`
        @keyframes in { from { opacity:0; transform:translateY(12px) } }
        .in { animation: in .5s cubic-bezier(.16,1,.3,1) both }
        .bento { transition: transform .25s cubic-bezier(.16,1,.3,1), box-shadow .25s cubic-bezier(.16,1,.3,1), border-color .25s cubic-bezier(.16,1,.3,1) }
        .bento:hover { transform: translateY(-3px); box-shadow: 0 12px 40px rgba(0,0,0,.1), inset 0 0 28px color-mix(in srgb, var(--primary) 12%, transparent); border-color: color-mix(in srgb, var(--primary) 35%, var(--glass-border)) }
        .bento:active { transform: scale(.98) }
        @keyframes burst-out { 0% { transform: translate(0,0) scale(0); opacity:1 } 30% { transform: translate(var(--bx), var(--by)) scale(1.5); opacity:1 } 70% { transform: translate(var(--fx), var(--fy)) scale(1); opacity:0.8 } 100% { transform: translate(var(--fx), 80px) scale(0.3); opacity:0 } }
        @keyframes shake-gentle { 0%,100% { transform: translateX(0) } 25% { transform: translateX(1px) } 75% { transform: translateX(-1px) } }
        @keyframes shake-medium { 0%,100% { transform: translateX(0) } 15% { transform: translateX(2px) } 30% { transform: translateX(-2px) } 45% { transform: translateX(1px) } 60% { transform: translateX(-1px) } 75% { transform: translateX(0.5px) } }
        @keyframes shake-strong { 0%,100% { transform: translateX(0) } 10% { transform: translateX(3px) } 20% { transform: translateX(-3px) } 30% { transform: translateX(2px) } 40% { transform: translateX(-2px) } 50% { transform: translateX(1.5px) } 60% { transform: translateX(-1.5px) } 70% { transform: translateX(1px) } 80% { transform: translateX(-0.5px) } }
        @keyframes slide-out-left { 0% { transform: translateX(0); opacity:1; max-height:40px } 100% { transform: translateX(-100%); opacity:0; max-height:0; margin:0; padding:0 } }
        .slide-out { animation: slide-out-left .4s ease-in forwards; overflow:hidden }
      `}</style>

      {/* Header */}
      <div className="in flex items-center justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight">早上好，{(d.user as Record<string,string>)?.name}</h1>
            {myRank > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-gradient-to-r from-amber-400 to-orange-500 text-white shadow-sm">
                🏆 本月第 {myRank} 名 / {totalRanked} 人
              </span>
            )}
          </div>
          <QuoteCarousel />
        </div>
        {/* Admin-only org-wide toggle */}
        {isAdmin && (
          <div className="flex items-center bg-[var(--muted)] rounded-xl p-0.5 shrink-0 ml-4">
            <button
              onClick={() => setIsOrgWide(false)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${!isOrgWide ? 'glass text-[var(--foreground)] shadow-sm' : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}
            >
              👤 我的
            </button>
            <button
              onClick={() => setIsOrgWide(true)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${isOrgWide ? 'glass text-[var(--foreground)] shadow-sm' : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'}`}
            >
              🏢 全公司
            </button>
          </div>
        )}
      </div>

      {/* ── BENTO GRID ── */}
      <div className="grid grid-cols-4 gap-3">
        {/* Commission - 2 cols */}
        <div className="bento col-span-2 glass rounded-2xl border border-amber-200/60 dark:border-amber-800/30 p-5 cursor-pointer in relative overflow-hidden shadow-[0_4px_24px_-8px_rgba(245,158,11,0.15)]" style={{ animationDelay: '0.05s' }} onClick={() => setModal('commission')}>
          <div className="absolute top-0 right-0 w-48 h-48 bg-gradient-to-bl from-amber-400/8 via-amber-500/5 to-transparent rounded-full -translate-y-1/2 translate-x-1/4" />
          <div className="absolute bottom-2 left-4 text-5xl opacity-[0.04] select-none pointer-events-none">💰</div>
          <div className="relative flex gap-6 h-full">
            {/* LEFT: 3-col number grid */}
            <div className="flex-1 grid grid-cols-3 gap-x-3 gap-y-2">
              <div className="space-y-0.5"><p className="text-[10px] text-amber-600/70 dark:text-amber-400/60 uppercase tracking-wider font-medium">💰 月租总额</p><p className="text-2xl font-bold tracking-tight text-amber-700 dark:text-amber-300"><CountUp v={(c?.total_monthly as number) || 0} /></p></div>
              <div className="space-y-0.5"><p className="text-[10px] text-emerald-600/70 dark:text-emerald-400/60 uppercase tracking-wider font-medium">💵 当前提成</p><p className="text-2xl font-bold tracking-tight text-emerald-600 dark:text-emerald-400"><CountUp v={(c?.total_commission as number) || 0} /></p></div>
              <div className="space-y-0.5"><p className="text-[10px] text-[var(--muted-foreground)] uppercase tracking-wider font-medium">🏆 档位</p><p className="text-2xl font-bold tracking-tight">{c?.current_rate as number || 25}<span className="text-sm text-[var(--muted-foreground)]">%</span></p></div>
              <div className="space-y-0.5"><p className="text-[10px] text-violet-600/70 dark:text-violet-400/60 uppercase tracking-wider font-medium">📊 预计总收入</p><p className="text-2xl font-bold tracking-tight text-violet-600 dark:text-violet-400"><CountUp v={(c?.expected_total as number) || 0} /></p></div>
              <div className="space-y-0.5"><p className="text-[10px] text-orange-600/70 dark:text-orange-400/60 uppercase tracking-wider font-medium">🎯 本月待成交</p><p className="text-2xl font-bold tracking-tight text-orange-500"><CountUp v={(c?.estimated_pipeline as number) || 0} /></p></div>
            </div>
            {/* RIGHT: progress bar + tiers */}
            <div className="shrink-0 flex items-center gap-3">
              <div className="relative w-5 h-full min-h-[120px] bg-amber-100/50 dark:bg-amber-950/50 rounded-full ring-1 ring-inset ring-amber-200/60 dark:ring-amber-800/30 overflow-visible">
                <AnimatedBar pct={pct} /><Fireworks pct={(c?.current_rate as number) || 25} />
                {[...tiers].reverse().map(t => {
                  const posPct = barMax > 0 ? (t.threshold / barMax * 100) : 0
                  const reached = ((c?.total_monthly as number) || 0) >= t.threshold
                  return (
                    <div key={t.threshold} className="absolute left-0 w-full flex items-center gap-1.5" style={{ bottom: `${Math.min(posPct, 100)}%`, height: 0 }}>
                      <div className={cn('w-1.5 h-1.5 rounded-full -translate-x-[calc(50%+2px)]', reached ? 'bg-amber-500 shadow-[0_0_6px_#f59e0b]' : 'bg-[var(--border)]')} />
                    </div>
                  )
                })}
              </div>
              <div className="relative h-full min-h-[120px] text-[10px] text-[var(--muted-foreground)] w-7">
                {[...tiers].reverse().map(t => {
                  const labelPct = barMax > 0 ? (t.threshold / barMax * 100) : 0
                  return (
                    <span key={t.threshold}
                      className={cn('absolute right-0', (c?.total_monthly as number) >= t.threshold ? 'font-bold text-amber-600 dark:text-amber-400' : '')}
                      style={{ bottom: `${Math.min(labelPct, 100)}%`, transform: 'translateY(50%)' }}>
                      {t.rate}%
                    </span>
                  )
                })}
              </div>
            </div>
          </div>
          {nt && <div className="relative mt-4 pt-3 border-t border-amber-200/60 dark:border-amber-800/30 text-[11px] text-[var(--muted-foreground)] flex items-center gap-1">
            距下一档 <span className="font-bold text-amber-600 dark:text-amber-400">{nt.rate}%</span> 还需 <span className="font-bold text-[var(--foreground)]">¥{Number(nt.diff).toLocaleString()}</span>，达标可增收 <span className="font-bold text-emerald-500">+¥{Number(nt.extra).toLocaleString()}</span>
          </div>}
        </div>

        {/* Today Progress */}
        <TodayProgressCard userId={dashUserId} />

        {/* Todos */}
        <TodoCard todos={todos} todoDone={todoDone} setModal={setModal} doneMut={doneMut} />

        {/* Follow-ups */}
        <div className="bento glass rounded-2xl border border-[var(--border)] p-4 cursor-pointer in relative overflow-hidden" style={{ animationDelay: '0.2s' }} onClick={() => setModal('followup')}>
          {fus.length > 0 && <div className="absolute top-0 right-0 w-16 h-16 bg-violet-500/10 rounded-full -translate-y-1/2 translate-x-1/2" />}
          <div className="flex items-center gap-2 mb-3 relative">
            <div className="w-7 h-7 rounded-lg bg-violet-50 dark:bg-violet-950 flex items-center justify-center"><Phone size={14} className="text-violet-500" /></div>
            <span className="text-xs font-semibold text-[var(--muted-foreground)] uppercase tracking-wider">待跟进客户</span>
            {fus.length > 0 && <span className="ml-auto w-5 h-5 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">{fus.length}</span>}
          </div>
          {fus.length === 0 ? <span className="text-[11px] text-[var(--muted-foreground)]">全部已跟进 ✓</span> : (
            <div className="space-y-1.5">
              {fus.slice(0, 3).map((f: any) => (
                <div key={f.id} className="flex items-center gap-2 text-xs cursor-pointer hover:bg-[var(--muted)] rounded-lg p-1 -mx-1" onClick={e => { e.stopPropagation(); nav(`/customers?customer=${f.customer_id}`) }}>
                  <div className="w-6 h-6 rounded-full bg-gradient-to-br from-[var(--primary)] to-[var(--secondary)] flex items-center justify-center text-white text-[9px] font-bold shrink-0">{(f.customer_name as string).slice(0,2)}</div>
                  <span className="truncate flex-1">{f.customer_name as string}</span>
                  <span className={cn('text-[9px] px-1 py-0.5 rounded', f.grade==='A'?'bg-green-100 text-green-700':'bg-blue-100 text-blue-700')}>{f.grade as string}</span>
                  <ChevronRight size={10} className="text-[var(--border)]" />
                </div>
              ))}
              {fus.length > 3 && <div className="text-[10px] text-[var(--muted-foreground)] pl-8">+{fus.length - 3} 位更多...</div>}
            </div>
          )}
        </div>

        {/* Daily Knowledge */}
        <DailyKnowledgeCard />

        {/* Stage Goal */}
        <StageGoalCard stageData={stageData} setModal={setModal} />

        {/* Monthly Goal */}
        <MonthlyGoalCard monthlyData={monthlyData} />
      </div>

      {/* ── MODALS ── */}
      {modal && <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm flex items-center justify-center in" onClick={() => setModal(null)}>
        <div className="glass rounded-3xl w-full max-w-lg max-h-[80vh] shadow-2xl border border-[var(--border)] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
          <div className="flex items-center justify-between p-5 border-b border-[var(--border)]">
            <h2 className="font-bold text-lg">{modal === 'commission' ? '提成绩效' : modal === 'plan' ? '今日工作' : modal === 'todo' ? '待办事项' : modal === 'followup' ? '待跟进客户' : modal === 'stagegoal' ? '阶段目标设置' : '学习成长'}</h2>
            <button onClick={() => setModal(null)} className="p-2 rounded-xl hover:bg-[var(--muted)] transition-colors"><X size={18} /></button>
          </div>
          <div className="flex-1 overflow-y-auto p-5 space-y-3">
            {modal === 'commission' && <CommDetail c={c} tiers={tiers} pct={pct} nt={nt} />}
            {modal === 'plan' && <PlanDet plans={plans} planMut={planMut} delPlan={delPlan} addPlan={addPlan} />}
            {modal === 'todo' && <TodoDet todos={todos} doneMut={doneMut} delTodo={delTodo} addTodo={addTodo} />}
            {modal === 'followup' && <FupDet fus={fus} close={() => setModal(null)} nav={nav} />}
            {modal === 'learning' && <LrnDet lps={lps} />}
            {modal === 'stagegoal' && <StageGoalDet onClose={() => setModal(null)} userId={dashUserId} />}
          </div>
        </div>
      </div>}
    </div>
  )
}

// ── Quote Carousel ──
function QuoteCarousel() {
  const { data } = useQuery({ queryKey: ['quotes'], queryFn: () => dailyApi.quotes(), refetchInterval: 30000 })
  const quotes = (data?.data || []) as string[]
  const [idx, setIdx] = useState(0)
  useEffect(() => { if (quotes.length === 0) return; const i = setInterval(() => setIdx(p => (p + 1) % quotes.length), 4000); return () => clearInterval(i) }, [quotes.length])
  if (quotes.length === 0) return <p className="text-sm text-[var(--muted-foreground)] mt-0.5">六期正常提成 · 三期减半 · 破价减半</p>
  return (
    <div className="relative h-6 overflow-hidden mt-0.5">
      {quotes.map((q, i) => (
        <p key={i} className="text-sm text-[var(--muted-foreground)] absolute inset-0 transition-all duration-500 flex items-center"
          style={{ opacity: i === idx ? 1 : 0, transform: `translateY(${(i - idx) * 20}px)` }}>{q}</p>
      ))}
    </div>
  )
}

// ── Daily Knowledge Card ──
function DailyKnowledgeCard() {
  const { data } = useQuery({ queryKey: ['daily-knowledge'], queryFn: () => dailyApi.knowledge() })
  const items = (data?.data || []) as Array<Record<string, unknown>>
  return (
    <div className="bento glass rounded-2xl border border-[var(--border)] p-4 cursor-pointer in" style={{ animationDelay: '0.25s' }} onClick={() => {}}>
      <div className="flex items-center gap-2 mb-3">
        <div className="w-7 h-7 rounded-lg bg-amber-50 dark:bg-amber-950 flex items-center justify-center"><BookOpen size={14} className="text-amber-500" /></div>
        <span className="text-xs font-semibold text-[var(--muted-foreground)] uppercase tracking-wider">每日知识</span>
        <span className="ml-auto text-[10px] text-amber-500 font-medium">{items.length} 条</span>
      </div>
      <div className="space-y-2 max-h-[180px] overflow-y-auto">
        {items.slice(0, 5).map((item, i) => (
          <div key={i} className="text-[11px] leading-relaxed">
            <div className="flex items-center gap-1 mb-0.5">
              <span className="text-xs px-1 py-0 rounded bg-amber-100 dark:bg-amber-900 text-amber-700 dark:text-amber-300">{item.category as string}</span>
              <span className="text-[10px] text-[var(--muted-foreground)]">{item.source as string}</span>
            </div>
            <p className="font-medium text-[var(--foreground)] mb-0.5">{item.title as string}</p>
            <p className="text-[var(--muted-foreground)] line-clamp-2">{item.content as string}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Progress bar helper ──
function GoalBar({ label, actual, target, color, unit }: { label: string; actual: number; target: number; color: string; unit?: string }) {
  const pct = target > 0 ? Math.min(Math.round((actual / target) * 100), 100) : 0
  const u = unit || ''
  const fmt = (n: number) => n >= 10000 ? `${(n/10000).toFixed(1)}w` : n >= 1000 ? `${(n/1000).toFixed(1)}k` : String(n)
  return (
    <div className="space-y-1">
      <div className="flex justify-between items-baseline">
        <span className="text-[11px] font-medium text-[var(--foreground)]">{label}</span>
        <span className="text-[10px] tabular-nums">
          <span className="text-[var(--muted-foreground)]">{u}{fmt(actual)}</span>
          <span className="text-[var(--muted-foreground)]/40 mx-0.5">/</span>
          <span className="text-[var(--muted-foreground)]/60">{u}{fmt(target)}</span>
          <span className="ml-1.5 font-semibold" style={{ color }}>{pct}%</span>
        </span>
      </div>
      <div className="h-2 bg-[var(--muted)]/50 rounded-full overflow-hidden">
        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${color}, ${color}aa)` }} />
      </div>
    </div>
  )
}

// ── Stage Goal Card ──
function StageGoalCard({ stageData, setModal }: { stageData: any; setModal: (m: string) => void }) {
  const sp = (stageData?.data || {}) as Record<string, unknown>
  const has = sp.has_stage as boolean
  const targets = (sp.targets || {}) as Record<string, number>
  const actual = (sp.actual || {}) as Record<string, number>

  return (
    <div className="bento glass rounded-2xl border border-[var(--border)] p-3 cursor-pointer in relative overflow-hidden" style={{ animationDelay: '0.3s' }} onClick={() => setModal('stagegoal')}>
      <div className="flex items-center gap-1.5 mb-2.5">
        <div className="w-5 h-5 rounded-md bg-sky-500/10 flex items-center justify-center shrink-0">
          <Target size={11} className="text-sky-500" />
        </div>
        <span className="text-[11px] font-bold text-[var(--foreground)]">阶段目标</span>
        {has ? (
          <span className="ml-auto text-[10px] text-sky-500 font-semibold whitespace-nowrap">{sp.start_day}-{sp.end_day}日</span>
        ) : (
          <span className="ml-auto text-[10px] text-amber-500 font-medium">点击设置</span>
        )}
      </div>
      {!has ? (
        <p className="text-[11px] text-[var(--muted-foreground)] leading-relaxed">设置每月4个阶段的业绩目标，自动追踪进度</p>
      ) : (
        <div className="space-y-2">
          <GoalBar label="业绩" actual={actual.revenue || 0} target={targets.revenue || 0} color="var(--primary)" unit="¥" />
          <GoalBar label="网销" actual={actual.online_new || 0} target={targets.online || 0} color="var(--secondary)" />
          <GoalBar label="电销" actual={actual.telesales_new || 0} target={targets.telesales || 0} color="#F97316" />
          <GoalBar label="沟通" actual={actual.effective_comm || 0} target={targets.effective_comm || 0} color="#22C55E" />
        </div>
      )}
    </div>
  )
}

// ── Monthly Goal Card ──
function MonthlyGoalCard({ monthlyData }: { monthlyData: any }) {
  const mp = (monthlyData?.data || {}) as Record<string, unknown>
  const targets = (mp.targets || {}) as Record<string, number>
  const actual = (mp.actual || {}) as Record<string, number>
  const hasTargets = (targets.revenue || 0) + (targets.online || 0) + (targets.telesales || 0) + (targets.effective_comm || 0) > 0

  return (
    <div className="bento glass rounded-2xl border border-[var(--border)] p-3 in relative overflow-hidden" style={{ animationDelay: '0.35s' }}>
      <div className="flex items-center gap-1.5 mb-2.5">
        <div className="w-5 h-5 rounded-md bg-violet-500/10 flex items-center justify-center shrink-0">
          <Flag size={11} className="text-violet-500" />
        </div>
        <span className="text-[11px] font-bold text-[var(--foreground)]">月度总目标</span>
        {hasTargets && <span className="ml-auto text-[10px] text-violet-500 font-semibold">{mp.month as string}</span>}
      </div>
      {!hasTargets ? (
        <p className="text-[11px] text-[var(--muted-foreground)] leading-relaxed">阶段目标汇总后将自动生成本月总进度</p>
      ) : (
        <div className="space-y-2">
          <GoalBar label="业绩" actual={actual.revenue || 0} target={targets.revenue || 0} color="var(--primary)" unit="¥" />
          <GoalBar label="网销" actual={actual.online_new || 0} target={targets.online || 0} color="var(--secondary)" />
          <GoalBar label="电销" actual={actual.telesales_new || 0} target={targets.telesales || 0} color="#F97316" />
          <GoalBar label="沟通" actual={actual.effective_comm || 0} target={targets.effective_comm || 0} color="#22C55E" />
        </div>
      )}
    </div>
  )
}

// ── Stage Goal Modal ──
function StageGoalDet({ onClose, userId }: { onClose: () => void; userId: number }) {
  const qc = useQueryClient()
  const today = new Date()
  const currentMonth = today.toISOString().slice(0, 7)
  const [month, setMonth] = useState(currentMonth)
  const { data, isLoading } = useQuery({
    queryKey: ['stage-goals', month, userId],
    queryFn: () => myDashboardApi.getStageGoals(month, userId),
  })
  const stages = ((data?.data as any)?.stages || []) as Array<Record<string, unknown>>
  const [editStages, setEditStages] = useState<Array<Record<string, unknown>>>([])

  useEffect(() => {
    if (stages.length > 0) {
      setEditStages(stages.map(s => ({ ...s })))
    }
  }, [stages.length, month])

  const saveMut = useMutation({
    mutationFn: () => myDashboardApi.saveStageGoals(editStages, month, userId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['stage-goals', month, userId] })
      qc.invalidateQueries({ queryKey: ['stage-goal-progress', userId] })
      qc.invalidateQueries({ queryKey: ['monthly-goal-progress', userId] })
      onClose()
    },
  })

  const updateStage = (idx: number, field: string, value: number) => {
    setEditStages(prev => {
      const next = [...prev]
      next[idx] = { ...next[idx], [field]: value }
      return next
    })
  }

  if (isLoading) return <div className="text-center py-8 text-sm text-[var(--muted-foreground)]">加载中...</div>

  const stageNames = ['第一周', '第二周', '第三周', '第四周']
  const inputCls = "w-full px-2 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs outline-none focus:ring-1 focus:ring-[var(--ring)] text-center"

  return (
    <div className="space-y-4">
      {/* Month picker */}
      <div className="flex items-center gap-3">
        <label className="text-xs font-medium text-[var(--muted-foreground)]">目标月份</label>
        <input type="month" value={month} onChange={e => setMonth(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-1 focus:ring-[var(--ring)]" />
      </div>

      {/* 4 stage sections */}
      <div className="grid grid-cols-2 gap-3">
        {editStages.map((s, i) => (
          <div key={i} className="p-3 rounded-xl border border-[var(--border)] bg-[var(--muted)]/30 space-y-2">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[var(--primary)] text-white text-[10px] font-bold flex items-center justify-center">{i + 1}</span>
              <span className="text-xs font-semibold">{stageNames[i]}</span>
            </div>

            {/* Date range */}
            <div className="flex items-center gap-1.5">
              <input type="number" min={1} max={31} value={s.start_day as number || 0}
                onChange={e => updateStage(i, 'start_day', Number(e.target.value))}
                className={inputCls} placeholder="起" />
              <span className="text-[10px] text-[var(--muted-foreground)]">至</span>
              <input type="number" min={1} max={31} value={s.end_day as number || 0}
                onChange={e => updateStage(i, 'end_day', Number(e.target.value))}
                className={inputCls} placeholder="止" />
              <span className="text-[10px] text-[var(--muted-foreground)]">日</span>
            </div>

            {/* Targets */}
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-[var(--muted-foreground)] w-10 shrink-0">业绩</span>
                <input type="number" min={0} value={s.revenue_target as number || 0}
                  onChange={e => updateStage(i, 'revenue_target', Number(e.target.value))}
                  className={inputCls} placeholder="¥目标" />
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-[var(--muted-foreground)] w-10 shrink-0">网销</span>
                <input type="number" min={0} value={s.online_target as number || 0}
                  onChange={e => updateStage(i, 'online_target', Number(e.target.value))}
                  className={inputCls} placeholder="网销新增" />
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-[var(--muted-foreground)] w-10 shrink-0">电销</span>
                <input type="number" min={0} value={s.telesales_target as number || 0}
                  onChange={e => updateStage(i, 'telesales_target', Number(e.target.value))}
                  className={inputCls} placeholder="电销新增" />
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-[var(--muted-foreground)] w-10 shrink-0">沟通</span>
                <input type="number" min={0} value={s.effective_comm_target as number || 0}
                  onChange={e => updateStage(i, 'effective_comm_target', Number(e.target.value))}
                  className={inputCls} placeholder="有效沟通" />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Monthly totals preview */}
      {editStages.length > 0 && (
        <div className="p-3 rounded-xl bg-violet-50 dark:bg-violet-950/50 border border-violet-200 dark:border-violet-900">
          <div className="text-xs font-semibold text-violet-600 dark:text-violet-400 mb-2">📊 本月目标汇总</div>
          <div className="grid grid-cols-4 gap-2 text-center">
            <div>
              <div className="text-sm font-bold text-violet-700 dark:text-violet-300">¥{editStages.reduce((sum, s) => sum + (Number(s.revenue_target) || 0), 0).toLocaleString()}</div>
              <div className="text-[9px] text-[var(--muted-foreground)]">总业绩</div>
            </div>
            <div>
              <div className="text-sm font-bold text-violet-700 dark:text-violet-300">{editStages.reduce((sum, s) => sum + (Number(s.online_target) || 0), 0)}</div>
              <div className="text-[9px] text-[var(--muted-foreground)]">网销新增</div>
            </div>
            <div>
              <div className="text-sm font-bold text-violet-700 dark:text-violet-300">{editStages.reduce((sum, s) => sum + (Number(s.telesales_target) || 0), 0)}</div>
              <div className="text-[9px] text-[var(--muted-foreground)]">电销新增</div>
            </div>
            <div>
              <div className="text-sm font-bold text-violet-700 dark:text-violet-300">{editStages.reduce((sum, s) => sum + (Number(s.effective_comm_target) || 0), 0)}</div>
              <div className="text-[9px] text-[var(--muted-foreground)]">有效沟通</div>
            </div>
          </div>
        </div>
      )}

      <button
        onClick={() => saveMut.mutate()}
        disabled={saveMut.isPending}
        className="w-full py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2"
      >
        <Save size={16} />
        {saveMut.isPending ? '保存中...' : '保存阶段目标'}
      </button>
    </div>
  )
}

// ── Detail Panels ──

function CommDetail({ c, tiers, pct, nt }: any) {
  const tm = (c?.total_monthly as number) || 0
  const barMax = (c?.bar_max as number) || 30000
  return <>
    <div className="flex gap-4 mb-4">
      <div className="relative w-5 h-32 bg-[var(--muted)] rounded-full ring-1 ring-inset ring-black/5 shrink-0 overflow-visible">
        <AnimatedBar pct={pct} />
        <Fireworks pct={(c?.current_rate as number) || 25} />
        {/* Tier markers */}
        {[...tiers].reverse().map((t: any) => {
          const posPct = barMax > 0 ? (t.threshold / barMax * 100) : 0
          const reached = tm >= t.threshold
          return (
            <div key={t.threshold} className="absolute left-0 w-full flex items-center gap-1.5" style={{ bottom: `${Math.min(posPct, 100)}%`, height: 0 }}>
              <div className={cn('w-1.5 h-1.5 rounded-full -translate-x-[calc(50%+2px)]', reached ? 'bg-[var(--primary)] shadow-[0_0_6px_var(--primary)]' : 'bg-[var(--border)]')} />
            </div>
          )
        })}
      </div>
      <div className="flex-1 space-y-2 text-sm">
        <div className="flex justify-between"><span className="text-[var(--muted-foreground)]">月租总额</span><span className="font-bold"><CountUp v={tm} /></span></div>
        <div className="flex justify-between"><span className="text-[var(--muted-foreground)]">当前提成</span><span className="font-bold text-green-500"><CountUp v={(c?.total_commission as number) || 0} /></span></div>
        <div className="flex justify-between"><span className="text-[var(--muted-foreground)]">预计总收入</span><span className="font-bold text-[var(--secondary)]"><CountUp v={(c?.expected_total as number) || 0} /></span></div>
      </div>
    </div>
    <div className="space-y-1">
      {[...tiers].reverse().map((t: any) => (
        <div key={t.threshold} className="flex items-center justify-between text-xs py-2 px-3 rounded-xl" style={{ backgroundColor: tm >= t.threshold ? 'color-mix(in srgb, var(--primary) 12%, transparent)' : 'transparent' }}>
          <span className={tm >= t.threshold ? 'font-bold' : ''}>{t.rate}%</span>
          <span className="text-[var(--muted-foreground)]">{t.threshold === 0 ? '起始' : `≥ ¥${Number(t.threshold).toLocaleString()}`}</span>
          {tm >= t.threshold && <CheckCircle2 size={14} className="text-green-500" />}
        </div>
      ))}
    </div>
    {nt && <div className="text-sm text-center p-3 bg-[var(--accent)] rounded-xl">离 <b>{nt.rate}%</b> 档差 <b>¥{Number(nt.diff).toLocaleString()}</b> → <b className="text-green-500">+¥{Number(nt.extra).toLocaleString()}</b></div>}
  </>
}

function PlanDet({ plans, planMut, delPlan, addPlan }: any) {
  return <>{plans.map((p: any) => { const max=parseFloat(String(p.workload).replace('小时','')||'1'); const d=Number(p.done)
    return <div key={p.id} className="flex items-center gap-3 text-sm py-2 px-3 rounded-xl hover:bg-[var(--muted)] cursor-pointer group" onClick={()=>planMut.mutate({id:p.id,d:d>=max?0:max})}>
      <div className={cn('w-6 h-6 rounded-lg flex items-center justify-center shrink-0',d>=max?'bg-emerald-100 text-emerald-600':'bg-[var(--muted)]')}>{d>=max?<CheckCircle2 size={15}/>:<Circle size={15}/>}</div>
      <div className="flex-1"><div className="font-medium">{p.content as string}</div><div className="text-xs text-[var(--muted-foreground)]">{p.time as string} · {p.workload as string}</div></div>
      <button onClick={e=>{e.stopPropagation();delPlan.mutate(p.id)}} className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-50 text-red-400"><Trash2 size={14}/></button>
    </div>})}
    <div className="pt-3 border-t border-[var(--border)]"><AddF onAdd={addPlan.mutate} fields={['time','content','workload']}/></div></>
}

// ── Today Progress Card ──
function TodayProgressCard({ userId }: { userId: number }) {
  const { data, refetch } = useQuery({ queryKey: ['today-progress', userId], queryFn: () => myDashboardApi.todayProgress(userId), staleTime: 0 })
  const [editingCalls, setEditingCalls] = useState(false)
  const [callsVal, setCallsVal] = useState(0)
  const p = (data?.data || {}) as Record<string, unknown>

  const handleSaveCalls = async () => {
    await myDashboardApi.updateDailyMetrics(callsVal)
    setEditingCalls(false)
    refetch()
  }

  const MiniStat = ({ icon, value, label, color }: { icon: React.ReactNode; value: string | number; label: string; color: string }) => (
    <div className="flex flex-col items-center justify-center py-2 px-1 rounded-xl bg-[var(--muted)]/40 hover:bg-[var(--muted)] transition-colors">
      <div className="text-lg mb-0.5" style={{ color }}>{icon}</div>
      <div className="text-sm font-bold tracking-tight">{value}</div>
      <div className="text-[9px] text-[var(--muted-foreground)] leading-tight text-center">{label}</div>
    </div>
  )

  return (
    <div className="bento glass rounded-2xl border border-[var(--border)] p-4 in" style={{ animationDelay: '0.1s' }}>
      <div className="flex items-center gap-2 mb-3">
        <div className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950 flex items-center justify-center"><TrendingUp size={14} className="text-emerald-500" /></div>
        <span className="text-xs font-semibold text-[var(--muted-foreground)] uppercase tracking-wider">今日工作进度</span>
      </div>

      {/* 6 stat grid */}
      <div className="grid grid-cols-3 gap-2 mb-2">
        <MiniStat icon={<UserPlus size={16} />} value={p.online_new as number ?? '-'} label="网销新增" color="var(--primary)" />
        <MiniStat icon={<PhoneCall size={16} />} value={p.telesales_new as number ?? '-'} label="电销新增" color="var(--secondary)" />
        <MiniStat icon={<DollarSign size={16} />} value={`¥${Number(p.today_revenue || 0).toLocaleString()}`} label="今日业绩" color="#F97316" />
        <MiniStat icon={<Package size={16} />} value={p.deal_orders as number ?? '-'} label="成交订单" color="#22C55E" />
        <MiniStat icon={<Package size={16} />} value={p.deal_units as number ?? '-'} label="成交台数" color="#EAB308" />
        <MiniStat icon={<CheckCircle2 size={16} />} value={p.effective_comm as number ?? '-'} label="有效沟通" color="#EF4444" />
      </div>

      {/* 2-min calls — manual entry */}
      <div className="flex items-center gap-2 py-1.5 px-3 rounded-xl bg-[var(--muted)]/40">
        <PhoneCall size={14} className="text-sky-500 shrink-0" />
        <span className="text-[10px] text-[var(--muted-foreground)]">2分钟通话</span>
        {editingCalls ? (
          <>
            <input type="number" min={0} className="w-14 px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--background)] text-xs text-center outline-none" value={callsVal} onChange={e => setCallsVal(Number(e.target.value))} autoFocus />
            <button onClick={handleSaveCalls} className="text-[10px] px-2 py-0.5 rounded bg-emerald-500 text-white font-medium">保存</button>
          </>
        ) : (
          <>
            <span className="font-bold text-sm text-sky-600">{p.two_min_calls as number ?? 0}</span>
            <button onClick={() => { setCallsVal(Number(p.two_min_calls) || 0); setEditingCalls(true) }} className="p-0.5 rounded hover:bg-[var(--border)] transition-colors"><Pencil size={10} className="text-[var(--muted-foreground)]" /></button>
          </>
        )}
      </div>
    </div>
  )
}

// ── Todo helpers ──
function useNow() {
  const [now, setNow] = useState(new Date())
  useEffect(() => { const i = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(i) }, [])
  return now
}

function todoIsDue(dueTime: string, now: Date): boolean {
  if (!dueTime) return false
  const [h, m] = dueTime.split(':').map(Number)
  if (isNaN(h) || isNaN(m)) return false
  return now.getHours() > h || (now.getHours() === h && now.getMinutes() >= m)
}

function shakeStyle(importance: number): React.CSSProperties {
  // Always shake when due — importance only controls intensity
  if (importance >= 5) return { animation: 'shake-strong 0.4s ease-in-out infinite' }
  if (importance >= 4) return { animation: 'shake-strong 0.6s ease-in-out infinite' }
  if (importance >= 3) return { animation: 'shake-medium 1s ease-in-out infinite' }
  if (importance >= 1) return { animation: 'shake-gentle 2s ease-in-out infinite' }
  return { animation: 'shake-gentle 3s ease-in-out infinite' }  // default gentle shake
}

function impBadge(importance: number) {
  if (importance >= 5) return <span className="text-[9px] px-1 py-0 rounded bg-red-100 text-red-700 font-bold">!!!</span>
  if (importance >= 4) return <span className="text-[9px] px-1 py-0 rounded bg-orange-100 text-orange-700 font-bold">!!</span>
  if (importance >= 3) return <span className="text-[9px] px-1 py-0 rounded bg-amber-100 text-amber-700">!</span>
  if (importance >= 1) return <span className="text-[9px] px-1 py-0 rounded bg-slate-100 text-slate-500">·</span>
  return null
}

// ── Todo Card (bento grid) ──
function TodoCard({ todos, todoDone, setModal, doneMut }: any) {
  const now = useNow()
  const [dismissing, setDismissing] = useState<Set<number>>(new Set())
  const pending = todos.filter((t: any) => t.status !== 'done')

  const handleDone = (e: React.MouseEvent, id: number) => {
    e.stopPropagation()
    setDismissing(prev => new Set([...prev, id]))
    setTimeout(() => { doneMut.mutate(id); setDismissing(prev => { const n = new Set(prev); n.delete(id); return n }) }, 400)
  }

  return (
    <div className="bento glass rounded-2xl border border-[var(--border)] p-4 cursor-pointer in" style={{ animationDelay: '0.15s' }} onClick={() => setModal('todo')}>
      <div className="flex items-center gap-2 mb-3">
        <div className="w-7 h-7 rounded-lg bg-amber-50 dark:bg-amber-950 flex items-center justify-center"><AlertTriangle size={14} className="text-amber-500" /></div>
        <span className="text-xs font-semibold text-[var(--muted-foreground)] uppercase tracking-wider">待办事项</span>
        <span className="ml-auto text-[10px] text-amber-500 font-medium">{todoDone}/{todos.length}</span>
      </div>
      <div className="space-y-0.5">
        {pending.length === 0 && <p className="text-[11px] text-[var(--muted-foreground)] text-center py-1">暂无待办</p>}
        {pending.slice(0, 4).map((t: any) => {
          const due = String(t.due || '')
          const isDue = todoIsDue(due, now)
          const imp = Number(t.importance) || 0
          const isDismissing = dismissing.has(t.id as number)
          return (
            <div key={t.id as number}
              className={cn(
                'flex items-center gap-1.5 text-[11px] py-0.5 px-1.5 rounded-md transition-all',
                isDismissing && 'slide-out',
                isDue ? 'bg-red-50/50 dark:bg-red-950/50' : ''
              )}
              style={isDue ? shakeStyle(imp) : undefined}>
              <button onClick={(e) => handleDone(e, t.id as number)}
                className="w-3.5 h-3.5 rounded border border-[var(--border)] flex items-center justify-center shrink-0 hover:bg-green-100 hover:border-green-400 transition-colors cursor-pointer">
              </button>
              <span className="truncate flex-1">{t.title as string}</span>
              {impBadge(imp)}
              {due && <span className={cn('text-[9px] shrink-0', isDue ? 'text-red-500 font-bold' : 'text-[var(--muted-foreground)]')}>{due}</span>}
            </div>
          )
        })}
        {pending.length > 4 && <div className="text-[10px] text-[var(--muted-foreground)] pl-5">+{pending.length - 4} 项更多...</div>}
      </div>
    </div>
  )
}

// ── Todo Modal ──
function TodoDet({ todos, doneMut, delTodo, addTodo }: any) {
  const [dismissing, setDismissing] = useState<Set<number>>(new Set())
  const [newTitle, setNewTitle] = useState('')
  const [newDue, setNewDue] = useState('')
  const [newImp, setNewImp] = useState(0)
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([])
  const [showHistory, setShowHistory] = useState(false)
  const now = useNow()
  const pending = todos.filter((t: any) => t.status !== 'done')

  useEffect(() => {
    myDashboardApi.todoHistory(30).then((r: any) => setHistory((r?.data || []) as Array<Record<string, unknown>>)).catch(() => {})
  }, [todos])

  const handleDone = (id: number) => {
    setDismissing(prev => new Set([...prev, id]))
    setTimeout(() => { doneMut.mutate(id); setDismissing(prev => { const n = new Set(prev); n.delete(id); return n }) }, 400)
  }

  const handleAdd = () => {
    if (!newTitle.trim()) return
    addTodo.mutate({ title: newTitle.trim(), due_time: newDue, importance: String(newImp) })
    setNewTitle(''); setNewDue(''); setNewImp(0)
  }

  return <>
    {/* Add form */}
    <div className="flex gap-2 mb-4">
      <input className="flex-1 px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" placeholder="待办内容" value={newTitle} onChange={e => setNewTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleAdd()} />
      <input type="time" className="w-20 px-2 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" value={newDue} onChange={e => setNewDue(e.target.value)} />
      <select className="w-18 px-1 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs outline-none" value={newImp} onChange={e => setNewImp(Number(e.target.value))}>
        <option value={0}>普通</option>
        <option value={1}>· 低</option>
        <option value={2}>··</option>
        <option value={3}>! 中</option>
        <option value={4}>!! 高</option>
        <option value={5}>!!! 紧急</option>
      </select>
      <button onClick={handleAdd} className="px-4 py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 shrink-0"><Plus size={16} /></button>
    </div>

    {/* Pending todos */}
    <div className="space-y-1 mb-4">
      {pending.length === 0 && <p className="text-sm text-[var(--muted-foreground)] text-center py-3">暂无待办事项</p>}
      {pending.map((t: any) => {
        const due = String(t.due || '')
        const isDue = todoIsDue(due, now)
        const imp = Number(t.importance) || 0
        const isDismissing = dismissing.has(t.id as number)
        return (
          <div key={t.id as number}
            className={cn('flex items-center gap-3 text-sm py-2.5 px-3 rounded-xl group transition-all',
              isDismissing && 'slide-out',
              isDue ? 'bg-red-50/50 dark:bg-red-950/50' : 'hover:bg-[var(--muted)]')}
            style={isDue ? shakeStyle(imp) : undefined}>
            <button onClick={() => handleDone(t.id as number)}
              className="w-5 h-5 rounded border border-[var(--border)] flex items-center justify-center shrink-0 hover:bg-green-100 hover:border-green-400 transition-colors cursor-pointer">
            </button>
            <span className="flex-1">{t.title as string}</span>
            {impBadge(imp)}
            {due && <span className={cn('text-xs', isDue ? 'text-red-500 font-bold' : 'text-[var(--muted-foreground)]')}>{due}</span>}
            <button onClick={e => { e.stopPropagation(); delTodo.mutate(t.id) }}
              className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-50 text-red-400 transition-opacity"><Trash2 size={14}/></button>
          </div>
        )
      })}
    </div>

    {/* Completed history */}
    <div className="border-t border-[var(--border)] pt-3">
      <button onClick={() => setShowHistory(!showHistory)}
        className="flex items-center gap-1.5 text-xs font-semibold text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors w-full">
        <CheckCircle2 size={14} className="text-green-500" />
        已完成事项 ({history.length})
        <span className="ml-auto text-[10px]">{showHistory ? '收起 ▲' : '展开 ▼'}</span>
      </button>
      {showHistory && (
        <div className="mt-2 space-y-1 max-h-[200px] overflow-y-auto">
          {history.length === 0 && <p className="text-xs text-[var(--muted-foreground)] text-center py-2">暂无记录</p>}
          {history.map((h: any) => (
            <div key={h.id} className="flex items-center gap-2 text-xs py-1.5 px-2 rounded-lg bg-[var(--muted)]/50">
              <CheckCircle2 size={12} className="text-green-500 shrink-0" />
              <span className="flex-1 line-through opacity-60">{h.title}</span>
              <span className="text-[10px] text-[var(--muted-foreground)]">{String(h.completed_at || '').slice(5, 16)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  </>
}

function FupDet({ fus, close, nav }: any) {
  const today = new Date().toISOString().slice(0,10)
  const overdue = fus.filter((f: any) => f.reminder_time && f.reminder_time < today)
  const todayList = fus.filter((f: any) => f.reminder_time && f.reminder_time >= today)
  return fus.length===0?<p className="text-sm text-[var(--muted-foreground)] text-center py-8">暂无待跟进客户</p>:(
    <div className="space-y-3">
      {overdue.length > 0 && <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950 border border-red-200"><div className="text-xs font-bold text-red-600 mb-2 flex items-center gap-1">⚠️ 已逾期 ({overdue.length})</div>{overdue.map((f:any)=>(<div key={f.id} className="flex items-center gap-3 text-sm py-2 px-3 rounded-xl bg-white/50 dark:bg-black/20 cursor-pointer hover:bg-red-100 mb-1" onClick={()=>{close();nav(`/customers?customer=${f.customer_id}`)}}><div className="w-9 h-9 rounded-full bg-red-400 flex items-center justify-center text-white text-xs font-bold">{(f.customer_name as string).slice(0,2)}</div><div className="flex-1"><div className="font-medium">{f.customer_name as string}</div><div className="text-xs text-red-500">{f.note as string}</div></div><span className={cn('text-xs px-2 py-0.5 rounded-md',f.grade==='A'?'bg-green-100 text-green-700':'bg-blue-100 text-blue-700')}>{f.grade as string}</span></div>))}</div>}
      {todayList.length > 0 && <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950 border border-amber-200"><div className="text-xs font-bold text-amber-600 mb-2 flex items-center gap-1">📅 今日跟进 ({todayList.length})</div>{todayList.map((f:any)=>(<div key={f.id} className="flex items-center gap-3 text-sm py-2 px-3 rounded-xl bg-white/50 dark:bg-black/20 cursor-pointer hover:bg-amber-100 mb-1" onClick={()=>{close();nav(`/customers?customer=${f.customer_id}`)}}><div className="w-9 h-9 rounded-full bg-gradient-to-br from-[var(--primary)] to-[var(--secondary)] flex items-center justify-center text-white text-xs font-bold">{(f.customer_name as string).slice(0,2)}</div><div className="flex-1"><div className="font-medium">{f.customer_name as string}</div><div className="text-xs text-[var(--muted-foreground)]">{f.note as string}</div></div><span className={cn('text-xs px-2 py-0.5 rounded-md',f.grade==='A'?'bg-green-100 text-green-700':'bg-blue-100 text-blue-700')}>{f.grade as string}</span></div>))}</div>}
    </div>
  )
}

function LrnDet({ lps }: any) {
  return <div className="space-y-3">{lps.map((p:any)=>(<div key={p.id} className="bg-[var(--muted)] rounded-xl p-3"><div className="flex items-center justify-between mb-2"><span className="text-sm font-medium">{p.title as string}</span><span className="text-xs px-2 py-0.5 rounded bg-[var(--background)] text-[var(--muted-foreground)]">{p.category as string}</span></div><div className="flex items-center gap-3"><div className="flex-1 h-2 bg-[var(--background)] dark:bg-black/30 rounded-full overflow-hidden"><div className="h-full bg-gradient-to-r from-sky-400 to-emerald-400 rounded-full" style={{width:`${p.progress}%`}}/></div><span className="text-sm font-bold text-sky-500">{p.progress as number}%</span></div><div className="text-xs text-[var(--muted-foreground)] mt-1">目标：{p.target as string}</div></div>))}</div>
}

function AddF({ onAdd, fields }: { onAdd: (d: Record<string, string>) => void; fields: string[] }) {
  const [vals, setVals] = useState<Record<string, string>>({})
  const submit = () => { if (vals[fields[0]]?.trim()) { onAdd(vals); setVals({}) } }
  return (
    <div className="flex gap-2">
      {fields.map(f => <input key={f} className="flex-1 px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" placeholder={f} value={vals[f] || ''} onChange={e => setVals({ ...vals, [f]: e.target.value })} onKeyDown={e => e.key === 'Enter' && submit()} />)}
      <button onClick={submit} className="px-4 py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 shrink-0"><Plus size={16} /></button>
    </div>
  )
}
