import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Users, TrendingUp, FileText, DollarSign, Target, ShoppingCart, Settings, Plus, X, UserPlus } from 'lucide-react'
import { adminApi, usersApi } from '@/app/lib/api'
import { usePermissions } from '@/app/lib/permissions'
import { toast } from '@/app/stores/toast-store'

const SLOTS = [
  { prefix: 'chat', label: '💬 对话模型', desc: 'AI 销售对话 / 开场白 / 回复生成', color: '#4F6EF7' },
  { prefix: 'analyze', label: '📊 分析模型', desc: '客户画像 / 自动分级 / 跟进建议', color: '#7C5CFC' },
  { prefix: 'knowledge', label: '📚 知识模型', desc: '每日知识推送 / 内容生成', color: '#22C55E' },
]

function Slot({ prefix, label, desc, color }: typeof SLOTS[number]) {
  const [url, setUrl] = useState(''); const [key, setKey] = useState(''); const [model, setModel] = useState('')
  const [models, setModels] = useState<string[]>([]); const [loading, setLoading] = useState(false)
  const { data } = useQuery({ queryKey: ['ai-settings'], queryFn: () => fetch('/api/settings/ai').then(r => r.json()) })
  useEffect(() => { if (data?.data) { setUrl(data.data[`${prefix}_base_url`] || ''); setKey(data.data[`${prefix}_api_key`] || ''); setModel(data.data[`${prefix}_model`] || '') } }, [data, prefix])

  const fetchModels = async () => {
    if (!key || !url) return
    setLoading(true)
    try {
      const res = await fetch('/api/settings/ai/fetch-models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ api_key: key, base_url: url }) })
      const d = await res.json()
      if (d.data?.length) setModels(d.data)
    } finally { setLoading(false) }
  }

  const presets = [
    { name: 'DeepSeek', url: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    { name: '火山引擎', url: 'https://ark.cn-beijing.volces.com/api/v3', model: '' },
    { name: '通义千问', url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
    { name: '智谱', url: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' },
    { name: 'Moonshot', url: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
    { name: '百度文心', url: 'https://qianfan.baidubce.com/v2', model: 'ernie-speed-8k' },
  ]
  return (
    <div className="mb-4 p-4 rounded-xl border" style={{ borderColor: color + '40' }}>
      <h3 className="text-sm font-semibold mb-1" style={{ color }}>{label}</h3>
      <p className="text-xs text-[var(--muted-foreground)] mb-3">{desc}</p>
      <div className="flex gap-1.5 mb-2 flex-wrap">
        {presets.map(p => <button key={p.name} onClick={() => { setUrl(p.url); setModel(p.model) }} className="px-2 py-1 rounded-lg border border-[var(--border)] text-xs hover:bg-[var(--muted)] transition-colors">{p.name}</button>)}
      </div>
      <div className="grid grid-cols-4 gap-2 mb-2">
        <input data-ai={`${prefix}_base_url`} placeholder="API 地址" value={url} onChange={e => setUrl(e.target.value)} className="px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none" />
        <input data-ai={`${prefix}_api_key`} type="password" placeholder="API Key" value={key} onChange={e => setKey(e.target.value)} className="px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none" />
        <button onClick={fetchModels} disabled={loading || !key} className="px-3 py-2 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50">{loading ? '获取中...' : '获取模型列表'}</button>
        <select data-ai={`${prefix}_model`} value={model} onChange={e => setModel(e.target.value)} className="px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none">
          <option value="">{models.length > 0 ? `选择 (${models.length}个)` : '手动输入'}</option>
          {models.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
      </div>
      {models.length === 0 && <input data-ai={`${prefix}_model`} placeholder="或手动输入模型名" value={model} onChange={e => setModel(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none" />}
      <button onClick={async () => {
        if (!key) { alert('请填写 API Key'); return }
        const res = await fetch('/api/settings/ai', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [`${prefix}_api_key`]: key, [`${prefix}_base_url`]: url, [`${prefix}_model`]: model }) }).then(r => r.json())
        alert(res.message || '已保存，重启后端生效')
      }} className="mt-2 px-3 py-1.5 rounded-lg bg-[var(--primary)] text-white text-xs font-medium hover:opacity-90">保存{label}配置</button>
    </div>
  )
}

export default function AdminPage() {
  const { data: overview } = useQuery({ queryKey: ['admin-overview'], queryFn: () => adminApi.overview() })
  const { data: perf } = useQuery({ queryKey: ['admin-perf'], queryFn: () => adminApi.userPerformance() })
  const { data: trend } = useQuery({ queryKey: ['admin-trend'], queryFn: () => adminApi.monthlyTrend() })
  const ov = overview?.data as Record<string, number> | undefined
  const performance = perf?.data as Array<Record<string, unknown>> | undefined
  const monthly = trend?.data as Array<Record<string, unknown>> | undefined

  return (
    <div className="p-6 space-y-6 h-full overflow-y-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">管理后台</h1>
          <p className="text-sm text-[var(--muted-foreground)]">全平台数据总览 · 所有用户数据 · 总业绩统计</p>
        </div>
        <div className="flex gap-2">
          <a href="/api/export/customers?user_id=1" className="px-3 py-2 rounded-xl bg-green-500 text-white text-xs font-medium hover:bg-green-600">📥 导出客户</a>
          <a href="/api/export/deals?user_id=1" className="px-3 py-2 rounded-xl bg-green-500 text-white text-xs font-medium hover:bg-green-600">📥 导出成交</a>
          <a href="/api/export/report?user_id=1" className="px-3 py-2 rounded-xl bg-green-500 text-white text-xs font-medium hover:bg-green-600">📊 导出报表</a>
          <a href="/api/export/backup" className="px-3 py-2 rounded-xl bg-orange-500 text-white text-xs font-medium hover:bg-orange-600">💾 备份数据库</a>
          <label className="px-3 py-2 rounded-xl bg-red-500 text-white text-xs font-medium hover:bg-red-600 cursor-pointer">
            📤 恢复数据库
            <input type="file" accept=".db" className="hidden" onChange={async e => {
              const f = e.target.files?.[0]; if (!f) return
              const fd = new FormData(); fd.append('file', f)
              const res = await fetch('/api/export/restore/upload', { method: 'POST', body: fd }).then(r => r.json())
              alert(res.message || '恢复完成，请刷新页面')
            }} />
          </label>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        {[
          { label: '用户总数', value: ov?.total_users ?? 0, icon: Users, color: '#4F6EF7' },
          { label: '客户总数', value: ov?.total_customers ?? 0, icon: Target, color: '#7C5CFC' },
          { label: '报价单总数', value: ov?.total_quotes ?? 0, icon: FileText, color: '#F97316' },
          { label: '累计营收', value: `¥${((ov?.total_revenue ?? 0) / 10000).toFixed(1)}万`, icon: DollarSign, color: '#22C55E' },
          { label: '本月营收', value: `¥${((ov?.revenue_this_month ?? 0) / 10000).toFixed(1)}万`, icon: TrendingUp, color: '#3B82F6' },
          { label: '成交单数', value: ov?.won_deals ?? 0, icon: ShoppingCart, color: '#EAB308' },
          { label: '活跃对话', value: ov?.active_conversations ?? 0, icon: ShoppingCart, color: '#06B6D4' },
          { label: '本月成交', value: ov?.won_this_month ?? 0, icon: Target, color: '#10B981' },
        ].map(card => (
          <div key={card.label} className="bg-[var(--card)] rounded-2xl p-5 border border-[var(--border)]">
            <div className="flex items-center justify-between mb-3"><span className="text-sm text-[var(--muted-foreground)]">{card.label}</span><div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: card.color + '20' }}><card.icon size={20} style={{ color: card.color }} /></div></div>
            <div className="text-3xl font-bold">{card.value}</div>
          </div>
        ))}
      </div>

      {performance && performance.length > 0 && (
        <div className="bg-[var(--card)] rounded-2xl p-5 border border-[var(--border)]">
          <h2 className="font-semibold mb-4">人员业绩排行</h2>
          <table className="w-full text-sm"><thead><tr className="border-b border-[var(--border)]"><th className="text-left py-2 font-medium text-[var(--muted-foreground)] w-10">#</th><th className="text-left py-2">姓名</th><th className="text-left py-2">角色</th><th className="text-right py-2">客户数</th><th className="text-right py-2">活跃对话</th><th className="text-right py-2">成交单数</th><th className="text-right py-2">营收 (¥)</th></tr></thead><tbody>{performance.map((u, i) => (<tr key={u.id as number} className="border-b border-[var(--border)]"><td className="py-2.5 font-bold text-[var(--muted-foreground)]">{i + 1}</td><td className="py-2.5 font-medium">{u.name as string}</td><td className="py-2.5"><span className="text-xs px-2 py-0.5 rounded-lg bg-[var(--muted)]">{(u.role as string) === 'admin' ? '管理员' : (u.role as string) === 'manager' ? '组长' : '销售'}</span></td><td className="py-2.5 text-right">{u.customer_count as number}</td><td className="py-2.5 text-right">{u.active_conversations as number}</td><td className="py-2.5 text-right font-semibold">{u.won_deals as number}</td><td className="py-2.5 text-right font-semibold text-[var(--primary)]">¥{(u.revenue as number).toLocaleString()}</td></tr>))}</tbody></table>
        </div>
      )}

      {monthly && monthly.length > 0 && (
        <div className="bg-[var(--card)] rounded-2xl p-5 border border-[var(--border)]">
          <h2 className="font-semibold mb-4">近12个月营收趋势</h2>
          <div className="space-y-2">{monthly.map((m: any) => (<div key={m.month} className="flex items-center gap-4"><span className="text-xs text-[var(--muted-foreground)] w-24">{m.month}</span><div className="flex-1 h-6 bg-[var(--muted)] rounded-full flex items-center"><div className="h-full bg-[var(--primary)] rounded-full min-w-[2px]" style={{ width: `${Math.max(((m.revenue as number) / ((monthly[monthly.length - 1]?.revenue as number) || 1)) * 100, 1)}%` }} /></div><span className="text-sm font-semibold w-32 text-right">¥{(m.revenue as number).toLocaleString()}</span><span className="text-xs text-[var(--muted-foreground)] w-10">{m.quotes as number}单</span></div>))}</div>
        </div>
      )}

      <UserManager />

      <div className="bg-[var(--card)] rounded-2xl p-5 border border-[var(--border)]">
        <h2 className="font-semibold mb-4 flex items-center gap-2"><Settings size={18} />AI 模型配置</h2>
        <p className="text-xs text-[var(--muted-foreground)] mb-4">选择服务商 → 填 API Key → 选模型，三板块可配不同模型</p>
        {SLOTS.map(s => <Slot key={s.prefix} {...s} />)}
      </div>
    </div>
  )
}

// ── User Manager ──
function UserManager() {
  const qc = useQueryClient()
  const { role } = usePermissions()
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'sales' })

  const { data } = useQuery({ queryKey: ['users-list'], queryFn: () => usersApi.list() })
  const users = (data?.data || []) as Array<Record<string, unknown>>

  const createMut = useMutation({
    mutationFn: () => usersApi.create(form),
    onSuccess: (res: any) => {
      if (res.code === 0) { toast.success('用户创建成功'); setShowForm(false); setForm({ name: '', email: '', password: '', role: 'sales' }); qc.invalidateQueries({ queryKey: ['users-list'] }) }
      else toast.error(res.message || '创建失败')
    },
    onError: () => toast.error('创建失败'),
  })

  const inputCls = "px-2.5 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs outline-none focus:ring-1 focus:ring-[var(--ring)]"

  return (
    <div className="bg-[var(--card)] rounded-2xl p-5 border border-[var(--border)]">
      <div className="flex items-center justify-between mb-4">
        <h2 className="font-semibold flex items-center gap-2"><Users size={18} />用户管理</h2>
        {role === 'admin' && (
          <button onClick={() => setShowForm(!showForm)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--primary)] text-white text-xs font-medium hover:opacity-90">
            <UserPlus size={14} />新建用户
          </button>
        )}
      </div>

      {showForm && (
        <div className="flex items-end gap-2 mb-4 p-3 rounded-xl bg-[var(--muted)]/50">
          <div className="flex-1 grid grid-cols-4 gap-2">
            <input placeholder="姓名" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className={inputCls} />
            <input placeholder="邮箱" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} className={inputCls} />
            <input placeholder="密码" type="password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} className={inputCls} />
            <select value={form.role} onChange={e => setForm({ ...form, role: e.target.value })} className={inputCls}>
              <option value="sales">销售员</option>
              <option value="leader">组长</option>
              <option value="admin">管理员</option>
            </select>
          </div>
          <button onClick={() => createMut.mutate()} disabled={!form.name || !form.password || createMut.isPending}
            className="px-3 py-1.5 rounded-lg bg-emerald-500 text-white text-xs font-medium hover:bg-emerald-600 disabled:opacity-50 shrink-0">
            {createMut.isPending ? '创建中...' : '创建'}
          </button>
          <button onClick={() => setShowForm(false)} className="p-1.5 rounded-lg hover:bg-[var(--border)]"><X size={14} /></button>
        </div>
      )}

      <table className="w-full text-sm">
        <thead><tr className="border-b border-[var(--border)]">
          <th className="text-left py-2 font-medium text-[var(--muted-foreground)]">ID</th>
          <th className="text-left py-2">姓名</th>
          <th className="text-left py-2">邮箱</th>
          <th className="text-left py-2">角色</th>
          <th className="text-left py-2">团队</th>
        </tr></thead>
        <tbody>
          {users.map((u: any) => (
            <tr key={u.id} className="border-b border-[var(--border)] hover:bg-[var(--muted)]/50">
              <td className="py-2 text-[var(--muted-foreground)] text-xs">{u.id}</td>
              <td className="py-2 font-medium">{u.name}</td>
              <td className="py-2 text-xs text-[var(--muted-foreground)]">{u.email}</td>
              <td className="py-2">
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                  u.role === 'admin' ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400' :
                  u.role === 'leader' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400' :
                  'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                }`}>
                  {u.role === 'admin' ? '管理员' : u.role === 'leader' ? '组长' : '销售员'}
                </span>
              </td>
              <td className="py-2 text-xs text-[var(--muted-foreground)]">团队 {u.team_id}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
