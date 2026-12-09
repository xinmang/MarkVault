/**
 * 图片加载失败的记忆
 *
 * 浏览器对加载失败的图片不做缓存：同一个地址在卡片、列表图标、悬停卡片等多处出现时，
 * 每个 <img> 都会各自再请求一次，控制台里就是成片重复的报错。这里做两层记忆：
 *
 * 1. 任意图片地址：只在本次页面打开期间记住失败，避免同一地址被反复请求。
 *    失败可能只是暂时的网络问题，所以不持久化，刷新页面会重新尝试。
 * 2. Google 图标服务查不到的域名：结果基本不变，按域名记到 localStorage，
 *    过期后才重新查询；内网地址、IP 和 localhost 一定查不到，直接跳过。
 */

export const FAVICON_MISS_KEY = 'markvault:favicon-miss'
export const FAVICON_MISS_TTL_MS = 7 * 24 * 60 * 60 * 1000
/** 最多记住多少个域名，超出后先丢最早过期的 */
export const FAVICON_MISS_LIMIT = 2000

type MissStorage = Pick<Storage, 'getItem' | 'setItem'>

const failedImages = new Set<string>()

/** 记下一个加载失败的图片地址，本次页面打开期间不再请求它 */
export function markImageFailed(url: string | null | undefined): void {
  const key = url?.trim()
  if (key) failedImages.add(key)
}

export function hasImageFailed(url: string | null | undefined): boolean {
  const key = url?.trim()
  return !!key && failedImages.has(key)
}

/** 仅供测试使用：清空本次页面内的失败记录 */
export function resetImageFailures(): void {
  failedImages.clear()
  missCache = null
}

function hostnameOf(pageUrl: string): string {
  try {
    return new URL(pageUrl).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** 公网上能查到图标的域名：排除 localhost、IP 地址、单段主机名和常见的内网后缀 */
export function isPublicHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '')
  if (!host || !host.includes('.')) return false
  if (host.startsWith('[') || host.includes(':')) return false
  if (/^\d+(\.\d+){3}$/.test(host)) return false
  return !/(^|\.)(localhost|local|lan|internal|intranet|home|corp|test|invalid|example)$/.test(host)
}

function defaultStorage(): MissStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

// 域名 → 过期时间戳。首次用到时从 localStorage 读入，之后只在内存里查
let missCache: Map<string, number> | null = null

function loadMisses(storage: MissStorage | null, now: number): Map<string, number> {
  if (missCache) return missCache
  const misses = new Map<string, number>()
  try {
    const raw = storage?.getItem(FAVICON_MISS_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [host, expiresAt] of Object.entries(parsed)) {
        if (typeof expiresAt === 'number' && expiresAt > now) misses.set(host, expiresAt)
      }
    }
  } catch {
    // 记录损坏或无法读取时当作没有记录
  }
  missCache = misses
  return misses
}

/** 这个域名最近是否被确认过在 Google 图标服务里查不到 */
export function isFaviconMissRemembered(
  hostname: string,
  now = Date.now(),
  storage: MissStorage | null = defaultStorage()
): boolean {
  const expiresAt = loadMisses(storage, now).get(hostname.toLowerCase())
  return expiresAt !== undefined && expiresAt > now
}

/** 记下 Google 图标服务查不到这个页面的域名 */
export function rememberFaviconMiss(
  pageUrl: string,
  now = Date.now(),
  storage: MissStorage | null = defaultStorage()
): void {
  const host = hostnameOf(pageUrl)
  if (!host) return
  const misses = loadMisses(storage, now)
  misses.set(host, now + FAVICON_MISS_TTL_MS)
  for (const [key, expiresAt] of misses) if (expiresAt <= now) misses.delete(key)
  if (misses.size > FAVICON_MISS_LIMIT) {
    const oldestFirst = [...misses.entries()].sort((a, b) => a[1] - b[1])
    for (const [key] of oldestFirst.slice(0, misses.size - FAVICON_MISS_LIMIT)) misses.delete(key)
  }
  try {
    storage?.setItem(FAVICON_MISS_KEY, JSON.stringify(Object.fromEntries(misses)))
  } catch {
    // 隐私模式等无法写入时只在本次页面内生效
  }
}

/**
 * Google 图标服务的地址，作为书签和标签页没有自带图标时的回退。
 * 域名查不到图标（内网地址、最近确认过查不到、本次已经失败过）时返回空字符串，调用方直接用默认图标。
 */
export function googleFaviconUrl(
  pageUrl: string,
  size: 32 | 64 = 64,
  now = Date.now(),
  storage: MissStorage | null = defaultStorage()
): string {
  const host = hostnameOf(pageUrl)
  if (!isPublicHostname(host) || isFaviconMissRemembered(host, now, storage)) return ''
  const url = `https://www.google.com/s2/favicons?domain=${host}&sz=${size}`
  return hasImageFailed(url) ? '' : url
}

/** Google 查不到图标时返回 16×16 的默认灰色地球（同时响应状态是 404） */
export function isGoogleDefaultIcon(image: Pick<HTMLImageElement, 'naturalWidth' | 'naturalHeight'>): boolean {
  return image.naturalWidth <= 16 && image.naturalHeight <= 16
}

/** 标签页没有可用图标时显示的默认地球图标 */
export const TAB_DEFAULT_ICON =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="%236b7280" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>'
  )

const GOOGLE_FAVICON_PREFIX = 'https://www.google.com/s2/favicons?'

/** 标签页图标的候选地址，按优先级排列：自带图标、Google 图标。已经失败过的不再列出 */
export function tabFaviconSources(item: { favicon?: string | null; url: string }): string[] {
  const sources: string[] = []
  const own = item.favicon?.trim()
  if (own && !hasImageFailed(own)) sources.push(own)
  const google = googleFaviconUrl(item.url, 32)
  if (google) sources.push(google)
  return sources
}

/** 标签页图标加载完成后调用：Google 返回的是默认地球时记下这个域名，之后不再查询 */
export function noteTabFaviconLoaded(item: { url: string }, image: HTMLImageElement): void {
  const src = image.getAttribute('src') ?? ''
  if (src.startsWith(GOOGLE_FAVICON_PREFIX) && isGoogleDefaultIcon(image)) rememberFaviconMiss(item.url)
}
