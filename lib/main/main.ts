import { app, BrowserWindow, shell, ipcMain, session } from 'electron'
import { join } from 'path'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { spawn, ChildProcess } from 'child_process'
import { autoUpdater } from 'electron-updater'
import appIcon from '@/resources/build/icon.png?asset'

let mainWindow: BrowserWindow | null = null
let rbLoginWindow: BrowserWindow | null = null
let ocrProcess: ChildProcess | null = null

const COOKIE_FILE = join(app.getPath('userData'), 'riskbird_cookies.json')
function saveCookies(c: Electron.Cookie[]) { try { writeFileSync(COOKIE_FILE, JSON.stringify(c)) } catch {} }
function loadCookies(): Electron.Cookie[] { try { return JSON.parse(readFileSync(COOKIE_FILE, 'utf-8')) } catch { return [] } }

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
autoUpdater.autoDownload = false; autoUpdater.autoInstallOnAppQuit = true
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
  rbLoginWindow.loadURL('https://www.riskbird.com/login')
  rbLoginWindow.on('closed', async () => { try { const c = await session.defaultSession.cookies.get({ domain: '.riskbird.com' }); if (c.length > 0) saveCookies(c) } catch {}; rbLoginWindow = null })
})
ipcMain.handle('riskbird:get-cookies', async () => { try { const c = await session.defaultSession.cookies.get({ domain: '.riskbird.com' }); return c.map(x => ({ name: x.name, value: x.value, domain: x.domain, path: x.path, httpOnly: x.httpOnly, secure: x.secure, sameSite: x.sameSite })) } catch { return [] } })
ipcMain.on('riskbird:close-login', () => { if (rbLoginWindow && !rbLoginWindow.isDestroyed()) rbLoginWindow.close(); rbLoginWindow = null })

// ── Shell ──
ipcMain.handle('shell:open-path', async (_e: any, p: string) => shell.openPath(p))
ipcMain.handle('shell:open-downloads', async () => shell.openPath(app.getPath('downloads')))

// ── Window ──
function createWindow(): void {
  mainWindow = new BrowserWindow({ width: 1200, height: 800, minWidth: 900, minHeight: 600, show: false, frame: false, backgroundColor: '#0f172a', icon: appIcon, title: 'SalesMind', webPreferences: { preload: join(__dirname, '../preload/preload.js'), sandbox: false, contextIsolation: true, nodeIntegration: false } })
  ipcMain.on('window:minimize', () => mainWindow?.minimize())
  ipcMain.on('window:maximize', () => { if (mainWindow?.isMaximized()) mainWindow.unmaximize(); else mainWindow?.maximize() })
  ipcMain.on('window:close', () => mainWindow?.close())
  ipcMain.on('app:ready', () => mainWindow?.show())
  mainWindow.on('maximize', () => mainWindow?.webContents.send('window:maximized', true))
  mainWindow.on('unmaximize', () => mainWindow?.webContents.send('window:maximized', false))
  mainWindow.webContents.setWindowOpenHandler((d) => { shell.openExternal(d.url); return { action: 'deny' } })
  if (process.env.ELECTRON_RENDERER_URL) mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  else mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
}
app.whenReady().then(() => { if (process.platform === 'win32') app.setAppUserModelId('com.salesmind.app'); createWindow(); startOcrServer(); app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() }); autoUpdater.checkForUpdates().catch(() => {}) })
app.on('window-all-closed', () => { stopOcrServer(); if (process.platform !== 'darwin') app.quit() })
