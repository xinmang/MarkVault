import { useRef } from 'react'
import { Outlet, useNavigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BookOpen, Layers } from 'lucide-react'
import { MobileBottomNav } from '@/components/layout/MobileBottomNav'
import { ThemedRoot } from '@/components/layout/ThemedRoot'
import { ShellHeader } from '@/components/layout/ShellHeader'
import { HeaderActions, HeaderSettingsButton } from '@/components/layout/HeaderActions'
import { usePageTransition } from '@/hooks/usePageTransition'
import { LiquidGlassNavLens } from '../../../plugins/builtin/liquid-glass/LiquidGlass'
import { useLiquidGlassTheme } from '../../../plugins/builtin/liquid-glass/context'

export function FullScreenAppShell() {
  const { t } = useTranslation('common')
  const navigate = useNavigate()
  const location = useLocation()
  const liquidGlass = useLiquidGlassTheme()

  const isOnTabGroupsPage = location.pathname.startsWith('/tab')
  const mainRef = useRef<HTMLElement>(null)
  usePageTransition(mainRef)

  const handleToggleView = () => {
    if (isOnTabGroupsPage) {
      navigate('/')
    } else {
      navigate('/tab')
    }
  }

  return (
    <ThemedRoot>
      <ShellHeader
        subtitle={isOnTabGroupsPage ? t('nav.manageTabGroups') : t('nav.smartBookmarkManagement')}
        onHome={() => navigate('/')}
        onLogoClick={handleToggleView}
        logoTitle={isOnTabGroupsPage ? t('nav.switchToBookmarks') : t('nav.switchToTabGroups')}
        logoIcon={isOnTabGroupsPage
          ? <BookOpen className="w-5 h-5 sm:w-7 sm:h-7 text-foreground" />
          : <Layers className="w-5 h-5 sm:w-7 sm:h-7 text-foreground" />}
        center={liquidGlass && (
          <nav className="lg-nav-track lg-desktop-nav hidden lg:flex" aria-label={t('nav.primaryNavigation')}>
            <LiquidGlassNavLens value={isOnTabGroupsPage ? '/tab' : '/'} />
            <button
              type="button"
              className="lg-nav-item"
              data-glass-option=""
              aria-current={!isOnTabGroupsPage ? 'page' : undefined}
              onClick={() => navigate('/')}
            >
              {!isOnTabGroupsPage && <span aria-hidden="true" data-glass-highlight="" />}
              <BookOpen size={15} aria-hidden="true" />
              {t('nav.bookmarks')}
            </button>
            <button
              type="button"
              className="lg-nav-item"
              data-glass-option=""
              aria-current={isOnTabGroupsPage ? 'page' : undefined}
              onClick={() => navigate('/tab')}
            >
              {isOnTabGroupsPage && <span aria-hidden="true" data-glass-highlight="" />}
              <Layers size={15} aria-hidden="true" />
              {t('nav.tabGroups')}
            </button>
          </nav>
        )}
        right={<HeaderActions />}
        trailing={<HeaderSettingsButton />}
      />

      <main ref={mainRef} className="app-main w-full pb-16 sm:pb-0 flex flex-col min-h-0 flex-1">
        <Outlet />
      </main>

      <MobileBottomNav />
    </ThemedRoot>
  )
}
