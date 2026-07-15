import { useState, useEffect, useRef } from 'react'
import { useMutation } from '@tanstack/react-query'
import { User, Lock, Sun, Moon, LogIn, UserPlus, Camera, RefreshCw, Download, CheckCircle2 } from 'lucide-react'
import { usersApi } from '@/app/lib/api'
import { useUIStore, type ThemePreset } from '@/app/stores/ui-store'
import { toast } from '@/app/stores/toast-store'
import { BASE_URL } from '@/app/lib/api'

export default function SettingsPage() {
  const [name, setName] = useState('')
  const [signature, setSignature] = useState('')
  const [avatar, setAvatar] = useState('')
  const [userId, setUserId] = useState<number>(1)
  const [currentPwd, setCurrentPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  // Load user info
  useEffect(() => {
    usersApi.me().then(res => {
      const user = res.data as Record<string, unknown> | undefined
      if (user) {
        setName(String(user.name || ''))
        setSignature(String(user.signature || ''))
        setAvatar(String(user.avatar || ''))
        setUserId(user.id as number)
      }
    }).catch(() => {})
  }, [])

  const saveProfileMutation = useMutation({
    mutationFn: () => usersApi.update(userId, { name, signature }),
    onSuccess: () => toast.success('个人信息已保存'),
    onError: () => toast.error('保存失败'),
  })

  const changePwdMutation = useMutation({
    mutationFn: () => {
      if (newPwd !== confirmPwd) throw new Error('两次密码不一致')
      if (!currentPwd) throw new Error('请输入当前密码')
      return fetch(`/api/users/${userId}/password`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: currentPwd, new_password: newPwd }),
      }).then(r => r.json())
    },
    onSuccess: (res) => {
      if (res.code === 0) {
        toast.success('密码修改成功')
        setCurrentPwd(''); setNewPwd(''); setConfirmPwd('')
      } else {
        toast.error(res.message || '修改失败')
      }
    },
    onError: (e) => toast.error(e.message || '修改失败'),
  })

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    try {
      const res = await usersApi.uploadAvatar(userId, f)
      if (res.data?.avatar_url) {
        setAvatar(res.data.avatar_url)
        toast.success('头像已更新')
      }
    } catch { toast.error('上传失败') }
  }

  return (
    <div className="p-6 space-y-6 h-full overflow-y-auto max-w-xl mx-auto">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center">
            <User size={18} className="text-white" />
          </span>
          个人中心
        </h1>
        <p className="text-sm text-[var(--muted-foreground)] mt-1">管理你的个人信息和偏好设置</p>
      </div>

      {/* Avatar */}
      <div className="rounded-2xl p-5 border border-[var(--border)]">
        <h2 className="font-semibold mb-4 flex items-center gap-2"><Camera size={18} />个人头像</h2>
        <div className="flex items-center gap-5">
          <div className="relative group cursor-pointer" onClick={() => fileRef.current?.click()}>
            {avatar ? (
              <img src={avatar.startsWith('data:') ? avatar : (avatar.startsWith('http') ? avatar : `${BASE_URL}${avatar}`)} className="w-24 h-24 rounded-2xl object-cover ring-2 ring-[var(--border)] shadow-lg" />
            ) : (
              <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-[var(--primary)] to-[var(--secondary)] flex items-center justify-center text-white text-3xl font-bold shadow-lg">
                {name.slice(0, 2) || '?'}
              </div>
            )}
            <div className="absolute inset-0 rounded-2xl bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
              <Camera size={24} className="text-white" />
            </div>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleAvatarUpload} />
          </div>
          <div className="text-sm text-[var(--muted-foreground)]">
            <p className="font-medium text-[var(--foreground)]">点击上传头像</p>
            <p className="mt-1">支持 JPG、PNG、GIF 格式</p>
            <p>推荐尺寸 256x256 像素</p>
          </div>
        </div>
      </div>

      {/* Profile */}
      <div className="rounded-2xl p-5 border border-[var(--border)]">
        <h2 className="font-semibold mb-4 flex items-center gap-2"><User size={18} />个人信息</h2>
        <div className="space-y-3">
          <div>
            <label className="text-xs text-[var(--muted-foreground)] mb-1 block">用户名</label>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
          </div>
          <div>
            <label className="text-xs text-[var(--muted-foreground)] mb-1 block">个性签名</label>
            <input type="text" value={signature} onChange={(e) => setSignature(e.target.value)} placeholder="写一句话介绍自己..." className="w-full px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" />
          </div>
        </div>
        <button onClick={() => saveProfileMutation.mutate()} disabled={saveProfileMutation.isPending}
          className="mt-4 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50">
          {saveProfileMutation.isPending ? '保存中...' : '保存修改'}
        </button>
      </div>

      {/* Password */}
      <div className="rounded-2xl p-5 border border-[var(--border)]">
        <h2 className="font-semibold mb-4 flex items-center gap-2"><Lock size={18} />修改密码</h2>
        <div className="space-y-3">
          <div><label className="text-xs text-[var(--muted-foreground)] mb-1 block">当前密码</label><input type="password" value={currentPwd} onChange={(e) => setCurrentPwd(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" /></div>
          <div><label className="text-xs text-[var(--muted-foreground)] mb-1 block">新密码</label><input type="password" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" /></div>
          <div><label className="text-xs text-[var(--muted-foreground)] mb-1 block">确认新密码</label><input type="password" value={confirmPwd} onChange={(e) => setConfirmPwd(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]" /></div>
        </div>
        <button onClick={() => changePwdMutation.mutate()} disabled={!currentPwd || !newPwd || changePwdMutation.isPending}
          className="mt-4 px-5 py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50">
          {changePwdMutation.isPending ? '修改中...' : '修改密码'}
        </button>
      </div>

      <ThemeToggle />
      <UpdateCard />
      <RiskbirdAccountsCard />
    </div>
  )
}

function RiskbirdAccountsCard() {
  const [accounts, setAccounts] = useState<Array<{ id: string; name: string; remaining: number }>>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)

  const refresh = () => {
    ;(window as any).electronAPI?.riskbird?.accounts?.listWithQuota?.()
      .then((r: any) => { if (r) { setAccounts(r.accounts || []); setActiveId(r.activeId || null) } })
      .catch(() => {})
  }
  useEffect(() => {
    refresh()
    const unsub = (window as any).electronAPI?.riskbird?.accounts?.onChanged?.(() => refresh())
    return () => { try { unsub?.() } catch {} }
  }, [])

  const addAccount = async () => {
    setAdding(true)
    try {
      await window.electronAPI?.riskbird.openLogin()
      toast.info('请在风鸟窗口登录，关闭窗口后自动以手机号命名并保存该账号')
    } catch { toast.error('无法打开风鸟登录窗口') }
    finally { setAdding(false) }
  }
  const setCurrent = async (id: string) => {
    try { await (window as any).electronAPI?.riskbird?.accounts?.switch?.(id); toast.success('已切换风鸟账号') }
    catch (e: any) { toast.error('切换失败：' + (e?.message || e)) }
  }
  const del = async (id: string) => {
    try { await (window as any).electronAPI?.riskbird?.accounts?.delete?.(id); toast.success('已删除该账号') }
    catch (e: any) { toast.error('删除失败：' + (e?.message || e)) }
  }

  return (
    <div className="rounded-2xl p-5 border border-[var(--border)]">
      <h2 className="font-semibold mb-3 flex items-center gap-2"><LogIn size={18} />风鸟账号</h2>
      <p className="text-[11px] text-[var(--muted-foreground)] mb-3 leading-relaxed">
        不同风鸟账号各有 50 次/天免费查询额度。在此保存多个账号，即可在企业查询页一键切换。
      </p>
      <div className="space-y-2 mb-3">
        {accounts.length === 0 && (
          <div className="text-[11px] text-[var(--muted-foreground)] py-1">暂无保存的账号，点击下方按钮添加</div>
        )}
        {accounts.map(a => (
          <div key={a.id}
            className={'flex items-center gap-2 rounded-xl border px-3 py-2 ' + (a.id === activeId ? 'border-indigo-400 bg-indigo-50' : 'border-[var(--border)]')}>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium truncate">{a.name}</div>
              <div className="text-[10px] text-[var(--muted-foreground)]">剩余 {typeof a.remaining === 'number' ? a.remaining : '?'} / 50 次</div>
            </div>
            {a.id === activeId
              ? <span className="text-[10px] text-indigo-500 shrink-0">使用中</span>
              : <button onClick={() => setCurrent(a.id)}
                  className="text-[11px] px-2.5 py-1 rounded-lg bg-indigo-500 text-white hover:bg-indigo-600 shrink-0">设为当前</button>}
            <button onClick={() => del(a.id)}
              className="text-[11px] px-2.5 py-1 rounded-lg bg-[var(--muted)] text-[var(--muted-foreground)] hover:bg-[var(--border)] shrink-0">删除</button>
          </div>
        ))}
      </div>
      <button onClick={addAccount} disabled={adding}
        className="w-full px-4 py-2.5 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-1.5">
        <UserPlus size={14} /> 添加风鸟账号
      </button>
      <p className="text-[10px] text-[var(--muted-foreground)] mt-2 leading-relaxed">
        点击后在新窗口登录风鸟，关闭窗口即自动保存。账号名取风鸟登录手机号（如 15113134613）。
      </p>
    </div>
  )
}

function UpdateCard() {
  const [status, setStatus] = useState<Record<string, unknown> | null>(null)
  const api = window.electronAPI?.update

  useEffect(() => {
    if (!api) return
    api.onStatus((s) => setStatus(s))
  }, [api])

  const s = status?.status as string | undefined

  return (
    <div className="rounded-2xl p-5 border border-[var(--border)]">
      <h2 className="font-semibold mb-3 flex items-center gap-2"><Download size={18} />软件更新</h2>
      <div className="flex items-center gap-3 mb-3">
        <div className={`w-3 h-3 rounded-full ${
          s === 'downloaded' ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.5)]' :
          s === 'checking' || s === 'downloading' ? 'bg-blue-500 animate-pulse' :
          s === 'available' ? 'bg-amber-500' :
          s === 'error' ? 'bg-red-500' :
          'bg-slate-400'}`} />
        <span className="text-sm">
          {s === 'checking' && '检查中...'}
          {s === 'available' && `发现新版本 v${status?.version}`}
          {s === 'downloading' && `下载中 ${status?.percent || 0}%`}
          {s === 'downloaded' && `v${status?.version} 已就绪`}
          {s === 'up-to-date' && '已是最新版本'}
          {s === 'error' && `更新失败: ${status?.message}`}
          {!s && '点击检查更新'}
        </span>
        {/* Version */}
        {s === 'up-to-date' && <span className="ml-auto text-[10px] text-[var(--muted-foreground)]">v12.1.0</span>}
      </div>
      {/* Progress */}
      {s === 'downloading' && (
        <div className="mb-3 h-1.5 bg-[var(--muted)] rounded-full overflow-hidden">
          <div className="h-full bg-blue-500 rounded-full transition-all duration-300" style={{ width: `${status?.percent || 0}%` }} />
        </div>
      )}
      <div className="flex gap-2">
        {(!s || s === 'up-to-date' || s === 'error') && (
          <button onClick={() => api?.check()} className="px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90 flex items-center gap-1.5">
            <RefreshCw size={14} /> 检查更新
          </button>
        )}
        {s === 'available' && (
          <button onClick={() => api?.download()} className="px-4 py-2 rounded-xl bg-blue-500 text-white text-sm font-medium hover:bg-blue-600 flex items-center gap-1.5">
            <Download size={14} /> 下载更新
          </button>
        )}
        {s === 'downloaded' && (
          <button onClick={() => api?.install()} className="px-4 py-2 rounded-xl bg-green-500 text-white text-sm font-medium hover:bg-green-600 flex items-center gap-1.5">
            <CheckCircle2 size={14} /> 重启安装
          </button>
        )}
      </div>
    </div>
  )
}

function ThemeToggle() {
  const theme = useUIStore((s) => s.theme)
  const setTheme = useUIStore((s) => s.setTheme)
  const themePreset = useUIStore((s) => s.themePreset)
  const setThemePreset = useUIStore((s) => s.setThemePreset)

  const isDark =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches)
  const toggle = () => setTheme(isDark ? 'light' : 'dark')

  const presets: { id: ThemePreset; name: string; c1: string; c2: string }[] = [
    { id: 'aurora', name: '极光', c1: '#4F6EF7', c2: '#7C5CFC' },
    { id: 'cyber', name: '赛博', c1: '#06B6D4', c2: '#D946EF' },
    { id: 'sunset', name: '暖阳', c1: '#F97316', c2: '#EC4899' },
    { id: 'forest', name: '森林', c1: '#059669', c2: '#14B8A6' },
    { id: 'scholar', name: '学术', c1: '#4F46E5', c2: '#7C3AED' },
  ]

  return (
    <div className="rounded-2xl p-5 border border-[var(--border)]">
      <h2 className="font-semibold mb-3 flex items-center gap-2"><Sun size={18} />外观主题</h2>
      <button onClick={toggle} className="flex items-center gap-3 px-4 py-3 rounded-xl bg-[var(--muted)] hover:bg-[var(--border)] transition-colors w-full">
        {isDark ? <Moon size={20} className="text-[var(--secondary)]" /> : <Sun size={20} className="text-[var(--primary)]" />}
        <span className="text-sm font-medium">{isDark ? '深色模式' : '浅色模式'}</span>
        <span className="ml-auto text-xs text-[var(--muted-foreground)]">点击切换</span>
      </button>
      <p className="mt-4 mb-2 text-xs font-medium text-[var(--muted-foreground)]">配色预设</p>
      <div className="grid grid-cols-5 gap-2">
        {presets.map((p) => (
          <button
            key={p.id}
            onClick={() => setThemePreset(p.id)}
            className={`flex flex-col items-center gap-1.5 rounded-xl p-2.5 border transition-all ${
              themePreset === p.id
                ? 'border-[var(--primary)] bg-[var(--accent)]'
                : 'border-[var(--border)] hover:border-[var(--muted-foreground)]'
            }`}
          >
            <span className="flex gap-1">
              <span className="w-3.5 h-3.5 rounded-full" style={{ background: p.c1 }} />
              <span className="w-3.5 h-3.5 rounded-full" style={{ background: p.c2 }} />
            </span>
            <span className="text-[11px] font-medium">{p.name}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
