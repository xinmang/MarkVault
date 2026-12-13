import {
  Columns3,
  History,
  Infinity as InfinityIcon,
  LayoutDashboard,
  LayoutPanelLeft,
  PanelTop,
  PanelsTopLeft,
  Rocket,
  SquareKanban,
  type LucideIcon,
} from 'lucide-react'
import type { BuiltinViewLoader } from '@/plugins/BuiltinView'
import type { PluginHomeShell, PluginTabShell, ShellPage } from '@/plugins/shells'
import type { HomeShellProps } from './home-shared'
import type { TabShellProps } from './tab-shared'

/** 版式图标可同步取用，页面实现仅在选中后加载。 */
export const HOME_SHELL_LOADERS: Record<PluginHomeShell, BuiltinViewLoader<HomeShellProps>> = {
  topbar: async () => (await import('../home-topbar/HomeTopbarShell')).HomeTopbarShell,
  launchpad: async () => (await import('../home-launchpad/HomeLaunchpadShell')).HomeLaunchpadShell,
  reader: async () => (await import('../home-reader/HomeReaderShell')).HomeReaderShell,
  tagboard: async () => (await import('../home-tagboard/HomeTagboardShell')).HomeTagboardShell,
  canvas: async () => (await import('../home-canvas/HomeCanvasShell')).HomeCanvasShell,
}

export const TAB_SHELL_LOADERS: Record<PluginTabShell, BuiltinViewLoader<TabShellProps>> = {
  tabbed: async () => (await import('../tabs-tabbed/TabsTabbedShell')).TabsTabbedShell,
  wall: async () => (await import('../tabs-wall/TabsWallShell')).TabsWallShell,
  timeline: async () => (await import('../tabs-timeline/TabsTimelineShell')).TabsTimelineShell,
  canvas: async () => (await import('../tabs-canvas/TabsCanvasShell')).TabsCanvasShell,
}

/** 切换菜单和设置页里代表各版式的图标；default 是不使用插件时的默认骨架。 */
export const SHELL_ICONS: { [Page in ShellPage]: Record<string, LucideIcon> } = {
  home: {
    default: LayoutPanelLeft,
    topbar: PanelTop,
    launchpad: Rocket,
    reader: Columns3,
    tagboard: SquareKanban,
    canvas: InfinityIcon,
  },
  tabs: {
    default: LayoutPanelLeft,
    tabbed: PanelsTopLeft,
    wall: LayoutDashboard,
    timeline: History,
    canvas: InfinityIcon,
  },
}
