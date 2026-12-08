import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { WorkspaceToolbar } from '../src/components/layout/WorkspaceToolbar'
import { WorkspaceLayoutContext } from '../src/contexts/WorkspaceLayoutContext'
import { useWorkspaceLayoutStore } from '../src/stores/workspaceLayoutStore'
import { changeWorkspacePosition } from '../src/lib/workspace-transition'
import {
  draggedWorkspaceSidebarWidth,
  resolveWorkspaceSidebarWidth,
  workspaceSidebarMaxWidth,
  WORKSPACE_SIDEBAR_DEFAULT_WIDTH,
} from '../src/lib/workspace-sidebar'

const storage = new Map<string, string>()
const key = 'markvault:workspace-layout'

function stubPage({
  reduced = false,
  disabled = false,
  start,
}: {
  reduced?: boolean
  disabled?: boolean
  start?: unknown
} = {}) {
  const attributes = new Map(disabled ? [['data-motion', 'off']] : [])
  const animate = vi.fn()
  vi.stubGlobal('window', { matchMedia: () => ({ matches: reduced }) })
  vi.stubGlobal('document', {
    documentElement: {
      getAttribute: (name: string) => attributes.get(name) ?? null,
      setAttribute: (name: string, value: string) => attributes.set(name, value),
      removeAttribute: (name: string) => attributes.delete(name),
    },
    startViewTransition: start,
    querySelectorAll: () => [{ animate }],
  })
  return { attributes, animate }
}

beforeEach(() => {
  storage.clear()
  vi.stubGlobal('localStorage', {
    getItem: (name: string) => storage.get(name) ?? null,
    setItem: (name: string, value: string) => storage.set(name, value),
    removeItem: (name: string) => storage.delete(name),
  })
  useWorkspaceLayoutStore.setState({
    position: 'top',
    sidebarWidth: WORKSPACE_SIDEBAR_DEFAULT_WIDTH,
  })
})

afterEach(() => vi.unstubAllGlobals())

describe('跨页面共用的导航位置', () => {
  it('保存位置后重新加载存储仍保留选择，操作方法不被持久化内容覆盖', async () => {
    useWorkspaceLayoutStore.getState().setPosition('right')
    const saved = storage.get(key)!
    expect(JSON.parse(saved).state).toEqual({ position: 'right', sidebarWidth: 288 })
    useWorkspaceLayoutStore.setState({ position: 'top' })
    storage.set(key, saved)
    await useWorkspaceLayoutStore.persist.rehydrate()
    expect(useWorkspaceLayoutStore.getState().position).toBe('right')
    useWorkspaceLayoutStore.getState().setPosition('left')
    expect(useWorkspaceLayoutStore.getState().position).toBe('left')
  })

  it('旧缓存或无效位置恢复成顶部，避免页面陷入未知布局', async () => {
    for (const state of [{}, { position: 'bottom' }, { position: null }]) {
      storage.set(key, JSON.stringify({ state, version: 0 }))
      await useWorkspaceLayoutStore.persist.rehydrate()
      expect(useWorkspaceLayoutStore.getState().position).toBe('top')
    }
  })

  it('浏览器拒绝写入存储时仍可在当前会话选择侧边', () => {
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('存储被禁用')
      },
    })
    expect(() => useWorkspaceLayoutStore.getState().setPosition('left')).not.toThrow()
    expect(useWorkspaceLayoutStore.getState().position).toBe('left')
  })

  it('公开页面没有停靠上下文，工具栏保持原位；侧边插槽尚未挂载时也不丢失内容', () => {
    const toolbar = (
      <WorkspaceToolbar className="page-tools">
        <input defaultValue="搜索词" />
      </WorkspaceToolbar>
    )
    const plain = renderToStaticMarkup(toolbar)
    expect(plain).toContain('value="搜索词"')
    expect(
      renderToStaticMarkup(
        <WorkspaceLayoutContext.Provider value={{ sidebar: true, toolbarTarget: null }}>
          {toolbar}
        </WorkspaceLayoutContext.Provider>
      )
    ).toBe(plain)
  })
})

describe('侧栏拖动宽度', () => {
  it('左右分界线按各自方向调宽，限制最窄和最宽尺寸', () => {
    expect(draggedWorkspaceSidebarWidth('left', 288, 288, 400, 1440)).toBe(400)
    expect(draggedWorkspaceSidebarWidth('right', 288, 1152, 1040, 1440)).toBe(400)
    expect(draggedWorkspaceSidebarWidth('left', 288, 288, -100, 1440)).toBe(240)
    expect(draggedWorkspaceSidebarWidth('right', 288, 1152, -100, 1440)).toBe(480)
  })

  it('小屏桌面给内容保留空间，窗口恢复时仍保留原宽度偏好', () => {
    useWorkspaceLayoutStore.getState().setSidebarWidth(460)
    expect(workspaceSidebarMaxWidth(1024)).toBe(384)
    expect(draggedWorkspaceSidebarWidth('left', 288, 288, 480, 1024)).toBe(384)
    expect(useWorkspaceLayoutStore.getState().sidebarWidth).toBe(460)
    expect(workspaceSidebarMaxWidth(1440)).toBe(480)
  })

  it('宽度在左右切换和刷新后共享，读取旧缓存使用默认宽度', async () => {
    useWorkspaceLayoutStore.getState().setSidebarWidth(360)
    useWorkspaceLayoutStore.getState().setPosition('right')
    const saved = storage.get(key)!
    useWorkspaceLayoutStore.setState({ sidebarWidth: 288 })
    storage.set(key, saved)
    await useWorkspaceLayoutStore.persist.rehydrate()
    expect(useWorkspaceLayoutStore.getState().sidebarWidth).toBe(360)
    useWorkspaceLayoutStore.getState().setPosition('left')
    expect(useWorkspaceLayoutStore.getState().sidebarWidth).toBe(360)
    storage.set(key, JSON.stringify({ state: { position: 'left' }, version: 0 }))
    await useWorkspaceLayoutStore.persist.rehydrate()
    expect(useWorkspaceLayoutStore.getState().sidebarWidth).toBe(288)
  })

  it('损坏缓存不会生成异常尺寸', () => {
    for (const value of [undefined, null, NaN, Infinity, '320', {}]) {
      expect(resolveWorkspaceSidebarWidth(value)).toBe(288)
    }
    expect(resolveWorkspaceSidebarWidth(-20)).toBe(240)
    expect(resolveWorkspaceSidebarWidth(10000)).toBe(480)
    expect(resolveWorkspaceSidebarWidth(320.6)).toBe(321)
  })
})

describe('停靠过渡', () => {
  it('没有视图过渡 API 时仍切换位置，并播放淡入降级动画', () => {
    const { animate } = stubPage()
    changeWorkspacePosition('left')
    expect(useWorkspaceLayoutStore.getState().position).toBe('left')
    expect(animate).toHaveBeenCalledOnce()
  })

  it.each([{ reduced: true }, { disabled: true }])(
    '尊重减少动态效果和动效总开关：%j',
    (settings) => {
      const start = vi.fn()
      const { animate } = stubPage({ ...settings, start })
      changeWorkspacePosition('right')
      expect(useWorkspaceLayoutStore.getState().position).toBe('right')
      expect(start).not.toHaveBeenCalled()
      expect(animate).not.toHaveBeenCalled()
    }
  )

  it('快照更新后提交布局，动画结束清理命名快照标记', async () => {
    let finish!: () => void
    const finished = new Promise<void>((resolve) => {
      finish = resolve
    })
    const start = vi.fn((update: () => void) => {
      update()
      return { ready: Promise.resolve(), finished, skipTransition: vi.fn() }
    })
    const { attributes } = stubPage({ start })
    changeWorkspacePosition('right')
    expect(attributes.has('data-workspace-transition')).toBe(true)
    expect(useWorkspaceLayoutStore.getState().position).toBe('right')
    finish()
    await finished
    expect(attributes.has('data-workspace-transition')).toBe(false)
  })

  it('快速反向切换时旧快照回调不会覆盖最后选择', async () => {
    const updates: (() => void)[] = []
    const completions: (() => void)[] = []
    const skip = vi.fn()
    const start = vi.fn((update: () => void) => {
      updates.push(update)
      return {
        ready: Promise.resolve(),
        finished: new Promise<void>((resolve) => completions.push(resolve)),
        skipTransition: skip,
      }
    })
    const { attributes } = stubPage({ start })
    changeWorkspacePosition('left')
    changeWorkspacePosition('right')
    updates[1]!()
    updates[0]!()
    expect(skip).toHaveBeenCalledOnce()
    expect(useWorkspaceLayoutStore.getState().position).toBe('right')
    completions[0]!()
    await Promise.resolve()
    expect(attributes.has('data-workspace-transition')).toBe(true)
    completions[1]!()
    await Promise.resolve()
    expect(attributes.has('data-workspace-transition')).toBe(false)
  })

  it('连续点击当前项不创建多余动画', () => {
    const start = vi.fn()
    stubPage({ start })
    changeWorkspacePosition('top')
    expect(start).not.toHaveBeenCalled()
  })
})
