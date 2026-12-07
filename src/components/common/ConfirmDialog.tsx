import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Z_INDEX } from '@/lib/constants/z-index'
import {
  LiquidGlassButton,
  LiquidGlassSurface,
} from '../../../plugins/builtin/liquid-glass/LiquidGlass'

interface ConfirmDialogProps {
  isOpen: boolean
  title?: string
  message: string
  confirmText?: string
  cancelText?: string
  type?: 'info' | 'warning' | 'error' | 'success'
  destructive?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmText,
  cancelText,
  type = 'warning',
  destructive = type === 'error',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { t } = useTranslation('common')
  const titleId = useId()
  const messageId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  // 使用翻译的默认值
  const displayTitle = title ?? t('dialog.confirmTitle')
  const displayConfirmText = confirmText ?? t('button.confirm')
  const displayCancelText = cancelText ?? t('button.cancel')

  // 初始焦点放在取消按钮，关闭后还给打开对话框的控件。
  useEffect(() => {
    if (!isOpen) return
    const previousFocus = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    cancelRef.current?.focus({ preventScroll: true })
    return () => {
      document.body.style.overflow = previousOverflow
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [isOpen])

  // ESC 键关闭
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onCancel()
      }
    }
    window.addEventListener('keydown', handleEsc)
    return () => window.removeEventListener('keydown', handleEsc)
  }, [isOpen, onCancel])

  const getTypeStyles = () => {
    switch (type) {
      case 'error':
        return {
          bg: 'bg-error/10',
          icon: 'bg-error text-error-content',
          iconRing: 'ring-error/20',
        }
      case 'warning':
        return {
          bg: 'bg-warning/10',
          icon: 'bg-warning text-warning-content',
          iconRing: 'ring-warning/20',
        }
      case 'success':
        return {
          bg: 'bg-success/10',
          icon: 'bg-success text-success-content',
          iconRing: 'ring-success/20',
        }
      default:
        return {
          bg: 'bg-info/10',
          icon: 'bg-info text-info-content',
          iconRing: 'ring-info/20',
        }
    }
  }

  if (!isOpen) return null

  const styles = getTypeStyles()

  const dialogContent = (
    <div
      className="vibehub-modal-layer fixed inset-0 flex items-center justify-center p-4 sm:p-6 animate-fade-in"
      data-glass-skip=""
      style={{ zIndex: Z_INDEX.CONFIRM_DIALOG }}
    >
      <div
        className="vibehub-modal-backdrop absolute inset-0 bg-background/80 backdrop-blur-sm"
        onClick={onCancel}
      />

      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return
          const edge = event.shiftKey ? cancelRef.current : confirmRef.current
          if (event.target !== edge) return
          event.preventDefault()
          const other = event.shiftKey ? confirmRef.current : cancelRef.current
          other?.focus()
        }}
        className="vibehub-modal-panel lg-surface lg-surface--dialog relative card rounded-2xl sm:rounded-3xl shadow-2xl border max-w-md w-full animate-scale-in p-6 sm:p-8"
        style={{ backgroundColor: 'var(--card)', borderColor: 'var(--border)' }}
      >
        <LiquidGlassSurface />
        <div className="flex justify-center mb-4 sm:mb-6">
          <div
            className={`w-14 h-14 sm:w-16 sm:h-16 rounded-xl sm:rounded-2xl ${styles.icon} ${styles.iconRing} ring-4 sm:ring-8 flex items-center justify-center shadow-lg`}
          >
            {type === 'error' && (
              <svg
                className="w-8 h-8"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                strokeWidth={2.5}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            )}
            {type === 'warning' && (
              <svg
                className="w-8 h-8"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                strokeWidth={2.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
              </svg>
            )}
            {type === 'success' && (
              <svg
                className="w-8 h-8"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                strokeWidth={2.5}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            )}
            {type === 'info' && (
              <svg
                className="w-8 h-8"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                strokeWidth={2.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            )}
          </div>
        </div>

        <div className="text-center mb-6 sm:mb-8">
          <h3 id={titleId} className="font-bold text-xl sm:text-2xl mb-2 sm:mb-3 text-foreground">
            {displayTitle}
          </h3>
          <p id={messageId} className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            {message}
          </p>
        </div>

        <div className="flex gap-2 sm:gap-3">
          <LiquidGlassButton
            ref={cancelRef}
            onClick={onCancel}
            className="btn btn-outline flex-1 min-h-[44px]"
          >
            {displayCancelText}
          </LiquidGlassButton>
          <LiquidGlassButton
            ref={confirmRef}
            tone={destructive ? 'danger' : 'primary'}
            onClick={onConfirm}
            className="btn flex-1 min-h-[44px]"
          >
            {displayConfirmText}
          </LiquidGlassButton>
        </div>
      </div>
    </div>
  )

  return createPortal(dialogContent, document.body)
}
