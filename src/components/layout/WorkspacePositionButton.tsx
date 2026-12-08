import { PanelLeft, PanelRight, PanelTop } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { DropdownMenu } from '@/components/common/DropdownMenu'
import { changeWorkspacePosition } from '@/lib/workspace-transition'
import { useWorkspaceLayoutStore, WORKSPACE_POSITIONS } from '@/stores/workspaceLayoutStore'

const POSITION_ICONS = { top: PanelTop, left: PanelLeft, right: PanelRight }

export function WorkspacePositionButton() {
  const { t } = useTranslation('common')
  const position = useWorkspaceLayoutStore((state) => state.position)
  const Icon = POSITION_ICONS[position]
  return (
    <div className="workspace-position-control hidden lg:block">
      <DropdownMenu
        liquidGlass
        align={position === 'left' ? 'left' : 'right'}
        trigger={
          <button
            type="button"
            className="btn btn-sm btn-ghost inline-flex h-11 w-11 min-h-11 min-w-11 items-center justify-center p-2"
            title={t('workspace.positionHint', { position: t(`workspace.${position}`) })}
            aria-label={t('workspace.position')}
            aria-haspopup="menu"
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
          </button>
        }
        items={WORKSPACE_POSITIONS.map((value) => {
          const PositionIcon = POSITION_ICONS[value]
          return {
            label: t(`workspace.${value}`),
            icon: <PositionIcon className="h-4 w-4" aria-hidden="true" />,
            selected: value === position,
            onClick: () => changeWorkspacePosition(value),
          }
        })}
      />
    </div>
  )
}
