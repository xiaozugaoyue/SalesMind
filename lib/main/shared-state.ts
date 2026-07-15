import { app } from 'electron'
import { appendFileSync } from 'fs'
import { join } from 'path'

// 统一崩溃日志：所有窗口（主/风鸟登录/风鸟搜索）的崩溃都写到这里，
// 便于一台闪退机器复现后一次性拿到全部线索。
let CRASH_LOG = ''
function getCrashLog(): string {
  if (!CRASH_LOG) {
    try { CRASH_LOG = join(app.getPath('userData'), 'crash.log') } catch { CRASH_LOG = join(process.cwd(), 'crash.log') }
  }
  return CRASH_LOG
}

export function logCrash(tag: string, detail: string): void {
  const line = `[${new Date().toISOString()}] ${tag}: ${detail}\n`
  try { appendFileSync(getCrashLog(), line) } catch {}
}

export function crashLogPath(): string {
  return getCrashLog()
}

// 跨进程共享的「最后已知状态」：渲染进程通过 app:state-report 上报路由/最后操作，
// 主进程/风鸟搜索通过 setSharedState 标记风鸟搜索状态。崩溃快照时一并记录。
export const sharedState: Record<string, unknown> = {}

export function setSharedState(partial: Record<string, unknown>): void {
  try { Object.assign(sharedState, partial, { ts: Date.now() }) } catch {}
}
