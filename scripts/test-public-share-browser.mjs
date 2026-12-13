// 仅在一次性实例上运行，使用登录账号设置分享，再用独立访客窗口验证只读页面。
import assert from 'node:assert/strict'

const layouts = ['默认版式', '顶栏版式', '起始页版式', '三栏版式', '标签看板', '无限画布']
const switcher = (page) => page.getByRole('button', { name: /^页面版式：/ })
const choose = (page, name) => page.getByRole('menuitemradio', { name, exact: true }).click()

async function openLayouts(page, expected) {
  await switcher(page).click()
  const options = page.getByRole('menuitemradio')
  await options.first().waitFor()
  assert.deepEqual(await options.allTextContents(), expected)
}

async function checkPublicToolbar(page) {
  await switcher(page).waitFor()
  assert.equal(
    await page
      .locator(
        'button[aria-haspopup="menu"][aria-label^="仅"], button[aria-haspopup="menu"][aria-label="全部书签"]'
      )
      .count(),
    0
  )
  assert.equal(await page.locator('button[aria-label*="点击进入设置"]').count(), 0)
  assert.equal(await page.getByText('未公开的书签', { exact: true }).count(), 0)
  assert.equal(await page.getByText('暂无书签', { exact: true }).count(), 0)
}

export async function testPublicShare(page, base, api) {
  await page.goto(base + '/')
  await openLayouts(page, layouts)
  await choose(page, '顶栏版式')
  await page.locator('.pshell--topbar').waitFor()
  await page.getByRole('button', { name: '全部书签', exact: true }).waitFor()
  await page.getByRole('button', { name: /点击进入设置/ }).waitFor()

  const { tag } = await api('/tags', { name: '分享标签' })
  for (const [i, title] of ['公开置顶', '公开普通', '公开普通二', '未公开的书签'].entries()) {
    await api('/bookmarks', {
      title,
      url: `https://example.org/collection/${i}`,
      is_pinned: i === 0,
      is_public: i < 3,
      tag_ids: i === 0 ? [tag.id] : [],
    })
  }
  await api('/preferences', { view_mode: 'card' }, 'PATCH')
  await api(
    '/settings/share',
    { enabled: true, title: '分享页验证', slug: 'before-rotation' },
    'PUT'
  )
  await page.goto(base + '/settings/general?section=share')
  await page.locator('#share-slug').waitFor()
  await page.getByRole('button', { name: '重新生成', exact: true }).click()
  await page.getByText('链接已重新生成', { exact: true }).waitFor()
  const url = await page.locator('#share-url').inputValue()
  assert.ok(url.startsWith(base + '/share/') && !url.endsWith('/before-rotation'))
  assert.equal((await fetch(base + '/api/public/before-rotation')).status, 404)
  await page.goto(url)
  await checkPublicToolbar(page)
  await openLayouts(page, layouts)
  await choose(page, '标签看板')
  await page.locator('.pshell--tagboard').waitFor()
  await page.goto(base + '/')
  await page.locator('.pshell--topbar').waitFor()

  const guest = await page
    .context()
    .browser()
    .newPage({
      locale: 'zh-CN',
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'reduce',
    })
  const errors = []
  guest.on('pageerror', (err) => errors.push(err.message))
  guest.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (/^\/api\/v1\/(plugins|tags|bookmarks|preferences)(\/|$)/.test(pathname))
      errors.push(pathname)
  })
  try {
    await guest.goto(url)
    await checkPublicToolbar(guest)
    const cards = guest.locator('.bookmark-card')
    await cards.nth(2).waitFor()
    assert.equal(await cards.count(), 3)
    const positions = await cards.evaluateAll((items) => items.map((item) => item.offsetTop))
    assert.equal(new Set(positions).size, 1, '置顶和普通书签应连续排在同一行')
    for (const [name, id] of [
      ['顶栏版式', 'topbar'],
      ['起始页版式', 'launchpad'],
      ['三栏版式', 'reader'],
      ['标签看板', 'tagboard'],
      ['无限画布', 'canvas'],
    ]) {
      await openLayouts(guest, layouts)
      await choose(guest, name)
      await guest.locator('.pshell--' + id).waitFor()
      await guest.getByRole('heading', { name: '分享页验证', exact: true }).waitFor()
      await checkPublicToolbar(guest)
    }
    await guest.reload()
    await guest.locator('.pshell--canvas').waitFor()
    await guest.setViewportSize({ width: 390, height: 844 })
    await openLayouts(
      guest,
      layouts.filter((name) => name !== '三栏版式')
    )
    await choose(guest, '默认版式')
    await cards.nth(2).waitFor()
    await checkPublicToolbar(guest)
    assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await guest.goto(url + '?safe=1')
    await cards.nth(2).waitFor()
    assert.equal(await switcher(guest).count(), 0)
    assert.deepEqual(errors, [])
  } finally {
    await guest.close()
  }
  console.log('通过：首页首次选择、分享链接重生成、三列卡片、访客版式切换与只读工具栏')
}
