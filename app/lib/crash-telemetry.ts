// 崩溃遥测：渲染进程把「最后路由 / 最后操作」上报给主进程，
// 主进程在 render-process-gone 时写进 crash.log，用于定位闪退发生在哪个页面。
// 全部走可选链 + try/catch，任何缺失都不影响业务。

let lastAction = ''

export function reportState(state: Record<string, unknown>): void {
  try {
    const api = (window as any).electronAPI
    if (api?.app?.reportState) api.app.reportState(state)
  } catch {
    /* ignore */
  }
}

/** 路由变化时调用（App.tsx 的 RouteTracker） */
export function reportRoute(route: string): void {
  reportState({ route })
}

/** 全局点击监听（App.tsx 注册一次）：记录最后有意义的操作，去重节流 */
export function installLastActionTracker(): () => void {
  const handler = (e: Event) => {
    try {
      const t = e.target as HTMLElement | null
      if (!t || !t.getAttribute) return
      const label =
        t.getAttribute('data-testid') ||
        t.getAttribute('aria-label') ||
        (t.textContent || '').trim().slice(0, 30)
      if (label && label !== lastAction) {
        lastAction = label
        reportState({ lastAction: label, at: Date.now() })
      }
    } catch {
      /* ignore */
    }
  }
  window.addEventListener('click', handler, true)
  return () => window.removeEventListener('click', handler, true)
}
