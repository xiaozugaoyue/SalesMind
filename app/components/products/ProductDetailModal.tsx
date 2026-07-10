import { useState } from 'react'
import { X, ChevronLeft, ChevronRight, Monitor, Cpu, HardDrive, Camera, Zap, ShoppingCart, Users } from 'lucide-react'
import { cn } from '@/lib/utils'

interface ProductDetailModalProps {
  open: boolean
  product: Record<string, unknown> | null
  onClose: () => void
  onAddToQuote: (product: Record<string, unknown>, tier: string) => void
  isInQuote: boolean
}

export default function ProductDetailModal({ open, product, onClose, onAddToQuote, isInQuote }: ProductDetailModalProps) {
  const [activeImage, setActiveImage] = useState(0)
  const [activeTab, setActiveTab] = useState<'specs' | 'compare'>('specs')

  if (!open || !product) return null

  const images: string[] = typeof product.image_urls === 'string'
    ? (() => { try { return JSON.parse(product.image_urls) } catch { return [] } })()
    : (product.image_urls as string[]) || []
  const specs: Record<string, string> = typeof product.detailed_specs === 'string'
    ? (() => { try { return JSON.parse(product.detailed_specs) } catch { return {} } })()
    : (product.detailed_specs as Record<string, string>) || {}
  const useCases: string[] = typeof product.use_cases === 'string'
    ? (() => { try { return JSON.parse(product.use_cases) } catch { return [] } })()
    : (product.use_cases as string[]) || []

  const priceSpecs = [
    { key: 'original', label: '原价', price: product.monthly_rental_original as number },
    { key: 'manager', label: '主管价', price: product.monthly_rental_manager as number },
    { key: 'promo', label: '特惠价', price: product.monthly_rental_promo as number },
  ].filter(p => (p.price as number) > 0)

  const specGroups: Record<string, { icon: React.ReactNode; label: string; keys: string[] }> = {
    cpu: { icon: <Cpu size={14} />, label: '处理器', keys: ['cpu', 'gpu'] },
    memory: { icon: <HardDrive size={14} />, label: '存储', keys: ['ram', 'storage'] },
    display: { icon: <Monitor size={14} />, label: '屏幕', keys: ['display', 'resolution', 'refresh_rate', 'brightness', 'color_accuracy', 'size', 'panel'] },
    video: { icon: <Camera size={14} />, label: '摄像', keys: ['sensor', 'video', 'iso', 'af', 'mount'] },
    power: { icon: <Zap size={14} />, label: '供电', keys: ['battery', 'power', 'connectivity'] },
    other: { icon: <Monitor size={14} />, label: '其他', keys: [] },
  }

  const CN_LABELS: Record<string, string> = {
    brand: '品牌', model: '型号',
    cpu: '处理器', gpu: '显卡', ram: '内存', storage: '硬盘',
    display: '屏幕', resolution: '分辨率', refresh_rate: '刷新率', brightness: '亮度', color_accuracy: '色准', size: '尺寸', panel: '面板',
    sensor: '传感器', video: '视频录制', iso: 'ISO', af: '自动对焦', mount: '镜头卡口',
    battery: '电池', power: '功率', connectivity: '连接方式',
    dpi: 'DPI', buttons: '按键',
    switch: '轴体', layout: '配列',
    apps: '包含应用', users: '用户数', email: '邮箱', security: '安全',
    ports: '接口', weight: '重量', warranty: '保修', os: '操作系统',
    stand: '支架', control: '控制方式', features: '特性',
    compatibility: '兼容性',
  }

  const cnLabel = (key: string) => CN_LABELS[key] || key

  const groupedSpecs: Record<string, Record<string, string>> = {}
  const remaining = { ...specs }
  for (const [groupId, group] of Object.entries(specGroups)) {
    groupedSpecs[groupId] = {}
    for (const key of group.keys) {
      if (remaining[key]) { groupedSpecs[groupId][key] = remaining[key]; delete remaining[key] }
    }
  }
  for (const [k, v] of Object.entries(remaining)) {
    if (!groupedSpecs.other) groupedSpecs.other = {}
    groupedSpecs.other[k] = v
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center" onClick={onClose}>
      <div className="bg-[var(--card)] rounded-2xl w-full max-w-2xl max-h-[80vh] shadow-2xl border border-[var(--border)] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-[var(--border)] shrink-0">
          <div>
            <h2 className="text-xl font-bold">{product.name as string}</h2>
            <p className="text-sm text-[var(--muted-foreground)]">{product.category as string === 'laptop' ? '笔记本电脑' : product.category as string === 'streaming' ? '直播设备' : product.category as string === 'peripheral' ? '外设配件' : '软件服务'}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-[var(--muted)]"><X size={20} /></button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {/* Image gallery */}
          {images.length > 0 && (
            <div className="relative bg-gray-100 dark:bg-gray-900 h-48 flex items-center justify-center">
              <img src={images[activeImage]} alt="" className="w-full h-full object-cover" />
              {images.length > 1 && (
                <>
                  <button onClick={() => setActiveImage((p) => (p - 1 + images.length) % images.length)} className="absolute left-3 w-8 h-8 rounded-full bg-white/80 dark:bg-black/50 flex items-center justify-center"><ChevronLeft size={18} /></button>
                  <button onClick={() => setActiveImage((p) => (p + 1) % images.length)} className="absolute right-3 w-8 h-8 rounded-full bg-white/80 dark:bg-black/50 flex items-center justify-center"><ChevronRight size={18} /></button>
                  <div className="absolute bottom-3 flex gap-1.5">{images.map((_, i) => <button key={i} onClick={() => setActiveImage(i)} className={cn('w-2 h-2 rounded-full transition-colors', i === activeImage ? 'bg-[var(--primary)]' : 'bg-white/50')} />)}</div>
                </>
              )}
            </div>
          )}

          <div className="p-5 space-y-5">
            {/* Price tiers */}
            <div className="grid grid-cols-3 gap-3">
              {priceSpecs.map(({ key, label, price }) => (
                <div key={key} className={cn('rounded-xl p-3 border text-center', key === 'promo' && priceSpecs.length > 2 ? 'border-orange-300 bg-orange-50 dark:bg-orange-950' : 'border-[var(--border)]')}>
                  <div className="text-xs text-[var(--muted-foreground)] mb-1">{label}</div>
                  <div className={cn('text-2xl font-bold', key === 'promo' && priceSpecs.length > 2 ? 'text-orange-500' : 'text-[var(--primary)]')}>¥{price.toLocaleString()}<span className="text-sm font-normal">/月</span></div>
                </div>
              ))}
            </div>

            {/* Description */}
            <p className="text-sm text-[var(--muted-foreground)]">{product.description as string}</p>

            {/* Use cases */}
            {useCases.length > 0 && (
              <div>
                <h4 className="text-sm font-semibold flex items-center gap-1.5 mb-2"><Users size={14} />适用岗位/用途</h4>
                <div className="flex flex-wrap gap-1.5">
                  {useCases.map((uc) => <span key={uc} className="text-xs px-2.5 py-1 rounded-full bg-[var(--accent)] text-[var(--accent-foreground)]">{uc}</span>)}
                </div>
              </div>
            )}

            {/* Specs tabs */}
            <div>
              <div className="flex gap-1 border-b border-[var(--border)] mb-3">
                <button onClick={() => setActiveTab('specs')} className={cn('px-3 py-2 text-sm font-medium border-b-2 -mb-[1px]', activeTab === 'specs' ? 'border-[var(--primary)] text-[var(--primary)]' : 'border-transparent text-[var(--muted-foreground)]')}>详细参数</button>
                <button onClick={() => setActiveTab('compare')} className={cn('px-3 py-2 text-sm font-medium border-b-2 -mb-[1px]', activeTab === 'compare' ? 'border-[var(--primary)] text-[var(--primary)]' : 'border-transparent text-[var(--muted-foreground)]')}>性能对比</button>
              </div>

              {activeTab === 'specs' && (
                <div className="space-y-4">
                  {Object.entries(groupedSpecs).filter(([, g]) => Object.keys(g).length > 0).map(([groupId, group]) => {
                    const specGroup = specGroups[groupId]
                    return (
                      <div key={groupId}>
                        <h4 className="text-xs font-semibold text-[var(--muted-foreground)] uppercase mb-2 flex items-center gap-1.5">{specGroup?.icon}{specGroup?.label || groupId}</h4>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                          {Object.entries(group).map(([k, v]) => (
                            <div key={k} className="flex justify-between text-sm py-1 border-b border-[var(--border)] last:border-0">
                              <span className="text-[var(--muted-foreground)]">{cnLabel(k)}</span>
                              <span className="font-medium text-right">{v}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {activeTab === 'compare' && (
                <div className="text-sm text-[var(--muted-foreground)]">
                  <p>该设备在同类别中定位：</p>
                  <div className="mt-2 space-y-2">
                    {priceSpecs.length >= 3 && (
                      <div className="flex items-center gap-2 p-3 rounded-xl bg-[var(--muted)]">
                        <span className="w-20 text-xs">价格区间</span>
                        <div className="flex-1 h-2 bg-gray-200 dark:bg-gray-700 rounded-full relative">
                          <div className="absolute left-0 top-0 h-2 bg-gradient-to-r from-green-400 via-blue-400 to-orange-400 rounded-full w-full" />
                        </div>
                        <span className="text-xs font-medium">¥{(priceSpecs[2].price as number)} ~ ¥{(priceSpecs[0].price as number)}</span>
                      </div>
                    )}
                    {product.category === 'laptop' && specs.cpu && (
                      <div className="flex items-center gap-2 p-3 rounded-xl bg-[var(--muted)]">
                        <span className="w-20 text-xs">处理器性能</span>
                        <div className="flex-1 h-1.5 bg-gray-200 dark:bg-gray-700 rounded-full">
                          <div className="h-full bg-[var(--primary)] rounded-full" style={{ width: specs.cpu.includes('Ultra') || specs.cpu.includes('M4') ? '85%' : specs.cpu.includes('Ryzen') ? '70%' : '50%' }} />
                        </div>
                      </div>
                    )}
                    {specs.display && (
                      <div className="flex items-center gap-2 p-3 rounded-xl bg-[var(--muted)]">
                        <span className="w-20 text-xs">屏幕素质</span>
                        <div className="flex-1 h-1.5 bg-gray-200 dark:bg-gray-700 rounded-full">
                          <div className="h-full bg-[var(--primary)] rounded-full" style={{ width: specs.display.includes('4K') || specs.display.includes('OLED') || specs.display.includes('XDR') ? '95%' : specs.display.includes('QHD') || specs.display.includes('2.8K') ? '75%' : '50%' }} />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-5 border-t border-[var(--border)] flex items-center justify-between shrink-0">
          <div className="flex gap-2">
            {priceSpecs.map(({ key, label, price }) => (
              <button key={key} onClick={() => onAddToQuote(product, key)}
                disabled={isInQuote}
                className={cn('px-4 py-2 rounded-xl text-sm font-medium transition-colors',
                  isInQuote ? 'bg-green-100 text-green-700' : 'hover:bg-[var(--muted)] border border-[var(--border)]',
                  key === 'promo' && priceSpecs.length > 2 && !isInQuote && 'border-orange-300 text-orange-600'
                )}>
                {isInQuote ? '已加入' : `${label} ¥${price.toLocaleString()}/月`}
              </button>
            ))}
          </div>
          <button onClick={() => { onAddToQuote(product, 'original'); onClose() }}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[var(--primary)] text-white font-medium text-sm hover:opacity-90">
            <ShoppingCart size={16} />加入报价单
          </button>
        </div>
      </div>
    </div>
  )
}
