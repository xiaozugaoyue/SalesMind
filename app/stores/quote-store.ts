import { create } from 'zustand'

export const PRICE_TIERS: Record<string, string> = {
  original: '原价',
  manager: '主管价',
  promo: '特惠价（活动价）',
}

export const RENTAL_PERIODS = [3, 6, 12]  // 三期、六期、一年

export interface QuoteItem {
  product_id: number
  product_name: string
  specs: string
  monthly_rental_price: number
  price_tier: string
  rental_period: number
  quantity: number
  subtotal: number
}

interface QuoteState {
  items: QuoteItem[]
  title: string
  companyName: string
  quoterName: string
  contactInfo: string
  customerId: number | null

  addItem: (item: QuoteItem) => void
  removeItem: (productId: number) => void
  updateItem: (productId: number, updates: Partial<QuoteItem>) => void
  setMeta: (meta: { title?: string; companyName?: string; quoterName?: string; contactInfo?: string; customerId?: number | null }) => void
  clear: () => void
  totalMonthlyRental: () => number
  totalAmount: () => number
}

export const useQuoteStore = create<QuoteState>((set, get) => ({
  items: [],
  title: '',
  companyName: '',
  quoterName: '',
  contactInfo: '',
  customerId: null,

  addItem: (item) => {
    const existing = get().items.find((i) => i.product_id === item.product_id)
    if (existing) {
      set({
        items: get().items.map((i) =>
          i.product_id === item.product_id
            ? { ...i, quantity: i.quantity + 1, subtotal: (i.quantity + 1) * i.monthly_rental_price * i.rental_period }
            : i
        ),
      })
    } else {
      set({ items: [...get().items, { ...item, subtotal: item.monthly_rental_price * item.rental_period * item.quantity }] })
    }
  },

  removeItem: (productId) => set({ items: get().items.filter((i) => i.product_id !== productId) }),

  updateItem: (productId, updates) => {
    set({
      items: get().items.map((i) => {
        if (i.product_id !== productId) return i
        const updated = { ...i, ...updates }
        updated.subtotal = updated.monthly_rental_price * updated.rental_period * updated.quantity
        return updated
      }),
    })
  },

  setMeta: (meta) => set(meta),
  clear: () => set({ items: [], title: '', companyName: '', quoterName: '', contactInfo: '', customerId: null }),
  totalMonthlyRental: () => get().items.reduce((s, i) => s + i.monthly_rental_price * i.quantity, 0),
  totalAmount: () => get().items.reduce((s, i) => s + i.subtotal, 0),
}))
