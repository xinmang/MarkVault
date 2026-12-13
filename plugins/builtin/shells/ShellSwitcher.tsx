import { useTranslation } from 'react-i18next'
import { LayoutTemplate } from 'lucide-react'
import { DropdownMenu } from '@/components/common/DropdownMenu'
import type { ShellPage } from '@/plugins/shells'
import { SHELL_ICONS } from './registry'

/** 仅展示调用方提供的版式和默认骨架，选项为空时隐藏入口。 */
export function ShellSwitcher({
  page,
  active,
  available,
  onSelect,
  className,
  disabled,
}: {
  page: ShellPage
  active: string
  available: readonly string[]
  onSelect: (name: string) => void
  className: string
  disabled?: boolean
}) {
  const { t } = useTranslation('plugins')
  if (available.length === 0) return null
  const label = t('shells.switch', { name: t(`shells.${page}.${active}.name`) })
  return (
    <DropdownMenu
      liquidGlass
      trigger={
        <button
          type="button"
          className={`workspace-shell-switcher ${page === 'tabs' ? 'tab-toolbar-action lg-feedback' : ''} ${className}`}
          data-lg-tone={page === 'tabs' ? 'neutral' : undefined}
          disabled={disabled}
          title={label}
          aria-label={label}
          aria-haspopup="menu"
        >
          <LayoutTemplate className="w-4 h-4 lg:w-5 lg:h-5" aria-hidden="true" />
          <span className="workspace-action-label">{t(`shells.${page}.${active}.name`)}</span>
        </button>
      }
      items={['default', ...available].map((name) => {
        const Icon = SHELL_ICONS[page][name]!
        return {
          label: t(`shells.${page}.${name}.name`),
          icon: <Icon className="w-4 h-4" aria-hidden="true" />,
          selected: name === active,
          disabled,
          onClick: () => onSelect(name),
        }
      })}
    />
  )
}
