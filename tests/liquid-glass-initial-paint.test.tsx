import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { ExperimentalFeaturesProvider } from '../src/contexts/ExperimentalFeaturesContext'
import { LiquidGlass } from '../plugins/builtin/liquid-glass/LiquidGlass'
import { LiquidGlassContext } from '../plugins/builtin/liquid-glass/context'
import { DEFAULT_LIQUID_GLASS_CONFIG } from '../plugins/builtin/liquid-glass/settings'
import { DropdownMenu } from '../src/components/common/DropdownMenu'

const hooks = vi.hoisted(() => ({
  layout: [] as Array<() => void | (() => void)>,
  passive: [] as Array<() => void | (() => void)>,
  disabledPlugins: new Set<string>(),
}))

// 分开模拟绘制前与绘制后的阶段，确保主题外形不再依赖被动效果。
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useLayoutEffect: (effect: () => void | (() => void)) => {
    hooks.layout.push(effect)
  },
  useEffect: (effect: () => void | (() => void)) => {
    hooks.passive.push(effect)
  },
}))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => false }))
vi.mock('@/plugins/context', () => ({
  useBuiltinPlugin: (id: string) => !hooks.disabledPlugins.has(id),
  usePlugins: () => ({
    directory: { plugins: [{ manifest: { id: 'markvault.liquid-glass' }, config: { frost: 22 } }] },
  }),
}))
vi.mock('@/stores/themeStore', () => ({
  useThemeStore: (selector: (state: { oceanBackground: string }) => unknown) =>
    selector({ oceanBackground: 'off' }),
}))
vi.mock('@/components/bookmarks/shared/BookmarkHoverCard', () => ({
  BookmarkHoverCardProvider: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/components/common/VibeHubCursor', () => ({ VibeHubCursor: () => null }))
vi.mock('@/components/common/MotionEffects', () => ({ MotionEffects: () => null }))
vi.mock('../plugins/builtin/ascii/AsciiTheme', () => ({ AsciiTheme: () => null }))

let attributes: Map<string, string>
let variables: Map<string, string>
beforeEach(() => {
  hooks.layout = []
  hooks.passive = []
  hooks.disabledPlugins.clear()
  attributes = new Map()
  variables = new Map()
  vi.stubGlobal('document', {
    documentElement: {
      getAttribute: (name: string) => attributes.get(name) ?? null,
      setAttribute: (name: string, value: string) => attributes.set(name, value),
      removeAttribute: (name: string) => attributes.delete(name),
      style: {
        setProperty: (name: string, value: string) => variables.set(name, value),
        removeProperty: (name: string) => variables.delete(name),
      },
    },
  })
})
afterEach(() => vi.unstubAllGlobals())

function flushBeforePaint() {
  return hooks.layout
    .map((effect) => effect())
    .filter((cleanup): cleanup is () => void => typeof cleanup === 'function')
}

describe('液态玻璃首帧', () => {
  it('首帧绘制之前就应用玻璃主题、动效和材质变量', () => {
    renderToStaticMarkup(
      <ExperimentalFeaturesProvider
        preferences={{ experimental_liquid_glass_theme_enabled: true, motion_enabled: true }}
        applyThemeToDocument
      >
        <button>测试按钮</button>
      </ExperimentalFeaturesProvider>
    )
    const cleanups = flushBeforePaint()
    expect(attributes.get('data-experimental-ui')).toBe('liquid-glass')
    expect(attributes.get('data-motion')).toBe('on')
    expect(variables.get('--lg-frost')).toBe('22px')
    // 不执行 useEffect 阶段也已经得到最终主题；离开账户界面后同步清理。
    cleanups.forEach((cleanup) => cleanup())
    expect(attributes.has('data-experimental-ui')).toBe(false)
    expect(variables.has('--lg-frost')).toBe(false)
  })

  it('停用玻璃插件时绘制前移除旧主题，避免残留玻璃样式', () => {
    attributes.set('data-experimental-ui', 'liquid-glass')
    hooks.disabledPlugins.add('liquid-glass')
    renderToStaticMarkup(
      <ExperimentalFeaturesProvider
        preferences={{ experimental_liquid_glass_theme_enabled: true }}
        applyThemeToDocument
      >
        <div />
      </ExperimentalFeaturesProvider>
    )
    flushBeforePaint()
    expect(attributes.has('data-experimental-ui')).toBe(false)
    expect(variables.has('--lg-frost')).toBe(false)
  })

  it('公开内容使用的 Provider 不会改写全局主题', () => {
    renderToStaticMarkup(
      <ExperimentalFeaturesProvider preferences={{ experimental_liquid_glass_theme_enabled: true }}>
        <div />
      </ExperimentalFeaturesProvider>
    )
    flushBeforePaint()
    expect(attributes.size).toBe(0)
    expect(variables.size).toBe(0)
  })

  it.each([
    { webgl: true, animated: true },
    { webgl: false, animated: true },
    { webgl: true, animated: false },
  ])('引擎尚未加载或不可用时，菜单首帧仍有相同的玻璃锚点：%j', ({ webgl, animated }) => {
    const html = renderToStaticMarkup(
      <LiquidGlassContext.Provider value={{ ...DEFAULT_LIQUID_GLASS_CONFIG, webgl, animated }}>
        <DropdownMenu liquidGlass trigger={<button>切换位置</button>} items={[]} />
      </LiquidGlassContext.Provider>
    )
    expect(html).toContain('class="lg-menu-anchor"')
    expect(html).not.toContain('<canvas')
    expect(html).toContain('aria-expanded="false"')
  })

  it('非玻璃界面保持普通菜单外形，不提前挂载玻璃锚点', () => {
    const html = renderToStaticMarkup(
      <DropdownMenu liquidGlass trigger={<button>切换位置</button>} items={[]} />
    )
    expect(html).not.toContain('lg-menu-anchor')
  })

  it('磨砂参数同步写入，不需要等待渲染器下载', () => {
    renderToStaticMarkup(
      <LiquidGlass enabled animated>
        <div />
      </LiquidGlass>
    )
    flushBeforePaint()
    expect(variables.get('--lg-frost')).toBe('22px')
  })
})
