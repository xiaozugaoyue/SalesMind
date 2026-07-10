import { useEffect, useState } from 'react'

export default function SplashScreen() {
  const [fadeOut, setFadeOut] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => {
      setFadeOut(true)
      // Notify main process to show window, then unmount
      setTimeout(() => {
        window.electronAPI?.app.ready()
      }, 400)
    }, 1800)
    return () => clearTimeout(timer)
  }, [])

  return (
    <div
      className={`fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-[#0f172a] transition-opacity duration-400 ${fadeOut ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
    >
      {/* Logo */}
      <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center mb-5 shadow-lg shadow-blue-500/20 animate-pulse">
        <span className="text-white text-2xl font-bold">S</span>
      </div>

      {/* Title */}
      <h1 className="text-xl font-semibold text-white mb-1 tracking-wide">SalesMind</h1>
      <p className="text-sm text-slate-400 mb-6">AI 销售 CRM</p>

      {/* Loading bar */}
      <div className="w-36 h-1 bg-slate-700 rounded-full overflow-hidden">
        <div className="h-full bg-gradient-to-r from-blue-500 to-indigo-500 rounded-full animate-loading-bar" />
      </div>
    </div>
  )
}
