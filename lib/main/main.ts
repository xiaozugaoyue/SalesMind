import { app, BrowserWindow, shell, ipcMain, session, dialog } from 'electron'
import { join } from 'path'
import { existsSync, readFileSync, writeFileSync, unlinkSync, appendFileSync } from 'fs'
import { spawn, ChildProcess } from 'child_process'
import { autoUpdater } from 'electron-updater'
import appIcon from '@/resources/build/icon.png?asset'
import { searchCompany, enqueueTasks, getQueueSnapshot, clearWaitingTasks, clearAllTasks, getQuota, getQuotaForAccount, setCurrentAccount, setCurrentSalesUser, getCurrentSalesUser } from './riskbird-search'
import { listAccounts, saveCurrentAccount, switchAccount, deleteAccount, renameAccount, getActiveAccountId } from './riskbird-accounts'
import { logCrash, sharedState, setSharedState, crashLogPath } from './shared-state'

// GPU 容错：集显 / 老显卡 / 远程桌面 / 虚拟机环境下，Chromium 渲染进程初始化 GPU 时易崩溃，
// 表现为「启动即闪退」。统一禁用硬件加速、走软件渲染（CRM 类业务 UI 性能无损），规避此类闪退。
// 必须在 app ready 之前调用。
app.disableHardwareAcceleration()

// ── 启动兼容性加固（解决「部分设备闪退」）──
// 部分机器闪退多为运行环境差异：杀软/EDR 破坏 Chromium 沙箱、/dev/shm 受限、软件 GL 初始化失败等。
// 这些开关在大多数企业/老旧设备上能直接规避崩溃，且对 CRM 类 DOM 业务无性能影响。
app.commandLine.appendSwitch('no-sandbox')               // 规避杀软/EDR 拦截 Chromium 沙箱导致崩溃
app.commandLine.appendSwitch('disable-dev-shm-usage')    // 规避共享内存受限（虚拟机/远程桌面/受限镜像）崩溃
app.commandLine.appendSwitch('enable-unsafe-swiftshader') // Chromium 135 起软件 GL 需此开关，否则 GPU 进程初始化失败

// ── 崩溃自检（把静默闪退变成可定位的日志）──
// logCrash / sharedState / setSharedState 来自 shared-state.ts（统一崩溃日志模块）
logCrash('STARTUP', `version=${app.getVersion()} platform=${process.platform} arch=${process.arch} electron=${process.versions.electron}`)

// 渲染进程上报「最后路由 / 最后操作」，崩溃快照时一并记录（定位崩在哪个页面）
ipcMain.on('app:state-report', (_e, state: Record<string, unknown>) => {
  try { setSharedState(state) } catch {}
})

// 崩溃前快照：记录 reason + 进程内存 + 所有窗口(标注来源) + 风鸟搜索状态 + OCR 存活 + 最近 UI 状态
function describeWindows(): string {
  try {
    return BrowserWindow.getAllWindows().map((w, i) => {
      let role = 'OTHER'
      if (w === mainWindow) role = 'MAIN'
      else if (w === rbLoginWindow) role = 'RB-LOGIN'
      try {
        return `#${i}:${role} url=${(w.webContents.getURL() || '').slice(0, 70)} vis=${w.isVisible()} dead=${w.isDestroyed()}`
      } catch { return `#${i}:${role}?` }
    }).join(' | ')
  } catch { return 'n/a' }
}
function snapshotCrash(tag: string, reason: string): void {
  let mem = 'n/a'
  try {
    const m = process.getProcessMemoryInfo()
    mem = `rss=${Math.round((m.residentSet || 0) / 1048576)}MB priv=${Math.round((m.private || 0) / 1048576)}MB`
  } catch {}
  const rb = (sharedState.riskbird as string) || 'idle'
  const ocr = ocrProcess && !ocrProcess.killed ? 'alive' : 'dead'
  logCrash('render-process-gone', `${tag} reason=${reason} | mem[${mem}] | windows[${describeWindows()}] | riskbird=${rb} | ocr=${ocr} | ui=${JSON.stringify(sharedState)}`)
}
// 主进程未捕获异常 / Promise rejection：写日志并弹窗，避免「闪一下就没了」无从排查
process.on('uncaughtException', (e: Error) => {
  logCrash('uncaughtException', e?.stack || String(e))
  try { dialog.showErrorBox('程序启动出错', `${e?.message || e}\n\n错误日志已保存到：\n${crashLogPath()}`) } catch {}
})
process.on('unhandledRejection', (e: unknown) => {
  logCrash('unhandledRejection', e instanceof Error ? (e.stack || e.message) : String(e))
})

let mainWindow: BrowserWindow | null = null
let rbLoginWindow: BrowserWindow | null = null
let ocrProcess: ChildProcess | null = null

const COOKIE_FILE = join(app.getPath('userData'), 'riskbird_cookies.json')
const PHONE_FILE = join(app.getPath('userData'), 'riskbird_phone.txt')
function saveCookies(c: Electron.Cookie[], phone?: string) {
  try { writeFileSync(COOKIE_FILE, JSON.stringify(c)) } catch {}
  if (phone) { try { writeFileSync(PHONE_FILE, phone.trim()) } catch {} }
}
function loadCookies(): Electron.Cookie[] { try { return JSON.parse(readFileSync(COOKIE_FILE, 'utf-8')) } catch { return [] } }
function loadSavedPhone(): string { try { return readFileSync(PHONE_FILE, 'utf-8').trim() } catch { return '' } }
function clearSavedPhone() { try { unlinkSync(PHONE_FILE) } catch {} }

// ── Local OCR server (optional, silently skip if no Python) ──
function startOcrServer() {
  const baseDir = join(process.resourcesPath, '..')
  const script = join(baseDir, 'backend', 'local_ocr_server.py')
  if (!existsSync(script)) return
  for (const py of ['python', 'python3']) {
    try { const p = spawn(py, [script], { stdio: 'pipe' }); p.on('error', () => {}); ocrProcess = p; return } catch {}
  }
}
function stopOcrServer() { if (ocrProcess) { try { ocrProcess.kill() } catch {}; ocrProcess = null } }

// ── Auto Updater ──
// 检测到更新即后台自动下载（避免「点了更新却没真下载」导致一直旧版），
// 下载完成后在退出应用时自动安装；前端会在 update-downloaded 时提示用户重启
autoUpdater.autoDownload = true; autoUpdater.autoInstallOnAppQuit = true
function sendUpdateStatus(data: Record<string, unknown>) { mainWindow?.webContents.send('update:status', data) }
autoUpdater.on('checking-for-update', () => sendUpdateStatus({ status: 'checking' }))
autoUpdater.on('update-available', (info) => sendUpdateStatus({ status: 'available', version: info.version }))
autoUpdater.on('update-not-available', () => sendUpdateStatus({ status: 'up-to-date' }))
autoUpdater.on('download-progress', (p) => sendUpdateStatus({ status: 'downloading', percent: Math.round(p.percent) }))
autoUpdater.on('update-downloaded', (info) => sendUpdateStatus({ status: 'downloaded', version: info.version }))
autoUpdater.on('error', (err) => sendUpdateStatus({ status: 'error', message: err.message }))
ipcMain.handle('update:check', () => autoUpdater.checkForUpdates())
ipcMain.handle('update:download', () => autoUpdater.downloadUpdate())
ipcMain.handle('update:install', () => { autoUpdater.quitAndInstall(); return true })

// ── Riskbird login ──
ipcMain.handle('riskbird:open-login', async () => {
  if (rbLoginWindow && !rbLoginWindow.isDestroyed()) { rbLoginWindow.focus(); return }
  rbLoginWindow = new BrowserWindow({ width: 1024, height: 720, title: '风鸟登录', webPreferences: { session: session.defaultSession, nodeIntegration: false, contextIsolation: true } })
  rbLoginWindow.webContents.on('render-process-gone', (_e, details) => { snapshotCrash('RB-LOGIN', details.reason) })
  rbLoginWindow.loadURL('https://www.riskbird.com')
  // 在窗口关闭前从页面 DOM 提取手机号（风鸟右上角显示登录账号）
  rbLoginWindow.on('close', async () => {
    try {
      let extractedPhone = ''
      try {
        // 放宽提取：先去掉所有空白（风鸟可能显示为 151 1313 4613 格式），并扫描 input/textarea 的值
        extractedPhone = await rbLoginWindow!.webContents.executeJavaScript(`
          (() => {
            const raw = (document.body?.innerText || '') + ' ' +
              Array.from(document.querySelectorAll('input,textarea')).map(e => e.value || '').join(' ');
            const cleaned = raw.replace(/\\s/g, '');
            const match = cleaned.match(/1[3-9]\\d{9}/);
            return match ? match[0] : '';
          })()
        `)
      } catch { /* JS 执行失败时忽略 */ }
      const c = await session.defaultSession.cookies.get({})
      const rb = c.filter(x => x.domain.includes('riskbird.com'))
      if (rb.length > 0) {
        saveCookies(rb, extractedPhone)
        // 自动按手机号命名存入本地多账号库（关窗即保存，无需手输名字）。
        // 不依赖提取必须成功：提取不到手机号时 saveCurrentAccount 内部会用「账号N」兜底，确保能存多个账号。
        try {
          const acc = await saveCurrentAccount(extractedPhone || '', curSalesUid())
          setCurrentAccount(acc.id)
          try { mainWindow?.webContents.send('riskbird:accounts:changed', listAccounts()) } catch {}
          try { mainWindow?.webContents.send('riskbird:queue:quota', getQuota()) } catch {}
        } catch { /* 本地账号保存失败不影响登录态 */ }
      }
    } catch {}
  })
  rbLoginWindow.on('closed', () => { rbLoginWindow = null })
})
ipcMain.handle('riskbird:get-cookies', async () => {
  try {
    const allCookies = await session.defaultSession.cookies.get({});
    const rbCookies = allCookies.filter(c => c.domain.includes('riskbird.com'));
    const normalizeSameSite = (s: string): 'Strict' | 'Lax' | 'None' => {
      if (s === 'no_restriction' || s === 'None') return 'None'
      if (s === 'strict' || s === 'Strict') return 'Strict'
      return 'Lax'  // 'unspecified' | 'lax' | 'Lax' | undefined
    }
    return rbCookies.map(x => ({
      name: x.name, value: x.value, domain: x.domain, path: x.path,
      httpOnly: x.httpOnly, secure: x.secure,
      sameSite: normalizeSameSite(x.sameSite)
    }))
  } catch { return [] }
})
ipcMain.handle('riskbird:get-phone', async () => {
  // 优先从按用户隔离的账号池取当前用户的活跃风鸟手机号（解决串号）
  const uid = getCurrentSalesUser()
  if (uid) {
    const activeId = getActiveAccountId(uid)
    if (activeId) {
      const accounts = listAccounts(uid)
      const acct = accounts.accounts.find(a => a.id === activeId)
      if (acct?.name) return acct.name
    }
  }
  // fallback: 全局文件（兼容未绑定场景）
  return loadSavedPhone()
})
ipcMain.on('riskbird:close-login', () => { if (rbLoginWindow && !rbLoginWindow.isDestroyed()) rbLoginWindow.close(); rbLoginWindow = null })
ipcMain.handle('riskbird:search', async (event, params: { companyName: string; showBrowser?: boolean }) => {
  try {
    setSharedState({ riskbird: 'searching' })
    const result = await searchCompany(params.companyName, {
      showBrowser: params.showBrowser ?? false,
      onProgress: (stage: string, text: string, percent: number) => {
        try { event.sender.send('riskbird:progress', { stage, text, percent }) } catch {}
      },
    })
    setSharedState({ riskbird: 'idle' })
    return { success: true, data: result }
  } catch (err: any) {
    setSharedState({ riskbird: 'idle' })
    return { success: false, error: err.message || String(err) }
  }
})

// ── 队列 IPC 接口（页面切换不中断） ──

/** 添加公司到主进程队列，自动依次执行 */
ipcMain.handle('riskbird:queue:add', async (_event, params: { companies: string[]; showBrowser?: boolean }) => {
  try {
    setSharedState({ riskbird: 'queued' })
    enqueueTasks(params.companies, params.showBrowser)
    return { success: true, queue: getQueueSnapshot() }
  } catch (err: any) {
    return { success: false, error: err.message || String(err) }
  }
})

/** 获取当前队列状态（页面切换回来时恢复显示用） */
ipcMain.handle('riskbird:queue:status', () => {
  return getQueueSnapshot()
})

/** 获取今日风鸟免费查询配额（按当前账号独立计数，50 次/天） */
ipcMain.handle('riskbird:get-quota', () => {
  return getQuota()
})

// ── 风鸟多账号 Cookie 管理 ──
function curSalesUid(): string { return getCurrentSalesUser() || '' }

ipcMain.handle('riskbird:accounts:list', () => listAccounts(curSalesUid()))
ipcMain.handle('riskbird:accounts:save-current', async (_e: any, name: string) => {
  const r = await saveCurrentAccount(name, curSalesUid())
  setCurrentAccount(r.id)
  try { mainWindow?.webContents.send('riskbird:accounts:changed', listAccounts(curSalesUid())) } catch {}
  try { mainWindow?.webContents.send('riskbird:queue:quota', getQuota()) } catch {}
  return r
})
ipcMain.handle('riskbird:accounts:switch', async (_e: any, id: string) => {
  const r = await switchAccount(id, curSalesUid())
  setCurrentAccount(id)
  try { mainWindow?.webContents.send('riskbird:accounts:changed', r) } catch {}
  try { mainWindow?.webContents.send('riskbird:queue:quota', getQuota()) } catch {}
  return r
})
ipcMain.handle('riskbird:accounts:delete', (_e: any, id: string) => {
  const r = deleteAccount(id, curSalesUid())
  setCurrentAccount(r.activeId)
  try { mainWindow?.webContents.send('riskbird:accounts:changed', r) } catch {}
  try { mainWindow?.webContents.send('riskbird:queue:quota', getQuota()) } catch {}
  return r
})
ipcMain.handle('riskbird:accounts:rename', (_e: any, id: string, name: string) => {
  const r = renameAccount(id, name, curSalesUid())
  try { mainWindow?.webContents.send('riskbird:accounts:changed', r) } catch {}
  return r
})
ipcMain.handle('riskbird:accounts:list-with-quota', () => {
  const base = listAccounts(curSalesUid())
  return { ...base, accounts: base.accounts.map(a => ({ ...a, remaining: getQuotaForAccount(a.id) })) }
})
ipcMain.handle('riskbird:set-sales-user', async (_e: any, uid: string | null) => {
  await setCurrentSalesUser(uid)
  try { mainWindow?.webContents.send('riskbird:accounts:changed', listAccounts(curSalesUid())) } catch {}
  try { mainWindow?.webContents.send('riskbird:queue:quota', getQuota()) } catch {}
  return { ok: true }
})

/** 清空等待中的任务 */
ipcMain.handle('riskbird:queue:clear', () => {
  const removed = clearWaitingTasks()
  return { success: true, removed }
})

/** 清空全部队列 */
ipcMain.handle('riskbird:queue:clear-all', () => {
  clearAllTasks()
  return { success: true }
})

// ── Shell ──
ipcMain.handle('shell:open-path', async (_e: any, p: string) => shell.openPath(p))
ipcMain.handle('shell:open-downloads', async () => shell.openPath(app.getPath('downloads')))

// ── Window ──
function createWindow(): void {
  mainWindow = new BrowserWindow({ width: 1200, height: 800, minWidth: 900, minHeight: 600, show: false, frame: false, transparent: true, roundedCorners: true, icon: appIcon, title: 'SalesMind', webPreferences: { preload: join(__dirname, '../preload/preload.js'), sandbox: false, contextIsolation: true, nodeIntegration: false } })
  // 显示兜底：页面 ready 或收到 app:ready 立即显示；5s 内仍未显示则强制显示，
  // 避免渲染卡住导致窗口一直隐藏、被误判为「闪退」。
  const tryShow = () => { if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) mainWindow.show() }
  mainWindow.on('ready-to-show', tryShow)
  setTimeout(tryShow, 5000)
  ipcMain.on('window:minimize', () => mainWindow?.minimize())
  ipcMain.on('window:maximize', () => { if (mainWindow?.isMaximized()) mainWindow.unmaximize(); else mainWindow?.maximize() })
  ipcMain.on('window:close', () => mainWindow?.close())
  ipcMain.on('app:ready', tryShow)
  mainWindow.on('maximize', () => mainWindow?.webContents.send('window:maximized', true))
  mainWindow.on('unmaximize', () => mainWindow?.webContents.send('window:maximized', false))
  // 渲染进程崩溃/消失：记录原因并弹窗，便于在出问题的设备上拿到真实原因
  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    snapshotCrash('MAIN', details.reason)
    try { dialog.showErrorBox('页面崩溃', `主窗口渲染进程异常退出：${details.reason}\n错误日志：${crashLogPath()}`) } catch {}
  })
  mainWindow.webContents.setWindowOpenHandler((d) => { shell.openExternal(d.url); return { action: 'deny' } })
  if (process.env.ELECTRON_RENDERER_URL) mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  else mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
}
app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId('com.salesmind.app')
  setCurrentAccount(null) /* 风鸟账号按 SalesMind 用户隔离，待前端登录后通过 riskbird:set-sales-user 设置 */
  try { createWindow() } catch (e) { logCrash('createWindow', (e as Error)?.stack || String(e)); try { dialog.showErrorBox('窗口创建失败', String(e)) } catch {} }
  startOcrServer()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) { try { createWindow() } catch {} } })
  autoUpdater.checkForUpdates().catch(() => {})
})
app.on('window-all-closed', () => { stopOcrServer(); if (process.platform !== 'darwin') app.quit() })
