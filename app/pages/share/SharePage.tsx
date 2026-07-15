import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Heart, Send, Sparkles, X, MessageCircle, TrendingUp, Clock, User } from 'lucide-react'
import { shareApi } from '@/app/lib/api'
import { toast } from '@/app/stores/toast-store'
import { cn } from '@/lib/utils'

function TagCloud({ posts, onTagClick }: { posts: any[]; onTagClick: (post: any) => void }) {
  const { data } = useQuery({ queryKey: ['wordcloud'], queryFn: () => shareApi.wordcloud() })
  const apiWords = (data?.data || []) as Array<{ text: string; weight: number }>
  const allWords = apiWords.length > 0 ? apiWords : [
    { text: '销售技巧', weight: 20 }, { text: '客户沟通', weight: 18 }, { text: '成交话术', weight: 16 },
    { text: '报价策略', weight: 14 }, { text: '谈判', weight: 15 }, { text: '跟进', weight: 12 },
    { text: '大客户', weight: 10 }, { text: '租赁方案', weight: 12 }, { text: 'AI辅助', weight: 8 },
    { text: '转化率', weight: 9 }, { text: 'ROI', weight: 7 }, { text: '协作', weight: 11 },
    { text: '共赢', weight: 6 }, { text: '分享', weight: 13 }, { text: '实战', weight: 14 },
  ]
  const maxW = Math.max(...allWords.map(w => w.weight))
  return (
    <div className="rounded-2xl border border-[var(--border)] p-6 flex flex-wrap gap-3 justify-center items-center min-h-[180px] relative overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-br from-[var(--primary)]/3 via-transparent to-[var(--secondary)]/3 pointer-events-none" />
      <div className="relative z-10 flex flex-wrap gap-3 justify-center items-center">
        {allWords.map((w, i) => {
          const sz = 15 + (w.weight / maxW) * 32
          const colors = ['#6B8AFF','#9C7DFC','#4ADE80','#FB923C','#FACC15','#F87171','#22D3EE','#A78BFA','#F472B6','#34D399']
          return (
            <span key={i} className="font-bold cursor-pointer hover:scale-125 transition-all duration-300 hover:drop-shadow-lg"
              style={{ fontSize: sz, color: colors[i % colors.length], opacity: 0.5 + (w.weight / maxW) * 0.5 }}
              onClick={() => { const p = posts.find((p: any) => (p.title || '').includes(w.text)); if (p) onTagClick(p) }}>
              {w.text}
            </span>
          )
        })}
      </div>
    </div>
  )
}

function DetailModal({ post, onClose }: { post: any; onClose: () => void }) {
  const [cmt, setCmt] = useState('')
  const qc = useQueryClient()
  const { data: cData } = useQuery({ queryKey: ['comments', post.id], queryFn: () => shareApi.getComments(post.id) })
  const comments = (cData?.data || []) as any[]
  const cmtMut = useMutation({
    mutationFn: () => shareApi.addComment(post.id, cmt),
    onSuccess: () => { setCmt(''); qc.invalidateQueries({ queryKey: ['comments', post.id] }) }
  })

  const authorName = post.author_name || '匿名'
  const initials = authorName.slice(0, 2)

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-[var(--card)] rounded-2xl w-full max-w-xl max-h-[85vh] shadow-2xl border border-[var(--border)] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-[var(--border)] shrink-0 bg-gradient-to-r from-[var(--muted)]/50 to-transparent">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[var(--primary)] to-[var(--secondary)] flex items-center justify-center text-white text-sm font-bold shadow-md">
              {initials}
            </div>
            <div>
              <h3 className="font-bold text-base">{post.title}</h3>
              <div className="flex items-center gap-2 text-[11px] text-[var(--muted-foreground)]">
                <span className="font-medium text-[var(--foreground)]">{authorName}</span>
                <span>·</span>
                <Clock size={11} />
                <span>{(post.created_at||'').slice(0, 10)}</span>
                {post.likes > 0 && <><span>·</span><Heart size={11} className="fill-red-500 text-red-500" /><span>{post.likes} 赞</span></>}
              </div>
            </div>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl hover:bg-[var(--muted)] transition-colors"><X size={18} /></button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="prose prose-sm max-w-none">
            <p className="text-sm leading-relaxed whitespace-pre-wrap">{post.content}</p>
          </div>

          {/* Comments Section */}
          <div className="border-t border-[var(--border)] pt-4">
            <h4 className="text-xs font-semibold mb-3 flex items-center gap-2">
              <MessageCircle size={14} className="text-[var(--primary)]" />
              评论 ({comments.length})
            </h4>
            <div className="space-y-3 mb-4">
              {comments.length === 0 && (
                <p className="text-xs text-[var(--muted-foreground)] text-center py-4">暂无评论，来发表第一条吧</p>
              )}
              {comments.map((c: any, i: number) => (
                <div key={i} className="flex gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[var(--muted)] to-[var(--border)] flex items-center justify-center text-[10px] font-bold shrink-0">
                    {(c.author_name||'?').slice(0, 2)}
                  </div>
                  <div className="flex-1">
                    <div className="bg-[var(--muted)] rounded-2xl rounded-tl-sm px-3.5 py-2.5">
                      <span className="text-[11px] font-semibold">{c.author_name}</span>
                      <p className="text-[12px] text-[var(--muted-foreground)] mt-0.5 leading-relaxed">{c.content}</p>
                    </div>
                    <span className="text-[10px] text-[var(--muted-foreground)] mt-1 ml-1">{(c.created_at||'').slice(0, 10)}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input value={cmt} onChange={e => setCmt(e.target.value)} placeholder="写下你的想法..."
                onKeyDown={e => e.key === 'Enter' && cmt && cmtMut.mutate()}
                className="flex-1 px-4 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
              <button onClick={() => cmt && cmtMut.mutate()} disabled={!cmt || cmtMut.isPending}
                className="px-4 py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50 flex items-center gap-1.5">
                <Send size={14} />发送
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function SharePage() {
  const qc = useQueryClient()
  const [title, setTitle] = useState(''); const [content, setContent] = useState('')
  const [detail, setDetail] = useState<any>(null)
  const { data, isLoading } = useQuery({ queryKey: ['share-posts'], queryFn: () => shareApi.listPosts({ page_size: '50' }) })
  const posts = (data?.data?.items || []) as Array<Record<string, unknown>>

  const likeMut = useMutation({ mutationFn: (id: number) => shareApi.like(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['share-posts'] }) })
  const postMut = useMutation({
    mutationFn: () => shareApi.createPost({ title, content, category: 'tips' }),
    onSuccess: () => { setTitle(''); setContent(''); qc.invalidateQueries({ queryKey: ['share-posts'] }); toast.success('分享发布成功！') },
    onError: () => toast.error('发布失败'),
  })

  // Sort posts by likes
  const sortedPosts = [...posts].sort((a: any, b: any) => (b.likes || 0) - (a.likes || 0))

  return (
    <div className="p-6 space-y-5 h-full overflow-y-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center">
              <Sparkles size={18} className="text-white" />
            </span>
            灵感共享
          </h1>
          <p className="text-sm text-[var(--muted-foreground)] mt-1">销售方法 · 经验分享 · 灵感碰撞</p>
        </div>
      </div>

      {/* Tag Cloud */}
      <TagCloud posts={sortedPosts} onTagClick={setDetail} />

      {/* Create Post */}
      <div className="rounded-2xl border border-[var(--border)] p-5 space-y-3 shadow-sm">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--muted-foreground)]">
          <User size={16} />
          分享你的经验
        </div>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="给分享起个标题..."
          className="w-full px-4 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
        <textarea value={content} onChange={e => setContent(e.target.value)} placeholder="分享你的销售方法、成功经验或行业洞察..."
          rows={3} className="w-full px-4 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)] resize-none" />
        <div className="flex justify-between items-center">
          <span className="text-[10px] text-[var(--muted-foreground)]">💡 优质分享会被精选展示，获得更多曝光</span>
          <button onClick={() => { if (title && content) postMut.mutate() }} disabled={postMut.isPending || !title || !content}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[var(--primary)] to-[var(--secondary)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50 shadow-md shadow-[var(--primary)]/25">
            <Send size={14} />{postMut.isPending ? '发布中...' : '发布分享'}
          </button>
        </div>
      </div>

      {/* Posts Feed */}
      {isLoading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="bg-[var(--card)] rounded-2xl border border-[var(--border)] p-5 animate-pulse">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-9 h-9 rounded-full bg-[var(--muted)]" />
                <div className="space-y-1.5">
                  <div className="h-4 bg-[var(--muted)] rounded w-24" />
                  <div className="h-3 bg-[var(--muted)] rounded w-16" />
                </div>
              </div>
              <div className="space-y-2">
                <div className="h-4 bg-[var(--muted)] rounded w-3/4" />
                <div className="h-3 bg-[var(--muted)] rounded w-full" />
                <div className="h-3 bg-[var(--muted)] rounded w-2/3" />
              </div>
            </div>
          ))}
        </div>
      ) : sortedPosts.length > 0 ? (
        <div className="space-y-3">
          {sortedPosts.map((p: any, idx: number) => (
            <div key={p.id} className={cn(
              'bg-[var(--card)] rounded-2xl border border-[var(--border)] p-5 hover:shadow-lg hover:border-[var(--ring)]/20 transition-all cursor-pointer group',
              idx === 0 && (p.likes || 0) > 3 && 'ring-1 ring-amber-200 dark:ring-amber-800'
            )} onClick={() => setDetail(p)}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[var(--primary)] to-[var(--secondary)] flex items-center justify-center text-white text-xs font-bold shadow-sm shrink-0">
                    {(p.author_name||'?').slice(0, 2)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-sm truncate">{p.title}</h3>
                      {idx === 0 && (p.likes || 0) > 3 && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300 font-medium flex items-center gap-0.5 shrink-0">
                          <TrendingUp size={9} />热门
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-[var(--muted-foreground)] mt-0.5">
                      <span className="font-medium text-[var(--foreground)]">{p.author_name}</span>
                      <span>·</span>
                      <Clock size={10} />
                      <span>{(p.created_at||'').slice(0, 10)}</span>
                    </div>
                  </div>
                </div>
              </div>

              <p className="text-[12px] text-[var(--muted-foreground)] mt-3 line-clamp-3 leading-relaxed ml-12">{p.content}</p>

              <div className="flex items-center gap-4 mt-3 ml-12 text-xs">
                <button onClick={e => { e.stopPropagation(); likeMut.mutate(p.id) }}
                  className={cn('flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all',
                    (p.likes || 0) > 0 ? 'bg-red-50 dark:bg-red-950 text-red-500' : 'hover:bg-[var(--muted)] text-[var(--muted-foreground)]')}>
                  <Heart size={12} className={(p.likes || 0) > 0 ? 'fill-red-500' : ''} />
                  {p.likes || 0}
                </button>
                <span className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[var(--muted-foreground)] hover:bg-[var(--muted)] transition-all">
                  <MessageCircle size={12} />评论
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-20 text-[var(--muted-foreground)]">
          <Sparkles size={48} className="mb-4 opacity-20" />
          <p className="text-sm font-medium">还没有分享</p>
          <p className="text-xs mt-1">成为第一个分享经验的人吧！</p>
        </div>
      )}

      {detail && <DetailModal post={detail} onClose={() => setDetail(null)} />}
    </div>
  )
}
