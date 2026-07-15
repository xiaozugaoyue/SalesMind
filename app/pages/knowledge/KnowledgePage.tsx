import { useState, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, BookOpen, Search, X, Trash2, Edit3, Eye, FileText, Upload, Download } from 'lucide-react'
import { knowledgeApi } from '@/app/lib/api'
import { useAuthStore } from '@/app/stores/auth-store'
import { toast } from '@/app/stores/toast-store'
import { cn } from '@/lib/utils'

const CATEGORIES = ['', 'sales-script', 'product', 'faq', 'objection']
const CAT_LABELS: Record<string, string> = { '': '全部', 'sales-script': '销售话术', 'product': '产品资料', 'faq': '常见问题', 'objection': '异议处理' }

export default function KnowledgePage() {
  const qc = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)
  const isAdmin = currentUser?.role === 'admin'
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [showCreate, setShowCreate] = useState(false)
  const [editItem, setEditItem] = useState<Record<string, unknown> | null>(null)
  const [viewItem, setViewItem] = useState<Record<string, unknown> | null>(null)

  const { data, isLoading } = useQuery({
    queryKey: ['knowledge', search, category],
    queryFn: () => knowledgeApi.list({ search, category, page: '1', page_size: '50' }),
  })
  const items = data?.data as { items?: Array<Record<string, unknown>>; total?: number } | undefined

  const delMut = useMutation({
    mutationFn: (id: number) => knowledgeApi.delete(id),
    onSuccess: () => { toast.success('已删除'); qc.invalidateQueries({ queryKey: ['knowledge'] }) },
    onError: () => toast.error('删除失败'),
  })

  return (
    <div className="p-6 space-y-4 h-full overflow-y-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-purple-500 flex items-center justify-center">
              <BookOpen size={18} className="text-white" />
            </span>
            知识库
          </h1>
          <p className="text-sm text-[var(--muted-foreground)] mt-1">销售资料 · 产品文档 · 经验沉淀</p>
        </div>
        {isAdmin && (
          <button onClick={() => setShowCreate(true)}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white font-medium text-sm hover:opacity-90 shadow-md shadow-[var(--primary)]/25">
            <Plus size={18} />添加知识
          </button>
        )}
      </div>

      {/* Search & Filters */}
      <div className="flex gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="全文搜索知识库..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--card)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
        </div>
        <div className="flex gap-2">
          {CATEGORIES.map((c) => (
            <button key={c} onClick={() => setCategory(c)}
              className={cn('px-3 py-2 rounded-lg text-xs font-medium transition-colors',
                category === c ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)] hover:bg-[var(--border)]')}>
              {CAT_LABELS[c] || c}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="grid grid-cols-2 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-5 animate-pulse space-y-3">
              <div className="h-5 bg-[var(--muted)] rounded w-3/4" />
              <div className="h-3 bg-[var(--muted)] rounded w-full" />
              <div className="h-3 bg-[var(--muted)] rounded w-2/3" />
              <div className="flex gap-2"><div className="h-5 w-16 bg-[var(--muted)] rounded-full" /><div className="h-5 w-12 bg-[var(--muted)] rounded-full" /></div>
            </div>
          ))}
        </div>
      ) : items?.items?.length ? (
        <div className="grid grid-cols-2 gap-4">
          {items.items.map((k) => {
            const hasFile = !!(k.file_url as string)
            const fileExt = hasFile ? String(k.file_url).split('.').pop()?.toLowerCase() : ''
            return (
              <div key={k.id as number} className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-5 hover:shadow-lg hover:border-[var(--ring)]/20 transition-all group">
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    {hasFile ? (
                      <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900 flex items-center justify-center shrink-0">
                        <FileText size={18} className="text-blue-600 dark:text-blue-400" />
                      </div>
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-[var(--muted)] flex items-center justify-center shrink-0">
                        <BookOpen size={18} className="text-[var(--muted-foreground)]" />
                      </div>
                    )}
                    <h3 className="font-semibold text-sm line-clamp-1">{k.title as string}</h3>
                  </div>
                  <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                    <button onClick={() => setViewItem(k)} className="p-1.5 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900 text-blue-500" title="查看">
                      <Eye size={14} /></button>
                    {isAdmin && (
                      <>
                        <button onClick={() => setEditItem(k)} className="p-1.5 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900 text-amber-500" title="编辑">
                          <Edit3 size={14} /></button>
                        <button onClick={() => { if (confirm('确定删除这条知识？')) delMut.mutate(k.id as number) }}
                          className="p-1.5 rounded-lg hover:bg-red-100 dark:hover:bg-red-900 text-red-400" title="删除"><Trash2 size={14} /></button>
                      </>
                    )}
                  </div>
                </div>

                <p className="text-[12px] text-[var(--muted-foreground)] line-clamp-3 leading-relaxed mb-3">{k.content as string}</p>

                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] px-2 py-1 rounded-full bg-[var(--accent)]/10 text-[var(--accent-foreground)] font-medium">
                    {CAT_LABELS[String(k.category)] || String(k.category || '未分类')}
                  </span>
                  {hasFile && (
                    <span className="text-[10px] px-2 py-1 rounded-full bg-blue-100 dark:bg-blue-900 text-blue-600 dark:text-blue-400 font-medium flex items-center gap-1">
                      <Upload size={9} />{fileExt?.toUpperCase() || 'FILE'}
                    </span>
                  )}
                  <span className="text-[10px] text-[var(--muted-foreground)] ml-auto">
                    {(k.created_at as string)?.slice(0, 10)}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-20 text-[var(--muted-foreground)]">
          <BookOpen size={48} className="mb-4 opacity-20" />
          <p className="text-sm font-medium">知识库为空</p>
          <p className="text-xs mt-1">点击"添加知识"来构建团队知识库</p>
        </div>
      )}

      {/* Create Dialog */}
      {showCreate && <KnowledgeDialog onClose={() => setShowCreate(false)} />}
      {/* Edit Dialog */}
      {editItem && <KnowledgeDialog item={editItem} onClose={() => setEditItem(null)} />}
      {/* View Dialog */}
      {viewItem && <ViewKnowledgeDialog item={viewItem} onClose={() => setViewItem(null)} />}
    </div>
  )
}

function KnowledgeDialog({ item, onClose }: { item?: Record<string, unknown> | null; onClose: () => void }) {
  const qc = useQueryClient()
  const isEdit = !!item
  const [title, setTitle] = useState(item ? String(item.title || '') : '')
  const [content, setContent] = useState(item ? String(item.content || '') : '')
  const [cat, setCat] = useState(item ? String(item.category || '') : '')
  const [tags, setTags] = useState(item && item.tags ? (() => { try { return JSON.parse(item.tags as string).join(', ') } catch { return String(item.tags) } })() : '')
  const [fileUrl, setFileUrl] = useState(item ? String(item.file_url || '') : '')
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    setUploading(true)
    try {
      const res = await knowledgeApi.upload(f)
      if (res.data?.file_url) {
        setFileUrl(res.data.file_url)
        toast.success(`文件已上传: ${res.data.filename}`)
      }
    } catch { toast.error('上传失败') }
    finally { setUploading(false) }
  }

  const mut = useMutation({
    mutationFn: () => {
      const data = { title, content, category: cat, tags: JSON.stringify(tags.split(',').map(t => t.trim()).filter(Boolean)), file_url: fileUrl }
      return isEdit ? knowledgeApi.update(item!.id as number, data) : knowledgeApi.create(data)
    },
    onSuccess: () => { toast.success(isEdit ? '已更新' : '已创建'); onClose(); qc.invalidateQueries({ queryKey: ['knowledge'] }) },
    onError: () => toast.error('操作失败'),
  })

  const cls = "px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]"
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center" onClick={onClose}>
      <div className="bg-[var(--card)] rounded-2xl w-full max-w-lg max-h-[85vh] overflow-y-auto shadow-2xl border border-[var(--border)]" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-[var(--border)]">
          <h2 className="font-bold">{isEdit ? '编辑知识' : '添加知识'}</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-[var(--muted)]"><X size={16} /></button>
        </div>
        <div className="p-4 space-y-3">
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder="标题 *" className={`${cls} w-full`} />
          <textarea value={content} onChange={e => setContent(e.target.value)} placeholder="内容..." rows={5} className={`${cls} w-full resize-none`} />
          <div className="grid grid-cols-2 gap-3">
            <select value={cat} onChange={e => setCat(e.target.value)} className={cls}>
              <option value="">分类</option>
              {CATEGORIES.filter(c => c).map(c => <option key={c} value={c}>{CAT_LABELS[c]}</option>)}
            </select>
            <input value={tags} onChange={e => setTags(e.target.value)} placeholder="标签（逗号分隔）" className={cls} />
          </div>
          <div className="flex items-center gap-3">
            <button onClick={() => fileRef.current?.click()} disabled={uploading}
              className="flex items-center gap-2 px-4 py-2 rounded-xl border border-dashed border-[var(--border)] text-sm text-[var(--muted-foreground)] hover:bg-[var(--muted)] disabled:opacity-50">
              <Upload size={14} />{uploading ? '上传中...' : fileUrl ? '更换文件' : '上传附件'}
            </button>
            <input ref={fileRef} type="file" className="hidden" onChange={handleUpload} />
            {fileUrl && <span className="text-xs text-green-600 truncate flex-1">已附加: {fileUrl.split('/').pop()}</span>}
          </div>
          <button onClick={() => { if (title) mut.mutate() }} disabled={mut.isPending || !title}
            className="w-full py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50">
            {mut.isPending ? '保存中...' : isEdit ? '保存修改' : '添加知识'}
          </button>
        </div>
      </div>
    </div>
  )
}

function ViewKnowledgeDialog({ item, onClose }: { item: Record<string, unknown>; onClose: () => void }) {
  const fileUrl = String(item.file_url || '')
  const fileExt = fileUrl ? fileUrl.split('.').pop()?.toLowerCase() : ''
  const isPdf = fileExt === 'pdf'
  const isImage = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(fileExt || '')
  const isVideo = ['mp4', 'webm', 'mov'].includes(fileExt || '')
  const isDoc = ['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'].includes(fileExt || '')

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-[var(--card)] rounded-2xl w-full max-w-3xl max-h-[85vh] shadow-2xl border border-[var(--border)] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 border-b border-[var(--border)] shrink-0">
          <div>
            <h2 className="text-lg font-bold">{item.title as string}</h2>
            <div className="flex items-center gap-2 mt-1 text-xs text-[var(--muted-foreground)]">
              <span className="px-2 py-0.5 rounded-full bg-[var(--accent)]/10 font-medium">{CAT_LABELS[String(item.category)] || item.category || '未分类'}</span>
              <span>{(item.created_at as string)?.slice(0, 10)}</span>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl hover:bg-[var(--muted)]"><X size={18} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {/* File preview */}
          {fileUrl && (
            <div className="mb-4 p-4 rounded-xl bg-[var(--muted)] border border-[var(--border)]">
              {isImage ? (
                <img src={knowledgeApi.fileUrl(fileUrl.split('/').pop()!)} alt="" className="max-w-full max-h-60 rounded-lg mx-auto" />
              ) : isVideo ? (
                <video src={knowledgeApi.fileUrl(fileUrl.split('/').pop()!)} controls className="max-w-full max-h-60 rounded-lg mx-auto" />
              ) : (
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-xl bg-blue-100 dark:bg-blue-900 flex items-center justify-center">
                      <FileText size={22} className="text-blue-600" />
                    </div>
                    <div>
                      <p className="text-sm font-medium">附件: {fileUrl.split('/').pop()}</p>
                      <p className="text-xs text-[var(--muted-foreground)]">{isPdf ? 'PDF 文档' : isDoc ? 'Office 文档' : '文件'}</p>
                    </div>
                  </div>
                  <a href={knowledgeApi.fileUrl(fileUrl.split('/').pop()!)} target="_blank" rel="noreferrer"
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90">
                    <Download size={14} />下载/查看
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Content */}
          <div className="prose prose-sm max-w-none">
            <p className="text-sm leading-relaxed whitespace-pre-wrap">{item.content as string}</p>
          </div>
        </div>
      </div>
    </div>
  )
}
