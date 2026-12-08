import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ListPlus } from 'lucide-react'
import { SettingsSection } from './SettingsSection'
import { SettingsField } from './SettingsField'

export interface BookmarkLoadingSettingsProps {
  bookmarkInitialCount: number
  bookmarkPageSize: number
  bookmarkExpiryMinutes: number
  onBookmarkInitialCountChange: (count: number) => void
  onBookmarkPageSizeChange: (count: number) => void
  onBookmarkExpiryMinutesChange: (minutes: number) => void
}

interface NumberSettingProps {
  id: string
  label: string
  hint?: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}

export function NumberSetting({
  id,
  label,
  hint,
  value,
  min,
  max,
  onChange,
}: NumberSettingProps) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const valid =
    draft.trim() !== '' &&
    Number.isInteger(Number(draft)) &&
    Number(draft) >= min &&
    Number(draft) <= max

  return (
    <SettingsField id={id} label={label} hint={hint}>
      <div className="settings-number-control flex flex-wrap items-center gap-2">
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          value={draft}
          aria-describedby={hint ? `${id}-hint` : undefined}
          aria-invalid={!valid}
          onChange={(event) => {
            const next = event.target.value
            setDraft(next)
            const number = Number(next)
            if (next.trim() !== '' && Number.isInteger(number) && number >= min && number <= max) {
              onChange(number)
            }
          }}
          onBlur={() => setDraft(String(value))}
          className="settings-number-input input min-h-11 w-24 text-center"
        />
      </div>
    </SettingsField>
  )
}

export function BookmarkLoadingSettings({
  bookmarkInitialCount,
  bookmarkPageSize,
  bookmarkExpiryMinutes,
  onBookmarkInitialCountChange,
  onBookmarkPageSizeChange,
  onBookmarkExpiryMinutesChange,
}: BookmarkLoadingSettingsProps) {
  const { t } = useTranslation('settings')
  return (
    <SettingsSection icon={ListPlus} title={t('automation.bookmarkLoading.title')}>
      <div className="space-y-5 rounded-lg border border-border bg-card p-4">
        <NumberSetting
          id="bookmark-initial-count"
          label={t('automation.bookmarkLoading.initialCount')}
          value={bookmarkInitialCount}
          min={1}
          max={200}
          onChange={onBookmarkInitialCountChange}
        />
        <NumberSetting
          id="bookmark-page-size"
          label={t('automation.bookmarkLoading.pageSize')}
          value={bookmarkPageSize}
          min={1}
          max={200}
          onChange={onBookmarkPageSizeChange}
        />
        <NumberSetting
          id="bookmark-expiry-minutes"
          label={t('automation.bookmarkLoading.expiryMinutes')}
          hint={t('automation.bookmarkLoading.expiryHint')}
          value={bookmarkExpiryMinutes}
          min={0}
          max={1440}
          onChange={onBookmarkExpiryMinutesChange}
        />
      </div>
    </SettingsSection>
  )
}
