import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { BookOpen, Plus, Trash2, Target, RefreshCw, Swords, Send, Bot, User, Clock, Calendar, Trophy, Star, Zap, MessageSquare, Sparkles } from 'lucide-react'
import { myDashboardApi, dailyApi } from '@/app/lib/api'
import { toast } from '@/app/stores/toast-store'
import { cn } from '@/lib/utils'

export default function LearningPage() {
  const [tab, setTab] = useState<'plans' | 'simulation'>('plans')

  return (
    <div className="p-6 space-y-5 h-full overflow-y-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-400 to-emerald-400 flex items-center justify-center">
              <BookOpen size={18} className="text-white" />
            </span>
            学习成长
          </h1>
          <p className="text-sm text-[var(--muted-foreground)] mt-1">计划驱动 · 游戏化学习 · AI实战训练</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2">
        {[
          { key: 'plans', label: '学习计划', icon: Target, desc: '游戏化任务驱动学习' },
          { key: 'simulation', label: 'AI模拟训练', icon: Swords, desc: 'AI客户实战演练' },
        ].map(t => (
          <button key={t.key} onClick={() => setTab(t.key as any)}
            className={cn('flex-1 p-4 rounded-2xl border transition-all text-left',
              tab === t.key ? 'bg-[var(--card)] border-[var(--ring)] shadow-md' : 'bg-[var(--muted)] border-[var(--border)] hover:bg-[var(--card)]')}>
            <div className="flex items-center gap-3">
              <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center',
                tab === t.key ? 'bg-[var(--primary)] text-white' : 'bg-[var(--background)] text-[var(--muted-foreground)]')}>
                <t.icon size={18} />
              </div>
              <div>
                <h3 className="font-semibold text-sm">{t.label}</h3>
                <p className="text-[10px] text-[var(--muted-foreground)]">{t.desc}</p>
              </div>
            </div>
          </button>
        ))}
      </div>

      {tab === 'plans' ? <LearningPlans /> : <AISimulation />}
    </div>
  )
}

function LearningPlans() {
  const qc = useQueryClient()
  const [newTitle, setNewTitle] = useState('')
  const [newCat, setNewCat] = useState('')
  const [newTarget, setNewTarget] = useState('')
  const [newType, setNewType] = useState<'main' | 'side'>('main')
  const [dueDate, setDueDate] = useState('')
  const [examDate, setExamDate] = useState('')

  const { data: lData } = useQuery({ queryKey: ['learning-plans'], queryFn: () => myDashboardApi.all() })
  const { data: kData } = useQuery({ queryKey: ['daily-knowledge'], queryFn: () => dailyApi.knowledge() })

  const lps = (lData?.data?.learning || []) as Array<Record<string, unknown>>
  const knowledge = (kData?.data || []) as Array<Record<string, unknown>>

  const addPlan = useMutation({
    mutationFn: () => myDashboardApi.createWorkPlan({
      time_period: 'Learning',
      content: `${newType}:${newTitle}`,
      workload: newTarget,
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['learning-plans'] }); setNewTitle(''); setNewCat(''); setNewTarget(''); setDueDate(''); setExamDate(''); toast.success('学习计划已添加') },
    onError: () => toast.error('添加失败'),
  })
  const delPlan = useMutation({
    mutationFn: (id: number) => myDashboardApi.deleteWorkPlan(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['learning-plans'] }); toast.success('已删除') },
  })

  // Separate main and side quests
  const mainQuests = lps.filter(p => String(p.title || '').startsWith('main:'))
  const sideQuests = lps.filter(p => String(p.title || '').startsWith('side:'))

  return (
    <div className="space-y-5">
      {/* Add plan form */}
      <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-5">
        <h2 className="font-semibold mb-3 flex items-center gap-2"><Plus size={16} />新增学习任务</h2>
        <div className="space-y-3">
          <div className="flex gap-2">
            <button onClick={() => setNewType('main')} className={cn('flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-all',
              newType === 'main' ? 'bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300 ring-1 ring-amber-300' : 'bg-[var(--muted)] hover:bg-[var(--border)]')}>
              <Star size={14} />主线任务
            </button>
            <button onClick={() => setNewType('side')} className={cn('flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-all',
              newType === 'side' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300 ring-1 ring-blue-300' : 'bg-[var(--muted)] hover:bg-[var(--border)]')}>
              <Zap size={14} />支线任务
            </button>
          </div>
          <div className="grid grid-cols-5 gap-2">
            <input className="px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" placeholder="计划名称" value={newTitle} onChange={e => setNewTitle(e.target.value)} />
            <input className="px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" placeholder="分类" value={newCat} onChange={e => setNewCat(e.target.value)} />
            <input className="px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" placeholder="目标描述" value={newTarget} onChange={e => setNewTarget(e.target.value)} />
            <div className="relative">
              <Calendar size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" />
              <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none" title="完成时间" />
            </div>
            <div className="relative">
              <Clock size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" />
              <input type="date" value={examDate} onChange={e => setExamDate(e.target.value)} className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none" title="考核日期" />
            </div>
          </div>
          <button onClick={() => newTitle && addPlan.mutate()} disabled={addPlan.isPending}
            className="px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50">
            {addPlan.isPending ? '添加中...' : '添加任务'}
          </button>
        </div>
      </div>

      {/* Main Quests */}
      {mainQuests.length > 0 && (
        <div>
          <h2 className="font-semibold mb-3 flex items-center gap-2 text-amber-600 dark:text-amber-400">
            <Star size={16} />主线任务 ({mainQuests.length})
          </h2>
          <div className="space-y-3">
            {mainQuests.map((p, i) => (
              <QuestCard key={p.id as number} plan={p} index={i} type="main" onDelete={() => delPlan.mutate(p.id as number)} />
            ))}
          </div>
        </div>
      )}

      {/* Side Quests */}
      {sideQuests.length > 0 && (
        <div>
          <h2 className="font-semibold mb-3 flex items-center gap-2 text-blue-600 dark:text-blue-400">
            <Zap size={16} />支线任务 ({sideQuests.length})
          </h2>
          <div className="space-y-3">
            {sideQuests.map((p, i) => (
              <QuestCard key={p.id as number} plan={p} index={i} type="side" onDelete={() => delPlan.mutate(p.id as number)} />
            ))}
          </div>
        </div>
      )}

      {/* Daily Knowledge */}
      {knowledge.length > 0 && (
        <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold flex items-center gap-2"><Sparkles size={16} className="text-amber-500" />每日知识推荐</h2>
            <button onClick={() => qc.invalidateQueries({ queryKey: ['daily-knowledge'] })} className="text-xs text-[var(--primary)] hover:underline flex items-center gap-1"><RefreshCw size={12} />换一批</button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {knowledge.slice(0, 6).map((item: any, i: number) => (
              <div key={i} className="bg-[var(--muted)] rounded-xl p-4 hover:bg-[var(--border)] transition-colors">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900 text-amber-700 dark:text-amber-300 font-medium">{item.category || '知识'}</span>
                  {item.source && <span className="text-[10px] text-[var(--muted-foreground)]">{item.source}</span>}
                </div>
                <h3 className="font-semibold text-sm mb-1">{item.title}</h3>
                <p className="text-xs text-[var(--muted-foreground)] leading-relaxed line-clamp-2">{item.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {lps.length === 0 && (
        <div className="flex flex-col items-center justify-center py-16 text-[var(--muted-foreground)]">
          <Trophy size={48} className="mb-4 opacity-20" />
          <p className="text-sm font-medium">还没有学习计划</p>
          <p className="text-xs mt-1">添加你的第一个主线或支线任务开始学习之旅</p>
        </div>
      )}
    </div>
  )
}

function QuestCard({ plan, index, type, onDelete }: { plan: Record<string, unknown>; index: number; type: 'main' | 'side'; onDelete: () => void }) {
  const title = String(plan.title || '').replace(/^(main|side):/, '')
  const progress = (plan.progress as number) || 0
  const target = plan.target as string || ''
  const colors = type === 'main' ?
    { bg: 'from-amber-500/10 to-orange-500/5', border: 'border-amber-200 dark:border-amber-800', bar: 'from-amber-400 to-orange-400', icon: 'text-amber-500' } :
    { bg: 'from-blue-500/10 to-cyan-500/5', border: 'border-blue-200 dark:border-blue-800', bar: 'from-blue-400 to-cyan-400', icon: 'text-blue-500' }

  return (
    <div className={cn('bg-[var(--card)] rounded-2xl border p-5 hover:shadow-md transition-all',
      `bg-gradient-to-r ${colors.bg}`, colors.border)}>
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-3">
          <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center text-lg font-bold',
            progress >= 100 ? 'bg-green-100 dark:bg-green-900 text-green-600' : 'bg-[var(--muted)] text-[var(--muted-foreground)]')}>
            {progress >= 100 ? <Trophy size={20} className="text-green-500" /> : index + 1}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-semibold text-sm">{title}</h3>
              <span className={cn('text-[10px] px-1.5 py-0.5 rounded-full font-medium',
                type === 'main' ? 'bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300' : 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300')}>
                {type === 'main' ? '主线' : '支线'}
              </span>
            </div>
            {target && <p className="text-xs text-[var(--muted-foreground)] mt-0.5">{target}</p>}
          </div>
        </div>
        <button onClick={onDelete} className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-950 text-red-400 transition-colors">
          <Trash2 size={14} /></button>
      </div>

      {/* Progress bar */}
      <div className="flex items-center gap-3 mb-2">
        <div className="flex-1 h-2.5 bg-[var(--muted)] rounded-full overflow-hidden">
          <div className={cn('h-full rounded-full bg-gradient-to-r transition-all duration-500', colors.bar)}
            style={{ width: `${Math.min(progress, 100)}%` }} />
        </div>
        <span className={cn('text-sm font-bold', progress >= 100 ? 'text-green-500' : colors.icon)}>{progress}%</span>
      </div>

      {/* XP-style bar segments */}
      <div className="flex gap-1 mt-2">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className={cn('flex-1 h-1 rounded-full',
            i < Math.floor(progress / 10) ? 'bg-current ' + colors.icon : 'bg-[var(--muted)]')} />
        ))}
      </div>
    </div>
  )
}

function AISimulation() {
  const [messages, setMessages] = useState<Array<{ role: string; content: string }>>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [started, setStarted] = useState(false)
  const [scenario, setScenario] = useState('objection')
  const messagesEndRef = useState<HTMLDivElement | null>(null)
  const chatRef = (el: HTMLDivElement | null) => { if (el) el.scrollTop = el.scrollHeight }

  const scenarios = [
    { key: 'objection', label: '异议处理', desc: '客户对价格有异议，需要说服', role: '一位对价格很敏感的公司采购经理，正在询价笔记本电脑租赁方案' },
    { key: 'coldcall', label: '陌生拜访', desc: '第一次联系潜在客户', role: '一位正在考虑更换办公设备供应商的公司行政总监' },
    { key: 'negotiation', label: '价格谈判', desc: '客户要求降价或提供更多优惠', role: '一位经验丰富的采购总监，正在为全公司采购直播设备' },
    { key: 'followup', label: '老客户跟进', desc: '维护老客户关系，挖掘新需求', role: '一位已经合作半年的老客户，上次租的设备即将到期' },
  ]

  const systemPrompt = `你是一位正在与销售人员进行对话的客户。你的角色：${scenarios.find(s => s.key === scenario)?.role || '潜在客户'}。

重要规则：
1. 始终保持角色，像真实客户一样回应
2. 根据场景自然提出疑问、异议或需求
3. 不要主动让步，让销售人员努力说服
4. 在合适的时候可以表达兴趣或拒绝
5. 每次回复1-3句话，保持对话自然流畅
6. 回复时不要说"作为AI"或跳出角色
7. 在对话最后，如果被说服了可以说"好的，我们考虑一下"

现在开始对话。`

  const startSimulation = async () => {
    setStarted(true)
    setMessages([])
    // Initial AI opening
    setLoading(true)
    try {
      const res = await fetch('/api/chat/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ system_prompt: systemPrompt, message: '你好，请问有什么可以帮助您的？' }),
      })
      const data = await res.json()
      if (data.data?.reply) {
        setMessages([{ role: 'assistant', content: data.data.reply }])
      }
    } catch {
      // Fallback: use standard chat endpoint
      setMessages([{ role: 'assistant', content: '你好！我最近在了解办公设备租赁方案，能给我介绍一下吗？' }])
    }
    setLoading(false)
  }

  const sendMessage = async () => {
    if (!input.trim() || loading) return
    const userMsg = input.trim()
    setInput('')
    setMessages(prev => [...prev, { role: 'user', content: userMsg }])
    setLoading(true)
    try {
      const chatHistory = [...messages, { role: 'user', content: userMsg }]
      const res = await fetch('/api/chat/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ system_prompt: systemPrompt, message: userMsg, history: chatHistory }),
      })
      const data = await res.json()
      if (data.data?.reply) {
        setMessages(prev => [...prev, { role: 'assistant', content: data.data.reply }])
      }
    } catch {
      setMessages(prev => [...prev, { role: 'assistant', content: '嗯，让我想想...你们的价格相比其他家有什么优势吗？' }])
    }
    setLoading(false)
  }

  return (
    <div className="flex flex-col h-[calc(100vh-280px)] min-h-[400px]">
      {!started ? (
        <div className="flex-1 flex flex-col items-center justify-center space-y-6">
          <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-purple-400 to-pink-500 flex items-center justify-center shadow-lg">
            <Bot size={36} className="text-white" />
          </div>
          <div className="text-center">
            <h2 className="text-xl font-bold mb-2">AI 模拟客户训练</h2>
            <p className="text-sm text-[var(--muted-foreground)] max-w-md">
              选择一个场景，AI将扮演真实客户与你进行销售对话。<br />
              练习你的销售话术、异议处理和谈判技巧。
            </p>
          </div>

          {/* Scenario selection */}
          <div className="grid grid-cols-2 gap-3 w-full max-w-md">
            {scenarios.map(s => (
              <button key={s.key} onClick={() => setScenario(s.key)}
                className={cn('p-4 rounded-xl border text-left transition-all',
                  scenario === s.key ? 'border-[var(--ring)] bg-[var(--accent)]/10 ring-1 ring-[var(--ring)]' : 'border-[var(--border)] hover:bg-[var(--muted)]')}>
                <h3 className="font-semibold text-sm">{s.label}</h3>
                <p className="text-[10px] text-[var(--muted-foreground)] mt-1">{s.desc}</p>
              </button>
            ))}
          </div>

          <button onClick={startSimulation}
            className="flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-purple-500 to-pink-500 text-white font-medium text-sm hover:opacity-90 shadow-lg shadow-purple-500/25">
            <Swords size={18} />开始训练
          </button>
        </div>
      ) : (
        <>
          {/* Chat area */}
          <div ref={chatRef} className="flex-1 overflow-y-auto space-y-3 p-4 bg-[var(--muted)]/50 rounded-2xl border border-[var(--border)] mb-3">
            {messages.map((msg, i) => (
              <div key={i} className={cn('flex gap-3', msg.role === 'user' ? 'flex-row-reverse' : '')}>
                <div className={cn('w-8 h-8 rounded-xl flex items-center justify-center shrink-0',
                  msg.role === 'user' ? 'bg-[var(--primary)]' : 'bg-purple-500')}>
                  {msg.role === 'user' ? <User size={14} className="text-white" /> : <Bot size={14} className="text-white" />}
                </div>
                <div className={cn('max-w-[75%] px-4 py-2.5 rounded-2xl text-sm',
                  msg.role === 'user' ? 'bg-[var(--primary)] text-white rounded-tr-sm' : 'bg-[var(--card)] border border-[var(--border)] rounded-tl-sm')}>
                  {msg.content}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex gap-3">
                <div className="w-8 h-8 rounded-xl bg-purple-500 flex items-center justify-center shrink-0"><Bot size={14} className="text-white" /></div>
                <div className="bg-[var(--card)] border border-[var(--border)] rounded-2xl rounded-tl-sm px-4 py-3 flex gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-purple-400 animate-bounce" style={{ animationDelay: '0s' }} />
                  <span className="w-2 h-2 rounded-full bg-purple-400 animate-bounce" style={{ animationDelay: '0.15s' }} />
                  <span className="w-2 h-2 rounded-full bg-purple-400 animate-bounce" style={{ animationDelay: '0.3s' }} />
                </div>
              </div>
            )}
          </div>

          {/* Input area */}
          <div className="flex gap-2">
            <input value={input} onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && sendMessage()}
              placeholder="输入你的销售话术..."
              className="flex-1 px-4 py-3 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
            <button onClick={sendMessage} disabled={loading || !input.trim()}
              className="px-5 py-3 rounded-xl bg-[var(--primary)] text-white disabled:opacity-50 hover:opacity-90 flex items-center gap-2">
              <Send size={16} />发送
            </button>
            <button onClick={() => setStarted(false)}
              className="px-4 py-3 rounded-xl border border-[var(--border)] text-sm hover:bg-[var(--muted)]">
              结束
            </button>
          </div>
        </>
      )}
    </div>
  )
}
