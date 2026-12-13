// 由 test-plugin-browser.mjs 在一次性实例上调用；需要 Vite 生产构建的动态分块。
import assert from 'node:assert/strict'

// 只统计视图实现，忽略共享依赖、样式和变化的构建哈希。
const viewChunk =
  /^\/assets\/(Bookmark(?:Gallery|Timeline|Domains|Focus)View|TagCloud|TagBars|TabBoard|TabCompactList|(?:Home|Tabs)\w+Shell)-[\w-]+\.js$/

export async function testBuiltinViews(page, base, api) {
  const title = '布局测试组'
  await api('/tab-groups', { title, items: [{ title: '测试书签', url: 'https://example.com/' }] })
  const setEnabled = (id, enabled) =>
    api(`/plugins/markvault.${id}`, { enabled, config: {}, grants: [] }, 'PUT')
  await setEnabled('tab-board', true)
  await setEnabled('tab-compact', true)

  const chunkName = (url) => url.origin === base && viewChunk.exec(url.pathname)?.[1]
  const errors = []
  const requested = new Set()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    const name = chunkName(new URL(request.url()))
    if (name) requested.add(name)
  })
  function expectChunks(...names) {
    assert.deepEqual(requested, new Set(names), '本阶段请求的视图分块不符')
    requested.clear()
  }

  const menu = page.getByRole('button', { name: /点击切换布局/ })
  const option = (name) => page.getByRole('menuitemradio', { name, exact: true })
  const group = (selector) => page.locator(selector).getByText(title, { exact: true })
  const card = page
    .locator('.card')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
  const cardLink = card.getByRole('link', { name: '测试书签', exact: true })
  await page.goto(base + '/tab')
  await cardLink.waitFor()
  await menu.click()
  await option('折叠列表').waitFor()
  expectChunks()
  await option('看板布局').click()
  await group('.layout-board').waitFor()
  await cardLink.waitFor({ state: 'hidden' })
  expectChunks('TabBoard')

  // 从已渲染的看板切换，确认默认卡片确实在请求失败后重新可用。
  const compact = (url) => chunkName(url) === 'TabCompactList'
  await page.route(compact, (route) => route.abort('failed'))
  await menu.click()
  await Promise.all([
    page.waitForEvent('requestfailed', (request) => compact(new URL(request.url()))),
    option('折叠列表').click(),
  ])
  await cardLink.waitFor()
  await page.getByText(/标签页折叠列表.*已切回默认视图/).waitFor()
  await menu.click()
  await option('看板布局').waitFor()
  expectChunks('TabCompactList')
  assert.equal(
    await page.evaluate(() => localStorage.getItem('markvault:tab_groups_layout')),
    'compact'
  )

  // 刷新清除当前文档缓存的导入失败结果，验证无需重选即可恢复。
  await page.unroute(compact)
  await page.reload()
  await group('.layout-compact').waitFor()
  expectChunks('TabCompactList')
  await menu.click()
  await option('看板布局').click()
  await group('.layout-board').waitFor()
  expectChunks('TabBoard')

  // 有旧缓存时不能先执行已停用的插件。延后目录响应，让页面先完成数据请求。
  await setEnabled('tab-board', false)
  const directory = base + '/api/v1/plugins'
  const { promise: waitForDirectory, resolve: resume } = Promise.withResolvers()
  await page.route(directory, async (route) => {
    await waitForDirectory
    await route.continue()
  })
  try {
    await page.reload()
    await page.locator('.workspace-page [role=status]').filter({ hasText: '加载中...' }).waitFor()
    expectChunks()
  } finally {
    resume()
  }
  await cardLink.waitFor()
  await page.unroute(directory)
  expectChunks()

  // 卡片墙自带分组布局，即使看板已恢复运行，也不应抢先下载看板。
  await setEnabled('tab-board', true)
  await setEnabled('tabs-wall', true)
  await page.goto(base + '/settings/general?section=theme')
  await page.locator('.pshell-picker-group:not([disabled])').first().waitFor()
  expectChunks()
  await page.goto(base + '/tab')
  await group('.pshell-wall').waitFor()
  expectChunks('TabsWallShell')

  // 整页版式失败时应能使用原来的布局，并能从默认工具栏切换版式。
  const wall = (url) => chunkName(url) === 'TabsWallShell'
  await page.route(wall, (route) => route.abort('failed'))
  await page.reload()
  await group('.layout-board').waitFor()
  await page.getByText(/卡片墙.*已切回默认视图/).waitFor()
  expectChunks('TabsWallShell', 'TabBoard')
  await page.unroute(wall)
  await page.getByRole('button', { name: /页面版式：卡片墙/ }).click()
  await option('默认版式').click()
  await page.getByRole('button', { name: /页面版式：默认版式/ }).waitFor()
  await group('.layout-board').waitFor()
  expectChunks()
  await page.goto(base + '/tab?safe=1')
  await cardLink.waitFor()
  expectChunks()
  assert.deepEqual(errors, [])
  console.log(
    '通过：按需加载、布局和版式失败回退、偏好保留、刷新恢复、过期缓存、版式优先和安全模式'
  )
}
