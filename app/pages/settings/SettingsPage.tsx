import { useState, useEffect, useRef } from 'react'
import { useMutation } from '@tanstack/react-query'
import { User, Lock, Sun, Moon, LogIn, Loader2, Camera, RefreshCw, Download, CheckCircle2 } from 'lucide-react'
import { usersApi, enterprisePhoneApi } from '@/app/lib/api'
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
      <div className="bg-[var(--card)] rounded-2xl p-5 border border-[var(--border)]">
        <h2 className="font-semibold mb-4 flex items-center gap-2"><Camera size={18} />个人头像</h2>
        <div className="flex items-center gap-5">
          <div className="relative group cursor-pointer" onClick={() => fileRef.current?.click()}>
            {avatar ? (
              <img src={avatar.startsWith('http') || avatar.startsWith('/') ? avatar : avatar} className="w-24 h-24 rounded-2xl object-cover ring-2 ring-[var(--border)] shadow-lg" />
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
      <div className="bg-[var(--card)] rounded-2xl p-5 border border-[var(--border)]">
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
      <div className="bg-[var(--card)] rounded-2xl p-5 border border-[var(--border)]">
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
      <RiskbirdLoginCard />
    </div>
  )
}

function RiskbirdLoginCard() {
  const [status, setStatus] = useState<'unknown' | 'logged_in' | 'need_login'>('unknown')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    enterprisePhoneApi.authStatus().then(r => {
      setStatus(r.data?.logged_in ? 'logged_in' : 'need_login')
    }).catch(() => setStatus('need_login'))
  }, [])

  const handleManualLogin = async () => {
    try {
      await window.electronAPI?.riskbird.openLogin()
      toast.success('请在风鸟窗口中登录，登录完成后点击"完成登录"按钮')
    } catch { toast.error('无法打开风鸟登录窗口') }
  }

  const handleCaptureCookies = async () => {
    setSaving(true)
    try {
      const cookies = await window.electronAPI?.riskbird.getCookies()
      if (!cookies || cookies.length === 0) {
        toast.error('未获取到登录 cookie，请确认已在风鸟窗口登录')
        setSaving(false)
        return
      }
      await enterprisePhoneApi.authSaveCookies(cookies as Record<string, unknown>[])
      toast.success(`已保存 ${cookies.length} 个 cookie`)
      setStatus('logged_in')
      window.electronAPI?.riskbird.closeLogin()
    } catch { toast.error('保存失败') }
    finally { setSaving(false) }
  }

  return (
    <div className="bg-[var(--card)] rounded-2xl p-5 border border-[var(--border)]">
      <h2 className="font-semibold mb-3 flex items-center gap-2"><LogIn size={18} />风鸟登录</h2>
      <div className="flex items-center gap-3 mb-3">
        <div className={`w-3 h-3 rounded-full ${
          status === 'logged_in' ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.5)]' :
          status === 'unknown' ? 'bg-yellow-500 animate-pulse' : 'bg-red-500'}`} />
        <span className="text-sm">
          {status === 'logged_in' ? '✅ 已登录' : status === 'unknown' ? '检查中...' : '❌ 未登录'}
        </span>
      </div>
      <div className="flex gap-2">
        <button onClick={handleManualLogin}
          className="px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-sm font-medium hover:opacity-90">
          打开风鸟登录页
        </button>
        <button onClick={handleCaptureCookies} disabled={saving}
          className="px-4 py-2 rounded-xl bg-green-600 text-white text-sm font-medium hover:bg-green-700 disabled:opacity-50 flex items-center gap-1">
          {saving ? <Loader2 size={14} className="animate-spin" /> : null}
          完成登录
        </button>
      </div>
      <p className="text-[10px] text-[var(--muted-foreground)] mt-2">
        点击"打开风鸟登录页"→ 在新窗口中登录 riskbird.com → 登录成功后点"完成登录"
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
    <div className="bg-[var(--card)] rounded-2xl p-5 border border-[var(--border)]">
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
  const [dark, setDark] = useState(false)
  useEffect(() => { setDark(document.documentElement.classList.contains('dark')) }, [])
  const toggle = () => {
    document.documentElement.classList.toggle('dark')
    setDark(!dark)
  }
  return (
    <div className="bg-[var(--card)] rounded-2xl p-5 border border-[var(--border)]">
      <h2 className="font-semibold mb-3 flex items-center gap-2"><Sun size={18} />外观主题</h2>
      <button onClick={toggle} className="flex items-center gap-3 px-4 py-3 rounded-xl bg-[var(--muted)] hover:bg-[var(--border)] transition-colors w-full">
        {dark ? <Moon size={20} className="text-[#7C5CFC]" /> : <Sun size={20} className="text-[#F97316]" />}
        <span className="text-sm font-medium">{dark ? '深色模式' : '浅色模式'}</span>
        <span className="ml-auto text-xs text-[var(--muted-foreground)]">点击切换</span>
      </button>
    </div>
  )
}
