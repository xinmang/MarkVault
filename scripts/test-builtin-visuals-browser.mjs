// 由 test-plugin-browser.mjs 在一次性账号的新页面中调用，依赖 Vite 生产分块。
import assert from 'node:assert/strict'

const visualChunk =
  /^\/assets\/(AsciiTheme|VibeHubCursor|MotionEffects|OceanBackground)-[\w-]+\.js$/

export async function testBuiltinVisuals(page, base, api) {
  const { preferences } = await api('/preferences', undefined, 'GET')
  // 启用主题会连带关闭互斥项，只恢复这些偏好，不覆盖其他套件写入的数据。
  const original = Object.fromEntries(
    Object.entries(preferences).filter(
      ([key]) =>
        /^experimental_.*_theme_enabled$/.test(key) ||
        ['motion_enabled', 'ocean_background_scope', 'ocean_background'].includes(key)
    )
  )
  const patch = (changes) => api('/preferences', changes, 'PATCH')
  // 先进入同源静态文档，避免应用启动时改写原有缓存。
  await page.goto(base + '/llms.txt')
  const cached = await page.evaluate(() => localStorage.getItem('markvault:preferences'))
  const setCache = (value) =>
    page.evaluate((value) => {
      if (value === null) localStorage.removeItem('markvault:preferences')
      else localStorage.setItem('markvault:preferences', value)
    }, value)

  const chunk = (url) => url.origin === base && visualChunk.exec(url.pathname)?.[1]
  const requested = new Set()
  const errors = []
  const onError = (error) => errors.push(error.message)
  const onRequest = (request) => {
    const name = chunk(new URL(request.url()))
    if (name) requested.add(name)
  }
  function expectChunks(...names) {
    assert.deepEqual(requested, new Set(names), `视觉分块请求不符：${page.url()}`)
    requested.clear()
  }

  const directory = base + '/api/v1/plugins'
  const ready = page.locator('.plugins-count')
  const ocean = page.locator('canvas.ocean-background')
  const cursor = page.locator('html.vibehub-cursor-active .vibehub-cursor')
  const safe = page.locator('a[href="/plugins?safe=1"]')
  const exitSafe = page.locator('a[href="/plugins"]').filter({ hasText: '退出安全模式' })
  async function open(theme, motion, background) {
    const { preferences } = await patch({
      [`experimental_${theme}_theme_enabled`]: true,
      motion_enabled: motion,
      ocean_background_scope: 'account',
      ocean_background: background,
    })
    await setCache(JSON.stringify(preferences))
    // 两个互斥主题分别覆盖四个脚本：目录未返回时只应用缓存样式。
    const { promise, resolve } = Promise.withResolvers()
    await page.route(directory, async (route) => {
      await promise
      await route.continue()
    })
    try {
      await Promise.all([page.waitForRequest(directory), page.goto(base + '/plugins')])
      await page.getByText('正在读取插件目录…', { exact: true }).waitFor()
      assert.equal(await page.locator('html').getAttribute('data-experimental-ui'), theme)
      expectChunks()
    } finally {
      resolve()
    }
    await ready.waitFor()
    await page.unroute(directory)
  }

  page.on('request', onRequest)
  page.on('pageerror', onError)
  try {
    await open('ascii', false, 'off')
    await page.locator('html[data-ascii-scanlines][data-motion="off"]').waitFor()
    expectChunks('AsciiTheme')
    await testPublicBackground(page.context().browser(), base, api)
    await safe.click()
    await exitSafe.waitFor()
    await page.locator('html[data-ascii-scanlines]').waitFor({ state: 'detached' })

    await open('vibehub', true, 'sharks')
    await cursor.waitFor({ state: 'attached' })
    await ocean.waitFor()
    expectChunks('VibeHubCursor', 'MotionEffects', 'OceanBackground')
    await safe.click()
    await exitSafe.waitFor()
    await page.locator('html[data-motion="off"]:not([data-experimental-ui])').waitFor()
    await page.locator('.vibehub-cursor').waitFor({ state: 'detached' })
    await ocean.waitFor({ state: 'detached' })
    await page.reload()
    await ready.waitFor()
    expectChunks()

    // 从安全模式退出，确保是本次真实导入失败，而非复用之前的模块。
    const isOcean = (url) => chunk(url) === 'OceanBackground'
    const abort = (route) => route.abort('failed')
    await page.route(isOcean, abort)
    try {
      await Promise.all([
        page.waitForEvent('requestfailed', (request) => isOcean(new URL(request.url()))),
        exitSafe.click(),
      ])
      await cursor.waitFor({ state: 'attached' })
      await page.locator('.themed-root:not(.themed-root--ocean) .plugins-count').waitFor()
      expectChunks('VibeHubCursor', 'MotionEffects', 'OceanBackground')
    } finally {
      await page.unroute(isOcean, abort)
    }
    await safe.click()
    await exitSafe.waitFor()

    // 减少动态效果时保留静态海洋和主题，不装配光标或交互动效。
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.reload()
    await ready.waitFor()
    // 首次创建画布失败时保留页面底色，原地关闭再打开应能正常恢复。
    await page.evaluate(() => {
      const getContext = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (...args) {
        if (this.matches('.ocean-background') && args[0] === '2d') {
          HTMLCanvasElement.prototype.getContext = getContext
          this.dataset.unavailable = 'true'
          return null
        }
        return getContext.apply(this, args)
      }
    })
    await exitSafe.click()
    await page.locator('.themed-root:not(.themed-root--ocean) canvas[data-unavailable]').waitFor()
    await safe.click()
    await ocean.waitFor({ state: 'detached' })
    await exitSafe.click()
    await page.locator('.themed-root--ocean canvas.ocean-background').waitFor()
    await page.locator('html[data-experimental-ui="vibehub"][data-motion="off"]').waitFor()
    await safe.click()
    await exitSafe.waitFor()
    expectChunks('OceanBackground')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await testGlassFallback(page, base)
    assert.deepEqual(errors, [])
  } finally {
    page.off('request', onRequest)
    page.off('pageerror', onError)
    await Promise.all([
      patch(original),
      setCache(cached),
      page.emulateMedia({ reducedMotion: null }),
    ])
  }
  console.log(
    '通过：视觉脚本按需加载、目录等待、主题切换、安全模式、匿名分享、海洋失败恢复、减少动态效果与玻璃回退'
  )
}

// 新浏览器上下文不继承测试账号。分享者关闭海洋，访客仍可使用本机选择。
async function testPublicBackground(browser, base, api) {
  const { share: original } = await api('/settings/share', undefined, 'GET')
  const guest = await browser.newPage({ reducedMotion: 'reduce' })
  const requests = []
  const errors = []
  guest.on('pageerror', (error) => errors.push(error.message))
  guest.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (pathname === '/api/v1/plugins') requests.push('directory')
    const chunk = visualChunk.exec(pathname)?.[1]
    if (chunk) requests.push(chunk)
  })
  try {
    const { share } = await api('/settings/share', { enabled: true }, 'PUT')
    await guest.addInitScript(() => {
      localStorage.setItem(
        'theme-storage',
        JSON.stringify({ state: { oceanBackground: 'dolphins' }, version: 0 })
      )
    })
    const url = base + '/share/' + share.slug
    await guest.goto(url)
    await guest
      .locator(
        'html[data-ascii-scanlines] .public-app-shell.themed-root--ocean canvas.ocean-background'
      )
      .waitFor()
    assert.deepEqual(requests.sort(), ['AsciiTheme', 'OceanBackground'])
    requests.length = 0
    await guest.goto(url + '?safe=1')
    await guest
      .locator(
        'html[data-motion="off"]:not([data-experimental-ui]) .public-app-shell:not(.themed-root--ocean)'
      )
      .waitFor()
    assert.deepEqual(requests, [])
    assert.deepEqual(errors, [])
  } finally {
    await guest.close()
    await api('/settings/share', { enabled: original.enabled, slug: original.slug }, 'PUT')
  }
}

// 只让材质脚本失败，设置页必须保持挂载，仍能放弃草稿并切换回默认界面。
async function testGlassFallback(page, base) {
  const glass = (url) =>
    url.origin === base && /^\/assets\/glass-(layer|motion|lens)-[\w-]+\.js$/.test(url.pathname)
  const failed = new Set()
  await page.route(glass, (route) => {
    failed.add(/glass-(layer|motion|lens)-/.exec(route.request().url())[1])
    return route.abort('failed')
  })
  const bar = page.locator('.settings-save-bar')
  const choose = (id) =>
    page.locator(`label:has(input[name="interface-theme"][value="${id}"])`).click()
  async function save(id) {
    await choose(id)
    await bar.getByRole('button', { name: '保存设置' }).click()
    await bar.waitFor({ state: 'detached' })
  }
  try {
    await page.goto(base + '/settings/general?section=theme')
    await page
      .locator('input[name="interface-theme"][value="vibehub"]:checked')
      .waitFor({ state: 'attached' })
    const heading = await page.locator('.settings-category-heading').first().elementHandle()
    await Promise.all([
      page.waitForEvent('requestfailed', (request) => request.url().includes('/glass-motion-')),
      save('liquid-glass'),
    ])
    await page
      .locator(
        'html[data-experimental-ui="liquid-glass"] [data-plugin-form="markvault.liquid-glass"]'
      )
      .waitFor()
    const frost = () =>
      page.locator('html').evaluate((root) => root.style.getPropertyValue('--lg-frost'))
    assert.match(await frost(), /^\d+px$/)
    await choose('ascii')
    await bar.getByRole('button', { name: '放弃' }).click()
    assert.equal(
      await page.locator('input[name="interface-theme"]:checked').inputValue(),
      'liquid-glass'
    )
    assert.deepEqual(failed, new Set(['layer', 'lens', 'motion']))
    await save('default')
    await page.locator('html:not([data-experimental-ui]):not([data-lg-background])').waitFor()
    assert.equal(await frost(), '')
    assert.equal(await heading.evaluate((node) => node.isConnected), true)
  } finally {
    await page.unroute(glass)
  }
}
