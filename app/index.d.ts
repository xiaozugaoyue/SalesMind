/// <reference types="electron-vite/node" />

interface ElectronAPI {
  window: {
    minimize: () => void
    maximize: () => void
    close: () => void
    onMaximized: (callback: (maximized: boolean) => void) => void
  }
  app: {
    ready: () => void
  }
  riskbird: {
    openLogin: () => Promise<void>
    getCookies: () => Promise<Record<string, unknown>[]>
    closeLogin: () => void
    search: (companyName: string) => Promise<Record<string, unknown>>
  }
  update: {
    onStatus: (callback: (status: Record<string, unknown>) => void) => void
    check: () => Promise<unknown>
    download: () => Promise<unknown>
    install: () => Promise<unknown>
  }
  shell: {
    openPath: (filePath: string) => Promise<string>
    openDownloads: () => Promise<string>
  }
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI
  }
}

declare module '*.css' {
  const content: string
  export default content
}

declare module '*.png' {
  const content: string
  export default content
}

declare module '*.jpg' {
  const content: string
  export default content
}

declare module '*.jpeg' {
  const content: string
  export default content
}

declare module '*.svg' {
  const content: string
  export default content
}

declare module '*.web' {
  const content: string
  export default content
}
