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
    /** 渲染进程崩溃前上报「最后路由/最后操作」，供主进程崩溃快照记录，定位闪退发生在哪个页面 */
    reportState: (state: Record<string, unknown>) => ipcRenderer.send('app:state-report', state),
  },
  riskbird: {
    openLogin: () => ipcRenderer.invoke('riskbird:open-login'),
    getCookies: (): Promise<Record<string, unknown>[]> => ipcRenderer.invoke('riskbird:get-cookies'),
    getPhone: (): Promise<string> => ipcRenderer.invoke('riskbird:get-phone'),
    /** 通知主进程当前登录的 SalesMind 用户 id（风鸟账号按用户隔离，切换用户自动切风鸟登录态） */
    setSalesUser: (uid: string | null): Promise<{ ok: boolean }> => ipcRenderer.invoke('riskbird:set-sales-user', uid),
    closeLogin: () => ipcRenderer.send('riskbird:close-login'),
    search: (companyName: string, options?: { showBrowser?: boolean }): Promise<{ success: boolean; data?: Record<string, unknown>; error?: string }> =>
      ipcRenderer.invoke('riskbird:search', { companyName, ...options }),
    /** 获取今日风鸟免费查询配额 */
    getQuota: (): Promise<{ date: string; used: number; limit: number; remaining: number }> =>
      ipcRenderer.invoke('riskbird:get-quota'),
    onProgress: (callback: (data: { stage: string; text: string; percent: number }) => void) => {
      ipcRenderer.on('riskbird:progress', (_event, data) => callback(data))
      // Return unsubscribe function
      return () => ipcRenderer.removeAllListeners('riskbird:progress')
    },
    // ── 队列 API（主进程管理，页面切换不中断） ──
    queue: {
      /** 添加公司到主进程队列 */
      add: (companies: string[], showBrowser?: boolean): Promise<{ success: boolean; queue?: { tasks: Array<{ name: string; status: string; error: string | null }>; isProcessing: boolean }; error?: string }> =>
        ipcRenderer.invoke('riskbird:queue:add', { companies, showBrowser }),
      /** 获取当前队列状态 */
      status: (): Promise<{ tasks: Array<{ name: string; status: string; error: string | null }>; isProcessing: boolean }> =>
        ipcRenderer.invoke('riskbird:queue:status'),
      /** 清空等待中的任务 */
      clear: (): Promise<{ success: boolean; removed: number }> =>
        ipcRenderer.invoke('riskbird:queue:clear'),
      /** 清空全部队列 */
      clearAll: (): Promise<{ success: boolean }> =>
        ipcRenderer.invoke('riskbird:queue:clear-all'),
      /** 监听队列进度推送（主进程主动推，不依赖 sender） */
      onProgress: (callback: (data: { company: string; stage: string; text: string; percent: number; queue: any }) => void) => {
        const handler = (_event: any, data: any) => callback(data)
        ipcRenderer.on('riskbird:queue:progress', handler)
        return () => ipcRenderer.removeListener('riskbird:queue:progress', handler)
      },
      /** 监听单个任务完成 */
      onResult: (callback: (data: { company: string; data: any; queue: any }) => void) => {
        const handler = (_event: any, data: any) => callback(data)
        ipcRenderer.on('riskbird:queue:result', handler)
        return () => ipcRenderer.removeListener('riskbird:queue:result', handler)
      },
      /** 监听单个任务失败 */
      onError: (callback: (data: { company: string; error: string; queue: any }) => void) => {
        const handler = (_event: any, data: any) => callback(data)
        ipcRenderer.on('riskbird:queue:error', handler)
        return () => ipcRenderer.removeListener('riskbird:queue:error', handler)
      },
      /** 监听队列状态变更 */
      onUpdate: (callback: (data: { tasks: Array<{ name: string; status: string; error: string | null }>; isProcessing: boolean }) => void) => {
        const handler = (_event: any, data: any) => callback(data)
        ipcRenderer.on('riskbird:queue:update', handler)
        return () => ipcRenderer.removeListener('riskbird:queue:update', handler)
      },
      /** 监听队列空闲（全部完成） */
      onIdle: (callback: () => void) => {
        const handler = () => callback()
        ipcRenderer.on('riskbird:queue:idle', handler)
        return () => ipcRenderer.removeListener('riskbird:queue:idle', handler)
      },
      /** 监听配额变更（每次查询后主进程广播最新剩余；额度耗尽时 exhausted=true） */
      onQuota: (callback: (data: { date: string; used: number; limit: number; remaining: number; exhausted?: boolean; accountId?: string | null; accountName?: string }) => void) => {
        const handler = (_event: any, data: any) => callback(data)
        ipcRenderer.on('riskbird:queue:quota', handler)
        return () => ipcRenderer.removeListener('riskbird:queue:quota', handler)
      },
      /** 多账号管理：保存当前登录态 / 切换 / 删除 / 重命名 */
      accounts: {
        list: (): Promise<{ accounts: Array<{ id: string; name: string }>; activeId: string | null }> =>
          ipcRenderer.invoke('riskbird:accounts:list'),
        /** 列出账号并附带每个账号当日剩余查询次数 */
        listWithQuota: (): Promise<{ accounts: Array<{ id: string; name: string; remaining: number }>; activeId: string | null }> =>
          ipcRenderer.invoke('riskbird:accounts:list-with-quota'),
        saveCurrent: (name: string): Promise<{ id: string; name: string }> =>
          ipcRenderer.invoke('riskbird:accounts:save-current', name),
        switch: (id: string): Promise<{ accounts: Array<{ id: string; name: string }>; activeId: string | null }> =>
          ipcRenderer.invoke('riskbird:accounts:switch', id),
        delete: (id: string): Promise<{ accounts: Array<{ id: string; name: string }>; activeId: string | null }> =>
          ipcRenderer.invoke('riskbird:accounts:delete', id),
        rename: (id: string, name: string): Promise<{ accounts: Array<{ id: string; name: string }>; activeId: string | null }> =>
          ipcRenderer.invoke('riskbird:accounts:rename', id, name),
        /** 订阅账号列表变更（保存/切换/删除/重命名后主进程主动推送） */
        onChanged: (callback: (data: { accounts: Array<{ id: string; name: string }>; activeId: string | null }) => void) => {
          const handler = (_event: any, data: any) => callback(data)
          ipcRenderer.on('riskbird:accounts:changed', handler)
          return () => ipcRenderer.removeListener('riskbird:accounts:changed', handler)
        },
      },
    },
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
