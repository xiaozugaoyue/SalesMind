import { useState, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { Plus, MessageSquareText, Copy, Pencil, RefreshCw } from 'lucide-react'
import { chatApi } from '@/app/lib/api'
import SearchInput from '@/app/components/shared/SearchInput'
import StatusBadge from '@/app/components/shared/StatusBadge'
import EmptyState from '@/app/components/shared/EmptyState'
import NewConversation from './NewConversation'
import { toast } from '@/app/stores/toast-store'
import { ListSkeleton } from '@/app/components/shared/Skeleton'
import { cn } from '@/lib/utils'

export default function ChatPage() {
  const location = useLocation()
  const convFromState = (location.state as any)?.conversationId as number | undefined
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [selectedConv, setSelectedConv] = useState<number | null>(null)
  const [newMessage, setNewMessage] = useState('')
  const [showNewConv, setShowNewConv] = useState(false)
  const [page] = useState(1)
  const queryClient = useQueryClient()
  const handledRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!convFromState || handledRef.current === convFromState) return
    handledRef.current = convFromState
    queryClient.invalidateQueries({ queryKey: ['conversations'] })
    setTimeout(() => setSelectedConv(convFromState), 150)
  }, [convFromState, queryClient])

  const { data, isLoading } = useQuery({
    queryKey: ['conversations', search, statusFilter, page],
    queryFn: () => chatApi.list({ search, status: statusFilter, page: String(page), page_size: '20' }),
  })
  const { data: messages, isLoading: msgsLoading } = useQuery({
    queryKey: ['messages', selectedConv], queryFn: () => chatApi.getMessages(selectedConv!), enabled: !!selectedConv, staleTime: 30000,
  })

  const sendMutation = useMutation({
    mutationFn: () => chatApi.sendMessage(selectedConv!, newMessage),
    onSuccess: () => { setNewMessage(''); queryClient.invalidateQueries({ queryKey: ['messages', selectedConv] }); queryClient.invalidateQueries({ queryKey: ['conversations'] }); toast.success('AI 已生成回复') },
    onError: () => toast.error('发送失败'),
  })
  const editMutation = useMutation({
    mutationFn: ({ msgId, content }: { msgId: number; content: string }) => chatApi.editMessage(msgId, content),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['messages', selectedConv] }); toast.success('消息已更新') },
  })
  const regenMutation = useMutation({
    mutationFn: () => chatApi.regenerate(selectedConv!),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['messages', selectedConv] }); toast.info('已重新生成回复') },
  })


  const items = data?.data as { items?: Array<Record<string, unknown>>; total?: number } | undefined
  const msgList = messages?.data as Array<Record<string, unknown>> | undefined

  return (
    <div className="flex h-full">
      <div className={cn('border-r border-[var(--border)] flex flex-col relative', selectedConv ? '' : 'flex-1')} style={selectedConv ? { width: '320px', minWidth: '240px', maxWidth: '500px', resize: 'horizontal', overflow: 'auto' } : {}}>
        <div className="px-4 pt-2.5 pb-3 border-b border-[var(--border)]">
          <div className="flex items-center justify-between mb-2">
            <h1 className="text-lg font-bold">AI 对话</h1>
            <button onClick={() => setShowNewConv(true)} className="p-2 rounded-xl bg-[var(--primary)] text-white hover:opacity-90 transition-opacity"><Plus size={18} /></button>
          </div>
          <SearchInput placeholder="搜索对话..." value={search} onChange={setSearch} />
          <div className="flex gap-2 mt-2 flex-wrap">
            {['', 'active', 'hung_up', 'won', 'lost'].map((s) => (
              <button key={s} onClick={() => setStatusFilter(s)} className={cn('px-3 py-1 rounded-lg text-xs font-medium transition-colors', statusFilter === s ? 'bg-[var(--primary)] text-white' : 'bg-[var(--muted)] text-[var(--muted-foreground)] hover:bg-[var(--border)]')}>
                {{ '': '全部', active: '活跃', hung_up: '挂起', won: '成交', lost: '输单' }[s] || s}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {isLoading ? <ListSkeleton rows={6} />
          : items?.items?.length ? items.items.map((c) => {
              const name = (c.customer_name as string) || '?'
              const grade = (c.customer_grade as string) || 'C'
              const extra = (() => { try { return JSON.parse((c.customer_extra as string)||'{}') } catch { return {} } })()
              const stage = extra.stage || 'new'
              const est = extra.estimated_amount ? `¥${Number(extra.estimated_amount).toLocaleString()}` : ''
              const initials = name.slice(0, 2)
              const avColors = ['var(--primary)','var(--secondary)','var(--holo-1)','var(--holo-2)','var(--holo-3)','var(--chart-3)','var(--chart-4)','var(--chart-5)']
              const gradeColors: Record<string,string> = {A:'#22C55E',B:'#3B82F6',C:'#F97316',D:'#EF4444'}
              const stageColors: Record<string,string> = {new:'#6B7280',contacted:'#3B82F6',qualifying:'#8B5CF6',proposal:'#F97316',negotiation:'#EAB308',won:'#22C55E',lost:'#EF4444'}
              return (
            <div key={c.id as number} onClick={() => setSelectedConv(c.id as number)} className={cn('px-3 py-2 border-b border-[var(--border)] cursor-pointer transition-colors flex items-center gap-2.5', selectedConv === c.id ? 'bg-[var(--accent)]' : 'hover:bg-[var(--muted)]')}>
              <div className="relative shrink-0">
                <div className="w-8 h-8 rounded-full flex items-center justify-center text-white text-[10px] font-bold" style={{ backgroundColor: avColors[Math.abs(name.charCodeAt(0)||0) % avColors.length] }}>{initials}</div>
                <div className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[var(--background)]" style={{ backgroundColor: gradeColors[grade] || '#6B7280' }} title={`${grade}级`} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[13px] truncate">{c.title as string}</span>
                  <StatusBadge status={c.status as string} size="sm" />
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted-foreground)] mt-0.5">
                  <span>{name}</span>
                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: stageColors[stage] || '#6B7280' }} title={stage==='new'?'新线索':stage==='contacted'?'已联系':stage==='qualifying'?'需求确认':stage==='proposal'?'报价中':stage==='negotiation'?'谈判中':stage==='won'?'已成交':'已输单'} />
                  {est && <span className="text-[10px] text-green-600 font-medium ml-auto">{est}</span>}
                </div>
              </div>
            </div>
            )})
          : <EmptyState icon={<MessageSquareText size={28} />} title="暂无对话" description="点击 + 按钮开始 AI 驱动的销售对话" />}
        </div>
      </div>

      <div className="flex-1 flex flex-col">
        {selectedConv ? (msgsLoading ? (
          <div className="flex-1 flex items-center justify-center"><p className="text-sm text-[var(--muted-foreground)] animate-pulse">加载中...</p></div>
        ) : msgList ? (<><div className="flex-1 overflow-y-auto p-6 space-y-4">
              {msgList.map((m, i) => (
                <div key={i} className="space-y-1">
                  <div className={cn('max-w-[75%] rounded-2xl px-4 py-3', m.role === 'assistant' ? 'bg-[var(--primary)] text-white ml-auto rounded-br-md' : 'bg-[var(--muted)] text-[var(--foreground)] rounded-bl-md')}>
                    <p className="text-sm whitespace-pre-wrap leading-relaxed">{m.content as string}</p>
                    <span className="text-[10px] opacity-60 mt-1.5 block">{new Date(m.created_at as string).toLocaleTimeString('zh-CN')}{m.edited ? ' (已编辑)' : ''}</span>
                  </div>
                  {m.role === 'assistant' && (
                    <div className="flex gap-1 justify-end mr-1">
                      <button onClick={() => navigator.clipboard.writeText(m.content as string)} className="p-1 rounded-md hover:bg-[var(--muted)] text-[var(--muted-foreground)]" title="复制"><Copy size={12} /></button>
                      <button onClick={() => { const t = window.prompt('编辑消息：', m.content as string); if (t && t !== m.content) editMutation.mutate({ msgId: m.id as number, content: t }) }} className="p-1 rounded-md hover:bg-[var(--muted)] text-[var(--muted-foreground)]" title="编辑"><Pencil size={12} /></button>
                    </div>
                  )}
                </div>
              ))}
              {(sendMutation.isPending || regenMutation.isPending) && (
                <div className="max-w-[75%] rounded-2xl px-4 py-3 bg-[var(--primary)] text-white ml-auto rounded-br-md">
                  <p className="text-sm flex items-center gap-1"><span className="animate-pulse">●</span> AI 正在思考...</p>
                </div>
              )}
            </div>
            <div className="p-4 border-t border-[var(--border)]">
              <div className="flex gap-2">
                <input type="text" value={newMessage} onChange={(e) => setNewMessage(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (newMessage.trim()) sendMutation.mutate() } }}
                  placeholder="输入客户回复..." disabled={sendMutation.isPending}
                  className="flex-1 px-4 py-3 rounded-xl border border-[var(--border)] bg-[var(--card)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
                <button onClick={() => sendMutation.mutate()} disabled={!newMessage.trim() || sendMutation.isPending} className="px-6 py-3 rounded-xl bg-[var(--primary)] text-white font-medium text-sm hover:opacity-90 disabled:opacity-50">发送</button>
                <button onClick={() => regenMutation.mutate()} disabled={regenMutation.isPending} className="p-3 rounded-xl bg-[var(--muted)] hover:bg-[var(--border)] text-[var(--muted-foreground)]" title="重新生成"><RefreshCw size={18} /></button>
              </div>
            </div>
          </>) : null) : (
          <div className="flex-1 flex items-center justify-center">
            <EmptyState icon={<MessageSquareText size={32} />} title="选择对话" description="从左侧列表选择一个对话，或点击 + 创建新对话" />
          </div>
        )}
      </div>
      {showNewConv && <NewConversation onClose={() => setShowNewConv(false)} />}
    </div>
  )
}
