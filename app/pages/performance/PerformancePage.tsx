import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from '@/app/stores/toast-store'
import { Plus, Trash2, TrendingUp } from 'lucide-react'
import { performanceApi, customersApi, productsApi, usersApi } from '@/app/lib/api'
import { useAuthStore } from '@/app/stores/auth-store'

export default function PerformancePage() {
  const qc = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)
  const currentName = currentUser?.name || 'Admin'
  const currentId = String(currentUser?.id || 1)
  const isAdmin = currentUser?.role === 'admin'
  const isLeader = currentUser?.role === 'leader'
  const canDelete = isAdmin || isLeader
  const canAssign = isAdmin || isLeader  // Only admin/leader can choose salesperson

  const [customerId, setCustomerId] = useState(''); const [productId, setProductId] = useState('')
  const [unitPrice, setUnitPrice] = useState(''); const [qty, setQty] = useState('1'); const [period, setPeriod] = useState('6')
  const [date, setDate] = useState(new Date().toISOString().slice(0,10))
  const [month, setMonth] = useState(new Date().toISOString().slice(0,7))
  const [salespersonName, setSalespersonName] = useState(currentName)
  const [salespersonId, setSalespersonId] = useState(currentId)

  const queryUserId = isAdmin ? '0' : currentId  // Admin sees all, others see own
  const { data, isLoading } = useQuery({ queryKey: ['performance', month, queryUserId], queryFn: () => performanceApi.list({ user_id: queryUserId, month, page_size: '200' }) })
  const { data: statsData } = useQuery({ queryKey: ['perf-stats', month, queryUserId], queryFn: () => performanceApi.stats({ user_id: queryUserId, month }) })
  const { data: custData } = useQuery({ queryKey: ['customers-all'], queryFn: () => customersApi.list({ page_size: '100' }) })
  const { data: prodData } = useQuery({ queryKey: ['products-all'], queryFn: () => productsApi.list({ page_size: '100' }) })
  const { data: usersData } = useQuery({ queryKey: ['users-list'], queryFn: () => usersApi.list(), enabled: canAssign })

  const records = (data?.data?.items || []) as Array<Record<string, unknown>>
  const stats = statsData?.data as Record<string, unknown> | undefined
  const customers = (custData?.data?.items || []) as Array<Record<string, unknown>>
  const products = (prodData?.data?.items || []) as Array<Record<string, unknown>>
  const userList = useMemo(() => {
    const raw = usersData?.data as Array<Record<string, unknown>> | undefined
    return raw || []
  }, [usersData])

  const amount = (parseFloat(unitPrice) || 0) * (parseInt(qty) || 1)
  const addMut = useMutation({
    mutationFn: () => performanceApi.add({ customer_id: customerId, product_id: productId, unit_price: unitPrice, quantity: qty, rental_period: period, deal_date: date, salesperson: salespersonName, user_id: parseInt(salespersonId) }),
    // 点完登记立刻清表单+提示，不等服务器回包（消除"登记延迟感"）
    onMutate: () => { setUnitPrice(''); setQty('1') },
    onSuccess: () => { toast.success('业绩登记成功'); qc.invalidateQueries({ queryKey: ['performance'] }); qc.invalidateQueries({ queryKey: ['perf-stats'] }); qc.invalidateQueries({ queryKey: ['my-dashboard'] }); qc.invalidateQueries({ queryKey: ['today-progress'] }); qc.invalidateQueries({ queryKey: ['ranking-personal'] }) },
    onError: () => { toast.error('登记失败，请重试') },
  })
  const delMut = useMutation({
    mutationFn: (id: number) => performanceApi.delete(id),
    // 乐观更新：点了删除立刻从列表移除，后台提交，失败回滚
    onMutate: async (id: number) => {
      await qc.cancelQueries({ queryKey: ['performance'] })
      const previous = qc.getQueriesData({ queryKey: ['performance'] })
      qc.setQueriesData({ queryKey: ['performance'] }, (old: any) => {
        if (!old?.data?.items) return old
        return { ...old, data: { ...old.data, items: old.data.items.filter((r: any) => r.id !== id) } }
      })
      return { previous }
    },
    onError: (_e: any, _id: any, ctx: any) => {
      ctx?.previous?.forEach(([k, v]: any) => qc.setQueryData(k, v))
      toast.error('删除失败，已恢复')
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['performance'] }); qc.invalidateQueries({ queryKey: ['perf-stats'] }); qc.invalidateQueries({ queryKey: ['my-dashboard'] }); qc.invalidateQueries({ queryKey: ['today-progress'] }); qc.invalidateQueries({ queryKey: ['ranking-personal'] }) },
  })

  return (
    <div className="p-6 space-y-4 h-full overflow-y-auto">
      <div className="flex items-center justify-between">
        <div><h1 className="text-2xl font-bold flex items-center gap-2"><TrendingUp size={24} className="text-[var(--primary)]" />业绩统计</h1><p className="text-sm text-[var(--muted-foreground)] mt-1">登记成交业绩 · 关联客户和商品</p></div>
        <input type="month" value={month} onChange={e => setMonth(e.target.value)} className="px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--card)] text-sm outline-none" />
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-3">
        <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-4"><div className="text-xs text-[var(--muted-foreground)]">本月总额</div><div className="text-xl font-bold text-[var(--primary)]">¥{((stats?.total_amount as number)||0).toLocaleString()}</div></div>
        <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-4"><div className="text-xs text-[var(--muted-foreground)]">成交笔数</div><div className="text-xl font-bold">{stats?.total_count as number || 0}</div></div>
        <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-4"><div className="text-xs text-[var(--muted-foreground)]">客单价</div><div className="text-xl font-bold">¥{(stats?.total_count ? (stats.total_amount as number)/(stats.total_count as number) : 0).toLocaleString()}</div></div>
        <div className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-4"><div className="text-xs text-[var(--muted-foreground)]">业绩金额</div><div className="text-xl font-bold text-green-600">¥{amount.toLocaleString()}</div></div>
      </div>

      {/* Add form */}
      <div className="rounded-2xl border border-[var(--border)] p-3">
        <div className="flex items-center gap-2 flex-wrap">
          <select value={customerId} onChange={e => setCustomerId(e.target.value)} className="px-2 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs outline-none w-32"><option value="">客户</option>{customers.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select value={productId} onChange={e => setProductId(e.target.value)} className="px-2 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs outline-none w-44"><option value="">选择商品</option>{products.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <input value={unitPrice} onChange={e => setUnitPrice(e.target.value)} placeholder="单价" type="number" className="w-16 px-2 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs outline-none" />
          <span className="text-xs text-[var(--muted-foreground)]">×</span>
          <input value={qty} onChange={e => setQty(e.target.value)} placeholder="数量" type="number" className="w-12 px-2 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs outline-none" />
          <select value={period} onChange={e => setPeriod(e.target.value)} className="w-14 px-1 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs outline-none"><option value="3">三期</option><option value="6">六期</option><option value="12">一年</option></select>
          <span className="text-xs font-bold text-green-600 min-w-[60px]">¥{amount.toLocaleString()}</span>
          {/* Salesperson: dropdown for admin/leader, fixed for sales */}
          {canAssign ? (
            <select value={salespersonId} onChange={e => { setSalespersonId(e.target.value); const u = userList.find((u: any) => String(u.id) === e.target.value); if (u) setSalespersonName(u.name as string) }} className="px-2 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs outline-none min-w-[80px]">
              {userList.map((u: any) => <option key={u.id} value={String(u.id)}>{u.name}</option>)}
            </select>
          ) : (
            <span className="text-xs text-[var(--muted-foreground)] px-2 py-2 rounded-xl border border-[var(--border)] bg-[var(--muted)]/50 min-w-[60px] text-center font-medium">{currentName}</span>
          )}
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className="w-28 px-2 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-xs outline-none" />
          <button onClick={() => { if (customerId && unitPrice) addMut.mutate() }} disabled={addMut.isPending} className="px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-xs font-medium hover:opacity-90 disabled:opacity-50 flex items-center gap-1"><Plus size={13} />登记</button>
        </div>
      </div>

      {/* Records */}
      {isLoading ? <p className="text-sm text-[var(--muted-foreground)]">加载中...</p> : records.length > 0 && (
        <div className="rounded-2xl border border-[var(--border)] overflow-hidden">
          <table className="w-full text-sm"><thead><tr className="border-b border-[var(--border)] text-left text-[var(--muted-foreground)]"><th className="py-2.5 px-2 font-medium">日期</th><th className="py-2.5 px-2 font-medium">客户</th><th className="py-2.5 px-2 font-medium">商品</th><th className="py-2.5 px-2 font-medium">租期</th><th className="py-2.5 px-2 font-medium">单价×数量</th><th className="py-2.5 px-2 font-medium text-right">金额</th><th className="py-2.5 px-2 font-medium">成交人</th><th className="w-10"></th></tr></thead><tbody>{records.map((r:any) => (<tr key={r.id} className="border-b border-[var(--border)] hover:bg-[var(--muted)]"><td className="py-2 px-2 text-xs">{(r.deal_date||'').slice(0,10)}</td><td className="py-2 px-2 text-xs">{r.customer_name||'-'}</td><td className="py-2 px-2 text-xs text-[var(--muted-foreground)]">{r.title||'-'}</td><td className="py-2 px-2 text-xs">{Number(r.rental_period)>=12?'一年':Number(r.rental_period)>=6?'六期':'三期'}</td><td className="py-2 px-2 text-xs text-[var(--muted-foreground)]">¥{Number(r.unit_price).toLocaleString()}×{r.quantity}</td><td className="py-2 px-2 text-xs text-right font-bold text-green-600">¥{Number(r.amount).toLocaleString()}</td><td className="py-2 px-2 text-xs">{r.salesperson||'-'}</td><td className="py-2 px-2">{canDelete && <button onClick={()=>delMut.mutate(r.id)} className="p-1 rounded hover:bg-red-50 text-red-400"><Trash2 size={12}/></button>}</td></tr>))}</tbody></table>
        </div>
      )}
    </div>
  )
}
