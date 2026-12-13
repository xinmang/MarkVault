import { useEffect } from 'react'

/**
 * 液态玻璃主题动效里需要脚本配合的两件事。
 *
 * 退场：React 卸载对话框、菜单和通知是瞬间的，没有机会播放收起动画。
 * 这里监听节点移除，在原位放回一份不可交互的副本（data-lg-ghost），
 * 由 motion.css 播放下沉、淡出，结束后清掉副本。组件本身不需要改动。
 *
 * 取景：内容块入场时带位移，块里的 WebGL 玻璃在位移途中取的景会偏一点，
 * 入场动画结束时通知它们重新测量。
 */

type GhostKind = 'layer' | 'pop' | 'toast'

const TOAST = '.vibehub-toast'
const POPOVER = [
  '.color-theme-menu',
  // 带 data-glass-popup 的菜单由玻璃引擎自己收起
  '.vibehub-popover:not([data-glass-popup])',
  '.lg-batch-tag-menu',
  '.page-speed__panel',
  '.settings-mobile-menu',
  '[role="listbox"].absolute',
  '.absolute.top-full.rounded-lg.border',
].join(',')
const LAYER = '.lg-dialog-backdrop, .vibehub-modal-layer, .fixed.inset-0'

/** 这些入场动画带位移，结束后玻璃需要重新取景。 */
const MOVING = /^lg-(enter-(block|item|chip|side)|item-(rise|scale)|dialog-rise|drawer-in|bar-rise)$/

/** 副本最多保留这么久；标签页在后台时动画不会结束，靠它兜底。 */
const GHOST_LIFETIME = 700

let watchers = 0
let stop: (() => void) | null = null

function ghostKind(node: Element): GhostKind | null {
  if (node.hasAttribute('data-lg-ghost')) return null
  if (node.matches(TOAST)) return 'toast'
  if (node.matches(POPOVER)) return 'pop'
  if (node.matches(LAYER)) return 'layer'
  return null
}

function start(): () => void {
  // 测试环境和很旧的浏览器没有 Web Animations，直接保持原来的瞬间卸载。
  if (typeof MutationObserver === 'undefined' || typeof Element.prototype.getAnimations !== 'function') {
    return () => {}
  }

  // 节点离开文档后读不到滚动位置，滚动发生时先记下来。
  const scrolls = new WeakMap<Element, [number, number]>()
  const ghosts = new Set<HTMLElement>()

  const onScroll = (event: Event) => {
    const box = event.target
    if (box instanceof Element) scrolls.set(box, [box.scrollLeft, box.scrollTop])
  }

  const onAnimationEnd = (event: AnimationEvent) => {
    if (!MOVING.test(event.animationName) || !(event.target instanceof Element)) return
    for (const canvas of event.target.querySelectorAll('canvas')) {
      canvas.parentElement?.dispatchEvent(new Event('glass-measure'))
    }
  }

  const leave = (node: HTMLElement, parent: Node, next: Node | null, kind: GhostKind) => {
    const copy = node.cloneNode(true) as HTMLElement
    const originals = [node, ...node.querySelectorAll<HTMLElement>('*')]
    const copies = [copy, ...copy.querySelectorAll<HTMLElement>('*')]
    const scrolled: Array<[HTMLElement, number, number]> = []

    originals.forEach((original, index) => {
      const twin = copies[index]
      if (!twin) return
      const position = scrolls.get(original)
      if (position && (position[0] || position[1])) scrolled.push([twin, position[0], position[1]])

      // 克隆只带属性，补上用户已经输入的内容，淡出时表单不会突然变空。
      if (original instanceof HTMLInputElement && twin instanceof HTMLInputElement) {
        // 同名单选框会互斥，副本不能影响页面上真正的那一组。
        twin.removeAttribute('name')
        if (original.type !== 'file') twin.value = original.value
        twin.checked = original.checked
      } else if (original instanceof HTMLTextAreaElement && twin instanceof HTMLTextAreaElement) {
        twin.value = original.value
      } else if (original instanceof HTMLSelectElement && twin instanceof HTMLSelectElement) {
        twin.selectedIndex = original.selectedIndex
      }

      // WebGL 画布克隆出来是空的：去掉就绪标记，露出 CSS 备用玻璃。
      twin.removeAttribute('data-glass-ready')
      twin.removeAttribute('data-glass-active')
      // SVG 内部靠 id 引用渐变，保留；其余 id 去掉，避免和重新打开的同一个浮层重复。
      if (twin instanceof HTMLElement) twin.removeAttribute('id')
    })

    for (const canvas of copy.querySelectorAll('canvas')) canvas.remove()
    // 嵌入内容插回文档会重新加载，副本里只留下外框。
    for (const media of copy.querySelectorAll('iframe, video, audio, object, embed')) {
      media.removeAttribute('src')
      media.removeAttribute('srcdoc')
      media.removeAttribute('data')
      media.removeAttribute('autoplay')
    }

    copy.setAttribute('data-lg-ghost', kind)
    copy.setAttribute('data-glass-skip', '')
    copy.setAttribute('aria-hidden', 'true')
    copy.inert = true

    parent.insertBefore(copy, next && next.parentNode === parent ? next : null)
    ghosts.add(copy)
    for (const [box, left, top] of scrolled) {
      box.scrollLeft = left
      box.scrollTop = top
    }

    let timer = 0
    const remove = () => {
      window.clearTimeout(timer)
      ghosts.delete(copy)
      copy.remove()
    }
    const running = copy.getAnimations({ subtree: true })
    // 没有命中任何退场规则（例如主题刚被切走）：不留副本。
    if (running.length === 0) {
      remove()
      return
    }
    timer = window.setTimeout(remove, GHOST_LIFETIME)
    void Promise.allSettled(running.map((animation) => animation.finished)).then(remove)
  }

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      const parent = record.target
      if (!parent.isConnected) continue
      for (const node of record.removedNodes) {
        // 仍在文档里说明只是被移动了位置。
        if (!(node instanceof HTMLElement) || node.isConnected) continue
        const kind = ghostKind(node)
        if (kind) leave(node, parent, record.nextSibling, kind)
      }
    }
  })

  observer.observe(document.body, { childList: true, subtree: true })
  document.addEventListener('scroll', onScroll, { capture: true, passive: true })
  document.addEventListener('animationend', onAnimationEnd, true)

  return () => {
    observer.disconnect()
    document.removeEventListener('scroll', onScroll, { capture: true })
    document.removeEventListener('animationend', onAnimationEnd, true)
    for (const ghost of [...ghosts]) ghost.remove()
    ghosts.clear()
  }
}

/** 开启玻璃动效的脚本部分；多处调用只挂一组监听，返回值用于停止。 */
function watchGlassMotion(): () => void {
  if (watchers === 0) stop = start()
  watchers += 1
  let released = false
  return () => {
    if (released) return
    released = true
    watchers -= 1
    if (watchers === 0) {
      stop?.()
      stop = null
    }
  }
}

/** 玻璃材质由同步样式提供，浮层动效按需挂载。 */
export default function GlassMotion() {
  useEffect(watchGlassMotion, [])
  return null
}
