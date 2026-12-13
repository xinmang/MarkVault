import { Component, Suspense, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

interface BoundaryProps {
  children: ReactNode
  loading?: ReactNode
  fallback: () => ReactNode
  onError: (error: Error) => void
}

/** 按插件隔离下载和渲染错误，回退内容由所在页面或面板提供。 */
export class BuiltinBoundary extends Component<BoundaryProps> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error) {
    this.props.onError(error)
  }

  render() {
    if (this.state.failed) return this.props.fallback()
    const { loading = <BuiltinLoading />, children } = this.props
    return <Suspense fallback={loading}>{children}</Suspense>
  }
}

export function BuiltinLoading() {
  const { t } = useTranslation('common')
  return (
    <div role="status" className="p-6 text-center text-sm text-muted-foreground">
      {t('status.loading')}
    </div>
  )
}
