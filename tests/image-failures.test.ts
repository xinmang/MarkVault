import { beforeEach, describe, expect, it } from 'vitest'
import {
  FAVICON_MISS_KEY,
  FAVICON_MISS_LIMIT,
  FAVICON_MISS_TTL_MS,
  googleFaviconUrl,
  hasImageFailed,
  isFaviconMissRemembered,
  isPublicHostname,
  markImageFailed,
  rememberFaviconMiss,
  resetImageFailures,
  tabFaviconSources,
} from '../src/lib/image-failures'

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
  }
}

beforeEach(() => {
  resetImageFailures()
})

describe('failed image memory', () => {
  it('remembers failed addresses for the page lifetime', () => {
    const url = 'https://raw.githubusercontent.com/owner/repo/main/docs/shot.png'
    expect(hasImageFailed(url)).toBe(false)
    markImageFailed(url)
    expect(hasImageFailed(url)).toBe(true)
    expect(hasImageFailed(` ${url} `)).toBe(true)
    expect(hasImageFailed('https://example.com/other.png')).toBe(false)
  })

  it('ignores empty addresses', () => {
    markImageFailed('')
    markImageFailed(null)
    markImageFailed(undefined)
    expect(hasImageFailed('')).toBe(false)
    expect(hasImageFailed(null)).toBe(false)
  })
})

describe('isPublicHostname', () => {
  it('accepts ordinary domains', () => {
    expect(isPublicHostname('github.com')).toBe(true)
    expect(isPublicHostname('docs.example.com')).toBe(true)
    expect(isPublicHostname('qui.cc.cd')).toBe(true)
  })

  it('rejects hosts the favicon service can never resolve', () => {
    expect(isPublicHostname('localhost')).toBe(false)
    expect(isPublicHostname('192.168.10.6')).toBe(false)
    expect(isPublicHostname('127.0.0.1')).toBe(false)
    expect(isPublicHostname('[::1]')).toBe(false)
    expect(isPublicHostname('nas')).toBe(false)
    expect(isPublicHostname('printer.local')).toBe(false)
    expect(isPublicHostname('router.lan')).toBe(false)
    expect(isPublicHostname('')).toBe(false)
  })
})

describe('googleFaviconUrl', () => {
  it('builds the lookup address for public sites', () => {
    const storage = memoryStorage()
    expect(googleFaviconUrl('https://github.com/xinmang/MarkVault', 64, 1000, storage)).toBe(
      'https://www.google.com/s2/favicons?domain=github.com&sz=64'
    )
    expect(googleFaviconUrl('https://GitHub.com/', 32, 1000, storage)).toBe(
      'https://www.google.com/s2/favicons?domain=github.com&sz=32'
    )
  })

  it('returns nothing for private hosts and invalid addresses', () => {
    const storage = memoryStorage()
    expect(googleFaviconUrl('http://localhost:8787/', 64, 1000, storage)).toBe('')
    expect(googleFaviconUrl('http://192.168.10.6/admin', 32, 1000, storage)).toBe('')
    expect(googleFaviconUrl('not a url', 64, 1000, storage)).toBe('')
  })

  it('skips a lookup that already failed on this page', () => {
    const storage = memoryStorage()
    markImageFailed('https://www.google.com/s2/favicons?domain=github.com&sz=64')
    expect(googleFaviconUrl('https://github.com/', 64, 1000, storage)).toBe('')
    // 另一种尺寸是另一个地址，不受影响
    expect(googleFaviconUrl('https://github.com/', 32, 1000, storage)).not.toBe('')
  })
})

describe('favicon miss memory', () => {
  it('remembers a miss until it expires', () => {
    const storage = memoryStorage()
    const now = 1_000_000
    rememberFaviconMiss('http://qulink.cyou/path', now, storage)
    expect(isFaviconMissRemembered('qulink.cyou', now + 1, storage)).toBe(true)
    expect(googleFaviconUrl('http://qulink.cyou/', 32, now + 1, storage)).toBe('')
    expect(isFaviconMissRemembered('qulink.cyou', now + FAVICON_MISS_TTL_MS + 1, storage)).toBe(false)
    expect(googleFaviconUrl('http://qulink.cyou/', 32, now + FAVICON_MISS_TTL_MS + 1, storage)).not.toBe('')
  })

  it('persists misses and reads them back after a reload', () => {
    const storage = memoryStorage()
    const now = 5_000
    rememberFaviconMiss('https://mazal.lol/', now, storage)
    const saved = JSON.parse(storage.data.get(FAVICON_MISS_KEY) ?? '{}') as Record<string, number>
    expect(saved['mazal.lol']).toBe(now + FAVICON_MISS_TTL_MS)

    // 模拟重新打开页面：内存里的记录清空，只剩 localStorage
    resetImageFailures()
    expect(isFaviconMissRemembered('mazal.lol', now + 10, storage)).toBe(true)
  })

  it('drops expired and malformed entries when loading', () => {
    const storage = memoryStorage({
      [FAVICON_MISS_KEY]: JSON.stringify({ 'old.example.org': 10, 'bad.example.org': 'x', 'fresh.example.org': 9_999 }),
    })
    expect(isFaviconMissRemembered('old.example.org', 100, storage)).toBe(false)
    expect(isFaviconMissRemembered('bad.example.org', 100, storage)).toBe(false)
    expect(isFaviconMissRemembered('fresh.example.org', 100, storage)).toBe(true)
  })

  it('treats unreadable storage as empty', () => {
    expect(isFaviconMissRemembered('github.com', 100, memoryStorage({ [FAVICON_MISS_KEY]: 'not json' }))).toBe(false)
    resetImageFailures()
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(isFaviconMissRemembered('github.com', 100, broken)).toBe(false)
    // 写不进去时不抛错，本次页面内仍然生效
    rememberFaviconMiss('https://github.com/', 100, broken)
    expect(isFaviconMissRemembered('github.com', 101, broken)).toBe(true)
  })

  it('keeps at most the configured number of hosts', () => {
    const storage = memoryStorage()
    for (let index = 0; index < FAVICON_MISS_LIMIT + 5; index++) {
      rememberFaviconMiss(`https://site-${index}.example.org/`, 1000 + index, storage)
    }
    const saved = JSON.parse(storage.data.get(FAVICON_MISS_KEY) ?? '{}') as Record<string, number>
    expect(Object.keys(saved)).toHaveLength(FAVICON_MISS_LIMIT)
    // 最早记录的先被丢掉
    expect(saved['site-0.example.org']).toBeUndefined()
    expect(saved[`site-${FAVICON_MISS_LIMIT + 4}.example.org`]).toBeDefined()
  })
})

describe('tabFaviconSources', () => {
  it('lists the own icon first, then the lookup service', () => {
    expect(tabFaviconSources({ favicon: 'https://github.com/favicon.ico', url: 'https://github.com/' })).toEqual([
      'https://github.com/favicon.ico',
      'https://www.google.com/s2/favicons?domain=github.com&sz=32',
    ])
  })

  it('skips sources that already failed', () => {
    const item = { favicon: 'https://github.com/favicon.ico', url: 'https://github.com/' }
    markImageFailed('https://github.com/favicon.ico')
    expect(tabFaviconSources(item)).toEqual(['https://www.google.com/s2/favicons?domain=github.com&sz=32'])
    markImageFailed('https://www.google.com/s2/favicons?domain=github.com&sz=32')
    expect(tabFaviconSources(item)).toEqual([])
  })

  it('has no sources for a private host without its own icon', () => {
    expect(tabFaviconSources({ favicon: null, url: 'http://192.168.10.6/' })).toEqual([])
  })
})
