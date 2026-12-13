import { useTranslation } from 'react-i18next'
import { useExperimentalFeatures } from '@/contexts/ExperimentalFeaturesContext'

/** 动效插件自身的开关就是总开关，面板只解释效果与系统限制。 */
export function MotionPluginSettings() {
  const { t } = useTranslation('settings')
  const { motion } = useExperimentalFeatures()
  return (
    <div className="text-sm text-muted-foreground space-y-2">
      <p>{t('motion.enabledHint')}</p>
      {motion.reducedMotion && <p>{t('motion.reducedMotion')}</p>}
    </div>
  )
}
