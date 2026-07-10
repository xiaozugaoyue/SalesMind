/** API client for SalesMind backend. */

// Cloud server address (change this to your domain when SSL is set up)
const API_SERVER = 'http://120.25.198.77'

// Auto-detect the runtime environment:
// - Electron packaged app (file://) → connect to cloud server
// - Browser on production server → use relative URLs (nginx proxy)
// - Development (localhost) → use local backend
const BASE_URL = (() => {
  if (typeof window === 'undefined') return 'http://localhost:8000'
  // Electron packaged app: loaded from file://, connect to cloud
  if (window.location.protocol === 'file:') return API_SERVER
  // Browser served from production server → relative URLs
  if (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') return ''
  // Local development (Electron dev or browser dev)
  return 'http://localhost:8000'
})()

// In Electron (file://), intercept ALL relative /api/ fetches
// so they hit the cloud server instead of resolving to file:///C:/api/...
if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
  const _fetch = window.fetch.bind(window)
  ;(window as any).fetch = function (input: RequestInfo | URL, init?: RequestInit) {
    if (typeof input === 'string' && input.startsWith('/api/')) {
      input = API_SERVER + input
    }
    return _fetch(input, init)
  }
}

// Current user ID — reads from localStorage, defaults to 1 (admin)
function getCurrentUserId(): string {
  if (typeof window === 'undefined') return '1'
  try {
    const auth = localStorage.getItem('lovesaleswork-auth')
    if (auth) {
      const parsed = JSON.parse(auth)
      if (parsed.user?.id) return String(parsed.user.id)
    }
  } catch { /* ignore */ }
  return '1'
}

// Auth token — read from localStorage, injected into API requests
function getAuthToken(): string | null {
  if (typeof window === 'undefined') return null
  try {
    const auth = localStorage.getItem('lovesaleswork-auth')
    if (auth) {
      const parsed = JSON.parse(auth)
      if (parsed.token) return parsed.token
    }
  } catch { /* ignore */ }
  return null
}

export interface ApiResponse<T = unknown> {
  code: number
  message: string
  data: T
}

export interface PaginatedItems<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<ApiResponse<T>> {
  const url = `${BASE_URL}${endpoint}`
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  // Inject auth token
  const token = getAuthToken()
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }
  const config: RequestInit = {
    headers: { ...headers, ...(options.headers as Record<string, string> || {}) },
    ...options,
  }
  const res = await fetch(url, config)
  if (!res.ok) {
    throw new Error(`API Error: ${res.status} ${res.statusText}`)
  }
  return res.json()
}

// ── Customers ──
export const customersApi = {
  list: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<PaginatedItems<Record<string, unknown>>>(`/api/customers/${qs}`)
  },
  get: (id: number) => request(`/api/customers/${id}`),
  create: (data: Record<string, unknown>) =>
    request('/api/customers/', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: Record<string, unknown>) =>
    request(`/api/customers/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: number) =>
    request(`/api/customers/${id}`, { method: 'DELETE' }),
  grade: (id: number) =>
    request(`/api/customers/${id}/grade`, { method: 'POST', body: '{}' }),
  profile: (id: number) =>
    request(`/api/customers/${id}/profile`, { method: 'POST', body: '{}' }),
  updateTags: (id: number, tags: string) =>
    request(`/api/customers/${id}/tags`, { method: 'PUT', body: JSON.stringify({ tags }) }),
  updatePool: (id: number, pool: string) =>
    request(`/api/customers/${id}/pool`, { method: 'PUT', body: JSON.stringify({ pool }) }),
  poolStats: () => request<Record<string, number>>('/api/customers/pool-stats'),
  autoFlow: (days = 30) =>
    request<{ moved: number }>(`/api/customers/auto-flow?days=${days}`, { method: 'POST' }),
  batchPool: (ids: number[], pool: string) =>
    request('/api/customers/batch-pool', { method: 'POST', body: JSON.stringify({ customer_ids: ids, pool }) }),
  findOrCreate: (data: Record<string, unknown>) =>
    request<{ customer: Record<string, unknown>; created: boolean }>('/api/customers/find-or-create', { method: 'POST', body: JSON.stringify(data) }),
  getDeals: (id: number) =>
    request<Array<Record<string, unknown>>>(`/api/customers/${id}/deals`),
}

// ── Chat ──
export const chatApi = {
  list: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<PaginatedItems<Record<string, unknown>>>(`/api/chat/${qs}`)
  },
  get: (id: number) => request(`/api/chat/${id}`),
  create: (data: Record<string, unknown>) =>
    request('/api/chat/', { method: 'POST', body: JSON.stringify(data) }),
  getMessages: (id: number) => request(`/api/chat/${id}/messages`),
  sendMessage: (convId: number, content: string) =>
    request(`/api/chat/${convId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ conversation_id: convId, role: 'user', content }),
    }),
  editMessage: (msgId: number, content: string) =>
    request(`/api/chat/messages/${msgId}`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    }),
  updateStatus: (convId: number, status: string) =>
    request(`/api/chat/${convId}`, { method: 'PATCH', body: JSON.stringify({ status }) }),
  regenerate: (convId: number) =>
    request(`/api/chat/${convId}/regenerate`, { method: 'POST' }),
}

// ── Knowledge ──
export const knowledgeApi = {
  list: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<PaginatedItems<Record<string, unknown>>>(`/api/knowledge/${qs}`)
  },
  get: (id: number) => request(`/api/knowledge/${id}`),
  create: (data: Record<string, unknown>) =>
    request('/api/knowledge/', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: Record<string, unknown>) =>
    request(`/api/knowledge/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: number) =>
    request(`/api/knowledge/${id}`, { method: 'DELETE' }),
  search: (query: string, topK = 5) =>
    request('/api/knowledge/search', {
      method: 'POST',
      body: JSON.stringify({ query, top_k: topK }),
    }),
  upload: (file: File) => {
    const formData = new FormData()
    formData.append('file', file)
    return fetch(`${BASE_URL}/api/knowledge/upload`, { method: 'POST', body: formData }).then(r => r.json())
  },
  fileUrl: (filename: string) => `${BASE_URL}/api/knowledge/file/${filename}`,
}

// ── Products ──
export const productsApi = {
  list: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<PaginatedItems<Record<string, unknown>>>(`/api/products/${qs}`)
  },
  get: (id: number) => request(`/api/products/${id}`),
  create: (data: Record<string, unknown>) =>
    request('/api/products/', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: Record<string, unknown>) =>
    request(`/api/products/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: number) =>
    request(`/api/products/${id}`, { method: 'DELETE' }),
  batchImport: (items: Record<string, unknown>[]) =>
    request('/api/products/batch-import', { method: 'POST', body: JSON.stringify({ items }) }),
  getSales: (id: number) =>
    request<Record<string, unknown>>(`/api/products/${id}/sales`),
  productRanking: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<Array<Record<string, unknown>>>(`/api/products/stats/ranking/${qs}`)
  },
}

// ── Follow-ups ──
export const followupsApi = {
  list: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<PaginatedItems<Record<string, unknown>>>(`/api/followups/${qs}`)
  },
  create: (data: Record<string, unknown>) =>
    request('/api/followups/', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: Record<string, unknown>) =>
    request(`/api/followups/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: number) =>
    request(`/api/followups/${id}`, { method: 'DELETE' }),
  due: () => request('/api/followups/due'),
  complete: (id: number) =>
    request(`/api/followups/${id}/complete`, { method: 'POST' }),
  snooze: (id: number, minutes = 30) =>
    request(`/api/followups/${id}/snooze`, {
      method: 'POST',
      body: JSON.stringify({ minutes }),
    }),
}

// ── Enterprise ──
export const enterpriseApi = {
  search: (companyName: string) =>
    request('/api/enterprise/search', {
      method: 'POST',
      body: JSON.stringify({ company_name: companyName }),
    }),
  import: (data: Record<string, unknown>) =>
    request('/api/enterprise/import', { method: 'POST', body: JSON.stringify(data) }),
}

// ── Leads (待清洗客户) ──
export const leadsApi = {
  list: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<PaginatedItems<Record<string, unknown>>>(`/api/leads/${qs}`)
  },
  create: (data: Record<string, unknown>) =>
    request('/api/leads/', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: Record<string, unknown>) =>
    request(`/api/leads/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: number) =>
    request(`/api/leads/${id}`, { method: 'DELETE' }),
  convert: (id: number) =>
    request(`/api/leads/${id}/convert`, { method: 'POST' }),
}

// ── Enterprise Phone Query (查重 + 记录管理) ──
export const enterprisePhoneApi = {
  health: () => request('/api/enterprise-phone/health'),
  dedupCheck: (companies: string[]) =>
    request<{results: Record<string, Record<string, unknown>>}>('/api/enterprise-phone/dedup/check', {
      method: 'POST',
      body: JSON.stringify({ companies }),
    }),
  dedupInsert: (data: Record<string, unknown>) =>
    request('/api/enterprise-phone/dedup/insert', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  dedupUpdateStatus: (company: string, status: string) =>
    request('/api/enterprise-phone/dedup/update-status', {
      method: 'POST',
      body: JSON.stringify({ company, status }),
    }),
  recordsList: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<{items: Array<Record<string, unknown>>}>(`/api/enterprise-phone/records/list${qs}`)
  },
  recordsInsert: (data: Record<string, unknown>) =>
    request('/api/enterprise-phone/records/insert', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  recordsUpdate: (data: Record<string, unknown>) =>
    request('/api/enterprise-phone/records/update', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  recordsDelete: (ids: number[]) =>
    request('/api/enterprise-phone/records/delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  archiveList: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<{items: Array<Record<string, unknown>>}>(`/api/enterprise-phone/archive/list${qs}`)
  },
  archiveStats: () =>
    request<Record<string, unknown>>('/api/enterprise-phone/archive/stats'),
  notifications: (owner: string) =>
    request<{items: Array<Record<string, unknown>>}>(`/api/enterprise-phone/notifications?owner=${encodeURIComponent(owner)}`),
  markRead: (ids: number[]) =>
    request('/api/enterprise-phone/notifications/mark-read', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  // Riskbird manual login
  authStatus: () => request('/api/enterprise-phone/auth/status'),
  authSaveCookies: (cookies: Record<string, unknown>[]) =>
    request('/api/enterprise-phone/auth/save-cookies', {
      method: 'POST',
      body: JSON.stringify({ cookies }),
    }),
}

// ── Dashboard ──
export const dashboardApi = {
  stats: () => request('/api/dashboard/stats'),
  funnel: () => request('/api/dashboard/funnel'),
  ranking: () => request('/api/dashboard/ranking'),
  distribution: () => request('/api/dashboard/distribution'),
  trends: () => request('/api/dashboard/trends'),
  revenueTrends: (userId?: number) =>
    request(`/api/dashboard/revenue-trends${userId ? `?user_id=${userId}` : ''}`),
}

// ── Quotes ──
export const quotesApi = {
  list: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request<PaginatedItems<Record<string, unknown>>>(`/api/quotes/${qs}`)
  },
  get: (id: number) => request<Record<string, unknown>>(`/api/quotes/${id}`),
  create: (data: Record<string, unknown>) =>
    request('/api/quotes/', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: Record<string, unknown>) =>
    request(`/api/quotes/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: number) =>
    request(`/api/quotes/${id}`, { method: 'DELETE' }),
  exportPdfUrl: (id: number) => `${BASE_URL}/api/quotes/${id}/export/pdf`,
  exportHtmlUrl: (id: number) => `${BASE_URL}/api/quotes/${id}/export/html`,
  exportImageUrl: (id: number) => `${BASE_URL}/api/quotes/${id}/export/image`,
}

// ── Ranking ──
export const rankingApi = {
  personal: () => request<Array<Record<string, unknown>>>('/api/ranking/personal'),
  team: () => request<Array<Record<string, unknown>>>('/api/ranking/team'),
  monthly: () => request<Array<Record<string, unknown>>>('/api/ranking/monthly'),
}

// ── Admin ──
export const adminApi = {
  overview: () => request<Record<string, number>>('/api/admin/overview'),
  userPerformance: () => request<Array<Record<string, unknown>>>('/api/admin/user-performance'),
  monthlyTrend: () => request<Array<Record<string, unknown>>>('/api/admin/monthly-trend'),
  productAnalytics: () => request<Array<Record<string, unknown>>>('/api/admin/product-analytics'),
  teamPerformance: (period = 'month') => request(`/api/admin/team-performance?period=${period}`),
}

// ── Users ──
export const usersApi = {
  login: (email: string, password: string) =>
    request('/api/users/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  me: () => request('/api/users/me'),
  team: () => request('/api/users/team'),
  update: (id: number, data: Record<string, unknown>) =>
    request(`/api/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  uploadAvatar: (id: number, file: File) => {
    const formData = new FormData()
    formData.append('file', file)
    const token = getAuthToken()
    const headers: Record<string, string> = {}
    if (token) headers['Authorization'] = `Bearer ${token}`
    return fetch(`${BASE_URL}/api/users/${id}/avatar`, { method: 'POST', body: formData, headers }).then(r => r.json())
  },
  create: (data: Record<string, unknown>) =>
    request('/api/users/create', { method: 'POST', body: JSON.stringify(data) }),
  list: () => request<Array<Record<string, unknown>>>('/api/users/list'),
}

// ── My Dashboard ──
export const myDashboardApi = {
  all: (userId = 0) =>
    request<Record<string, unknown>>(`/api/my-dashboard/all?user_id=${userId}`),
  updateTodo: (id: number, status: string) =>
    request(`/api/my-dashboard/todo/${id}?status=${status}`, { method: 'PUT' }),
  deleteTodo: (id: number) =>
    request(`/api/my-dashboard/todo/${id}`, { method: 'DELETE' }),
  createTodo: (data: Record<string, string>) => {
    const qs = new URLSearchParams({ user_id: getCurrentUserId(), ...data }).toString()
    return request(`/api/my-dashboard/todo?${qs}`, { method: 'POST' })
  },
  todoHistory: (limit = 50) =>
    request<Array<Record<string, unknown>>>(`/api/my-dashboard/todos/history?user_id=${getCurrentUserId()}&limit=${limit}`),
  todayProgress: (userId?: number) =>
    request<Record<string, unknown>>(`/api/my-dashboard/today-progress?user_id=${userId ?? getCurrentUserId()}`),
  getDailyMetrics: (userId?: number) =>
    request<Record<string, unknown>>(`/api/my-dashboard/daily-metrics?user_id=${userId ?? getCurrentUserId()}`),
  updateDailyMetrics: (twoMinCalls: number) =>
    request(`/api/my-dashboard/daily-metrics?user_id=${getCurrentUserId()}&two_min_calls=${twoMinCalls}`, { method: 'PUT' }),
  updateWorkPlan: (id: number, completed: number) =>
    request(`/api/my-dashboard/work-plan/${id}?completed=${completed}`, { method: 'PUT' }),
  deleteWorkPlan: (id: number) =>
    request(`/api/my-dashboard/work-plan/${id}`, { method: 'DELETE' }),
  createWorkPlan: (data: Record<string, string>) => {
    const qs = new URLSearchParams({ user_id: getCurrentUserId(), ...data }).toString()
    return request(`/api/my-dashboard/work-plan?${qs}`, { method: 'POST' })
  },
  // Stage Goals
  getStageGoals: (month?: string, userId?: number) => {
    const m = month || new Date().toISOString().slice(0, 7)
    const uid = userId ?? getCurrentUserId()
    return request<{ month: string; stages: Array<Record<string, unknown>> }>(
      `/api/my-dashboard/stage-goals?user_id=${uid}&month=${m}`
    )
  },
  saveStageGoals: (stages: Array<Record<string, unknown>>, month?: string, userId?: number) => {
    const m = month || new Date().toISOString().slice(0, 7)
    const uid = userId ?? getCurrentUserId()
    return request(`/api/my-dashboard/stage-goals?user_id=${uid}&month=${m}&stages=${encodeURIComponent(JSON.stringify(stages))}`, { method: 'POST' })
  },
  stageGoalProgress: (userId?: number) =>
    request<Record<string, unknown>>(`/api/my-dashboard/stage-goal-progress?user_id=${userId ?? getCurrentUserId()}`),
  monthlyGoalProgress: (userId?: number) =>
    request<Record<string, unknown>>(`/api/my-dashboard/monthly-goal-progress?user_id=${userId ?? getCurrentUserId()}`),
}

// ── Performance ──
export const performanceApi = {
  list: (params: Record<string, string>) => {
    const qs = '?' + new URLSearchParams(params).toString()
    return request(`/api/performance/${qs}`)
  },
  stats: (params: Record<string, string>) => {
    const qs = '?' + new URLSearchParams(params).toString()
    return request(`/api/performance/stats${qs}`)
  },
  add: (data: Record<string, string | number>) =>
    request(`/api/performance/`, { method: 'POST', body: JSON.stringify(data) }),
  delete: (id: number) =>
    request(`/api/performance/${id}`, { method: 'DELETE' }),
}

// ── Media ──
export const mediaApi = {
  list: (params: Record<string, string>) => {
    const qs = '?' + new URLSearchParams(params).toString()
    return request(`/api/media/${qs}`)
  },
  delete: (id: number) =>
    request(`/api/media/${id}`, { method: 'DELETE' }),
  update: (id: number, data: { display_name: string; tags: string }) =>
    request(`/api/media/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  upload: (formData: FormData, category: string, tags: string) =>
    fetch(`${BASE_URL}/api/media/upload?category=${encodeURIComponent(category)}&tags=${encodeURIComponent(tags)}`, {
      method: 'POST',
      body: formData,
    }).then(r => r.json()),
  fileUrl: (filename: string) => `${BASE_URL}/api/media/file/${filename}`,
}

// ── Share ──
export const shareApi = {
  listPosts: (params?: Record<string, string>) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    return request(`/api/share/posts${qs}`)
  },
  createPost: (data: Record<string, string>) =>
    request('/api/share/posts/', { method: 'POST', body: JSON.stringify(data) }),
  like: (id: number) =>
    request(`/api/share/posts/${id}/like`, { method: 'POST' }),
  wordcloud: () => request('/api/share/wordcloud'),
  getComments: (postId: number) =>
    request(`/api/share/posts/${postId}/comments`),
  addComment: (postId: number, content: string) =>
    request(`/api/share/posts/${postId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
}

// ── Cards ──
export const cardsApi = {
  list: (params: Record<string, string>) => {
    const qs = '?' + new URLSearchParams(params).toString()
    return request(`/api/cards/${qs}`)
  },
  add: (data: Record<string, string>) =>
    request('/api/cards/', { method: 'POST', body: JSON.stringify(data) }),
}

// ── Daily ──
export const dailyApi = {
  knowledge: (userId?: number) =>
    request(`/api/daily/knowledge?user_id=${userId ?? getCurrentUserId()}`),
  quotes: (count = 8) =>
    request(`/api/daily/quotes?count=${count}`),
}

// ── Analytics ──
export const analyticsApi = {
  overview: (userId = 0) =>
    request(`/api/analytics/overview?user_id=${userId}`),
  trends: (userId = 0, days = 30) =>
    request(`/api/analytics/trends?user_id=${userId}&days=${days}`),
  products: (userId?: number) =>
    request(`/api/analytics/products${userId ? `?user_id=${userId}` : ''}`),
  pipeline: (userId = 0) =>
    request(`/api/analytics/pipeline?user_id=${userId}`),
}

// Re-export BASE_URL for file URLs and edge cases
export { BASE_URL }
