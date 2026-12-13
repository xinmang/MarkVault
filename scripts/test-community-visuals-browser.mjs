// 使用实际打包命令和管理页安装多文件示例。只在一次性实例上运行。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

function packSky() {
  const output = join(dirname(process.env.MARKVAULT_E2E_DATABASE), `sky-${randomUUID()}.zip`)
  const local = resolve('.data/tools/go/bin/go.exe')
  const go = process.platform === 'win32' && existsSync(local) ? local : 'go'
  execFileSync(go, ['run', './cmd/markvault-plugin', 'pack', 'plugins/examples/sky', output], {
    windowsHide: true,
  })
  try {
    return readFileSync(output)
  } finally {
    unlinkSync(output)
  }
}

// 真实目录读取仍由本地 Go 服务处理，刷新请求只在浏览器中模拟。
async function testCatalogRefresh(page, base) {
  const endpoint = base + '/api/v1/plugin-admin/catalog/refresh'
  const source = 'https://catalog.example.invalid/community.json'
  const market = page.locator('.plugin-marketplace')
  const official = market.getByRole('button', { name: '刷新官方目录', exact: true })
  const requests = []
  const mockRefresh = async (route) => {
    requests.push(route.request().postDataJSON())
    if (requests.length === 2) {
      await route.fulfill({ status: 400, json: { error: { message: '示例目录无效' } } })
      return
    }
    await route.fulfill({ json: { data: { count: requests.length === 1 ? 0 : 2 } } })
  }
  await page.route(endpoint, mockRefresh)
  try {
    await official.click()
    await market.getByRole('status').filter({ hasText: '共 0 个在线条目' }).waitFor()
    await official.click()
    await market.getByRole('alert').waitFor()
    assert.equal(await market.getByRole('status').count(), 0)
    await market.getByRole('heading', { name: '插件便笺', exact: true }).waitFor()
    await market.getByRole('textbox', { name: '插件目录地址' }).fill(source)
    await market.getByRole('button', { name: '刷新自定义目录' }).click()
    await market.getByRole('status').filter({ hasText: '共 2 个在线条目' }).waitFor()
    assert.equal(await market.getByRole('alert').count(), 0)
    assert.deepEqual(requests, [{ official: true }, { official: true }, { url: source }])
  } finally {
    await page.unroute(endpoint, mockRefresh)
  }
}

// 只模拟 Release 安装请求，避免让本地服务端下载外部资产。后续 ZIP 走原有上传流程。
async function testReleaseInstall(page, base) {
  const endpoint = base + '/api/v1/plugin-admin/install'
  const url = 'https://github.com/example/plugin/releases/download/v1.0.0/plugin.zip'
  const sha256 = 'aB09'.repeat(16)
  const viewport = page.viewportSize()
  const section = page.locator('.plugin-install')
  const digest = section.getByRole('textbox', { name: 'SHA-256（可选）' })
  const submit = section.getByRole('button', { name: '从 Release 安装' })
  const requests = []
  const mockInstall = async (route) => {
    requests.push(route.request().postDataJSON())
    await route.fulfill({ status: 204 })
  }
  await page.route(endpoint, mockInstall)
  try {
    await page.setViewportSize({ width: 360, height: 800 })
    await section.getByRole('textbox', { name: '固定 GitHub Release 资产地址' }).fill(url)
    for (const invalid of ['a'.repeat(63), 'a'.repeat(65), 'a'.repeat(63) + 'g']) {
      await digest.fill(invalid)
      assert.equal(await digest.getAttribute('aria-invalid'), 'true')
      assert.match(
        await digest.evaluate(
          (input) => document.getElementById(input.getAttribute('aria-describedby')).textContent
        ),
        /64 位十六进制/
      )
      assert.ok(await submit.isDisabled())
      await digest.press('Enter')
    }
    await digest.fill('  ' + sha256 + '  ')
    assert.equal(await digest.getAttribute('aria-invalid'), 'false')
    assert.ok(await section.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    assert.deepEqual(requests, [])
    const ready = section.getByRole('button', { name: '从 Release 安装', disabled: false })
    await Promise.all([page.waitForResponse(endpoint), digest.press('Enter')])
    await ready.waitFor()
    await digest.fill('   ')
    await Promise.all([page.waitForResponse(endpoint), submit.click()])
    await ready.waitFor()
    assert.deepEqual(requests, [{ url, sha256: sha256.toLowerCase() }, { url }])
    await digest.fill('invalid')
    assert.ok(await section.locator('input[type="file"]').isEnabled())
  } finally {
    await page.unroute(endpoint, mockInstall)
    await page.setViewportSize(viewport)
  }
}

export async function testCommunityVisuals(page, base, api) {
  const zip = packSky()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const assets = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.includes('/examples.sky/assets/') || /\/(sky\.(css|js)|star\.svg)$/.test(path))
      assets.push(path)
  })
  const { preferences } = await api('/preferences', undefined, 'GET')
  await api('/preferences', { motion_enabled: true }, 'PATCH')
  try {
    await page.goto(base + '/plugins')
    await testCatalogRefresh(page, base)
    await testReleaseInstall(page, base)
    const [install] = await Promise.all([
      page.waitForResponse((response) => response.url() === base + '/api/v1/plugin-admin/install'),
      page
        .locator('.plugin-install input[type="file"]')
        .setInputFiles({ name: 'sky.zip', mimeType: 'application/zip', buffer: zip }),
    ])
    assert.ok(install.ok(), `安装失败 HTTP ${install.status()}`)
    await page.locator('a[href="/plugins/examples.sky"]').click()
    const enable = page.getByRole('button', { name: '授权并启用', exact: true })
    await enable.waitFor()
    assert.deepEqual(assets, [])
    await enable.click()
    const layer = page.locator('iframe.plugin-background')
    await layer.contentFrame().locator('canvas[data-scene]').waitFor()
    assert.deepEqual(assets, ['/api/v1/plugins/examples.sky/assets/ui/index.html'])
    assert.ok(
      await layer.evaluate(
        (frame) =>
          frame.parentElement.inert &&
          frame.tabIndex === -1 &&
          getComputedStyle(frame).pointerEvents === 'none' &&
          frame.clientHeight === innerHeight
      )
    )
    const disable = page.getByRole('button', { name: '停用', exact: true })
    const styles = () =>
      disable.evaluate((button) => [
        getComputedStyle(document.documentElement).getPropertyValue('--sky-accent').trim(),
        getComputedStyle(button).getPropertyValue('--ring').trim(),
        getComputedStyle(document.documentElement).getPropertyValue('--ring').trim(),
      ])
    const [accent, ring, rootRing] = await styles()
    assert.equal(accent, '#7966df')
    assert.equal(ring, '#8472e7')
    assert.notEqual(rootRing, ring)
    await page.locator('a[href="/p/examples.sky/sky"]').click()
    const canvas = page.frameLocator('iframe.plugin-canvas-frame')
    const shuffle = canvas.getByRole('button', { name: /换一片星空/ })
    await shuffle.waitFor()
    assert.equal(await page.locator('iframe').count(), 1)
    assert.equal(
      await shuffle.evaluate((button) => getComputedStyle(button).backgroundColor),
      'rgb(48, 40, 87)'
    )
    assert.ok(
      await canvas.locator('img').evaluate(async (img) => {
        await img.decode()
        return img.naturalWidth > 0 && img.src.startsWith('data:image/')
      })
    )
    const scene = canvas.locator('canvas')
    const before = Number(await scene.getAttribute('data-scene'))
    await shuffle.click()
    assert.ok(Number(await scene.getAttribute('data-scene')) > before)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('link', { name: '返回插件详情', exact: true }).click()
    await layer.waitFor()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await layer.waitFor({ state: 'detached' })
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await layer.waitFor()
    await disable.click()
    await enable.waitFor()
    await page.waitForFunction(
      () => !document.documentElement.style.getPropertyValue('--sky-accent')
    )
    assert.equal(await page.locator('iframe').count(), 0)
    assert.equal(
      await enable.evaluate((button) => getComputedStyle(button).getPropertyValue('--ring').trim()),
      rootRing
    )
    assert.deepEqual(errors, [])
  } finally {
    await api('/preferences', { motion_enabled: preferences.motion_enabled }, 'PATCH')
  }
  console.log(
    '通过：官方与自定义目录刷新、Release 可选摘要校验与模拟提交、多文件示例打包与安装、包内图片脚本和样式、主题区域、被动背景、移动端交互画布及停用恢复'
  )
}
