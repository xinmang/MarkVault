import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { Check } from 'lucide-react'
import { Z_INDEX } from '@/lib/constants/z-index'
import { useGlassMenu } from '../../../plugins/builtin/liquid-glass/useGlassMenu'

export interface MenuItem {
  label: string
  icon?: React.ReactNode
  onClick: () => void
  danger?: boolean
  disabled?: boolean
  divider?: boolean // 在此项之前显示分隔线
  /** 单选菜单用：传入布尔值后该项按单选项呈现，true 表示当前项（主色文字，右侧带选中标记） */
  selected?: boolean
}

interface DropdownMenuProps {
  trigger: React.ReactNode
  items: MenuItem[]
  align?: 'left' | 'right'
  liquidGlass?: boolean
  /** 浮动窗口中的菜单可提高层级，默认仍使用全局下拉层级。 */
  zIndex?: number
}

const glassCanvasStyle = {
  position: 'absolute',
  zIndex: -1,
  maxWidth: 'none',
  width: 0,
  height: 0,
  pointerEvents: 'none',
} as const

export function DropdownMenu({
  trigger,
  items,
  align = 'right',
  liquidGlass = false,
  zIndex = Z_INDEX.DROPDOWN,
}: DropdownMenuProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [isClosing, setIsClosing] = useState(false)
  const triggerRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const present = isOpen || isClosing
  const glass = useGlassMenu(liquidGlass, present)

  const close = useCallback(() => {
    if (menuRef.current?.contains(document.activeElement)) {
      triggerRef.current
        ?.querySelector<HTMLElement>('button, a[href], [tabindex]')
        ?.focus({ preventScroll: true })
    }
    setIsClosing(Boolean(menuRef.current?.hasAttribute('data-glass-active')))
    setIsOpen(false)
  }, [])

  // 首帧就给玻璃引擎正确的菜单边界，菜单仍贴着触发器并避开屏幕边缘。
  useLayoutEffect(() => {
    const panel = menuRef.current
    const anchor = triggerRef.current
    if (!isOpen || !panel || !anchor) return
    const place = () => {
      const rect = anchor.getBoundingClientRect()
      const width = panel.offsetWidth
      const height = panel.offsetHeight
      const gap = 4
      const padding = 10
      const below = rect.bottom + gap
      const above = rect.top - height - gap
      const opensAbove = below + height > window.innerHeight - padding && above >= padding
      const top = opensAbove
        ? above
        : Math.max(padding, Math.min(below, window.innerHeight - height - padding))
      const x = align === 'left' ? rect.left : rect.right - width
      panel.style.top = `${top}px`
      panel.style.left = `${Math.max(padding, Math.min(x, window.innerWidth - width - padding))}px`
      panel.dataset.side = opensAbove ? 'top' : 'bottom'
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [isOpen, align])

  useEffect(() => {
    if (!isClosing) return
    const hold = glass.hold.current
    const finish = () => setIsClosing(false)
    hold?.addEventListener('animationend', finish)
    // 失去 WebGL 上下文或切换动效设置时，收尾也会完成。
    const timeout = window.setTimeout(finish, glass.active ? 900 : 0)
    return () => {
      hold?.removeEventListener('animationend', finish)
      window.clearTimeout(timeout)
    }
  }, [isClosing, glass.active, glass.hold])

  // 点击外部关闭
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        triggerRef.current &&
        !triggerRef.current.contains(event.target as Node) &&
        menuRef.current &&
        !menuRef.current.contains(event.target as Node)
      ) {
        close()
      }
    }

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen, close])

  // 与选择菜单项一样，Escape 会把焦点还给触发按钮。
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      close()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, close])

  const control = isValidElement<{ 'aria-expanded'?: boolean }>(trigger)
    ? cloneElement(trigger, { 'aria-expanded': isOpen })
    : trigger

  return (
    <>
      <div
        ref={triggerRef}
        className={glass.appearance ? 'lg-menu-anchor' : undefined}
        onClick={() => {
          if (isOpen) close()
          else {
            setIsClosing(false)
            setIsOpen(true)
          }
        }}
      >
        {glass.active && <canvas aria-hidden="true" ref={glass.anchor} style={glassCanvasStyle} />}
        {control}
      </div>

      {present &&
        createPortal(
          <DropdownMenuPanel
            panelRef={menuRef}
            items={items}
            onClose={close}
            closing={isClosing}
            glass={glass.active}
            decoration={
              glass.active && (
                <>
                  <canvas aria-hidden="true" ref={glass.panel} style={glassCanvasStyle} />
                  <span aria-hidden="true" ref={glass.hold} data-glass-hold="" />
                  <span aria-hidden="true" ref={glass.shadow} className="lg-menu-shadow" />
                </>
              )
            }
            style={{
              zIndex,
              backgroundColor: 'var(--card)',
              borderColor: 'var(--border)',
            }}
          />,
          document.body
        )}
    </>
  )
}

interface DropdownMenuPanelProps {
  items: MenuItem[]
  /** 点击可用的菜单项后调用 */
  onClose: () => void
  style?: React.CSSProperties
  panelRef?: React.Ref<HTMLDivElement>
  glass?: boolean
  closing?: boolean
  decoration?: React.ReactNode
}

/** 菜单面板本身。与定位、开合逻辑分开，不依赖浏览器环境，便于单独渲染和测试。 */
export function DropdownMenuPanel({
  items,
  onClose,
  style,
  panelRef,
  glass,
  closing,
  decoration,
}: DropdownMenuPanelProps) {
  const contents = items.map((item, index) => (
    <div key={index} role="none">
      {item.divider && index > 0 && <div role="separator" className="my-1 h-px bg-border" />}
      <button
        type="button"
        role={item.selected === undefined ? 'menuitem' : 'menuitemradio'}
        aria-checked={item.selected}
        tabIndex={closing ? -1 : undefined}
        data-glass-item={glass ? '' : undefined}
        style={glass ? ({ '--glass-i': index } as React.CSSProperties) : undefined}
        onClick={() => {
          if (!item.disabled) {
            item.onClick()
            onClose()
          }
        }}
        disabled={item.disabled}
        className={`w-full flex items-center gap-3 px-4 py-2 text-sm text-left transition-colors ${
          item.danger
            ? 'text-destructive hover:bg-destructive/10'
            : item.selected
              ? 'text-primary hover:bg-muted'
              : 'text-foreground hover:bg-muted'
        } ${item.disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        {item.icon && <span className="flex-shrink-0">{item.icon}</span>}
        <span className="flex-1">{item.label}</span>
        {item.selected && <Check className="w-4 h-4 flex-shrink-0" aria-hidden="true" />}
      </button>
    </div>
  ))

  return (
    <div
      ref={panelRef}
      role={glass ? undefined : 'menu'}
      aria-hidden={closing || undefined}
      data-glass-popup={glass ? '' : undefined}
      data-glass-skip={glass ? '' : undefined}
      data-open={glass && !closing ? '' : undefined}
      data-ending-style={closing ? '' : undefined}
      className="vibehub-popover fixed w-56 rounded shadow-2xl border py-1"
      style={style}
    >
      {decoration}
      {glass ? (
        <div role="menu" data-glass-list="">
          {contents}
        </div>
      ) : (
        contents
      )}
    </div>
  )
}
