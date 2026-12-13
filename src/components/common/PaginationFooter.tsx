import { useTranslation } from 'react-i18next'

interface PaginationFooterProps {
  hasMore: boolean
  isLoading: boolean
  onLoadMore: () => void
  currentCount: number
  totalLoaded: number
}

export function PaginationFooter({
  hasMore,
  isLoading,
  onLoadMore,
  currentCount,
  totalLoaded,
}: PaginationFooterProps) {
  const { t } = useTranslation('common')

  if (!hasMore && currentCount === 0) {
    return null
  }

  return (
    <div className="card text-center py-6 mt-6">
      <div className="text-sm text-base-content/60">
        {t('pagination.total', { count: totalLoaded })}
      </div>

      {/* 加载更多按钮 */}
      {hasMore && (
        <button
          onClick={onLoadMore}
          disabled={isLoading}
          className="btn btn-primary mt-4"
        >
          {isLoading ? (
            <>
              <span className="loading loading-spinner loading-sm"></span>
              {t('status.loading')}
            </>
          ) : (
            t('button.loadMore')
          )}
        </button>
      )}
    </div>
  )
}
