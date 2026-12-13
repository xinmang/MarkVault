import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { logger } from '@/lib/logger'
import { BuiltinBoundary } from '@/plugins/BuiltinBoundary'

/** 只有首次渲染成功后才保留表单，下载期间收起会直接卸载等待中的内容。 */
function PanelContent({
  onReady,
  children,
}: {
  onReady: (ready: boolean) => void
  children: ReactNode
}) {
  useEffect(() => onReady(true), [onReady])
  return children
}

interface FeaturePanelProps {
  id: string
  name: string
  expanded: boolean
  children: ReactNode
}

export function FeaturePanel({ id, name, expanded, children }: FeaturePanelProps) {
  const { t } = useTranslation('plugins')
  const [visited, setVisited] = useState(false)
  // 首次展开时才创建 Suspense，让路由切换立即显示加载提示并允许用户收起。
  if (!expanded && !visited) return null
  return (
    <BuiltinBoundary
      onError={(cause) => logger.error('内置插件设置面板不可用', id, cause)}
      fallback={() => (
        <p role="alert" className="text-sm text-error">
          {t('panelUnavailable', { name })}
        </p>
      )}
    >
      <PanelContent onReady={setVisited}>{children}</PanelContent>
    </BuiltinBoundary>
  )
}
