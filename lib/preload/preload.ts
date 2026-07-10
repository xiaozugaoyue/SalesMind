import { contextBridge, ipcRenderer } from 'electron'

// Expose minimal Electron APIs to the renderer
contextBridge.exposeInMainWorld('electronAPI', {
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
    onMaximized: (callback: (maximized: boolean) => void) => {
      ipcRenderer.on('window:maximized', (_event, maximized) => callback(maximized))
    },
  },
  app: {
    ready: () => ipcRenderer.send('app:ready'),
  },
  riskbird: {
    openLogin: () => ipcRenderer.invoke('riskbird:open-login'),
    getCookies: (): Promise<Record<string, unknown>[]> => ipcRenderer.invoke('riskbird:get-cookies'),
    closeLogin: () => ipcRenderer.send('riskbird:close-login'),
  },
  update: {
    onStatus: (callback: (status: Record<string, unknown>) => void) => {
      ipcRenderer.on('update:status', (_event, status) => callback(status))
    },
    check: (): Promise<unknown> => ipcRenderer.invoke('update:check'),
    download: (): Promise<unknown> => ipcRenderer.invoke('update:download'),
    install: (): Promise<unknown> => ipcRenderer.invoke('update:install'),
  },
  shell: {
    openPath: (filePath: string): Promise<string> => ipcRenderer.invoke('shell:open-path', filePath),
    openDownloads: (): Promise<string> => ipcRenderer.invoke('shell:open-downloads'),
  },
})
