import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { BookmarkCardView } from '@/components/bookmarks/BookmarkCardView'
import { PublicShareSlugContext } from '@/contexts/PublicShareSlugContext'
import type { Bookmark } from '@/lib/types'

vi.mock('@/hooks/useClickTracking', () => ({ useRecordBookmarkClick: () => vi.fn() }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-CN' } }),
}))

function card(title: string, pinned = false) {
  return { id: title, title, url: `https://example.org/${title}`, is_pinned: pinned, tags: [] } as Bookmark
}

function renderCards(bookmarks: Bookmark[], slug: string | null, readOnly = true) {
  return renderToStaticMarkup(
    <PublicShareSlugContext.Provider value={slug}>
      <BookmarkCardView bookmarks={bookmarks} readOnly={readOnly} />
    </PublicShareSlugContext.Provider>
  )
}

function cardTitles(html: string) {
  return Array.from(html.matchAll(/<h3 [^>]*title="([^"]+)"/g), (match) => match[1])
}

describe('公开分享卡片网格', () => {
  it('一条置顶和一条普通书签共用按容器宽度分列的网格，首屏不依赖测宽', () => {
    const html = renderCards([card('普通'), card('置顶', true)], 'owner')
    expect(html).toContain('@container')
    expect(html).toContain('grid-cols-1')
    expect(html).toContain('@min-[536px]:grid-cols-2')
    expect(html).toContain('@min-[812px]:grid-cols-3')
    expect(html).toContain('@min-[1088px]:grid-cols-4')
    expect(html).not.toContain('grid-template-columns:repeat(1,')
    expect(cardTitles(html)).toEqual(['置顶', '普通'])
  })

  it('混排时置顶优先，保留各组顺序，不修改原列表', () => {
    const bookmarks = [card('A'), card('B', true), card('C'), card('D', true), card('E')]
    const html = renderCards(bookmarks, 'owner')
    expect(cardTitles(html)).toEqual(['B', 'D', 'A', 'C', 'E'])
    expect(bookmarks.map(b => b.title)).toEqual(['A', 'B', 'C', 'D', 'E'])
  })

  it.each([true, false])('非分享页保留瀑布流（只读：%s）', readOnly => {
    const html = renderCards([card('A')], null, readOnly)
    expect(html).not.toContain('@container')
    expect(html).toContain('grid-template-columns:repeat(1, minmax(0, 1fr))')
  })
})
