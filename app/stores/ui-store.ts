import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type ThemePreset = 'aurora' | 'cyber' | 'sunset' | 'forest' | 'scholar'

interface UIState {
  theme: 'light' | 'dark' | 'system'
  themePreset: ThemePreset
  sidebarCollapsed: boolean
  rightPanelWidth: number
  rightPanelOpen: boolean
  selectedCustomerId: number | null
  selectedConversationId: number | null
  commandPaletteOpen: boolean

  setTheme: (theme: 'light' | 'dark' | 'system') => void
  setThemePreset: (preset: ThemePreset) => void
  toggleSidebar: () => void
  setSidebarCollapsed: (collapsed: boolean) => void
  setRightPanelWidth: (width: number) => void
  setRightPanelOpen: (open: boolean) => void
  selectCustomer: (id: number | null) => void
  selectConversation: (id: number | null) => void
  toggleCommandPalette: () => void
}

export const useUIStore = create<UIState>()(
  persist(
    (set) => ({
      theme: 'dark',
      themePreset: 'aurora',
      sidebarCollapsed: false,
      rightPanelWidth: 480,
      rightPanelOpen: false,
      selectedCustomerId: null,
      selectedConversationId: null,
      commandPaletteOpen: false,

      setTheme: (theme) => set({ theme }),
      setThemePreset: (themePreset) => set({ themePreset }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
      setRightPanelWidth: (width) => set({ rightPanelWidth: width }),
      setRightPanelOpen: (open) => set({ rightPanelOpen: open }),
      selectCustomer: (id) => set({ selectedCustomerId: id, rightPanelOpen: id !== null }),
      selectConversation: (id) => set({ selectedConversationId: id, rightPanelOpen: id !== null }),
      toggleCommandPalette: () => set((s) => ({ commandPaletteOpen: !s.commandPaletteOpen })),
    }),
    {
      name: 'lovesaleswork-ui',
      partialize: (s) => ({
        theme: s.theme,
        themePreset: s.themePreset,
        sidebarCollapsed: s.sidebarCollapsed,
      }),
    }
  )
)
