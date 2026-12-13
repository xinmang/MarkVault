import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Bookmark } from '@/lib/types'
import type {
  HoverCardSettings,
  UrlPrivacySettings,
} from '@/components/bookmarks/shared/BookmarkHoverCard'
import { createHoverCardController } from '../plugins/builtin/hover-card/controller'

const settings: HoverCardSettings = {
  enabled: true,
  delay: 250,
  size: 100,
  theme: 'creature',
  effect: 'auto',
  accentColor: '#abcdef',
  intensity: 80,
  advancedClicks: 5,
  collectorClicks: 20,
  secretClicks: 50,
}
const privacy: UrlPrivacySettings = { enabled: true, effect: 'mask', strength: 5 }
const bookmark = {
  id: 'one',
  title: '',
  url: 'https://private.example.org/path',
  click_count: 20,
} as Bookmark

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup() {
  vi.useFakeTimers()
  const target = new EventTarget()
  const add = vi.spyOn(target, 'addEventListener')
  const remove = vi.spyOn(target, 'removeEventListener')
  const matchMedia = vi.fn(() => ({ matches: false }))
  vi.stubGlobal('window', Object.assign(target, { matchMedia }))
  const publish = vi.fn()
  const controller = createHoverCardController(publish)
  const rect = vi.fn(() => ({ left: 10, top: 20, width: 40, height: 20 }))
  const element = { isConnected: true, getBoundingClientRect: rect } as unknown as HTMLElement
  return { controller, publish, add, remove, matchMedia, element, rect, target }
}

describe('悬停预览生命周期', () => {
  it('禁用、空闲和无悬停能力时不启动计时器或全局监听', () => {
    const { controller, element, matchMedia, add, rect } = setup()
    controller.show('row', bookmark, element)
    expect(matchMedia).not.toHaveBeenCalled()
    controller.enable(settings.delay)
    matchMedia.mockReturnValue({ matches: true })
    controller.show('row', bookmark, element)
    expect(add).not.toHaveBeenCalled()
    expect(rect).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['离开', '滚动', '禁用', '移除节点'])('延迟期间%s会取消预览并释放监听', (reason) => {
    const { controller, element, target, publish, add, remove, rect } = setup()
    controller.enable(settings.delay)
    controller.show('row', bookmark, element)
    expect(vi.getTimerCount()).toBe(1)
    if (reason === '离开') controller.hide('row')
    if (reason === '滚动') target.dispatchEvent(new Event('scroll'))
    if (reason === '禁用') controller.disable()
    if (reason === '移除节点') Object.assign(element, { isConnected: false })
    vi.runAllTimers()
    expect(rect).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
    expect(remove.mock.calls).toEqual(add.mock.calls)
  })

  it('旧条目的离开事件不影响同一书签的新条目，显示后才跟踪指针', () => {
    const { controller, element, publish, rect, target, add, remove } = setup()
    controller.enable(settings.delay)
    controller.show('old', bookmark, element)
    controller.show('new', bookmark, element)
    controller.hide('old')
    vi.advanceTimersByTime(settings.delay - 1)
    controller.move('new', 0, 0)
    expect(rect).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ bookmark, pointerX: 0.5, pointerY: 0.5 })
    )
    controller.move('new', 90, 0)
    expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ pointerX: 1, pointerY: 0 }))
    target.dispatchEvent(new Event('resize'))
    expect(publish).toHaveBeenLastCalledWith(null)
    expect(remove.mock.calls).toEqual(add.mock.calls)
  })

  it('禁用后丢弃已显示的预览和后续事件，重新启用不会恢复旧条目', () => {
    const { controller, element, publish, add, remove } = setup()
    controller.enable(settings.delay)
    controller.show('row', bookmark, element)
    vi.runAllTimers()
    controller.disable()
    controller.move('row', 20, 30)
    controller.show('row', bookmark, element)
    controller.enable(settings.delay)
    vi.runAllTimers()
    expect(publish).toHaveBeenCalledTimes(2)
    expect(publish).toHaveBeenLastCalledWith(null)
    expect(remove.mock.calls).toEqual(add.mock.calls)
  })
})

describe('悬停卡片入口与收藏卡', () => {
  it('挂载普通条目和调用设置工具不下载展示组件，收藏视图独立加载卡面', async ({
    onTestFinished,
  }) => {
    onTestFinished(() => {
      vi.doUnmock('../plugins/builtin/hover-card/BookmarkHoverCardPreview')
      vi.doUnmock('../plugins/builtin/hover-card/BookmarkTradingCard')
    })
    const loaded: string[] = []
    vi.doMock('../plugins/builtin/hover-card/BookmarkHoverCardPreview', () => {
      loaded.push('preview')
      return { default: () => null }
    })
    vi.doMock('../plugins/builtin/hover-card/BookmarkTradingCard', async (original) => {
      loaded.push('card')
      return original()
    })
    const {
      BookmarkHoverCardProvider,
      BookmarkTradingCard,
      useBookmarkHoverCard,
      resolveHoverCardEffect,
    } = await import('@/components/bookmarks/shared/BookmarkHoverCard')
    function Row() {
      return <button {...useBookmarkHoverCard(bookmark)}>条目</button>
    }
    const html = renderToStaticMarkup(
      <BookmarkHoverCardProvider settings={settings} urlPrivacy={privacy}>
        <Row />
      </BookmarkHoverCardProvider>
    )
    expect(html).toBe('<button>条目</button>')
    expect(resolveHoverCardEffect('auto', 'secret')).toBe('galaxy')
    await vi.dynamicImportSettled()
    expect(loaded).toEqual([])

    const card = (
      <BookmarkTradingCard
        bookmark={bookmark}
        settings={{ ...settings, enabled: false }}
        urlPrivacy={privacy}
      />
    )
    expect(renderToStaticMarkup(card)).not.toContain('private.example.org')
    await vi.waitFor(() => {
      const result = renderToStaticMarkup(card)
      expect(result).toContain('bookmark-tcg-card--effect-prism')
      expect(result).toContain('url-privacy-mask')
      expect(result).not.toContain('private.example.org')
    })
    expect(loaded).toEqual(['card'])
  })
})
