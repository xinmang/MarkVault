import { DndContext, DragOverlay, closestCenter } from '@dnd-kit/core'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/tab-groups/EmptyState'
import { PinnedItemsSection } from '@/components/tab-groups/PinnedItemsSection'
import { TabGroupHeader } from '@/components/tab-groups/TabGroupHeader'
import { TabItemList } from '@/components/tab-groups/TabItemList'
import type { TabGroup } from '@/lib/types'
import { TabLayoutSlot } from '@/plugins/BuiltinView'
import { groupHeaderProps, groupItemListProps, type TabGroupsGridProps } from './tabGroupProps'

function renderGroupCard(props: TabGroupsGridProps, group: TabGroup) {
  return (
    <div
      key={group.id}
      className="card border-l-[3px] border-l-primary p-6 hover:shadow-xl transition-all duration-200"
    >
      <TabGroupHeader {...groupHeaderProps(props, group)} />

      {group.items && group.items.length > 0 && (
        <TabItemList {...groupItemListProps(props, group)} />
      )}
    </div>
  )
}

export function TabGroupsGrid(props: TabGroupsGridProps) {
  const {
    tabGroups,
    filteredTabGroups,
    sortedGroups,
    searchQuery,
    activeId,
    sensors,
    onDragStart,
    onDragEnd,
    layout = 'default',
    LayoutView,
  } = props

  if (tabGroups.length === 0) {
    return <EmptyState isSearching={false} searchQuery="" />
  }

  if (filteredTabGroups.length === 0) {
    return <EmptyState isSearching={true} searchQuery={searchQuery} />
  }

  return (
    <>
      {!searchQuery && sortedGroups.length > 0 && (
        <PinnedItemsSection
          tabGroups={sortedGroups}
          onUnpin={(groupId, itemId) => props.onTogglePin(groupId, itemId, true)}
        />
      )}

      {sortedGroups.length > 0 && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
        >
          {/* 版式自带的排列优先，不请求被覆盖的布局。 */}
          <TabLayoutSlot name={LayoutView || layout === 'default' ? undefined : layout}>
            {(PluginView) => {
              const View = LayoutView ?? PluginView
              if (!View) return <GroupCards {...props} />
              // 插件布局不按文件夹分节，由布局自行标注文件夹名。
              return (
                <View {...props} groups={sortedGroups.filter((group) => group.is_folder !== 1)} />
              )
            }}
          </TabLayoutSlot>

          <DragOverlay>
            {activeId ? (
              <div
                className="bg-card border-2 border-primary rounded shadow-xl cursor-grabbing p-3 opacity-95"
                style={{ transform: 'scale(1.05)' }}
              >
                {(() => {
                  for (const group of tabGroups) {
                    const item = group.items?.find((entry) => entry.id === activeId)
                    if (item) {
                      return (
                        <div className="flex items-center gap-3">
                          <div className="w-4 h-4 rounded bg-primary/20 flex-shrink-0" />
                          <span className="text-sm font-medium text-foreground truncate max-w-[300px]">
                            {item.title}
                          </span>
                        </div>
                      )
                    }
                  }
                  return null
                })()}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
    </>
  )
}

function GroupCards(props: TabGroupsGridProps) {
  const { t } = useTranslation('tabGroups')
  const { sortedGroups, selectedGroupId } = props
  if (selectedGroupId) {
    return (
      <div className="grid grid-cols-1 gap-6">
        {sortedGroups
          .filter((group) => group.is_folder !== 1)
          .map((group) => renderGroupCard(props, group))}
      </div>
    )
  }

  const groupsByParent = new Map<string | null, TabGroup[]>()
  for (const group of sortedGroups) {
    const parent = group.parent_id || null
    const siblings = groupsByParent.get(parent) ?? []
    siblings.push(group)
    groupsByParent.set(parent, siblings)
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      {groupsByParent.get(null)?.map((group) => {
        if (group.is_folder !== 1) return renderGroupCard(props, group)
        const children = groupsByParent.get(group.id)
        if (!children?.length) return null
        return (
          <div key={`folder-${group.id}`} className="mt-6 first:mt-0">
            <h2 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
              <span>📁</span>
              <span>{group.title}</span>
              <span className="text-sm text-muted-foreground">
                {t('header.tabCount', {
                  count: children.reduce((sum, entry) => sum + (entry.item_count || 0), 0),
                })}
              </span>
            </h2>
            <div className="space-y-6">
              {children.map((childGroup) => renderGroupCard(props, childGroup))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
