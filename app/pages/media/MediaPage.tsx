import { useState, useRef, useEffect, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Upload, Search, Download, Trash2, Play, Image, Video, File, X, Maximize2, FolderOpen, Pencil, Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { mediaApi } from '@/app/lib/api'
import { useAuthStore } from '@/app/stores/auth-store'
import { toast } from '@/app/stores/toast-store'

const TABS = [
  { key: 'recording', label: '直播录屏', icon: Video },
  { key: 'image', label: '图片素材', icon: Image },
  { key: 'video', label: '视频素材', icon: Play },
]

// Track downloaded files in localStorage
function useDownloadedFiles() {
  const [downloaded, setDownloaded] = useState<Set<string>>(() => {
    try {
      const stored = localStorage.getItem('media-downloaded')
      return new Set(stored ? JSON.parse(stored) : [])
    } catch { return new Set<string>() }
  })

  const markDownloaded = useCallback((filename: string) => {
    setDownloaded(prev => {
      const next = new Set(prev)
      next.add(filename)
      localStorage.setItem('media-downloaded', JSON.stringify([...next]))
      return next
    })
  }, [])

  return { downloaded, markDownloaded }
}

export default function MediaPage() {
  const qc = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)
  const isAdmin = currentUser?.role === 'admin'
  const { downloaded, markDownloaded } = useDownloadedFiles()

  const [tab, setTab] = useState('image')
  const [search, setSearch] = useState('')
  const [tags, setTags] = useState('')
  const [previewItem, setPreviewItem] = useState<Record<string, unknown> | null>(null)
  const [editingName, setEditingName] = useState<number | null>(null)
  const [editNameValue, setEditNameValue] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const { data, isLoading } = useQuery({ queryKey: ['media', tab, search], queryFn: () => mediaApi.list({ category: tab, search, page_size: '50' }) })
  const items = (data?.data?.items || []) as Array<Record<string, unknown>>
  const delMut = useMutation({ mutationFn: (id: number) => mediaApi.delete(id), onSuccess: () => { toast.success('已删除'); qc.invalidateQueries({ queryKey: ['media'] }) } })
  const uploadMut = useMutation({ mutationFn: (fd: FormData) => mediaApi.upload(fd, tab, tags), onSuccess: () => { qc.invalidateQueries({ queryKey: ['media'] }); setTags('') } })
  const updateMut = useMutation({
    mutationFn: ({ id, display_name, tags }: { id: number; display_name: string; tags: string }) => mediaApi.update(id, { display_name, tags }),
    onSuccess: () => { toast.success('已更新'); qc.invalidateQueries({ queryKey: ['media'] }) },
    onError: () => toast.error('更新失败'),
  })

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files; if (!files) return
    for (const f of Array.from(files)) {
      const fd = new FormData(); fd.append('file', f)
      uploadMut.mutate(fd)
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  const handleRename = (id: number, newName: string) => {
    const item = items.find((a: any) => a.id === id)
    if (!item) return
    updateMut.mutate({ id, display_name: newName, tags: (item.tags as string) || '[]' })
    setEditingName(null)
  }

  const handleOpenFolder = () => {
    const electronAPI = (window as any).electronAPI
    if (electronAPI?.shell?.openDownloads) {
      electronAPI.shell.openDownloads()
    } else if (electronAPI?.shell?.openPath) {
      // Fallback: try common download paths
      electronAPI.shell.openPath('')
    }
  }

  const handleDownloadClick = (a: any) => {
    markDownloaded(a.filename as string)
  }

  const getDisplayName = (a: any) => {
    return (a.display_name as string) || (a.original_name as string) || ''
  }

  const formatSize = (s: number) => s > 1024*1024 ? `${(s/1024/1024).toFixed(1)}MB` : `${(s/1024).toFixed(0)}KB`

  return (
    <div className="p-6 space-y-4 h-full overflow-y-auto">
      <div className="flex items-center justify-between">
        <div><h1 className="text-2xl font-bold">素材库</h1><p className="text-sm text-[var(--muted-foreground)] mt-1">原画质上传 · 在线预览 · 快速下载</p></div>
        <label className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 cursor-pointer shadow-md shadow-[var(--primary)]/25">
          <Upload size={16} />上传素材
          <input ref={fileRef} type="file" multiple className="hidden" onChange={handleUpload} />
        </label>
      </div>

      {/* Tabs */}
      <div className="flex gap-2">
        {TABS.map(t => <button key={t.key} onClick={() => setTab(t.key)} className={cn('flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-colors', tab === t.key ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)] hover:bg-[var(--border)]')}><t.icon size={15} />{t.label}</button>)}
      </div>

      {/* Search + tags */}
      <div className="flex gap-2">
        <div className="relative flex-1 max-w-sm"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="搜索素材..." className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--card)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" /></div>
        <input value={tags} onChange={e => setTags(e.target.value)} placeholder="上传标签（逗号分隔）" className="w-40 px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--card)] text-xs outline-none" />
      </div>

      {/* Grid */}
      {isLoading ? (
        <div className={cn('grid gap-3', tab === 'image' ? 'grid-cols-5' : 'grid-cols-3')}>
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="bg-[var(--card)] rounded-xl border border-[var(--border)] overflow-hidden animate-pulse">
              <div className="aspect-video bg-[var(--muted)]" />
              <div className="p-2.5 space-y-1.5">
                <div className="h-3 bg-[var(--muted)] rounded w-3/4" />
                <div className="h-2 bg-[var(--muted)] rounded w-1/3" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-[var(--muted-foreground)]">
          <Image size={48} className="mb-4 opacity-20" />
          <p className="text-sm font-medium">暂无{tab === 'recording' ? '录屏' : tab === 'image' ? '图片' : '视频'}素材</p>
          <p className="text-xs mt-1">点击"上传素材"开始添加</p>
        </div>
      ) : (
        <div className={cn('grid gap-3', tab === 'image' ? 'grid-cols-5' : 'grid-cols-3')}>
          {items.map((a: any) => {
            const fileUrl = mediaApi.fileUrl(a.filename)
            const isImage = a.category === 'image'
            const isVideo = a.category === 'video' || a.category === 'recording'
            const isDownloaded = downloaded.has(a.filename as string)
            const displayName = getDisplayName(a)

            return (
              <div key={a.id} className="bg-[var(--card)] rounded-xl border border-[var(--border)] overflow-hidden group hover:shadow-lg hover:border-[var(--ring)]/20 transition-all">
                {/* Preview */}
                <div className="relative aspect-video bg-gray-900 flex items-center justify-center overflow-hidden cursor-pointer"
                  onClick={() => setPreviewItem(a)}>
                  {isImage ? (
                    <img src={fileUrl} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" alt="" loading="lazy" />
                  ) : isVideo ? (
                    <>
                      <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
                      <div className="relative w-12 h-12 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center group-hover:bg-white/40 group-hover:scale-110 transition-all">
                        <Play size={22} className="text-white ml-0.5" />
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center justify-center"><File size={40} className="text-gray-500" /></div>
                  )}
                  <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                    <Maximize2 size={14} className="text-white drop-shadow-lg" />
                  </div>
                </div>
                {/* Info */}
                <div className="p-2.5 space-y-1">
                  <div className="flex items-center justify-between">
                    {/* Display name: editable by admin */}
                    {isAdmin && editingName === a.id ? (
                      <div className="flex items-center gap-1 flex-1 min-w-0">
                        <input
                          value={editNameValue}
                          onChange={e => setEditNameValue(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter') handleRename(a.id, editNameValue); if (e.key === 'Escape') setEditingName(null) }}
                          className="flex-1 px-1 py-0.5 rounded border border-[var(--border)] bg-[var(--background)] text-[11px] outline-none"
                          autoFocus
                        />
                        <button onClick={() => handleRename(a.id, editNameValue)} className="p-0.5 rounded hover:bg-green-100 text-green-600"><Check size={12} /></button>
                        <button onClick={() => setEditingName(null)} className="p-0.5 rounded hover:bg-red-100 text-red-400"><X size={12} /></button>
                      </div>
                    ) : (
                      <span
                        className={cn('text-[11px] font-medium truncate flex-1', isAdmin && 'cursor-pointer hover:text-[var(--primary)]')}
                        onClick={() => { if (isAdmin) { setEditingName(a.id); setEditNameValue(displayName) } }}
                        title={isAdmin ? '点击重命名' : displayName}
                      >
                        {displayName}
                      </span>
                    )}
                    <span className="text-[10px] text-[var(--muted-foreground)] ml-1 shrink-0">{formatSize(a.file_size)}</span>
                  </div>
                  {a.tags && a.tags !== '[]' && (
                    <div className="flex flex-wrap gap-1">
                      {(() => { try { return JSON.parse(a.tags) } catch { return [] } })().map((t: string) => <span key={t} className="text-[9px] px-1.5 py-0.5 rounded-full bg-[var(--muted)] text-[var(--muted-foreground)]">{t}</span>)}
                    </div>
                  )}
                  {/* Actions */}
                  <div className="flex items-center gap-0.5 pt-1 flex-wrap">
                    <a href={fileUrl} download={displayName} onClick={() => handleDownloadClick(a)}
                      className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[var(--muted)] text-[9px] hover:bg-[var(--border)] transition-colors shrink-0">
                      <Download size={9} />下载
                    </a>
                    {isImage && <button onClick={() => setPreviewItem(a)} className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[var(--muted)] text-[9px] hover:bg-[var(--border)] shrink-0"><Image size={9} />预览</button>}
                    {isVideo && <button onClick={() => setPreviewItem(a)} className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[var(--muted)] text-[9px] hover:bg-[var(--border)] shrink-0"><Play size={9} />播放</button>}
                    {isDownloaded && (
                      <button onClick={handleOpenFolder} className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-green-50 dark:bg-green-900/20 text-green-600 text-[9px] hover:bg-green-100 transition-colors shrink-0" title="打开下载文件夹">
                        <FolderOpen size={9} />
                      </button>
                    )}
                    {isAdmin && (
                      <button onClick={() => { if (confirm('确定删除该素材？')) delMut.mutate(a.id) }} className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-[var(--muted)] text-[9px] hover:bg-red-50 text-red-400 ml-auto shrink-0"><Trash2 size={9} /></button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Preview Modal */}
      {previewItem && <MediaPreview item={previewItem} onClose={() => setPreviewItem(null)} markDownloaded={markDownloaded} />}
    </div>
  )
}

function MediaPreview({ item, onClose, markDownloaded }: { item: Record<string, unknown>; onClose: () => void; markDownloaded: (filename: string) => void }) {
  const fileUrl = mediaApi.fileUrl(item.filename as string)
  const isImage = item.category === 'image'
  const isVideo = item.category === 'video' || item.category === 'recording'
  const displayName = (item.display_name as string) || (item.original_name as string) || ''

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="relative max-w-5xl max-h-[90vh] w-full flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <div>
            <p className="text-white text-sm font-medium">{displayName}</p>
            <p className="text-white/60 text-xs">{formatSizeStr(item.file_size as number)}</p>
          </div>
          <div className="flex gap-2">
            <a href={fileUrl} download={displayName} onClick={() => markDownloaded(item.filename as string)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 text-white text-sm hover:bg-white/20 transition-colors">
              <Download size={14} />下载
            </a>
            <button onClick={onClose} className="p-1.5 rounded-xl bg-white/10 text-white hover:bg-white/20">
              <X size={18} /></button>
          </div>
        </div>
        <div className="flex-1 flex items-center justify-center bg-black/50 rounded-2xl overflow-hidden min-h-[50vh]">
          {isImage ? (
            <img src={fileUrl} alt="" className="max-w-full max-h-[75vh] object-contain rounded-lg" />
          ) : isVideo ? (
            <video src={fileUrl} controls autoPlay className="max-w-full max-h-[75vh] rounded-lg" style={{ outline: 'none' }}>
              您的浏览器不支持视频播放
            </video>
          ) : (
            <div className="text-white/60 text-center">
              <File size={64} className="mx-auto mb-4 opacity-40" />
              <p>无法预览此文件类型</p>
              <a href={fileUrl} download className="text-blue-400 underline mt-2 inline-block">点击下载</a>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function formatSizeStr(s: number): string {
  return s > 1024 * 1024 ? `${(s / 1024 / 1024).toFixed(1)} MB` : `${(s / 1024).toFixed(0)} KB`
}
