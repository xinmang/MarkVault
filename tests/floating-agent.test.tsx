import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import type { PluginState } from '../shared/plugin-types'
import type { User } from '../src/lib/types'
import { PluginContext } from '../src/plugins/context'
import { FloatingAgent } from '../src/components/agent/FloatingAgent'
import { useAuthStore } from '../src/stores/authStore'
import { useAgentChatStore } from '../src/stores/agentChatStore'

vi.mock('react-dom', async (original) => ({
  ...(await original<typeof import('react-dom')>()),
  createPortal: (children: ReactNode) => children,
}))
vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}))
// 静态渲染默认读取 Zustand 的初始快照，这里显式使用每个用例设置的登录状态。
vi.mock('../src/stores/authStore', async (original) => {
  const actual = await original<typeof import('../src/stores/authStore')>()
  return {
    ...actual,
    useAuthStore: Object.assign(
      (select: (state: ReturnType<typeof actual.useAuthStore.getState>) => unknown) =>
        select(actual.useAuthStore.getState()),
      actual.useAuthStore,
    ),
  }
})
vi.mock('../src/components/agent/useAgentGlassPopup', () => ({
  useAgentGlassPopup: () => ({
    active: false,
    animated: false,
    anchor: { current: null },
    panel: { current: null },
    hold: { current: null },
    shadow: { current: null },
  }),
}))

beforeEach(() => {
  vi.stubGlobal('document', { body: {} })
  useAuthStore.setState({
    user: { id: 'test-floating' } as User,
    isAuthenticated: true,
    sessionVersion: 1,
  })
  useAgentChatStore.getState().reset()
})
afterEach(() => vi.unstubAllGlobals())

function render(path = '/', ready = true, safe = false, running = true) {
  const plugin = {
    manifest: { id: 'markvault.agent' },
    enabled: running,
    disabled: false,
    status: running ? 'running' : 'disabled',
    origin: 'builtin',
  } as PluginState
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <PluginContext.Provider
        value={{
          ready,
          safe,
          directory: { plugins: [plugin], admin: false, apiVersion: '1', runtimeAvailable: true },
          refresh: async () => undefined,
        }}
      >
        <FloatingAgent />
      </PluginContext.Provider>
    </MemoryRouter>
  )
}

describe('悬浮助手入口', () => {
  it('默认只有一个按钮，不加载对话页、不跳转当前页面', () => {
    const html = render()
    expect(html).toContain('aria-label="floating.open"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('aria-haspopup="dialog"')
    expect(html).not.toContain('role="dialog"')
    expect(html).not.toContain('href=')
  })

  it('插件未就绪、停用、安全模式以及未登录时都不显示入口', () => {
    expect(render('/', false)).toBe('')
    expect(render('/', true, true)).toBe('')
    expect(render('/', true, false, false)).toBe('')
    useAuthStore.setState({ isAuthenticated: false })
    expect(render()).toBe('')
  })

  it.each(['/agent/chat', '/agent', '/share/public', '/login', '/register'])(
    '不在完整聊天或公开页面重复显示：%s',
    (path) => {
      expect(render(path)).toBe('')
    }
  )

  it.each(['/tab', '/bookmarks/trash', '/settings/general'])(
    '管理页面共用同一个悬浮入口：%s',
    (path) => {
      expect(render(path)).toContain('aria-label="floating.open"')
    }
  )
})
