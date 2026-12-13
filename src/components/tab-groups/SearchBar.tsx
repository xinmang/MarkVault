import {
  Search,
  CheckCircle,
  Archive,
  ArrowUpDown,
  ArrowDownAZ,
  ArrowDownWideNarrow,
  Calendar,
  Rows3,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { SortOption } from './sortUtils'
import { useIsMobile } from '@/hooks/useMediaQuery'
import type { TabLayout } from '@/plugins/layouts'
import { resolveLayoutIcon } from '@/plugins/icons'
import { DropdownMenu } from '@/components/common/DropdownMenu'
import { LiquidGlassButton, LiquidGlassSurface } from '../../../plugins/builtin/liquid-glass/LiquidGlass'

function layoutIcon(name: TabLayout) {
  if (name === 'default') return Rows3
  return resolveLayoutIcon(`tab-${name}`)
}

/** 排序菜单的选项与图标，键的顺序即菜单顺序 */
const SORT_ICONS = { created: Calendar, title: ArrowDownAZ, count: ArrowDownWideNarrow }
const SORT_OPTIONS = Object.keys(SORT_ICONS) as SortOption[]

const MENU_BUTTON_CLASS =
  'tab-toolbar-action w-10 h-10 flex-shrink-0 flex items-center justify-center border border-border rounded hover:bg-muted transition-colors text-muted-foreground'

interface SearchBarProps {
  searchQuery: string
  onSearchChange: (query: string) => void
  sortBy: SortOption
  onSortChange: (sort: SortOption) => void
  onBatchModeToggle: () => void
  batchMode: boolean
  layout?: TabLayout
  /** 当前可切换的布局；启用了标签页布局插件（多于一种）时才显示布局菜单 */
  layouts?: readonly TabLayout[]
  onLayoutChange?: (layout: TabLayout) => void
}

export function SearchBar({
  searchQuery,
  onSearchChange,
  sortBy,
  onSortChange,
  onBatchModeToggle,
  batchMode,
  layout = 'default',
  layouts,
  onLayoutChange,
}: SearchBarProps) {
  const { t } = useTranslation('tabGroups')
  const isMobile = useIsMobile()
  const LayoutIcon = layoutIcon(layout)

  const currentSortLabel = t('sort.' + sortBy)
  const currentLayoutLabel = t('layout.switch', { name: t('layout.' + layout) })

  return (
    <div className="tab-search-toolbar flex items-center gap-2 flex-1">
      {/* Search Input */}
      <div className="flex-1 relative min-w-0">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
        <input
          type="text"
          placeholder={t('search.placeholder')}
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          className="input w-full !pl-11"
        />
      </div>

      {/* 排序菜单 - 仅图标 */}
      <DropdownMenu
        liquidGlass
        trigger={
          <button
            type="button"
            className={`${MENU_BUTTON_CLASS} lg-feedback bg-card`}
            data-lg-tone="neutral"
            title={currentSortLabel}
            aria-label={currentSortLabel}
            aria-haspopup="menu"
          >
            <ArrowUpDown className="w-5 h-5" aria-hidden="true" />
            <span className="workspace-action-label">{currentSortLabel}</span>
          </button>
        }
        items={SORT_OPTIONS.map((option) => {
          const Icon = SORT_ICONS[option]
          return {
            label: t('sort.' + option),
            icon: <Icon className="w-4 h-4" aria-hidden="true" />,
            selected: option === sortBy,
            onClick: () => {
              if (option !== sortBy) onSortChange(option)
            },
          }
        })}
      />

      {/* 布局菜单 - 只有一种布局可用时不显示 */}
      {onLayoutChange && layouts && layouts.length > 1 && (
        <DropdownMenu
          liquidGlass
          trigger={
            <button
              type="button"
              className={`${MENU_BUTTON_CLASS} lg-feedback`}
              data-lg-tone="neutral"
              title={currentLayoutLabel}
              aria-label={currentLayoutLabel}
              aria-haspopup="menu"
            >
              <LayoutIcon className="w-5 h-5" aria-hidden="true" />
              <span className="workspace-action-label">{t('layout.' + layout)}</span>
            </button>
          }
          items={layouts.map((name) => {
            const Icon = layoutIcon(name)
            return {
              label: t('layout.' + name),
              icon: <Icon className="w-4 h-4" aria-hidden="true" />,
              selected: name === layout,
              onClick: () => {
                if (name !== layout) onLayoutChange(name)
              },
            }
          })}
        />
      )}

      {/* 批量操作和菜单按钮共用玻璃材质，开启时使用主题强调色。 */}
      <LiquidGlassButton
        onClick={onBatchModeToggle}
        className={`tab-toolbar-action w-10 h-10 flex-shrink-0 flex items-center justify-center rounded transition-colors ${
          batchMode
            ? 'bg-primary text-primary-foreground'
            : 'border border-border hover:bg-muted text-muted-foreground'
        }`}
        title={batchMode ? t('batch.exit') : t('batch.enter')}
        aria-label={batchMode ? t('batch.exit') : t('batch.enter')}
        aria-pressed={batchMode}
        tone={batchMode ? 'primary' : 'neutral'}
      >
        <CheckCircle className="w-5 h-5" />
        <span className="workspace-action-label">{batchMode ? t('batch.exit') : t('batch.enter')}</span>
      </LiquidGlassButton>

      {/* Trash Link - 移动端隐藏（在底部导航） */}
      {!isMobile && (
        <Link
          to="/tab/trash"
          className={`${MENU_BUTTON_CLASS} lg-surface lg-surface--action`}
          title={t('trash.title')}
          aria-label={t('trash.title')}
          data-lg-tone="neutral"
        >
          <LiquidGlassSurface kind="action" tone="neutral" />
          <Archive className="w-5 h-5" />
          <span className="workspace-action-label">{t('trash.title')}</span>
        </Link>
      )}
    </div>
  )
}
