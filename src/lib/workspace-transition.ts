import { flushSync } from 'react-dom'
import { useWorkspaceLayoutStore, type WorkspacePosition } from '@/stores/workspaceLayoutStore'

let activeTransition: ViewTransition | undefined
let requestId = 0

/** 同步截取布局变化，列表、滚动位置和页面筛选状态不重新初始化。 */
export function changeWorkspacePosition(position: WorkspacePosition): void {
  const currentRequest = ++requestId
  activeTransition?.skipTransition()
  activeTransition = undefined
  const root = document.documentElement
  root.removeAttribute('data-workspace-transition')
  if (useWorkspaceLayoutStore.getState().position === position) return
  const apply = () => {
    // 被后一次选择替代的旧快照回调不再覆盖最新选择。
    if (currentRequest === requestId)
      flushSync(() => useWorkspaceLayoutStore.getState().setPosition(position))
  }
  const reduced =
    root.getAttribute('data-motion') === 'off' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  if (reduced) {
    apply()
    return
  }

  if (typeof document.startViewTransition !== 'function') {
    apply()
    // 旧浏览器用淡入柔化重排，不变换内容区的定位坐标系。
    document
      .querySelectorAll<HTMLElement>(
        '.workspace-shell > .shell-header, .workspace-shell > .app-main'
      )
      .forEach((element) =>
        element.animate?.([{ opacity: 0.35 }, { opacity: 1 }], {
          duration: 260,
          easing: 'ease-out',
        })
      )
    return
  }

  root.setAttribute('data-workspace-transition', '')
  const transition = document.startViewTransition(apply)
  activeTransition = transition
  void transition.ready.catch(() => {
    /* 隐藏页面或被新过渡替代时仍提交布局 */
  })
  const cleanup = () => {
    if (activeTransition !== transition) return
    activeTransition = undefined
    root.removeAttribute('data-workspace-transition')
  }
  void transition.finished.then(cleanup, cleanup)
}
