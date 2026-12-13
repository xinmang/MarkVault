import { beforeAll, describe, expect, it, vi } from 'vitest'

async function registries() {
  const layouts = await import('../plugins/builtin/layouts/registry')
  const tabs = await import('../plugins/builtin/layouts/tab-registry')
  const shells = await import('../plugins/builtin/shells/registry')
  return {
    view: layouts.BOOKMARK_LAYOUT_LOADERS,
    tag: layouts.TAG_LAYOUT_LOADERS,
    tab: tabs.TAB_LAYOUT_LOADERS,
    home: shells.HOME_SHELL_LOADERS,
    tabs: shells.TAB_SHELL_LOADERS,
  }
}

type Registries = Awaited<ReturnType<typeof registries>>
type ViewCase = [id: string, name: string, select: (r: Registries) => () => Promise<unknown>]

const views: ViewCase[] = [
  ['view-gallery', 'BookmarkGalleryView', (r) => r.view.gallery],
  ['view-timeline', 'BookmarkTimelineView', (r) => r.view.timeline],
  ['view-domains', 'BookmarkDomainsView', (r) => r.view.domains],
  ['view-focus', 'BookmarkFocusView', (r) => r.view.focus],
  ['tag-cloud', 'TagCloud', (r) => r.tag.cloud],
  ['tag-bars', 'TagBars', (r) => r.tag.bars],
  ['tab-board', 'TabBoard', (r) => r.tab.board],
  ['tab-compact', 'TabCompactList', (r) => r.tab.compact],
  ['home-topbar', 'HomeTopbarShell', (r) => r.home.topbar],
  ['home-launchpad', 'HomeLaunchpadShell', (r) => r.home.launchpad],
  ['home-reader', 'HomeReaderShell', (r) => r.home.reader],
  ['home-tagboard', 'HomeTagboardShell', (r) => r.home.tagboard],
  ['home-canvas', 'HomeCanvasShell', (r) => r.home.canvas],
  ['tabs-tabbed', 'TabsTabbedShell', (r) => r.tabs.tabbed],
  ['tabs-wall', 'TabsWallShell', (r) => r.tabs.wall],
  ['tabs-timeline', 'TabsTimelineShell', (r) => r.tabs.timeline],
  ['tabs-canvas', 'TabsCanvasShell', (r) => r.tabs.canvas],
]

describe('内置布局与版式按需加载', () => {
  beforeAll(async () => {
    // 预先编译视图公共依赖，避免冷缓存的转译成本压在首条动态加载用例中。
    await import('../plugins/builtin/layouts/shared')
  })
  it.each(views)('导入注册表不加载实现，选中 %s 后只加载并返回 %s', async (id, name, select) => {
    // 每次从空缓存开始，透传真实模块以同时检查间接导入和命名导出。
    vi.resetModules()
    const loaded = new Map<string, unknown>()
    for (const [plugin, component] of views) {
      vi.doMock(`../plugins/builtin/${plugin}/${component}`, async (importOriginal) => {
        const module = await importOriginal<Record<string, unknown>>()
        loaded.set(plugin, module[component])
        return module
      })
    }

    const load = select(await registries())
    await vi.dynamicImportSettled()
    expect([...loaded.keys()]).toEqual([])

    const result = await load()
    await vi.dynamicImportSettled()
    expect([...loaded.keys()]).toEqual([id])
    expect(loaded.get(id), name).toBeDefined()
    expect(result).toBe(loaded.get(id))
  })
})
