import type { ReactNode } from 'react'
import { logger } from '@/lib/logger'
import { BuiltinBoundary } from './BuiltinBoundary'
import type { BuiltinId } from './builtins'

interface VisualBoundaryProps {
  id: BuiltinId
  children: ReactNode
  onError?: () => void
}

/** 仅包裹可选装饰。等待或失败时保留页面原有内容和控件的 CSS 外观。 */
export function VisualBoundary({ id, children, onError }: VisualBoundaryProps) {
  return (
    <BuiltinBoundary
      loading={null}
      fallback={() => null}
      onError={(error) => {
        logger.error('内置视觉效果不可用', `markvault.${id}`, error)
        onError?.()
      }}
    >
      {children}
    </BuiltinBoundary>
  )
}
