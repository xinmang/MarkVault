import { StrictMode, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AsciiTheme } from '../plugins/builtin/ascii/AsciiTheme'
import { AsciiBackdrop } from '../plugins/builtin/ascii/renderer'
import { ASCII_BOOT_SESSION_KEY } from '../plugins/builtin/ascii/settings'
import { OceanBackground } from '../plugins/builtin/ocean/OceanBackground'
import { AsciiOceanEngine } from '../plugins/builtin/ocean/engine'

const settings = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  ready: true,
  pathname: '/',
  theme: 'dark',
  enabled: true,
  reduced: false,
}))
vi.mock('react-router-dom', () => ({ useLocation: () => settings }))
vi.mock('@/plugins/context', () => ({
  usePlugins: () => ({
    ready: settings.ready,
    directory: { plugins: [{ manifest: { id: 'markvault.ascii' }, config: settings.config }] },
  }),
}))
vi.mock('@/stores/authStore', () => ({ useAuthStore: () => ({ id: 'test' }) }))
vi.mock('@/stores/themeStore', () => ({
  useThemeStore: (select: (state: typeof settings) => unknown) => select(settings),
}))
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => settings.reduced }))
vi.mock('@/contexts/ExperimentalFeaturesContext', () => ({
  useExperimentalFeatures: () => ({ motion: settings }),
}))

// 仓库没有 DOM 测试依赖。仅模拟画布和宿主节点，实际运行 React 提交、Portal 和两个引擎。
const context = { setTransform: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(), fillText: vi.fn() }
const getContext = vi.fn((): typeof context | null => context)
const frames = new Map<number, FrameRequestCallback>()
let nextFrame = 0
const storage = new Map<string, string>()
class ElementStub extends EventTarget {
  nodeType = 1
  ownerDocument = document
  style = { setProperty: vi.fn(), removeProperty: vi.fn() }
  children: ElementStub[] = []
  attributes = new Map<string, string>()
  getContext = getContext
  getBoundingClientRect = () => ({ width: 320, height: 180 })
  constructor(public tagName: string) {
    super()
  }
  appendChild = (child: ElementStub) => this.children.push(child)
  removeChild = (child: ElementStub) => this.children.splice(this.children.indexOf(child), 1)
  setAttribute = (name: string, value: string) => this.attributes.set(name, value)
  removeAttribute = (name: string) => this.attributes.delete(name)
}
let root: Root
let body: ElementStub
const render = (node: ReactNode) => flushSync(() => root.render(node))

beforeEach(() => {
  Object.assign(settings, {
    config: {},
    ready: true,
    pathname: '/',
    theme: 'dark',
    enabled: true,
    reduced: false,
  })
  frames.clear()
  storage.clear()
  vi.clearAllMocks()
  vi.stubGlobal('document', new EventTarget())
  body = new ElementStub('body')
  Object.assign(document, {
    body,
    documentElement: new ElementStub('html'),
    createElement: (tag: string) => new ElementStub(tag),
  })
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++nextFrame, callback)
    return nextFrame
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), {
      document,
      HTMLIFrameElement: class {},
      innerWidth: 320,
      innerHeight: 180,
      requestAnimationFrame,
      cancelAnimationFrame,
      sessionStorage: { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) },
    })
  )
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }))
  class Observer {
    observe = vi.fn()
    disconnect = vi.fn()
  }
  vi.stubGlobal('MutationObserver', Observer)
  vi.stubGlobal('ResizeObserver', Observer)
  root = createRoot(document.createElement('div'))
})
afterEach(() => {
  root.unmount()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('ASCII 背景首帧可静止，修改模式、密度和动效复用引擎，关闭后停止绘制', () => {
  const update = vi.spyOn(AsciiBackdrop.prototype, 'setOptions')
  const destroy = vi.spyOn(AsciiBackdrop.prototype, 'destroy')
  settings.config = { boot: false }
  render(<AsciiTheme enabled animated={false} />)
  expect(context.fillText).toHaveBeenCalled()
  expect(frames.size).toBe(0)
  expect(update).not.toHaveBeenCalled()
  settings.config = { boot: false, background: 'rain', density: 80 }
  render(<AsciiTheme enabled animated />)
  expect(update).toHaveBeenCalledWith('rain', 80, true)
  expect(destroy).not.toHaveBeenCalled()
  expect(frames.size).toBe(1)
  expect(body.children).toHaveLength(1)
  const remove = vi.spyOn(document, 'removeEventListener')
  render(<AsciiTheme enabled animated={false} />)
  expect(frames.size).toBe(0)
  expect(remove).toHaveBeenCalledWith('pointermove', expect.any(Function))
  expect(destroy).not.toHaveBeenCalled()
  render(<AsciiTheme enabled animated />)
  expect(frames.size).toBe(1)
  settings.config = { boot: false, background: 'off' }
  render(<AsciiTheme enabled animated />)
  expect(body.children).toHaveLength(0)
  expect(destroy).toHaveBeenCalledTimes(1)
  expect(frames.size).toBe(0)
})

it('启动序列独立于可选背景，等待目录，跳过分享页，中途减少动态即撤销且不重播', () => {
  settings.config = { background: 'off', glitch: false }
  settings.ready = false
  const show = (animated = true) =>
    render(
      <StrictMode>
        <AsciiTheme enabled animated={animated} />
      </StrictMode>
    )
  show()
  expect(body.children).toHaveLength(0)
  settings.ready = true
  settings.pathname = '/share/test'
  show()
  expect(body.children).toHaveLength(0)
  expect(storage.has(ASCII_BOOT_SESSION_KEY)).toBe(false)
  settings.pathname = '/'
  show()
  expect(body.children[0]?.attributes.get('class')).toBe('ascii-boot')
  expect(context.fillRect).toHaveBeenCalled()
  expect(frames.size).toBe(1)
  show(false)
  expect(body.children).toHaveLength(0)
  expect(frames.size).toBe(0)
  show()
  expect(body.children).toHaveLength(0)
})

it('按键跳过启动后只保留背景，卸载同步撤销所有帧，不再延迟初始化', async () => {
  render(<AsciiTheme enabled animated />)
  expect(frames.size).toBe(2)
  flushSync(() => {
    window.dispatchEvent(new Event('keydown'))
  })
  expect(frames.size).toBe(1)
  expect(body.children.map((node) => node.attributes.get('class'))).toEqual(['ascii-backdrop'])
  render(null)
  expect(frames.size).toBe(0)
  await vi.dynamicImportSettled()
  expect(frames.size).toBe(0)
  expect(body.children).toHaveLength(0)
})

it('只在切页时闪烁，关掉动效立即移除，重新开启也不回放', () => {
  settings.config = { background: 'off', boot: false }
  render(<AsciiTheme enabled animated />)
  expect(body.children).toHaveLength(0)
  settings.pathname = '/settings'
  render(<AsciiTheme enabled animated />)
  expect(body.children[0]?.attributes.get('class')).toBe('ascii-glitch')
  render(<AsciiTheme enabled animated={false} />)
  expect(body.children).toHaveLength(0)
  render(<AsciiTheme enabled animated />)
  expect(body.children).toHaveLength(0)
})

it('缺少 2D 上下文时不留下启动遮罩，也不占用会话播放机会', () => {
  getContext.mockReturnValueOnce(null)
  settings.config = { background: 'off' }
  render(<AsciiTheme enabled animated />)
  expect(body.children).toHaveLength(0)
  expect(frames.size).toBe(0)
  expect(storage.has(ASCII_BOOT_SESSION_KEY)).toBe(false)
})

it('海洋首帧尊重减少动态，仅换鱼群才重建，关闭和卸载都撤销动画', () => {
  const update = vi.spyOn(AsciiOceanEngine.prototype, 'setOptions')
  const destroy = vi.spyOn(AsciiOceanEngine.prototype, 'destroy')
  settings.reduced = true
  render(<OceanBackground mode="mixed" />)
  expect(context.fillText).toHaveBeenCalled()
  expect(frames.size).toBe(0)
  expect(update).not.toHaveBeenCalled()
  settings.reduced = false
  settings.theme = 'light'
  render(<OceanBackground mode="mixed" />)
  expect(update).toHaveBeenCalledWith(true, false)
  expect(frames.size).toBe(1)
  expect(destroy).not.toHaveBeenCalled()
  settings.enabled = false
  render(<OceanBackground mode="sharks" />)
  expect(destroy).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenCalledTimes(1)
  expect(frames.size).toBe(0)
  render(<OceanBackground mode="off" />)
  expect(destroy).toHaveBeenCalledTimes(2)
  settings.enabled = true
  render(<OceanBackground mode="mixed" />)
  expect(frames.size).toBe(1)
  render(null)
  expect(destroy).toHaveBeenCalledTimes(3)
  expect(frames.size).toBe(0)
})

it('启动序列绘制中断时解除遮罩和输入监听，不阻塞页面', () => {
  settings.config = { background: 'off' }
  const remove = vi.spyOn(window, 'removeEventListener')
  render(<AsciiTheme enabled animated />)
  expect(body.children[0]?.attributes.get('class')).toBe('ascii-boot')
  context.fillRect.mockImplementationOnce(() => {
    throw new Error('画布中断')
  })
  const [[id, draw]] = Array.from(frames.entries())
  frames.delete(id)
  flushSync(() => draw(1000))
  expect(body.children).toHaveLength(0)
  expect(remove).toHaveBeenCalledWith('keydown', expect.any(Function))
  expect(frames.size).toBe(0)
})

it('海洋画布不可用时不启用透明底色，重启成功后才启用，卸载时撤销', () => {
  const ready = vi.fn()
  getContext.mockReturnValueOnce(null)
  render(<OceanBackground mode="mixed" onReadyChange={ready} />)
  expect(ready).not.toHaveBeenCalled()
  expect(frames.size).toBe(0)
  render(null)
  render(<OceanBackground mode="mixed" onReadyChange={ready} />)
  expect(ready.mock.calls).toEqual([[true]])
  render(null)
  expect(ready.mock.calls).toEqual([[true], [false]])
  expect(frames.size).toBe(0)
})

it('海洋首帧绘制失败时没有遗留全局监听或帧回调', () => {
  const add = vi.spyOn(window, 'addEventListener')
  const observe = vi.spyOn(document, 'addEventListener')
  context.fillText.mockImplementationOnce(() => {
    throw new Error('绘制失败')
  })
  expect(
    () => new AsciiOceanEngine(document.createElement('canvas'), 'mixed', true, false)
  ).toThrow('绘制失败')
  expect(add).not.toHaveBeenCalled()
  expect(observe).not.toHaveBeenCalled()
  expect(frames.size).toBe(0)
})
