// 仅由 test-plugin-browser.mjs 在一次性本地生产构建上调用。
import assert from 'node:assert/strict'

const panelChunk =
  /^\/assets\/(ImageHostingPanel|McpClientPanel|ModelProviderPanel|PasskeySettings|BrowserExtensionDownload|OceanPanel|MotionPluginSettings|TagHeatPanel|UrlPrivacyPanel|HoverCardPanel|PalettePluginSettings|ThemeTransitionSettings)-[\w-]+\.js$/
const imageQuery = '/api/v1/plugins/image-hosting/settings'
const modelQuery = '/api/v1/settings/ai'
const queries = new Set([
  imageQuery,
  modelQuery,
  '/api/v1/plugins/mcp/connections',
  '/api/v1/plugins/tools',
  '/api/v1/auth/passkey/credentials',
])

export async function testBuiltinPanels(page, base, api) {
  const settings = base + '/settings/general?section='
  const entry = (id) => page.locator(`[data-plugin-id="markvault.${id}"]`)
  const toggle = (id) => entry(id).locator('button[aria-expanded]')
  const region = (id) => entry(id).locator('[role=region]')
  const chunk = (url) => url.origin === base && panelChunk.exec(url.pathname)?.[1]
  const requested = new Set()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    const url = new URL(request.url())
    const name = chunk(url)
    if (name) requested.add(name)
    if (url.origin === base && queries.has(url.pathname)) requested.add(url.pathname)
  })
  function expectRequests(...expected) {
    assert.deepEqual(requested, new Set(expected), `专用面板分块或查询不符：${page.url()}`)
    requested.clear()
  }

  // 让普通面板具备展开条件，图床则由表单自行管理启停。
  for (const id of [
    'passkey',
    'models',
    'mcp-client',
    'image-hosting',
    'tag-heat',
    'url-privacy',
    'hover-card',
  ]) {
    const enabled = id !== 'image-hosting'
    await api(`/plugins/markvault.${id}`, { enabled, config: {}, grants: [] }, 'PUT')
  }
  const image = toggle('image-hosting')
  await page.goto(settings + 'connections&plugin=markvault.image-hosting&safe=1')
  await image.waitFor()
  assert.ok(await image.isDisabled(), '安全模式下不能通过深链接展开图床')
  assert.equal(await image.getAttribute('aria-expanded'), 'false')
  expectRequests()

  for (const [section, id] of Object.entries({
    theme: 'palettes',
    motion: 'ocean',
    enhancements: 'tag-heat',
    basic: 'passkey',
    ai: 'models',
    connections: 'image-hosting',
  })) {
    await page.goto(settings + section)
    await toggle(id).waitFor()
    assert.equal(await toggle(id).getAttribute('aria-expanded'), 'false')
    expectRequests()
  }

  const form = region('image-hosting')
  const bucket = form.getByRole('textbox', { name: /桶名/ })
  // 首次展开后立即收起。让下载继续完成，未显示过的表单不应在后台读取配置。
  const imageModule = (url) => chunk(url) === 'ImageHostingPanel'
  const { promise: paused, resolve: resume } = Promise.withResolvers()
  await page.route(imageModule, async (route) => {
    await paused
    await route.continue()
  })
  try {
    await image.click()
    await form.getByRole('status').waitFor()
    await image.click()
    await form.waitFor({ state: 'hidden' })
    const downloaded = page.waitForEvent('requestfinished', (request) =>
      imageModule(new URL(request.url()))
    )
    resume()
    await downloaded
  } finally {
    resume()
    await page.unroute(imageModule)
  }
  await toggle('browser-extension').click()
  await region('browser-extension').getByRole('button', { name: '下载', exact: true }).waitFor()
  assert.equal(await form.locator('form').count(), 0)
  expectRequests('ImageHostingPanel', 'BrowserExtensionDownload')

  const [response] = await Promise.all([page.waitForResponse(base + imageQuery), image.click()])
  assert.ok(response.ok(), '读取图床设置失败')
  assert.equal(await form.getByRole('checkbox', { name: '启用图床插件' }).isChecked(), false)
  await bucket.fill('draft-bucket')
  expectRequests(imageQuery)
  await image.click()
  await form.waitFor({ state: 'hidden' })
  await image.click()
  await bucket.waitFor()
  assert.equal(await bucket.inputValue(), 'draft-bucket')
  expectRequests()

  // 只阻断 MCP 面板，错误必须留在该条目的区域内，切回图床仍能编辑草稿。
  const mcp = (url) => chunk(url) === 'McpClientPanel'
  await page.route(mcp, (route) => route.abort('failed'))
  try {
    await Promise.all([
      page.waitForEvent('requestfailed', (request) => mcp(new URL(request.url()))),
      toggle('mcp-client').click(),
    ])
    await region('mcp-client').getByRole('alert').waitFor()
    await form.waitFor({ state: 'hidden' })
    expectRequests('McpClientPanel')
  } finally {
    await page.unroute(mcp)
  }
  await image.click()
  await region('mcp-client').waitFor({ state: 'hidden' })
  await bucket.waitFor()
  assert.equal(await bucket.inputValue(), 'draft-bucket')
  expectRequests()

  await page.goto(base + '/plugins/markvault.models')
  await region('models').getByRole('combobox', { name: '服务商' }).waitFor()
  expectRequests('ModelProviderPanel', modelQuery)

  // 普通插件停用后卸载已折叠的表单，再启用时重新获取数据。
  await toggle('models').click()
  await region('models').waitFor({ state: 'hidden' })
  const modelsSwitch = entry('models')
    .locator('label')
    .filter({
      has: page.getByRole('checkbox', { name: '启用 模型供应商' }),
    })
  await modelsSwitch.click()
  await region('models').waitFor({ state: 'detached' })
  await modelsSwitch.click()
  await region('models').getByRole('combobox', { name: '服务商' }).waitFor()
  expectRequests(modelQuery)

  // 使用全局保存栏的面板共享草稿，切换面板后可以放弃或保存。
  await page.goto(settings + 'enhancements&plugin=markvault.tag-heat')
  const style = region('tag-heat').getByRole('combobox', { name: '显示效果' })
  const original = await style.inputValue()
  const next = original === 'liquid' ? 'fill' : 'liquid'
  await style.selectOption(next)
  await toggle('url-privacy').click()
  await region('url-privacy').getByRole('combobox', { name: '隐藏效果' }).waitFor()
  expectRequests('TagHeatPanel', 'UrlPrivacyPanel')
  await toggle('tag-heat').click()
  assert.equal(await style.inputValue(), next)
  await page.getByRole('button', { name: '放弃', exact: true }).click()
  assert.equal(await style.inputValue(), original)
  await style.selectOption(next)
  await toggle('hover-card').click()
  await region('hover-card').getByRole('combobox', { name: '卡牌主题' }).waitFor()
  expectRequests('HoverCardPanel')
  const save = page.getByRole('button', { name: '保存设置', exact: true })
  const [saved] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url() === base + '/api/v1/preferences' && response.request().method() === 'PATCH'
    ),
    save.click(),
  ])
  assert.ok(saved.ok(), '保存增强选项失败')
  await save.waitFor({ state: 'hidden' })
  await page.goto(settings + 'enhancements&plugin=markvault.tag-heat')
  assert.equal(await style.inputValue(), next)
  expectRequests('TagHeatPanel')
  assert.deepEqual(errors, [])
  console.log(
    '通过：专用面板按需加载、查询隔离、下载中收起、草稿保留、分块失败隔离、停用卸载、旧链接、全局保存与放弃、安全模式'
  )
}
