import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Search, Plus, Send, Phone, X, Building2, Briefcase, Tags, User, MessageCircle, MapPin } from 'lucide-react'
import { cardsApi } from '@/app/lib/api'
import { toast } from '@/app/stores/toast-store'
import { cn } from '@/lib/utils'

export default function CardsPage() {
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [name, setName] = useState(''); const [company, setCompany] = useState(''); const [position, setPosition] = useState(''); const [phone, setPhone] = useState(''); const [tags, setTags] = useState('')
  const [industry, setIndustry] = useState(''); const [cardType, setCardType] = useState(''); const [intro, setIntro] = useState(''); const [wechat, setWechat] = useState('')
  const [showForm, setShowForm] = useState(false)
  const { data, isLoading } = useQuery({ queryKey: ['cards', search], queryFn: () => cardsApi.list({ search, page_size: '50' }) })
  const cards = (data?.data?.items || []) as Array<Record<string, unknown>>

  const addMut = useMutation({
    mutationFn: () => cardsApi.add({ name, company, position, phone, tags, industry, card_type: cardType, intro, wechat }),
    onSuccess: () => { setName(''); setCompany(''); setPosition(''); setPhone(''); setTags(''); setIndustry(''); setCardType(''); setIntro(''); setWechat(''); setShowForm(false); qc.invalidateQueries({ queryKey: ['cards'] }); toast.success('名片已发布') },
    onError: () => toast.error('发布失败，请重试'),
  })

  const colors = ['#4F6EF7','#7C5CFC','#22C55E','#F97316','#EAB308','#EF4444','#06B6D4','#EC4899','#8B5CF6','#10B981']

  return (
    <div className="p-6 space-y-5 h-full overflow-y-auto">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">📇 名片共享</h1>
          <p className="text-sm text-[var(--muted-foreground)] mt-1">人脉网络 · 资源互换 · 高效对接</p>
        </div>
        <button onClick={() => setShowForm(!showForm)}
          className={cn('flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium transition-all',
            showForm ? 'bg-[var(--muted)] text-[var(--foreground)]' : 'bg-[var(--primary)] text-white hover:opacity-90')}>
          {showForm ? <X size={18} /> : <Plus size={18} />}
          {showForm ? '取消' : '添加名片'}
        </button>
      </div>

      {/* Add Form */}
      <div className={cn('bg-[var(--card)] rounded-2xl border border-[var(--border)] overflow-hidden transition-all duration-300',
        showForm ? 'max-h-[500px] opacity-100 p-5' : 'max-h-0 opacity-0 p-0 border-transparent')}>
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <input value={name} onChange={e => setName(e.target.value)} placeholder="姓名 *" className="px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
            <input value={company} onChange={e => setCompany(e.target.value)} placeholder="公司" className="px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
            <input value={position} onChange={e => setPosition(e.target.value)} placeholder="职位" className="px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
          </div>
          <div className="grid grid-cols-4 gap-3">
            <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="电话" className="px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
            <input value={wechat} onChange={e => setWechat(e.target.value)} placeholder="微信号" className="px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
            <input value={industry} onChange={e => setIndustry(e.target.value)} placeholder="行业" className="px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
            <select value={cardType} onChange={e => setCardType(e.target.value)} className="px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none">
              <option value="">类型</option><option value="甲方">甲方</option><option value="乙方">乙方</option><option value="合作伙伴">合作伙伴</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input value={tags} onChange={e => setTags(e.target.value)} placeholder="标签（逗号分隔）" className="px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
          </div>
          <textarea value={intro} onChange={e => setIntro(e.target.value)} placeholder="简介..." rows={2} className="w-full px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)] resize-none" />
          <button onClick={() => { if (name) addMut.mutate() }} disabled={addMut.isPending}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50">
            <Send size={14} />{addMut.isPending ? '发布中...' : '发布名片'}
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" />
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="搜索姓名、公司、职位、标签..."
          className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--card)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
      </div>

      {/* Cards Grid */}
      {isLoading ? (
        <div className="grid grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-5 animate-pulse">
              <div className="flex items-start gap-3 mb-3">
                <div className="w-12 h-12 rounded-xl bg-[var(--muted)]" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 bg-[var(--muted)] rounded w-2/3" />
                  <div className="h-3 bg-[var(--muted)] rounded w-1/2" />
                </div>
              </div>
              <div className="space-y-2">
                <div className="h-3 bg-[var(--muted)] rounded w-full" />
                <div className="h-3 bg-[var(--muted)] rounded w-3/4" />
              </div>
            </div>
          ))}
        </div>
      ) : cards.length > 0 ? (
        <div className="grid grid-cols-4 gap-4">
          {cards.map((c: any) => {
            const parsedTags = (() => { try { return JSON.parse(c.tags || '[]') } catch { return c.tags ? String(c.tags).split(',') : [] } })()
            return (
              <div key={c.id} className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-5 hover:shadow-lg hover:border-[var(--ring)]/30 transition-all group">
                {/* Header */}
                <div className="flex items-start gap-3 mb-3">
                  <div className="w-12 h-12 rounded-xl flex items-center justify-center text-white text-sm font-bold shrink-0 shadow-md"
                    style={{ background: `linear-gradient(135deg, ${colors[Math.abs((c.name||'?').charCodeAt(0)||0) % colors.length]}, ${colors[(Math.abs((c.name||'?').charCodeAt(0)||0) + 1) % colors.length]})` }}>
                    {(c.name||'?').slice(0, 2)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="font-semibold text-sm">{c.name}</h3>
                      {c.card_type && (
                        <span className={cn('text-[9px] px-1.5 py-0.5 rounded-full font-medium',
                          c.card_type === '甲方' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300' :
                          c.card_type === '乙方' ? 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300' :
                          'bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-300')}>
                          {String(c.card_type)}
                        </span>
                      )}
                    </div>
                    {(c.company || c.position) && (
                      <p className="text-[11px] text-[var(--muted-foreground)] mt-0.5">
                        {[c.company, c.position].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    {c.industry && (
                      <div className="flex items-center gap-1 mt-1 text-[10px] text-[var(--muted-foreground)]">
                        <MapPin size={10} />{String(c.industry)}
                      </div>
                    )}
                  </div>
                </div>

                {/* Intro */}
                {c.intro && <p className="text-[11px] text-[var(--muted-foreground)] mb-3 leading-relaxed line-clamp-2">{String(c.intro)}</p>}

                {/* Contact Info */}
                <div className="space-y-1.5 mb-3 p-2.5 rounded-xl bg-[var(--muted)]">
                  {c.phone && (
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <Phone size={11} className="text-green-500 shrink-0" />
                      <span className="font-medium text-[var(--foreground)]">{String(c.phone)}</span>
                    </div>
                  )}
                  {c.wechat && (
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <MessageCircle size={11} className="text-green-500 shrink-0" />
                      <span className="text-[var(--foreground)]">{String(c.wechat)}</span>
                    </div>
                  )}
                  {!c.phone && !c.wechat && (
                    <p className="text-[10px] text-[var(--muted-foreground)] text-center">暂无联系方式</p>
                  )}
                </div>

                {/* Tags */}
                {parsedTags.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {parsedTags.map((t: string) => (
                      <span key={t} className="text-[9px] px-2 py-0.5 rounded-full bg-[var(--accent)]/10 text-[var(--accent-foreground)] font-medium">
                        {t.trim()}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-16 text-[var(--muted-foreground)]">
          <User size={48} className="mb-4 opacity-20" />
          <p className="text-sm font-medium">暂无名片</p>
          <p className="text-xs mt-1">点击上方按钮添加第一张名片</p>
        </div>
      )}
    </div>
  )
}
