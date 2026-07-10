import { useState, useEffect } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { X, Save } from 'lucide-react'
import { productsApi } from '@/app/lib/api'
import { toast } from '@/app/stores/toast-store'

interface Props { open: boolean; product: Record<string, unknown> | null; onClose: () => void }

export default function EditProductDialog({ open, product, onClose }: Props) {
  const qc = useQueryClient()
  const [name, setName] = useState(''); const [cat, setCat] = useState('laptop'); const [specs, setSpecs] = useState('')
  const [orig, setOrig] = useState(''); const [mgr, setMgr] = useState(''); const [promo, setPromo] = useState('')
  const [desc, setDesc] = useState(''); const [imgUrl, setImgUrl] = useState('')
  const [detailedSpecs, setDetailedSpecs] = useState('{}'); const [useCases, setUseCases] = useState('[]')

  useEffect(() => {
    if (product) {
      setName(String(product.name || ''))
      setCat(String(product.category || 'laptop'))
      setSpecs(typeof product.specs === 'string' ? product.specs : JSON.stringify(product.specs || {}))
      setOrig(String(product.monthly_rental_original || ''))
      setMgr(String(product.monthly_rental_manager || ''))
      setPromo(String(product.monthly_rental_promo || ''))
      setDesc(String(product.description || ''))
      const images = typeof product.image_urls === 'string' ? (() => { try { return JSON.parse(product.image_urls) } catch { return [] } })() : (product.image_urls as string[]) || []
      setImgUrl(images[0] || '')
      setDetailedSpecs(typeof product.detailed_specs === 'string' ? product.detailed_specs : JSON.stringify(product.detailed_specs || {}))
      setUseCases(typeof product.use_cases === 'string' ? product.use_cases : JSON.stringify(product.use_cases || []))
    }
  }, [product])

  const updateMut = useMutation({
    mutationFn: () => productsApi.update(product?.id as number, {
      name, category: cat, specs, monthly_rental_original: Number(orig), monthly_rental_manager: Number(mgr), monthly_rental_promo: Number(promo),
      description: desc, image_urls: imgUrl ? JSON.stringify([imgUrl]) : '[]', detailed_specs: detailedSpecs, use_cases: useCases,
    }),
    onSuccess: () => { toast.success('设备已更新'); onClose(); qc.invalidateQueries({ queryKey: ['products'] }) },
    onError: () => toast.error('更新失败'),
  })

  if (!open || !product) return null
  const cls = "px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]"
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center" onClick={onClose}>
      <div className="bg-[var(--card)] rounded-2xl w-full max-w-md max-h-[85vh] overflow-y-auto shadow-2xl border border-[var(--border)]" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-[var(--border)]"><h2 className="font-bold">编辑设备</h2><button onClick={onClose} className="p-1.5 rounded-lg hover:bg-[var(--muted)]"><X size={16} /></button></div>
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <input value={name} onChange={e => setName(e.target.value)} placeholder="设备名称 *" className={cls} />
            <select value={cat} onChange={e => setCat(e.target.value)} className={cls}>
              <option value="laptop">笔记本电脑</option><option value="streaming">直播设备</option><option value="peripheral">外设配件</option><option value="software">软件服务</option>
            </select>
          </div>
          <input value={specs} onChange={e => setSpecs(e.target.value)} placeholder='配置 (JSON) 如: {"CPU":"i7","RAM":"16GB"}' className={cls} />
          <div className="grid grid-cols-3 gap-2">
            <input value={orig} onChange={e => setOrig(e.target.value)} placeholder="原价/月" type="number" className={cls} />
            <input value={mgr} onChange={e => setMgr(e.target.value)} placeholder="主管价/月" type="number" className={cls} />
            <input value={promo} onChange={e => setPromo(e.target.value)} placeholder="特惠价/月" type="number" className={cls} />
          </div>
          <textarea value={desc} onChange={e => setDesc(e.target.value)} placeholder="描述..." rows={2} className={`${cls} resize-none w-full`} />
          <input value={imgUrl} onChange={e => setImgUrl(e.target.value)} placeholder="图片URL（可选）" className={cls} />
          <textarea value={useCases} onChange={e => setUseCases(e.target.value)} placeholder='适用场景 (JSON) 如: ["设计","剪辑"]' rows={2} className={`${cls} resize-none w-full`} />
          <textarea value={detailedSpecs} onChange={e => setDetailedSpecs(e.target.value)} placeholder='详细参数 (JSON) 如: {"cpu":"M4","ram":"32GB"}' rows={3} className={`${cls} resize-none w-full`} />
          <button onClick={() => { if (name && orig) updateMut.mutate() }} disabled={updateMut.isPending}
            className="w-full py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 flex items-center justify-center gap-2 disabled:opacity-50">
            <Save size={16} />{updateMut.isPending ? '保存中...' : '保存修改'}
          </button>
        </div>
      </div>
    </div>
  )
}
