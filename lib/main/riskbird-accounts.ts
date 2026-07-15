import { app, session } from 'electron'
import { join } from 'path'
import { readFileSync, writeFileSync, existsSync } from 'fs'

// ── 风鸟多账号 Cookie 管理（按 SalesMind 用户隔离）──
// 每个 SalesMind 用户（salesUid）各自保存自己的风鸟账号，互不串看、互不串号。
// 数据存 userData/riskbird_accounts.json，结构带 version：
//   - 旧格式（无 version 字段）首次启动一律清空，要求所有人重新录入自己的风鸟账号。
//   - 每个账号记 ownerUid，账号列表只返回 ownerUid === 当前 salesUid 的账号。
//   - bindings: { [salesUid]: activeRiskbirdAccountId } 记录每个用户当前激活的风鸟账号。

const ACCOUNTS_FILE = join(app.getPath('userData'), 'riskbird_accounts.json')
const STORE_VERSION = 2

export interface RiskbirdAccount {
  id: string
  name: string
  cookies: any[]
  ownerUid?: string
}

interface AccountsStore {
  version: number
  accounts: RiskbirdAccount[]
  bindings: Record<string, string>
}

let cache: AccountsStore | null = null

function load(): AccountsStore {
  if (cache) return cache
  try {
    if (existsSync(ACCOUNTS_FILE)) {
      const raw = JSON.parse(readFileSync(ACCOUNTS_FILE, 'utf-8'))
      // 旧格式（无 version 或版本不符）→ 直接清空重录，避免历史串号数据残留
      if (raw && raw.version === STORE_VERSION && Array.isArray(raw.accounts)) {
        cache = { version: STORE_VERSION, accounts: raw.accounts || [], bindings: raw.bindings || {} }
        return cache
      }
    }
  } catch { /* 损坏则重置 */ }
  // 首次运行 / 旧数据 / 损坏 → 清空
  cache = { version: STORE_VERSION, accounts: [], bindings: {} }
  return cache
}

function save(s: AccountsStore): void {
  try { writeFileSync(ACCOUNTS_FILE, JSON.stringify(s, null, 2)) } catch { /* 忽略写入失败 */ }
  cache = s
}

export function listAccounts(salesUid: string): { accounts: Array<{ id: string; name: string }>; activeId: string | null } {
  const s = load()
  const mine = s.accounts.filter(a => a.ownerUid === salesUid)
  return { accounts: mine.map(a => ({ id: a.id, name: a.name })), activeId: s.bindings[salesUid] || null }
}

export function getActiveAccountId(salesUid: string): string | null {
  return load().bindings[salesUid] || null
}

function cookieUrl(c: any): string {
  const proto = c.secure ? 'https://' : 'http://'
  const host = (c.domain || 'www.riskbird.com').replace(/^\./, '')
  return proto + host + (c.path || '/')
}

/** 保存当前 defaultSession 登录态为一个账号（按 salesUid 归属，同名则覆盖更新） */
export async function saveCurrentAccount(name: string, salesUid: string): Promise<{ id: string; name: string }> {
  const cookies = await session.defaultSession.cookies.get({})
  const s = load()
  const trimmed = (name || '').trim() || `账号${s.accounts.length + 1}`
  const existing = s.accounts.find(a => a.name === trimmed && a.ownerUid === salesUid)
  if (existing) {
    existing.cookies = cookies
    s.bindings[salesUid] = existing.id
    save(s)
    return { id: existing.id, name: existing.name }
  }
  const id = 'acc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  const acc: RiskbirdAccount = { id, name: trimmed, cookies, ownerUid: salesUid }
  s.accounts.push(acc)
  s.bindings[salesUid] = id
  save(s)
  return { id, name: acc.name }
}

/** 切换到指定账号：清空当前 session 存储 → 写入目标 cookies → 更新该用户 bindings */
export async function switchAccount(id: string, salesUid: string): Promise<{ accounts: Array<{ id: string; name: string }>; activeId: string | null }> {
  const s = load()
  const acc = s.accounts.find(a => a.id === id && a.ownerUid === salesUid)
  if (!acc) throw new Error('账号不存在或无权限')
  // 清空当前登录态（cookie + localStorage），避免残留串号
  try {
    await session.defaultSession.clearStorageData({ storages: ['cookies', 'localstorage'] })
  } catch { /* ignore */ }
  // 写入目标账号 cookies
  for (const c of acc.cookies) {
    try {
      await session.defaultSession.cookies.set({
        url: cookieUrl(c),
        name: c.name,
        value: c.value,
        secure: !!c.secure,
        httpOnly: !!c.httpOnly,
        ...(c.path ? { path: c.path } : {}),
        ...(c.sameSite ? { sameSite: c.sameSite } : {}),
        ...(c.expirationDate ? { expirationDate: c.expirationDate } : {}),
      })
    } catch { /* 单条失败跳过，尽量保住其余 */ }
  }
  s.bindings[salesUid] = id
  save(s)
  return listAccounts(salesUid)
}

export function deleteAccount(id: string, salesUid: string): { accounts: Array<{ id: string; name: string }>; activeId: string | null } {
  const s = load()
  s.accounts = s.accounts.filter(a => !(a.id === id && a.ownerUid === salesUid))
  if (s.bindings[salesUid] === id) {
    s.bindings[salesUid] = s.accounts.find(a => a.ownerUid === salesUid)?.id || null
  }
  save(s)
  return listAccounts(salesUid)
}

export function renameAccount(id: string, name: string, salesUid: string): { accounts: Array<{ id: string; name: string }>; activeId: string | null } {
  const s = load()
  const acc = s.accounts.find(a => a.id === id && a.ownerUid === salesUid)
  if (acc) { acc.name = (name || '').trim() || acc.name; save(s) }
  return listAccounts(salesUid)
}
