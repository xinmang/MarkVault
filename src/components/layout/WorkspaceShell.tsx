import { useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BookOpen, GripVertical, Layers } from 'lucide-react'
import { ThemedRoot } from './ThemedRoot'
import { ShellHeader } from './ShellHeader'
import { HeaderActions, HeaderSettingsButton } from './HeaderActions'
import { MobileBottomNav } from './MobileBottomNav'
import { WorkspacePositionButton } from './WorkspacePositionButton'
import { WorkspaceLayoutContext } from '@/contexts/WorkspaceLayoutContext'
import { useWorkspaceLayoutStore } from '@/stores/workspaceLayoutStore'
import { useIsDesktop } from '@/hooks/useMediaQuery'
import { usePageTransition } from '@/hooks/usePageTransition'
import { useWorkspaceSidebarResize } from '@/hooks/useWorkspaceSidebarResize'
import { WORKSPACE_SIDEBAR_MIN_WIDTH } from '@/lib/workspace-sidebar'
import { LiquidGlassNavLens } from '../../../plugins/builtin/liquid-glass/LiquidGlass'
import { useLiquidGlassTheme } from '../../../plugins/builtin/liquid-glass/context'

/** 全屏列表与常规管理页共享页头，跨页面始终使用同一个停靠位置。 */
export function WorkspaceShell({ fullScreen = false }: { fullScreen?: boolean }) {
  const { t } = useTranslation('common')
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const liquidGlass = useLiquidGlassTheme()
  const storedPosition = useWorkspaceLayoutStore((state) => state.position)
  const desktop = useIsDesktop()
  const position = desktop ? storedPosition : 'top'
  const sidebar = position !== 'top'
  const { width, maxWidth, resizing, separatorProps } = useWorkspaceSidebarResize(position)
  const headerId = useId()
  const [toolbarTarget, setToolbarTarget] = useState<HTMLDivElement | null>(null)
  const context = useMemo(() => ({ sidebar, toolbarTarget }), [sidebar, toolbarTarget])
  const isOnTabGroupsPage = pathname.startsWith('/tab')
  const mainRef = useRef<HTMLElement>(null)
  usePageTransition(mainRef)

  return (
    <WorkspaceLayoutContext.Provider value={context}>
      <ThemedRoot
        className={`workspace-shell workspace-shell--${position} ${sidebar ? 'workspace-shell--side' : ''}`}
        style={{ '--workspace-sidebar-width': `${width}px` } as CSSProperties}
      >
        <ShellHeader
          id={headerId}
          subtitle={isOnTabGroupsPage ? t('nav.manageTabGroups') : t('nav.smartBookmarkManagement')}
          onHome={() => navigate('/')}
          onLogoClick={() => navigate(isOnTabGroupsPage ? '/' : '/tab')}
          logoTitle={isOnTabGroupsPage ? t('nav.switchToBookmarks') : t('nav.switchToTabGroups')}
          logoIcon={
            isOnTabGroupsPage ? (
              <BookOpen className="w-5 h-5 sm:w-7 sm:h-7 text-foreground" />
            ) : (
              <Layers className="w-5 h-5 sm:w-7 sm:h-7 text-foreground" />
            )
          }
          center={
            (sidebar || (fullScreen && liquidGlass)) && (
              <nav
                className={`workspace-navigation ${liquidGlass ? 'lg-nav-track lg-desktop-nav' : ''} hidden lg:flex`}
                aria-label={t('nav.primaryNavigation')}
              >
                {liquidGlass && !sidebar && (
                  <LiquidGlassNavLens value={isOnTabGroupsPage ? '/tab' : '/'} />
                )}
                {[
                  {
                    path: '/',
                    label: t('nav.bookmarks'),
                    icon: BookOpen,
                    active: !isOnTabGroupsPage,
                  },
                  {
                    path: '/tab',
                    label: t('nav.tabGroups'),
                    icon: Layers,
                    active: isOnTabGroupsPage,
                  },
                ].map(({ path, label, icon: Icon, active }) => (
                  <button
                    key={path}
                    type="button"
                    className="lg-nav-item"
                    data-glass-option=""
                    aria-current={active ? 'page' : undefined}
                    onClick={() => navigate(path)}
                  >
                    {active && liquidGlass && !sidebar && (
                      <span aria-hidden="true" data-glass-highlight="" />
                    )}
                    <Icon size={16} aria-hidden="true" />
                    {label}
                  </button>
                ))}
              </nav>
            )
          }
          right={
            <>
              <HeaderActions />
              <WorkspacePositionButton />
            </>
          }
          trailing={<HeaderSettingsButton />}
          dock={<div ref={setToolbarTarget} className="workspace-toolbar-target" />}
          resizeHandle={
            sidebar && (
              <div
                {...separatorProps}
                role="separator"
                tabIndex={0}
                aria-orientation="vertical"
                aria-controls={headerId}
                aria-label={t('workspace.resize')}
                aria-valuemin={WORKSPACE_SIDEBAR_MIN_WIDTH}
                aria-valuemax={maxWidth}
                aria-valuenow={width}
                aria-valuetext={t('workspace.widthValue', { width })}
                title={t('workspace.resizeHint')}
                className="workspace-resize-handle"
                data-resizing={resizing || undefined}
              >
                <span className="workspace-resize-grip" aria-hidden="true">
                  <GripVertical size={14} />
                </span>
              </div>
            )
          }
        />
        <main
          ref={mainRef}
          className={`app-main w-full flex flex-col min-h-0 min-w-0 flex-1 ${fullScreen ? 'pb-16 sm:pb-0' : 'pb-16 sm:pb-6 pt-3 sm:pt-6 bg-muted/30'}`}
        >
          {fullScreen ? (
            <Outlet />
          ) : (
            <div className="mx-auto w-full px-3 sm:px-6">
              <Outlet />
            </div>
          )}
        </main>
        <MobileBottomNav />
      </ThemedRoot>
    </WorkspaceLayoutContext.Provider>
  )
}
