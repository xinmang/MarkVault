import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  BookmarkListLayout,
  type BookmarkListLayoutProps,
} from '@/components/bookmarks/BookmarkListLayout'
import { usePublicShare } from '@/hooks/useShare'
import { useBookmarkFilters } from '@/hooks/useBookmarkFilters'
import { useClientSideFilter } from '@/hooks/useClientSideFilter'
import { CORE_VIEW_MODES, STANDARD_VIEW_MODES } from '@/lib/constants/bookmarks'
import type { ViewMode } from '@/lib/constants/bookmarks'
import { ExperimentalFeaturesProvider } from '@/contexts/ExperimentalFeaturesContext'
import { useSiteBranding } from '@/contexts/SiteBrandingContext'
import { PublicShareSlugContext } from '@/contexts/PublicShareSlugContext'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import { HomeShellSlot } from '@/plugins/BuiltinView'
import { usePlugins } from '@/plugins/context'
import { DESKTOP_ONLY_SHELLS, HOME_SHELLS, shellPluginId } from '@/plugins/shells'
import { ShellSwitcher } from '../../../plugins/builtin/shells/ShellSwitcher'

const SHARE_SHELL_KEY = 'markvault:share_shell'

/** 访客的版式选择与个人首页分开保存，不修改分享者或访客的插件启停状态。 */
function useShareShell(allowed: readonly string[] = HOME_SHELLS) {
  const { safe } = usePlugins()
  const desktop = useIsDesktop()
  const [stored, setStored] = useState(() => {
    try {
      return window.localStorage.getItem(SHARE_SHELL_KEY)
    } catch {
      return null
    }
  })
  const available = safe
    ? []
    : HOME_SHELLS.filter(
        (name) =>
          allowed.includes(name) &&
          (desktop || !DESKTOP_ONLY_SHELLS.includes(shellPluginId('home', name)))
      )
  const active = available.find((name) => name === stored)
  const select = (name: string) => {
    setStored(name)
    try {
      window.localStorage.setItem(SHARE_SHELL_KEY, name)
    } catch {
      // 浏览器禁用本地存储时，当前页面仍可切换。
    }
  }
  return { available, active, select }
}

export function PublicSharePage() {
  const { t } = useTranslation('share')
  const { slug = '' } = useParams()
  const { setPageTitle } = useSiteBranding()

  const {
    selectedTags,
    setSelectedTags,
    debouncedSelectedTags,
    searchKeyword,
    setSearchKeyword,
    debouncedSearchKeyword,
    searchMode,
    setSearchMode,
    sortBy,
    setSortBy,
    handleSortChange,
    viewMode,
    setViewMode,
    tagLayout,
    setTagLayout,
    tagSortBy,
    setTagSortBy,
  } = useBookmarkFilters({ publicShare: true })

  const shareQuery = usePublicShare(slug, true)
  const shareInfo = shareQuery.data?.profile
  const allBookmarks = shareQuery.data?.bookmarks || []
  const tags = shareQuery.data?.tags || []
  const sharePreferences = shareQuery.data?.preferences
  const shell = useShareShell(sharePreferences?.home_shells)
  const initializedSlugRef = useRef<string | null>(null)
  const collectibleEnabled = sharePreferences?.experimental_hover_card_enabled ?? false
  const availableViewModes: readonly ViewMode[] = collectibleEnabled
    ? CORE_VIEW_MODES
    : STANDARD_VIEW_MODES

  useEffect(() => {
    if (!sharePreferences || initializedSlugRef.current === slug) return
    const preferredViewMode = availableViewModes.includes(sharePreferences.view_mode)
      ? sharePreferences.view_mode
      : 'card'
    setViewMode(preferredViewMode)
    setSortBy(sharePreferences.sort_by)
    setTagLayout(sharePreferences.tag_layout)
    setTagSortBy(sharePreferences.tag_sort_by ?? 'usage')
    initializedSlugRef.current = slug
  }, [
    availableViewModes,
    setSortBy,
    setTagLayout,
    setTagSortBy,
    setViewMode,
    sharePreferences,
    slug,
  ])

  const { displayedBookmarks, sortedBookmarks, hasMore, loadMore } = useClientSideFilter({
    bookmarks: allBookmarks,
    selectedTags: debouncedSelectedTags,
    searchKeyword: debouncedSearchKeyword,
    sortBy,
    visibilityFilter: 'public',
  })

  const handleSearchModeToggle = useCallback(
    () => setSearchMode(searchMode === 'bookmark' ? 'tag' : 'bookmark'),
    [searchMode, setSearchMode]
  )
  const publicViewMode = availableViewModes.includes(viewMode) ? viewMode : 'card'

  // 分享页保留自己的内容标题：只覆盖浏览器标题前缀，不改动站点品牌
  const shareTitle = shareQuery.data?.profile?.title?.trim() || ''
  useEffect(() => {
    setPageTitle(shareTitle || null)
    return () => setPageTitle(null)
  }, [shareTitle, setPageTitle])

  if (shareQuery.isLoading) {
    return <div className="text-center text-muted-foreground py-24">{t('loading')}</div>
  }
  if (shareQuery.isError) {
    return <div className="text-center text-muted-foreground py-24">{t('error')}</div>
  }

  const renderLayout = (Layout: ComponentType<BookmarkListLayoutProps> = BookmarkListLayout) => (
    <Layout
      readOnly
      bookmarks={displayedBookmarks}
      tagBookmarks={sortedBookmarks}
      isLoading={shareQuery.isLoading}
      hasMore={hasMore}
      onLoadMore={loadMore}
      searchMode={searchMode}
      onSearchModeToggle={handleSearchModeToggle}
      searchKeyword={searchKeyword}
      onSearchKeywordChange={setSearchKeyword}
      sortBy={sortBy}
      onSortByChange={handleSortChange}
      visibilityFilter="public"
      viewMode={publicViewMode}
      onViewModeChange={setViewMode}
      availableViewModes={availableViewModes}
      selectedTags={selectedTags}
      settledSelectedTags={debouncedSelectedTags}
      onTagsChange={setSelectedTags}
      showTagIcons={sharePreferences?.show_tag_icons ?? true}
      tagLayout={tagLayout}
      onTagLayoutChange={setTagLayout}
      tagSortBy={tagSortBy}
      onTagSortChange={setTagSortBy}
      debouncedSearchKeyword={debouncedSearchKeyword}
      availableTags={tags}
      i18nNs="share"
      extraActions={
        <ShellSwitcher
          page="home"
          active={shell.active ?? 'default'}
          available={shell.available}
          onSelect={shell.select}
          className="btn btn-sm btn-ghost p-2 flex-shrink-0"
        />
      }
      headerSlot={
        <ShareHeader
          shareInfo={shareInfo}
          totalCount={allBookmarks.length}
          filteredCount={sortedBookmarks.length}
          t={t}
        />
      }
    />
  )

  return (
    <PublicShareSlugContext.Provider value={slug}>
      <ExperimentalFeaturesProvider preferences={sharePreferences} applyThemeToDocument>
        <HomeShellSlot key={slug} name={shell.active}>
          {renderLayout}
        </HomeShellSlot>
      </ExperimentalFeaturesProvider>
    </PublicShareSlugContext.Provider>
  )
}

/** 分享信息头部卡片 */
function ShareHeader({
  shareInfo,
  totalCount,
  filteredCount,
  t,
}: {
  shareInfo?: { title?: string | null; description?: string | null; username?: string } | null
  totalCount: number
  filteredCount: number
  t: (key: string, opts?: Record<string, unknown>) => string
}) {
  if (!shareInfo && totalCount === 0) return null

  return (
    <div className="card shadow-float p-4 w-full min-w-0 max-h-[20dvh] overflow-y-auto [overflow-wrap:anywhere]">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex-1">
          <h1 className="text-xl sm:text-2xl font-bold text-primary">
            {shareInfo?.title ||
              (shareInfo?.username
                ? t('defaultTitle', { username: shareInfo.username })
                : t('guestTitle'))}
          </h1>
          {shareInfo?.description && (
            <p className="text-sm text-muted-foreground mt-1">{shareInfo.description}</p>
          )}
        </div>
        {totalCount > 0 && (
          <div className="text-sm text-muted-foreground">
            {filteredCount === totalCount
              ? t('stats.total', { count: totalCount })
              : t('stats.filtered', { filtered: filteredCount, total: totalCount })}
          </div>
        )}
      </div>
    </div>
  )
}
