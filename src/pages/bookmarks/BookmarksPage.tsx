import { useMemo, useEffect, useCallback, type ComponentType } from 'react'
import { useToastStore } from '@/stores/toastStore'
import { PluginSlot } from '@/plugins/PluginSlot'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CheckCircle, CheckSquare, Plus, Trash2 } from 'lucide-react'
import { BookmarkForm } from '@/components/bookmarks/BookmarkForm'
import { BatchActionBar } from '@/components/bookmarks/BatchActionBar'
import {
  BookmarkListLayout,
  type BookmarkListLayoutProps,
} from '@/components/bookmarks/BookmarkListLayout'
import { BatchSelectionPrompt } from './components/BatchSelectionPrompt'
import { useBookmarksState } from './hooks/useBookmarksState'
import { useBookmarksEffects } from './hooks/useBookmarksEffects'
import { useInfiniteBookmarks } from '@/hooks/useBookmarks'
import { useTags } from '@/hooks/useTags'
import { usePreferences } from '@/hooks/usePreferences'
import type { Bookmark, BookmarkQueryParams } from '@/lib/types'
import { CORE_VIEW_MODES, PLUGIN_VIEW_MODES, STANDARD_VIEW_MODES } from '@/lib/constants/bookmarks'
import { availableLayouts, useRunningLayoutPlugins } from '@/plugins/layouts'
import { DESKTOP_ONLY_SHELLS, shellPluginId, usePageShell } from '@/plugins/shells'
import { useIsDesktop, useMediaQuery } from '@/hooks/useMediaQuery'
import { HomeShellSlot } from '@/plugins/BuiltinView'
import { ShellSwitcher } from '../../../plugins/builtin/shells/ShellSwitcher'
import { LiquidGlassButton, LiquidGlassSurface } from '../../../plugins/builtin/liquid-glass/LiquidGlass'
import { useLiquidGlassTheme } from '../../../plugins/builtin/liquid-glass/context'

export function BookmarksPage() {
  const { t } = useTranslation('bookmarks')
  const glass = useLiquidGlassTheme()
  const wideToolbar = useMediaQuery('(min-width: 640px)')
  const mergeButton = wideToolbar && glass?.webgl && glass.animated && glass.elastic
  const state = useBookmarksState()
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
    handleViewModeChange,
    visibilityFilter,
    handleVisibilityChange,
    tagLayout,
    setTagLayout,
    handleTagLayoutChange,
    tagSortBy,
    setTagSortBy,
    showForm,
    setShowForm,
    editingBookmark,
    setEditingBookmark,
    batchMode,
    setBatchMode,
    selectedIds,
    setSelectedIds,
    sortByInitialized,
    setSortByInitialized,
    previousCountRef,
    autoCleanupTimerRef,
  } = state

  const { handleViewModeSync, handleSortSync, handleTagLayoutSync, handleTagSortSync } =
    useBookmarksEffects({
      selectedTags,
      setSelectedTags,
      searchKeyword,
      setSearchKeyword,
      setViewMode,
      setTagLayout,
      setTagSortBy,
      setSortBy,
      sortByInitialized,
      setSortByInitialized,
      autoCleanupTimerRef,
    })

  const queryParams = useMemo<BookmarkQueryParams>(() => {
    const params: BookmarkQueryParams = { sort: sortBy }
    if (searchMode === 'bookmark' && debouncedSearchKeyword.trim()) {
      params.keyword = debouncedSearchKeyword.trim()
    }
    if (debouncedSelectedTags.length > 0) {
      params.tags = debouncedSelectedTags.join(',')
    }
    if (visibilityFilter !== 'all') {
      params.public = visibilityFilter === 'public'
    }
    return params
  }, [searchMode, debouncedSearchKeyword, debouncedSelectedTags, sortBy, visibilityFilter])

  const bookmarksQuery = useInfiniteBookmarks(queryParams)
  const { refetch: refetchTags } = useTags()
  const { data: preferences } = usePreferences()
  const collectibleEnabled = preferences?.experimental_hover_card_enabled ?? false
  const runningLayouts = useRunningLayoutPlugins()
  const availableViewModes = useMemo(
    () =>
      availableLayouts(
        collectibleEnabled ? CORE_VIEW_MODES : STANDARD_VIEW_MODES,
        PLUGIN_VIEW_MODES,
        'view-',
        runningLayouts
      ),
    [collectibleEnabled, runningLayouts]
  )
  // 布局插件停用时回到卡片视图，但不改写已保存的选择，重新启用后恢复
  const activeViewMode = availableViewModes.includes(viewMode) ? viewMode : 'card'

  // 页面版式插件接管整页骨架；需要桌面宽度的版式在窄屏下退回默认骨架
  const showError = useToastStore((state) => state.error)
  const shell = usePageShell('home', showError)
  const isDesktop = useIsDesktop()
  const shellName =
    shell.active !== 'default' &&
    (isDesktop || !DESKTOP_ONLY_SHELLS.includes(shellPluginId('home', shell.active)))
      ? shell.active
      : undefined

  useEffect(() => {
    if (preferences && !collectibleEnabled && viewMode === 'collectible') {
      setViewMode('card')
      handleViewModeSync('card')
    }
  }, [collectibleEnabled, handleViewModeSync, preferences, setViewMode, viewMode])

  const bookmarks = useMemo(() => {
    if (!bookmarksQuery.data?.pages?.length) return [] as Bookmark[]
    const uniqueMap = new Map<string, Bookmark>()
    bookmarksQuery.data.pages
      .flatMap((p) => p.bookmarks)
      .forEach((b) => {
        const existing = uniqueMap.get(b.id)
        if (!existing || (b.tags?.length ?? 0) > (existing.tags?.length ?? 0)) {
          uniqueMap.set(b.id, b)
        } else if ((b.tags?.length ?? 0) === (existing.tags?.length ?? 0)) {
          uniqueMap.set(b.id, { ...existing, ...b })
        }
      })
    return Array.from(uniqueMap.values())
  }, [bookmarksQuery.data])

  // 防抖尚未完成时，上一组筛选的候选不能用于当前选择。
  const serverRelatedTagIds = useMemo(
    () =>
      selectedTags.join(',') === debouncedSelectedTags.join(',')
        ? bookmarksQuery.data?.pages?.[0]?.meta?.related_tag_ids
        : [],
    [bookmarksQuery.data?.pages, selectedTags, debouncedSelectedTags]
  )

  const filteredBookmarks = useMemo(() => {
    if (visibilityFilter === 'all') return bookmarks
    return bookmarks.filter((b) => (visibilityFilter === 'public' ? b.is_public : !b.is_public))
  }, [bookmarks, visibilityFilter])

  const handleOpenForm = useCallback(
    (bookmark?: Bookmark) => {
      setEditingBookmark(bookmark || null)
      setShowForm(true)
    },
    [setEditingBookmark, setShowForm]
  )

  const isInitialLoading = bookmarksQuery.isLoading && bookmarks.length === 0
  useEffect(() => {
    if (filteredBookmarks.length > 0) previousCountRef.current = filteredBookmarks.length
  }, [filteredBookmarks.length, previousCountRef])

  const extraActions = (
    <>
      <LiquidGlassButton
        onClick={() => {
          setBatchMode(!batchMode)
          if (batchMode) setSelectedIds([])
        }}
        className={`btn btn-sm p-2 flex-shrink-0 ${batchMode ? 'btn-primary' : 'btn-ghost'}`}
        title={batchMode ? t('toolbar.exitBatchMode') : t('toolbar.batchMode')}
        aria-label={t('toolbar.batchMode')}
        aria-pressed={batchMode}
        tone={batchMode ? 'primary' : 'neutral'}
      >
        <CheckCircle className="w-4 h-4 lg:hidden" aria-hidden="true" />
        <CheckSquare className="w-5 h-5 hidden lg:block" aria-hidden="true" />
        <span className="workspace-action-label">{batchMode ? t('toolbar.exitBatchMode') : t('toolbar.batchMode')}</span>
      </LiquidGlassButton>
      <Link
        to="/bookmarks/trash"
        className="btn btn-sm btn-ghost p-2 flex-shrink-0 lg-surface lg-surface--action"
        title={t('toolbar.trash')}
        aria-label={t('toolbar.trash')}
        data-lg-tone="neutral"
      >
        <LiquidGlassSurface kind="action" tone="neutral" />
        <Trash2 className="w-4 h-4 lg:w-5 lg:h-5" aria-hidden="true" />
        <span className="workspace-action-label">{t('toolbar.trash')}</span>
      </Link>
      <ShellSwitcher
        page="home"
        active={shell.active}
        available={shell.selectable}
        disabled={shell.busy}
        onSelect={shell.select}
        className="btn btn-sm btn-ghost p-2 flex-shrink-0"
      />
      <button
        type="button"
        onClick={() => handleOpenForm()}
        className="btn btn-sm btn-primary lg-surface lg-surface--action p-2 flex-shrink-0"
        title={t('toolbar.addBookmark')}
        aria-label={t('toolbar.addBookmark')}
        aria-haspopup="dialog"
        aria-expanded={showForm && !editingBookmark}
        data-lg-tone="primary"
        data-lg-merge={mergeButton ? '' : undefined}
      >
        <LiquidGlassSurface
          kind="action"
          tone="primary"
          droplet={mergeButton ? (showForm && !editingBookmark ? 'merged' : 'apart') : undefined}
        />
        {mergeButton ? (
          <>
            <span aria-hidden="true">{t('toolbar.addBookmark')}</span>
            <span className="lg-action-drop" data-glass-drop="" aria-hidden="true">
              <Plus size={18} strokeWidth={2.5} />
            </span>
          </>
        ) : (
          <Plus className="w-4 h-4 lg:w-5 lg:h-5" strokeWidth={2.5} aria-hidden="true" />
        )}
        {!mergeButton && <span className="workspace-action-label">{t('toolbar.addBookmark')}</span>}
      </button>
    </>
  )

  const renderLayout = (Layout: ComponentType<BookmarkListLayoutProps> = BookmarkListLayout) => (
    <>
      <Layout
        fullScreen
        bookmarks={filteredBookmarks}
        isLoading={isInitialLoading}
        isError={bookmarksQuery.isError}
        onRetry={() => bookmarksQuery.refetch()}
        hasMore={bookmarksQuery.hasNextPage ?? false}
        isFetchingMore={bookmarksQuery.isFetchingNextPage}
        onLoadMore={() => bookmarksQuery.fetchNextPage()}
        totalLoaded={bookmarks.length}
        searchMode={searchMode}
        onSearchModeToggle={() => setSearchMode(searchMode === 'bookmark' ? 'tag' : 'bookmark')}
        searchKeyword={searchKeyword}
        onSearchKeywordChange={setSearchKeyword}
        sortBy={sortBy}
        onSortByChange={(sort) => handleSortSync(handleSortChange(sort))}
        visibilityFilter={visibilityFilter}
        onVisibilityChange={handleVisibilityChange}
        viewMode={activeViewMode}
        onViewModeChange={(mode) => handleViewModeSync(handleViewModeChange(mode))}
        availableViewModes={availableViewModes}
        selectedTags={selectedTags}
        settledSelectedTags={debouncedSelectedTags}
        onTagsChange={setSelectedTags}
        showTagIcons={preferences?.show_tag_icons ?? true}
        tagLayout={tagLayout}
        onTagLayoutChange={(l) => {
          handleTagLayoutChange(l)
          handleTagLayoutSync(l)
        }}
        tagSortBy={tagSortBy}
        onTagSortChange={(nextSort) => {
          setTagSortBy(nextSort)
          handleTagSortSync(nextSort)
        }}
        debouncedSearchKeyword={debouncedSearchKeyword}
        relatedTagIds={serverRelatedTagIds}
        batchMode={batchMode}
        selectedIds={selectedIds}
        onToggleSelect={(id) =>
          setSelectedIds((p) => (p.includes(id) ? p.filter((i) => i !== id) : [...p, id]))
        }
        onEdit={handleOpenForm}
        extraActions={
          <>
            {extraActions}
            <PluginSlot name="bookmark-actions" actions />
          </>
        }
        selectionPromptSlot={
          <BatchSelectionPrompt
            batchMode={batchMode}
            selectedCount={selectedIds.length}
            totalCount={filteredBookmarks.length}
            onSelectAll={() => setSelectedIds(filteredBookmarks.map((b) => b.id))}
            onClearSelection={() => {
              setSelectedIds([])
              setBatchMode(false)
            }}
          />
        }
        footerSlot={
          <>
            {showForm && (
              <BookmarkForm
                bookmark={editingBookmark}
                onClose={() => setShowForm(false)}
                onSuccess={() => {
                  bookmarksQuery.refetch()
                  refetchTags()
                }}
              />
            )}
            {batchMode && selectedIds.length > 0 && (
              <BatchActionBar
                selectedIds={selectedIds}
                onClearSelection={() => {
                  setSelectedIds([])
                  setBatchMode(false)
                }}
                onSuccess={() => {
                  setSelectedIds([])
                  setBatchMode(false)
                  bookmarksQuery.refetch()
                  refetchTags()
                }}
              />
            )}
          </>
        }
      />
    </>
  )
  return <HomeShellSlot name={shellName}>{renderLayout}</HomeShellSlot>
}
