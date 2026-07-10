import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Users, TrendingUp, Target, DollarSign, UserPlus, BarChart3, ChevronDown, ChevronRight, Crown, Star, Zap, Activity, Filter } from 'lucide-react'
import { adminApi } from '@/app/lib/api'
import { cn } from '@/lib/utils'

const PERIODS = [
  { key: 'today', label: '今日' },
  { key: 'week', label: '本周' },
  { key: 'month', label: '本月' },
]

const GRADE_COLORS: Record<string, string> = {
  A: 'bg-emerald-500', B: 'bg-blue-500', C: 'bg-amber-500', D: 'bg-red-400',
}
const GRADE_LABELS: Record<string, string> = {
  A: '高意向', B: '有兴趣', C: '潜在', D: '无意向',
}

const ROLE_COLORS: Record<string, string> = {
  admin: 'bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-300',
  manager: 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300',
  sales: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
}
const ROLE_LABELS: Record<string, string> = {
  admin: '管理员', manager: '组长', sales: '销售',
}

const COLORS = ['#4F6EF7','#7C5CFC','#22C55E','#F97316','#EAB308','#EF4444','#06B6D4','#EC4899','#8B5CF6','#10B981']

export default function TeamDataPage() {
  const [period, setPeriod] = useState('month')
  const [expandedUser, setExpandedUser] = useState<number | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['team-performance', period],
    queryFn: () => adminApi.teamPerformance(period),
    refetchInterval: 30000,
  })

  const d = data?.data as Record<string, unknown> | undefined
  const members = (d?.members || []) as Array<Record<string, unknown>>
  const summary = d?.team_summary as Record<string, unknown> | undefined
  const funnel = d?.funnel as Record<string, unknown> | undefined
  const gradeDist = (d?.grade_distribution || []) as Array<Record<string, unknown>>
  const trend = (d?.trend || []) as Array<Record<string, unknown>>

  const maxRev = Math.max(...trend.map((t: any) => t.revenue || 0), 1)
  const maxCust = Math.max(...trend.map((t: any) => t.customers || 0), 1)
  const totalGrade = gradeDist.reduce((sum: number, g: any) => sum + (g.count || 0), 0)

  const activeMembers = members.filter((m: any) => (m.revenue || 0) > 0 || (m.new_customers || 0) > 0)
  const topMember = activeMembers[0]

  return (
    <div className="p-6 space-y-5 h-full overflow-y-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-cyan-500 flex items-center justify-center shadow-md">
              <Users size={18} className="text-white" />
            </span>
            团队数据
          </h1>
          <p className="text-sm text-[var(--muted-foreground)] mt-1">全团队业绩总览 · 成员排名 · 趋势分析</p>
        </div>

        {/* Period Tabs */}
        <div className="flex bg-[var(--muted)] rounded-xl p-1 gap-1">
          {PERIODS.map(p => (
            <button key={p.key} onClick={() => setPeriod(p.key)}
              className={cn('px-4 py-2 rounded-lg text-sm font-medium transition-all',
                period === p.key
                  ? 'bg-[var(--card)] text-[var(--foreground)] shadow-sm'
                  : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]')}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-5">
          <div className="grid grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-5 animate-pulse">
                <div className="h-4 bg-[var(--muted)] rounded w-20 mb-3" />
                <div className="h-8 bg-[var(--muted)] rounded w-28" />
              </div>
            ))}
          </div>
          <div className="h-64 bg-[var(--card)] rounded-2xl animate-pulse" />
        </div>
      ) : (
        <>
          {/* === OVERVIEW CARDS === */}
          <div className="grid grid-cols-4 gap-4">
            {[
              { label: `${PERIODS.find(p => p.key === period)!.label}总业绩`, value: `¥${((summary?.total_revenue as number) || 0).toLocaleString()}`, icon: DollarSign, color: '#22C55E', sub: `${summary?.total_deals || 0} 笔成交` },
              { label: '新增客户', value: (summary?.new_customers as number) || 0, icon: UserPlus, color: '#4F6EF7', sub: `共 ${summary?.active_members || 0} 名成员` },
              { label: 'TOP 成员', value: topMember ? (topMember.name as string) : '—', icon: Crown, color: '#F59E0B', sub: topMember ? `¥${((topMember.revenue as number) || 0).toLocaleString()}` : '暂无数据' },
              { label: '活跃成员', value: `${summary?.member_count || 0}/${summary?.active_members || 0}`, icon: Users, color: '#7C5CFC', sub: '有业绩 / 总人数' },
            ].map(card => (
              <div key={card.label}
                className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-5 hover:shadow-md transition-all relative overflow-hidden group">
                <div className="absolute top-0 right-0 w-20 h-20 rounded-bl-3xl opacity-10 group-hover:opacity-20 transition-opacity"
                  style={{ backgroundColor: card.color }} />
                <div className="flex items-center justify-between mb-3 relative">
                  <span className="text-sm text-[var(--muted-foreground)]">{card.label}</span>
                  <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ backgroundColor: card.color + '18' }}>
                    <card.icon size={17} style={{ color: card.color }} />
                  </div>
                </div>
                <div className="relative">
                  <div className="text-2xl font-bold">{card.value}</div>
                  <div className="text-[11px] text-[var(--muted-foreground)] mt-0.5">{card.sub}</div>
                </div>
              </div>
            ))}
          </div>

          {/* === FUNNEL + GRADE DISTRIBUTION === */}
          <div className="grid grid-cols-2 gap-5">
            {/* Funnel */}
            <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-6">
              <h2 className="font-semibold text-sm mb-4 flex items-center gap-2">
                <Filter size={16} className="text-[var(--primary)]" />
                转化漏斗
              </h2>
              <div className="space-y-3">
                {[
                  { label: '全部客户', value: funnel?.total || 0, color: '#4F6EF7', width: 100 },
                  { label: '新增线索', value: funnel?.new_leads || 0, color: '#7C5CFC', width: 80 },
                  { label: '对话中', value: funnel?.in_conversation || 0, color: '#F97316', width: 55 },
                  { label: '已成交', value: funnel?.won || 0, color: '#22C55E', width: 30 },
                ].map((stage, i) => (
                  <div key={stage.label}>
                    <div className="flex items-center justify-between mb-1 text-xs">
                      <span className="font-medium">{stage.label}</span>
                      <span className="font-bold" style={{ color: stage.color }}>{stage.value}</span>
                    </div>
                    <div className="h-2.5 bg-[var(--muted)] rounded-full overflow-hidden">
                      <div className="h-full rounded-full transition-all duration-700"
                        style={{
                          width: `${Math.max(((stage.value as number) / Math.max(funnel?.total as number || 1, 1)) * 100, 2)}%`,
                          backgroundColor: stage.color,
                          opacity: 0.7 + (0.3 * (4 - i) / 4),
                        }} />
                    </div>
                  </div>
                ))}
              </div>

              {/* Mini conversion rates */}
              <div className="mt-4 pt-4 border-t border-[var(--border)] grid grid-cols-3 gap-3">
                {[
                  { label: '线索→对话', from: funnel?.new_leads || 0, to: funnel?.in_conversation || 0 },
                  { label: '对话→成交', from: funnel?.in_conversation || 0, to: funnel?.won || 0 },
                  { label: '总体转化', from: funnel?.total || 0, to: funnel?.won || 0 },
                ].map(rate => (
                  <div key={rate.label} className="text-center">
                    <div className="text-[10px] text-[var(--muted-foreground)] mb-0.5">{rate.label}</div>
                    <div className="text-sm font-bold text-[var(--primary)]">
                      {rate.from > 0 ? Math.round((rate.to as number) / (rate.from as number) * 100) : 0}%
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Grade Distribution */}
            <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-6">
              <h2 className="font-semibold text-sm mb-4 flex items-center gap-2">
                <BarChart3 size={16} className="text-[var(--primary)]" />
                客户意向分布
              </h2>
              <div className="space-y-4">
                {gradeDist.map((g: any) => {
                  const pct = totalGrade > 0 ? ((g.count || 0) / totalGrade) * 100 : 0
                  return (
                    <div key={g.grade}>
                      <div className="flex items-center justify-between mb-1.5">
                        <div className="flex items-center gap-2">
                          <div className={cn('w-3 h-3 rounded-full', GRADE_COLORS[g.grade] || 'bg-gray-400')} />
                          <span className="text-sm font-medium">{g.grade}级 - {GRADE_LABELS[g.grade] || g.grade}</span>
                        </div>
                        <span className="text-sm font-bold">{g.count}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="flex-1 h-2 bg-[var(--muted)] rounded-full overflow-hidden">
                          <div className={cn('h-full rounded-full transition-all duration-700', GRADE_COLORS[g.grade] || 'bg-gray-400')}
                            style={{ width: `${Math.max(pct, 2)}%` }} />
                        </div>
                        <span className="text-[11px] text-[var(--muted-foreground)] w-10 text-right">{Math.round(pct)}%</span>
                      </div>
                    </div>
                  )
                })}
              </div>
              {gradeDist.length === 0 && (
                <p className="text-sm text-[var(--muted-foreground)] text-center py-8">暂无数据</p>
              )}
            </div>
          </div>

          {/* === TREND CHART === */}
          {trend.length > 0 && (
            <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-6">
              <h2 className="font-semibold text-sm mb-4 flex items-center gap-2">
                <Activity size={16} className="text-[var(--primary)]" />
                {PERIODS.find(p => p.key === period)!.label}趋势
              </h2>

              {/* Revenue bars */}
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
                      <div className="w-2 h-2 rounded-full bg-[var(--primary)]" />
                      业绩 (¥)
                    </span>
                    <span className="text-[11px] text-[var(--muted-foreground)]">
                      最高 ¥{maxRev.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex items-end gap-0.5 h-24">
                    {trend.map((t: any, i: number) => (
                      <div key={i} className="flex-1 flex flex-col items-center group relative h-full">
                        <div className="flex-1 w-full flex items-end">
                          <div className="w-full rounded-t-sm bg-gradient-to-t from-[var(--primary)] to-[#7C5CFC] hover:opacity-80 transition-all cursor-pointer min-h-[2px]"
                            style={{ height: `${Math.max((t.revenue / maxRev) * 100, 1)}%` }} />
                        </div>
                        {/* Tooltip */}
                        <div className="absolute -top-8 left-1/2 -translate-x-1/2 bg-[var(--foreground)] text-[var(--background)] text-[10px] px-2 py-0.5 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-10">
                          ¥{(t.revenue || 0).toLocaleString()}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Customer line */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-medium text-[var(--muted-foreground)] flex items-center gap-1.5">
                      <div className="w-2 h-2 rounded-full bg-emerald-500" />
                      新增客户
                    </span>
                  </div>
                  <div className="flex items-end gap-0.5 h-12">
                    {trend.map((t: any, i: number) => (
                      <div key={i} className="flex-1 flex flex-col items-center group relative h-full">
                        <div className="flex-1 w-full flex items-end">
                          <div className="w-full rounded-t-sm bg-gradient-to-t from-emerald-400 to-emerald-300 hover:opacity-80 transition-all cursor-pointer min-h-[2px]"
                            style={{ height: `${Math.max((t.customers / maxCust) * 100, 4)}%` }} />
                        </div>
                        <div className="absolute -top-6 left-1/2 -translate-x-1/2 bg-[var(--foreground)] text-[var(--background)] text-[10px] px-1.5 py-0.5 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none z-10">
                          {t.customers || 0}人
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Date labels */}
                <div className="flex gap-0.5">
                  {trend.filter((_: any, i: number) => {
                    // Show fewer labels for month view
                    if (trend.length > 15) return i % 7 === 0 || i === trend.length - 1
                    if (trend.length > 7) return i % 2 === 0
                    return true
                  }).map((_: any, i: number) => (
                    <span key={i} className="text-[9px] text-[var(--muted-foreground)] text-center" style={{ flex: trend.length > 15 ? 7 : trend.length > 7 ? 2 : 1 }}>
                      {period === 'today' ? '今天' : String(trend[i * (trend.length > 15 ? 7 : trend.length > 7 ? 2 : 1)]?.date || '').slice(5)}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* === MEMBER RANKING TABLE === */}
          <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] overflow-hidden">
            <div className="p-5 border-b border-[var(--border)]">
              <h2 className="font-semibold text-sm flex items-center gap-2">
                <Target size={16} className="text-[var(--primary)]" />
                成员业绩排名
                <span className="text-[11px] text-[var(--muted-foreground)] font-normal">
                  （按{PERIODS.find(p => p.key === period)!.label}业绩排序）
                </span>
              </h2>
            </div>

            {activeMembers.length === 0 ? (
              <div className="p-12 text-center text-[var(--muted-foreground)]">
                <BarChart3 size={40} className="mx-auto mb-3 opacity-20" />
                <p className="text-sm font-medium">暂无数据</p>
                <p className="text-xs mt-1">该时间段内还没有业绩记录</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                {/* Header Row */}
                <div className="grid grid-cols-[48px_1fr_100px_100px_100px_80px_120px_48px] gap-2 px-5 py-2.5 bg-[var(--muted)] text-[11px] font-medium text-[var(--muted-foreground)]">
                  <span className="text-center">#</span>
                  <span>成员</span>
                  <span className="text-right">业绩</span>
                  <span className="text-right">新增客户</span>
                  <span className="text-right">总客户</span>
                  <span className="text-right">成交</span>
                  <span className="text-right">客户分级</span>
                  <span />
                </div>

                {activeMembers.map((m: any, i: number) => {
                  const isExpanded = expandedUser === m.id
                  const maxMemberRev = (activeMembers[0]?.revenue as number) || 1
                  const revBarWidth = maxMemberRev > 0 ? Math.max(((m.revenue || 0) / maxMemberRev) * 100, 2) : 0
                  const color = COLORS[i % COLORS.length]
                  const gradeDist = m.grade_distribution as Record<string, number> || {}
                  const totalUserGrade = Object.values(gradeDist).reduce((s: number, c: number) => s + c, 0)

                  return (
                    <div key={m.id} className="border-b border-[var(--border)] last:border-0">
                      <div
                        className="grid grid-cols-[48px_1fr_100px_100px_100px_80px_120px_48px] gap-2 px-5 py-3 items-center hover:bg-[var(--muted)]/50 cursor-pointer transition-colors"
                        onClick={() => setExpandedUser(isExpanded ? null : m.id as number)}>
                        {/* Rank */}
                        <div className="text-center">
                          {i < 3 ? (
                            <span className="text-lg">{['🥇','🥈','🥉'][i]}</span>
                          ) : (
                            <span className="text-sm font-bold text-[var(--muted-foreground)]">{i + 1}</span>
                          )}
                        </div>

                        {/* Member name + role */}
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-xs font-bold shrink-0 shadow-sm"
                            style={{ background: `linear-gradient(135deg, ${color}, ${COLORS[(i + 1) % COLORS.length]})` }}>
                            {(m.name || '?').slice(0, 2)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-sm truncate">{m.name}</span>
                              {i === 0 && (m.revenue || 0) > 0 && (
                                <Star size={12} className="text-amber-400 fill-amber-400 shrink-0" />
                              )}
                            </div>
                            <span className={cn('text-[10px] px-1.5 py-0.5 rounded-full font-medium', ROLE_COLORS[m.role as string] || '')}>
                              {ROLE_LABELS[m.role as string] || m.role}
                            </span>
                          </div>
                        </div>

                        {/* Revenue with bar */}
                        <div className="text-right">
                          <div className="relative">
                            <div className="absolute right-0 bottom-0 h-0.5 rounded-full bg-gradient-to-r from-[var(--primary)]/20 to-[var(--primary)]/40"
                              style={{ width: `${revBarWidth}%` }} />
                          </div>
                          <span className={cn('text-sm font-bold', (m.revenue || 0) > 0 ? 'text-[var(--primary)]' : 'text-[var(--muted-foreground)]')}>
                            ¥{(m.revenue || 0).toLocaleString()}
                          </span>
                        </div>

                        <div className="text-right text-sm">{m.new_customers || 0}</div>
                        <div className="text-right text-sm text-[var(--muted-foreground)]">{m.total_customers || 0}</div>
                        <div className="text-right text-sm font-medium">{m.won_deals || 0}</div>

                        {/* Grade mini bar */}
                        <div className="flex items-center gap-0.5">
                          {['A', 'B', 'C', 'D'].map(g => {
                            const cnt = gradeDist[g] || 0
                            const w = totalUserGrade > 0 ? Math.max((cnt / totalUserGrade) * 100, cnt > 0 ? 8 : 0) : 0
                            return w > 0 ? (
                              <div key={g} className={cn('h-4 rounded-sm', GRADE_COLORS[g])}
                                style={{ width: `${w}%` }}
                                title={`${g}级: ${cnt}`} />
                            ) : null
                          })}
                        </div>

                        {/* Expand chevron */}
                        <div className="text-center text-[var(--muted-foreground)]">
                          {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </div>
                      </div>

                      {/* Expanded detail row */}
                      {isExpanded && (
                        <div className="px-5 pb-4 pt-2 bg-[var(--muted)]/30">
                          <div className="grid grid-cols-5 gap-4">
                            <div className="bg-[var(--card)] rounded-xl p-3 text-center">
                              <div className="text-[10px] text-[var(--muted-foreground)] mb-1">报价营收</div>
                              <div className="text-sm font-bold">¥{(m.quote_revenue || 0).toLocaleString()}</div>
                            </div>
                            <div className="bg-[var(--card)] rounded-xl p-3 text-center">
                              <div className="text-[10px] text-[var(--muted-foreground)] mb-1">业绩登记</div>
                              <div className="text-sm font-bold">¥{(m.performance_revenue || 0).toLocaleString()}</div>
                            </div>
                            <div className="bg-[var(--card)] rounded-xl p-3 text-center">
                              <div className="text-[10px] text-[var(--muted-foreground)] mb-1">活跃对话</div>
                              <div className="text-sm font-bold">{m.active_conversations || 0}</div>
                            </div>
                            <div className="bg-[var(--card)] rounded-xl p-3 text-center">
                              <div className="text-[10px] text-[var(--muted-foreground)] mb-1">成交笔数</div>
                              <div className="text-sm font-bold">{m.performance_count || 0}</div>
                            </div>
                            <div className="bg-[var(--card)] rounded-xl p-3">
                              <div className="text-[10px] text-[var(--muted-foreground)] mb-1.5 text-center">客户分级</div>
                              <div className="flex items-center gap-1">
                                {['A', 'B', 'C', 'D'].map(g => {
                                  const cnt = gradeDist[g] || 0
                                  return (
                                    <div key={g} className="flex-1 text-center">
                                      <div className={cn('w-full h-4 rounded-md flex items-center justify-center text-[9px] font-bold text-white',
                                        GRADE_COLORS[g], cnt === 0 && 'opacity-30')}>
                                        {g}
                                      </div>
                                      <div className="text-[10px] font-medium mt-0.5">{cnt}</div>
                                    </div>
                                  )
                                })}
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
