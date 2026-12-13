import { createPortal } from 'react-dom'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import { usePlugins } from '@/plugins/context'
import { localizedText } from '@/plugins/localize'
import { isPluginRunning } from '@/plugins/navigation'
import { SandboxPanel } from '@/plugins/SandboxPanel'

/** 运行地址只挂载明确指定的贡献，不回退到配置编辑器或同插件的其他页面。 */
export default function PluginRuntimePage() {
  const { pluginId, '*': contributionId } = useParams()
  const { directory, safe, ready } = usePlugins()
  const { t, i18n } = useTranslation('plugins')
  const plugin = directory?.plugins.find(
    (item) => item.manifest.id === pluginId && item.origin !== 'builtin'
  )
  const contribution = plugin?.manifest.contributes.find(
    (item) =>
      item.id === contributionId && ['action', 'page', 'panel', 'background'].includes(item.kind)
  )
  const canvas =
    !safe &&
    ready &&
    isPluginRunning(plugin) &&
    contribution?.kind === 'background' &&
    Boolean(contribution.entry)
  const back = plugin ? '/plugins/' + plugin.manifest.id : '/plugins'
  const content = (
    <main className={canvas ? 'plugin-canvas' : 'max-w-5xl mx-auto p-5 space-y-4'}>
      <Link
        className="inline-flex items-center gap-2 text-primary"
        to={back + (safe ? '?safe=1' : '')}
      >
        <ArrowLeft size={14} aria-hidden="true" />
        {t(plugin ? 'backToPlugin' : 'title')}
      </Link>
      {safe ? (
        <p role="status">{t('safeNotice')}</p>
      ) : !ready || !directory ? (
        <p role="status">{t('loading')}</p>
      ) : !plugin || !isPluginRunning(plugin) || !contribution?.entry ? (
        <p role="alert">{t('entryUnavailable')}</p>
      ) : (
        <>
          <h1 className="text-2xl font-bold">{localizedText(contribution.title, i18n.language)}</h1>
          <SandboxPanel
            key={plugin.manifest.id + '/' + contribution.id + '/' + plugin.revision}
            display={canvas ? 'canvas' : 'panel'}
            plugin={plugin}
            entry={contribution.entry}
          />
        </>
      )}
    </main>
  )
  return canvas && typeof document !== 'undefined' ? createPortal(content, document.body) : content
}
