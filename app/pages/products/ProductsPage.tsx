import { useState, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Package, ShoppingCart, Trash2, X, FileText, Table, Image, Download, Check, Plus, Edit3, Upload } from 'lucide-react'
import { productsApi, quotesApi } from '@/app/lib/api'
import { useAuthStore } from '@/app/stores/auth-store'
import SearchInput from '@/app/components/shared/SearchInput'
import EmptyState from '@/app/components/shared/EmptyState'
import ProductDetailModal from '@/app/components/products/ProductDetailModal'
import AddProductDialog from '@/app/components/products/AddProductDialog'
import EditProductDialog from '@/app/components/products/EditProductDialog'
import { useQuoteStore, PRICE_TIERS, RENTAL_PERIODS } from '@/app/stores/quote-store'
import { toast } from '@/app/stores/toast-store'
import { cn } from '@/lib/utils'

const CAT_NAMES: Record<string, string> = { '': '全部', 'laptop': '笔记本电脑', 'streaming': '直播设备', 'peripheral': '外设配件', 'software': '软件服务' }

export default function ProductsPage() {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const qc = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)
  const isAdmin = currentUser?.role === 'admin'
  const [showQuoteModal, setShowQuoteModal] = useState(false)
  const [quoterName, setQuoterName] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [contactInfo, setContactInfo] = useState('')
  const [quoteTitle, setQuoteTitle] = useState('')
  const [exportMenu, setExportMenu] = useState(false)
  const [createdQuoteId, setCreatedQuoteId] = useState<number | null>(null)
  const [detailProduct, setDetailProduct] = useState<Record<string, unknown> | null>(null)
  const [showAddProduct, setShowAddProduct] = useState(false)
  const [editProduct, setEditProduct] = useState<Record<string, unknown> | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const store = useQuoteStore()

  const { data, isLoading } = useQuery({
    queryKey: ['products', search, category],
    queryFn: () => productsApi.list({ search, category, page: '1', page_size: '100' }),
  })
  const items = data?.data as { items?: Array<Record<string, unknown>> } | undefined

  const createMutation = useMutation({
    mutationFn: () =>
      quotesApi.create({ title: quoteTitle || `报价单 ${new Date().toLocaleDateString('zh-CN')}`, company_name: companyName, quoter_name: quoterName, contact_info: contactInfo, items: store.items }),
    onSuccess: (res) => { setCreatedQuoteId((res.data as Record<string, unknown>).id as number); toast.success('报价单生成成功') },
    onError: () => toast.error('生成报价单失败'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => productsApi.delete(id),
    onSuccess: () => { toast.success('已删除'); qc.invalidateQueries({ queryKey: ['products'] }) },
    onError: () => toast.error('删除失败'),
  })

  const batchImportMutation = useMutation({
    mutationFn: (items: Record<string, unknown>[]) => productsApi.batchImport(items),
    onSuccess: (res: any) => { toast.success(`已导入 ${res.data?.imported || 0} 个设备`); qc.invalidateQueries({ queryKey: ['products'] }) },
    onError: () => toast.error('导入失败'),
  })

  const handleBatchImport = () => {
    fileRef.current?.click()
  }
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const json = JSON.parse(reader.result as string)
        const items = Array.isArray(json) ? json : json.data || json.items || []
        if (items.length === 0) { toast.error('未找到有效数据') }
        else { batchImportMutation.mutate(items) }
      } catch { toast.error('JSON 格式不正确，请确保是 JSON 数组格式') }
    }
    reader.readAsText(f)
    e.target.value = ''
  }

  const handleAddToQuote = (p: Record<string, unknown>, tier: string) => {
    const pid = p.id as number
    const tierPrices: Record<string, number> = {
      original: (p.monthly_rental_original as number) || 0,
      manager: (p.monthly_rental_manager as number) || 0,
      promo: (p.monthly_rental_promo as number) || 0,
    }
    const price = tierPrices[tier] || tierPrices.original
    store.addItem({
      product_id: pid, product_name: p.name as string, specs: (p.specs as string) || '{}',
      monthly_rental_price: price, price_tier: tier,
      rental_period: 6, quantity: 1, subtotal: 0,
    })
    toast.success(`已加入报价单：${p.name} (${PRICE_TIERS[tier]})`)
  }

  const selectedCount = store.items.length
  const totalMonthly = store.totalMonthlyRental()
  const selectedIds = new Set(store.items.map((i) => i.product_id))

  return (
    <div className="flex flex-col h-full">
      <div className="p-6 pb-0 shrink-0">
        <div className="flex items-center justify-between mb-4">
          <div><h1 className="text-2xl font-bold">设备租赁</h1><p className="text-sm text-[var(--muted-foreground)] mt-1">选择设备加入报价单 · 原价/主管价/特惠价 · 三期/六期/一年起租</p></div>
          {isAdmin && (
            <div className="flex gap-2">
              <button onClick={handleBatchImport} disabled={batchImportMutation.isPending} className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[var(--border)] text-sm font-medium hover:bg-[var(--muted)] disabled:opacity-50"><Upload size={16} />{batchImportMutation.isPending ? '导入中...' : '批量导入'}</button>
              <button onClick={() => setShowAddProduct(true)} className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--primary)] text-white font-medium text-sm hover:opacity-90"><Plus size={18} />添加设备</button>
            </div>
          )}
          <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleFileChange} />
        </div>
        <div className="flex gap-3">
          <SearchInput placeholder="搜索设备..." value={search} onChange={setSearch} className="flex-1 max-w-sm" />
          <div className="flex gap-2">{Object.entries(CAT_NAMES).map(([k, v]) => <button key={k} onClick={() => setCategory(k)} className={cn('px-3 py-2 rounded-lg text-xs font-medium', category === k ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)] hover:bg-[var(--border)]')}>{v}</button>)}</div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {isLoading ? <p className="text-sm text-[var(--muted-foreground)]">加载中...</p>
        : items?.items?.length ? (
          <div className="grid grid-cols-5 gap-2">
            {items.items.map((p) => {
              const orig = (p.monthly_rental_original as number) || 0
              const mgrp = (p.monthly_rental_manager as number) || 0
              const prom = (p.monthly_rental_promo as number) || 0
              const isSelected = selectedIds.has(p.id as number)
              const images: string[] = typeof p.image_urls === 'string' ? (() => { try { return JSON.parse(p.image_urls) } catch { return [] } })() : (p.image_urls as string[]) || []

              return (
                <div key={p.id as number} className="bg-[var(--card)] rounded-lg border-2 border-[var(--border)] overflow-hidden hover:shadow-md transition-all group">
                  <div className="relative h-28 bg-gray-100 dark:bg-gray-800 cursor-pointer overflow-hidden" onClick={() => setDetailProduct(p)}>
                    {images[0] ? <img src={images[0]} alt="" className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center"><Package size={24} className="text-gray-300" /></div>}
                    {isSelected && <div className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[var(--primary)] flex items-center justify-center"><Check size={10} className="text-white" /></div>}
                    {isAdmin && (
                      <div className="absolute top-1 left-1 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button onClick={(e) => { e.stopPropagation(); setEditProduct(p) }} className="w-6 h-6 rounded-full bg-white/90 dark:bg-black/60 flex items-center justify-center hover:bg-blue-100" title="编辑"><Edit3 size={11} className="text-blue-600" /></button>
                        <button onClick={(e) => { e.stopPropagation(); if (confirm('确定删除该设备？')) deleteMutation.mutate(p.id as number) }} className="w-6 h-6 rounded-full bg-white/90 dark:bg-black/60 flex items-center justify-center hover:bg-red-100" title="删除"><Trash2 size={11} className="text-red-500" /></button>
                      </div>
                    )}
                  </div>
                  <div className="p-2">
                    <h3 className="font-semibold text-sm truncate mb-1 cursor-pointer" onClick={() => setDetailProduct(p)}>{p.name as string}</h3>
                    <div className="flex items-baseline gap-1 mb-1.5">
                      <span className="text-base font-bold text-[var(--primary)]">¥{orig.toLocaleString()}</span><span className="text-[10px] text-[var(--muted-foreground)]">/月起</span>
                      {prom > 0 && <span className="text-[10px] text-orange-500 font-medium ml-auto">¥{prom.toLocaleString()}</span>}
                    </div>
                    <div className="flex gap-1">
                      {orig > 0 && <button onClick={() => handleAddToQuote(p, 'original')} className={cn('flex-1 py-0.5 rounded text-[10px] font-medium', isSelected && store.items.find((i) => i.product_id === p.id)?.price_tier === 'original' ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] hover:bg-[var(--border)]')}>原价</button>}
                      {mgrp > 0 && <button onClick={() => handleAddToQuote(p, 'manager')} className={cn('flex-1 py-0.5 rounded text-[10px] font-medium', isSelected && store.items.find((i) => i.product_id === p.id)?.price_tier === 'manager' ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] hover:bg-[var(--border)]')}>主管价</button>}
                      {prom > 0 && <button onClick={() => handleAddToQuote(p, 'promo')} className={cn('flex-1 py-0.5 rounded text-[10px] font-medium border', isSelected && store.items.find((i) => i.product_id === p.id)?.price_tier === 'promo' ? 'bg-orange-500 text-white border-orange-500' : 'bg-orange-50 text-orange-600 border-orange-200 hover:bg-orange-100')}>特惠价</button>}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        ) : <EmptyState icon={<Package size={32} />} title="暂无设备" description="联系管理员添加租赁设备后即可开始生成报价单" />}
      </div>

      {/* Floating cart bar */}
      {selectedCount > 0 && (
        <div className="shrink-0 border-t border-[var(--border)] bg-[var(--card)] px-6 py-3 flex items-center justify-between shadow-lg">
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2 text-sm font-semibold"><ShoppingCart size={18} className="text-[var(--primary)]" />已选 <span className="text-[var(--primary)]">{selectedCount}</span> 件</div>
            <span className="text-sm text-[var(--muted-foreground)]">月租金合计：<span className="font-semibold text-[var(--foreground)]">¥{totalMonthly.toLocaleString()}</span></span>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => store.clear()} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm text-[var(--muted-foreground)] hover:bg-[var(--muted)]"><Trash2 size={16} />清空</button>
            <button onClick={() => { setQuoteTitle(''); setQuoterName(''); setCompanyName(''); setContactInfo(''); setCreatedQuoteId(null); setShowQuoteModal(true) }}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[var(--primary)] text-white font-medium text-sm hover:opacity-90">生成报价单</button>
          </div>
        </div>
      )}

      {/* Quote edit modal */}
      {showQuoteModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center">
          <div className="bg-[var(--card)] rounded-2xl w-full max-w-5xl max-h-[90vh] shadow-2xl border border-[var(--border)] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between p-5 border-b border-[var(--border)] shrink-0">
              <h2 className="text-lg font-bold">编辑报价单</h2>
              <button onClick={() => setShowQuoteModal(false)} className="p-1.5 rounded-lg hover:bg-[var(--muted)]"><X size={18} /></button>
            </div>
            <div className="p-5 border-b border-[var(--border)] grid grid-cols-4 gap-3 shrink-0">
              <div><label className="text-xs text-[var(--muted-foreground)] mb-1 block">报价单名称</label><input type="text" value={quoteTitle} onChange={(e) => setQuoteTitle(e.target.value)} placeholder="如：XX公司办公设备租赁" className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" /></div>
              <div><label className="text-xs text-[var(--muted-foreground)] mb-1 block">公司抬头</label><input type="text" value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="贵公司名称" className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" /></div>
              <div><label className="text-xs text-[var(--muted-foreground)] mb-1 block">报价人</label><input type="text" value={quoterName} onChange={(e) => setQuoterName(e.target.value)} placeholder="您的姓名" className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" /></div>
              <div><label className="text-xs text-[var(--muted-foreground)] mb-1 block">联系方式</label><input type="text" value={contactInfo} onChange={(e) => setContactInfo(e.target.value)} placeholder="电话/邮箱" className="w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" /></div>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-[var(--border)]">
                  <th className="text-left py-2 font-medium text-[var(--muted-foreground)]">设备</th><th className="text-left py-2 font-medium text-[var(--muted-foreground)]">配置</th>
                  <th className="text-right py-2 font-medium text-[var(--muted-foreground)] w-24">月租金</th><th className="text-center py-2 font-medium text-[var(--muted-foreground)] w-28">价格类型</th>
                  <th className="text-center py-2 font-medium text-[var(--muted-foreground)] w-24">租期</th><th className="text-right py-2 font-medium text-[var(--muted-foreground)] w-16">数量</th>
                  <th className="text-right py-2 font-medium text-[var(--muted-foreground)] w-28">小计</th><th className="w-10"></th>
                </tr></thead>
                <tbody>
                  {store.items.map((item) => (
                    <tr key={item.product_id} className="border-b border-[var(--border)]">
                      <td className="py-2 font-medium text-xs">{item.product_name}</td>
                      <td className="py-2"><input type="text" value={item.specs} onChange={(e) => store.updateItem(item.product_id, { specs: e.target.value })} className="w-full px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs outline-none focus:ring-1 focus:ring-[var(--ring)]" /></td>
                      <td className="py-2"><input type="number" value={item.monthly_rental_price} onChange={(e) => store.updateItem(item.product_id, { monthly_rental_price: Number(e.target.value) || 0 })} className="w-full px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs text-right outline-none focus:ring-1 focus:ring-[var(--ring)]" /></td>
                      <td className="py-2"><select value={item.price_tier} onChange={(e) => store.updateItem(item.product_id, { price_tier: e.target.value })} className="w-full px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs outline-none focus:ring-1 focus:ring-[var(--ring)]">{Object.entries(PRICE_TIERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
                      <td className="py-2"><select value={item.rental_period} onChange={(e) => store.updateItem(item.product_id, { rental_period: Number(e.target.value) })} className="w-full px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs text-center outline-none focus:ring-1 focus:ring-[var(--ring)]">{RENTAL_PERIODS.map((p) => <option key={p} value={p}>{p}个月{p >= 12 ? '(一年)' : p >= 6 ? '(六期)' : '(三期)'}</option>)}</select></td>
                      <td className="py-2"><input type="number" value={item.quantity} onChange={(e) => store.updateItem(item.product_id, { quantity: Number(e.target.value) || 1 })} className="w-full px-2 py-1 rounded-lg border border-[var(--border)] bg-[var(--background)] text-xs text-right outline-none focus:ring-1 focus:ring-[var(--ring)]" /></td>
                      <td className="py-2 text-right font-semibold text-xs">¥{item.subtotal.toLocaleString()}</td>
                      <td className="py-2"><button onClick={() => store.removeItem(item.product_id)} className="p-1 rounded-lg hover:bg-red-50 text-red-400"><Trash2 size={14} /></button></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td colSpan={6} className="py-3 text-right font-bold text-base">合计：</td><td className="py-3 text-right font-bold text-lg text-[var(--primary)]">¥{store.totalAmount().toLocaleString()}</td><td></td></tr></tfoot>
              </table>
            </div>
            <div className="p-5 border-t border-[var(--border)] flex items-center justify-between shrink-0">
              {createdQuoteId ? (
                <div className="flex items-center gap-2">
                  <span className="text-sm text-green-600 font-medium">QT-{String(createdQuoteId).padStart(4, '0')}</span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 cursor-pointer hover:bg-blue-200" onClick={() => fetch(`/api/quotes/${createdQuoteId}/status?status=sent`, {method:'PUT'})}>已保存</span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-yellow-100 text-yellow-700 cursor-pointer hover:bg-yellow-200" onClick={() => fetch(`/api/quotes/${createdQuoteId}/status?status=accepted`, {method:'PUT'})}>已发送</span>
                  <div className="relative">
                    <button onClick={() => setExportMenu(!exportMenu)} className="flex items-center gap-2 px-4 py-2 rounded-xl bg-green-500 text-white text-sm font-medium hover:bg-green-600"><Download size={16} />导出报价单</button>
                    {exportMenu && (
                      <div className="absolute bottom-full mb-2 left-0 bg-[var(--card)] rounded-xl border border-[var(--border)] shadow-xl p-1.5 flex gap-1">
                        <a href={quotesApi.exportPdfUrl(createdQuoteId)} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm hover:bg-[var(--muted)] whitespace-nowrap"><FileText size={16} />PDF</a>
                        <a href={quotesApi.exportHtmlUrl(createdQuoteId)} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm hover:bg-[var(--muted)] whitespace-nowrap"><Table size={16} />网页表格</a>
                        <a href={quotesApi.exportImageUrl(createdQuoteId)} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm hover:bg-[var(--muted)] whitespace-nowrap"><Image size={16} />图片卡片</a>
                      </div>
                    )}
                  </div>
                </div>
              ) : <div />}
              <div className="flex gap-3">
                <button onClick={() => setShowQuoteModal(false)} className="px-4 py-2 rounded-xl bg-[var(--muted)] text-sm font-medium hover:bg-[var(--border)]">取消</button>
                <button onClick={() => createMutation.mutate()} disabled={createMutation.isPending} className="px-6 py-2 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50">
                  {createMutation.isPending ? '保存中...' : '保存报价单'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Product detail modal */}
      <ProductDetailModal
        open={!!detailProduct}
        product={detailProduct}
        onClose={() => setDetailProduct(null)}
        onAddToQuote={handleAddToQuote}
        isInQuote={detailProduct ? selectedIds.has(detailProduct.id as number) : false}
      />
      <AddProductDialog open={showAddProduct} onClose={() => setShowAddProduct(false)} />
      <EditProductDialog open={!!editProduct} product={editProduct} onClose={() => setEditProduct(null)} />
    </div>
  )
}
