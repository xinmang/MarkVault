import { useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import type { PluginState } from '@shared/plugin-types'
import { pluginAPI } from './api'
import { BUILTINS, builtinModes } from './builtins'
import { usePlugins } from './context'
import { useRunningBuiltins } from './layouts'
import { isPluginRunning } from './navigation'

/**
 * 页面版式：由主题外观插件提供的整页骨架。
 * 与“布局视图”插件不同，版式接管整个页面的排版（标签、工具栏、列表和侧栏放在哪里），
 * 而不是只替换其中一块。首页版式对应内置插件 markvault.home-<名称>，
 * 标签页组版式对应 markvault.tabs-<名称>。
 */
export const HOME_SHELLS = builtinModes('home')
export const TAB_SHELLS = builtinModes('tabs')
export type PluginHomeShell = (typeof HOME_SHELLS)[number]
export type PluginTabShell = (typeof TAB_SHELLS)[number]

/** 宽度不足时退回默认骨架的版式（三栏需要桌面宽度）。 */
export const DESKTOP_ONLY_SHELLS: readonly string[] = BUILTINS.filter(
  (item) => item.desktopOnly
).map((item) => item.id)

const PAGES = {
  home: { names: HOME_SHELLS, prefix: 'home-', storageKey: 'markvault:home_shell' },
  tabs: { names: TAB_SHELLS, prefix: 'tabs-', storageKey: 'markvault:tab_shell' },
} as const
export type ShellPage = keyof typeof PAGES
export type ShellName<Page extends ShellPage> = (typeof PAGES)[Page]['names'][number]
export const SHELL_PAGES = Object.keys(PAGES) as ShellPage[]

/** 全部版式插件的内置 ID（不含 markvault. 前缀）。 */
export const SHELL_PLUGIN_IDS: readonly string[] = SHELL_PAGES.flatMap((page) =>
  PAGES[page].names.map((name) => PAGES[page].prefix + name)
)

export function shellPluginId(page: ShellPage, name: string): string {
  return PAGES[page].prefix + name
}

export function shellNames<Page extends ShellPage>(page: Page): readonly ShellName<Page>[] {
  return PAGES[page].names
}

/** 内置插件 ID（可带 markvault. 前缀）对应的页面与版式名；不是版式插件时返回 undefined。 */
export function parseShellPlugin(id: string): { page: ShellPage; name: string } | undefined {
  const bare = id.startsWith('markvault.') ? id.slice('markvault.'.length) : id
  if (!SHELL_PLUGIN_IDS.includes(bare)) return undefined
  const page = SHELL_PAGES.find((candidate) => bare.startsWith(PAGES[candidate].prefix))!
  return { page, name: bare.slice(PAGES[page].prefix.length) }
}

const CACHE_KEY = 'markvault:shell_plugins'
const CHANGE_EVENT = 'markvault:shell-change'

function readStored(page: ShellPage): string | null {
  try {
    return window.localStorage.getItem(PAGES[page].storageKey)
  } catch {
    return null
  }
}

/** 记住当前浏览器在该页面使用的版式；default 表示明确选择默认骨架。 */
export function setStoredShell(page: ShellPage, name: string) {
  try {
    window.localStorage.setItem(PAGES[page].storageKey, name)
  } catch {
    // 无法保存时仅本次会话生效
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

function subscribe(notify: () => void) {
  window.addEventListener(CHANGE_EVENT, notify)
  window.addEventListener('storage', notify)
  return () => {
    window.removeEventListener(CHANGE_EVENT, notify)
    window.removeEventListener('storage', notify)
  }
}

/**
 * 由已保存的选择和正在运行的版式得出实际使用的版式。
 * 从未在本浏览器选择过时，使用第一个正在运行的版式，账号里启用的版式在新设备上直接生效；
 * 选择的版式已停用时回到默认骨架，但不改写选择，重新启用后恢复。
 */
export function resolveShell<Name extends string>(
  stored: string | null,
  available: readonly Name[]
): Name | 'default' {
  if (stored === null) return available[0] ?? 'default'
  return available.find((name) => name === stored) ?? 'default'
}

export function useRunningShellPlugins(enabled = true): ReadonlySet<string> {
  return useRunningBuiltins(SHELL_PLUGIN_IDS, CACHE_KEY, enabled)
}

/** 只有运行中的版式参与默认选择，目录确认可开启的其他版式仅供点选。 */
export function usePageShell<Page extends ShellPage>(
  page: Page,
  onError?: (message: string) => void
) {
  const { t } = useTranslation('plugins')
  const { directory, ready, safe, refresh } = usePlugins()
  const running = useRunningShellPlugins()
  const stored = useSyncExternalStore(
    subscribe,
    () => readStored(page),
    () => null
  )
  const available = useMemo(
    () => shellNames(page).filter((name) => running.has(shellPluginId(page, name))),
    [page, running]
  )
  const plugins = useMemo(() => {
    const byName = new Map<string, PluginState>()
    for (const name of shellNames(page)) {
      const id = 'markvault.' + shellPluginId(page, name)
      const plugin = directory?.plugins.find((item) => item.manifest.id === id)
      if (plugin?.origin === 'builtin') byName.set(name, plugin)
    }
    return byName
  }, [directory, page])
  const canSelect = (name: string) => {
    const plugin = plugins.get(name)
    // 管理员停用与用户尚未开启的状态都是 disabled，只有后者可以按需开启。
    return (
      isPluginRunning(plugin) ||
      Boolean(plugin && !plugin.disabled && !plugin.enabled && plugin.status === 'disabled')
    )
  }
  const selectable = safe || !ready ? [] : shellNames(page).filter(canSelect)
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // 页面菜单、设置卡片和画布开关共用保存逻辑。只有关闭画布开关时才主动停用插件。
  async function change(name: string, enabled: boolean) {
    if (pending.current || safe || !ready || !directory) return
    const plugin = plugins.get(name)
    if (name !== 'default' && !canSelect(name)) return
    setError('')
    if (plugin && plugin.enabled !== enabled) {
      pending.current = true
      setBusy(true)
      try {
        await pluginAPI.save(plugin, enabled, plugin.config, plugin.grants)
        const result = await refresh()
        // React Query 默认通过结果返回刷新错误，不会拒绝 Promise。
        if (result && typeof result === 'object' && 'isError' in result && result.isError) {
          throw 'error' in result ? result.error : new Error(t('error'))
        }
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : t('error')
        setError(message)
        onError?.(message)
        return
      } finally {
        pending.current = false
        setBusy(false)
      }
    }
    setStoredShell(page, enabled ? name : 'default')
  }
  return {
    active: resolveShell(stored, available),
    available,
    selectable,
    stored,
    busy,
    error,
    pluginOf: (name: string) => plugins.get(name),
    canSelect,
    select: (name: string) => change(name, true),
    disable: (name: string) => change(name, false),
  }
}
