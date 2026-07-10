import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { X, Sparkles, User, Building, Phone, Briefcase, MapPin, Globe, MessageCircle } from 'lucide-react'
import { chatApi, customersApi } from '@/app/lib/api'
import { toast } from '@/app/stores/toast-store'

interface NewConversationProps { onClose: () => void }

const SOURCES = ['', '抖音', '小红书', '微信群', '朋友推荐', '展会', '电话营销', '企业查询', '其他']
const PROFICIENCIES = ['', '入门', '了解', '熟悉', '专业', '资深']
const STYLES = ['', '直接型', '分析型', '关系型', '犹豫型', '果断型']
const SIZES = ['', '1-10人', '11-50人', '51-200人', '201-500人', '500人以上']

export default function NewConversation({ onClose }: NewConversationProps) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [company, setCompany] = useState('')
  const [position, setPosition] = useState('')
  const [gender, setGender] = useState('')
  const [isDecisionMaker, setIsDecisionMaker] = useState(false)
  const [source, setSource] = useState('')
  const [requirement, setRequirement] = useState('')
  const [douyinId, setDouyinId] = useState('')
  const [xiaohongshuId, setXiaohongshuId] = useState('')
  const [wechatId, setWechatId] = useState('')
  const [city, setCity] = useState('')
  const [companySize, setCompanySize] = useState('')
  const [proficiency, setProficiency] = useState('')
  const [communicationStyle, setCommunicationStyle] = useState('')
  const [hint, setHint] = useState('')
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const createMutation = useMutation({
    mutationFn: async () => {
      // Step 1: find or create customer
      const custRes = await customersApi.findOrCreate({
        name: name || '新客户', phone, company, position, gender,
        is_decision_maker: isDecisionMaker, source, requirement,
        douyin_id: douyinId, xiaohongshu_id: xiaohongshuId, wechat_id: wechatId,
        city, company_size: companySize, proficiency, communication_style: communicationStyle,
      })
      const custData = custRes.data as { customer: Record<string, unknown>; created: boolean }
      if (custData.created) {
        toast.success('已创建新客户')
      } else {
        toast.info('客户已存在，直接发起对话')
      }
      // Step 2: create conversation
      return chatApi.create({
        customer_id: custData.customer.id,
        title: hint || `与 ${name || '客户'} 的对话`,
        context: JSON.stringify({ hint, customer_info: custData.customer }),
      })
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['conversations'] })
      queryClient.invalidateQueries({ queryKey: ['customers'] })
      queryClient.invalidateQueries({ queryKey: ['pool-stats'] })
      const conv = (result.data as Record<string, unknown>)
      const convData = conv?.conversation as Record<string, unknown> | undefined
      if (convData?.id) navigate(`/chat?conv=${convData.id}`)
      onClose()
    },
    onError: () => toast.error('创建对话失败'),
  })

  const inputCls = "w-full px-3 py-2 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]"
  const labelCls = "text-xs text-[var(--muted-foreground)] mb-1 block"

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center">
      <div className="bg-[var(--card)] rounded-2xl w-full max-w-lg max-h-[90vh] shadow-2xl border border-[var(--border)] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between p-5 border-b border-[var(--border)] shrink-0">
          <div className="flex items-center gap-2"><Sparkles size={20} className="text-[var(--primary)]" /><h2 className="text-lg font-bold">新建对话</h2></div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-[var(--muted)]"><X size={18} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Basic info */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className={labelCls}><User size={12} className="inline mr-1" />姓名 *</label>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="客户姓名" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>性别</label>
              <select value={gender} onChange={(e) => setGender(e.target.value)} className={inputCls}>
                <option value="">未知</option><option value="男">男</option><option value="女">女</option>
              </select>
            </div>
            <div>
              <label className={labelCls}><Phone size={12} className="inline mr-1" />电话</label>
              <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="手机号（查重用）" className={inputCls} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}><Building size={12} className="inline mr-1" />公司</label>
              <input type="text" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="公司名称" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}><Briefcase size={12} className="inline mr-1" />职位</label>
              <input type="text" value={position} onChange={(e) => setPosition(e.target.value)} placeholder="职位" className={inputCls} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}><MapPin size={12} className="inline mr-1" />城市</label>
              <input type="text" value={city} onChange={(e) => setCity(e.target.value)} placeholder="所在城市" className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>公司规模</label>
              <select value={companySize} onChange={(e) => setCompanySize(e.target.value)} className={inputCls}>
                {SIZES.map((s) => <option key={s} value={s}>{s || '请选择'}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>来源渠道</label>
              <select value={source} onChange={(e) => setSource(e.target.value)} className={inputCls}>
                {SOURCES.map((s) => <option key={s} value={s}>{s || '请选择'}</option>)}
              </select>
            </div>
            <div className="flex items-end pb-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={isDecisionMaker} onChange={(e) => setIsDecisionMaker(e.target.checked)} className="w-4 h-4 rounded accent-[var(--primary)]" />
                <span className="text-sm">是决策人</span>
              </label>
            </div>
          </div>

          <div>
            <label className={labelCls}>客户需求</label>
            <input type="text" value={requirement} onChange={(e) => setRequirement(e.target.value)} placeholder="如：需要50台笔记本租赁..." className={inputCls} />
          </div>

          {/* Social accounts */}
          <div className="border-t border-[var(--border)] pt-4">
            <label className="text-xs font-semibold text-[var(--muted-foreground)] mb-3 flex items-center gap-1.5"><Globe size={12} />社交账号</label>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelCls}>抖音号</label>
                <input type="text" value={douyinId} onChange={(e) => setDouyinId(e.target.value)} placeholder="抖音号/ID" className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>小红书号</label>
                <input type="text" value={xiaohongshuId} onChange={(e) => setXiaohongshuId(e.target.value)} placeholder="小红书号/ID" className={inputCls} />
              </div>
              <div>
                <label className={labelCls}><MessageCircle size={12} className="inline mr-1" />微信号</label>
                <input type="text" value={wechatId} onChange={(e) => setWechatId(e.target.value)} placeholder="微信号" className={inputCls} />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>专业程度</label>
              <select value={proficiency} onChange={(e) => setProficiency(e.target.value)} className={inputCls}>
                {PROFICIENCIES.map((s) => <option key={s} value={s}>{s || '请选择'}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>沟通风格</label>
              <select value={communicationStyle} onChange={(e) => setCommunicationStyle(e.target.value)} className={inputCls}>
                {STYLES.map((s) => <option key={s} value={s}>{s || '请选择'}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-[var(--muted-foreground)] mb-1">开场白提示 <span className="italic">（可选）</span></label>
            <textarea value={hint} onChange={(e) => setHint(e.target.value)} placeholder='如："客户对价格敏感，正在对比竞品"' rows={2} className={`${inputCls} resize-none`} />
          </div>
        </div>

        <div className="p-5 border-t border-[var(--border)] flex gap-3 shrink-0">
          <button onClick={onClose} className="flex-1 py-2.5 rounded-xl bg-[var(--muted)] text-sm font-medium hover:bg-[var(--border)]">取消</button>
          <button onClick={() => createMutation.mutate()} disabled={!name.trim() || createMutation.isPending}
            className="flex-1 py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50">
            {createMutation.isPending ? <span className="flex items-center justify-center gap-2"><Sparkles size={16} className="animate-pulse" />生成中...</span> : '创建并生成开场白'}
          </button>
        </div>
      </div>
    </div>
  )
}
