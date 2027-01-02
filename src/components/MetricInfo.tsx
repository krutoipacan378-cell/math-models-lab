import katex from 'katex'
import { useMemo, type ReactNode } from 'react'
import { METRICS, type MetricDoc } from '../details/metrics'
import { InfoPop, PopRow } from './Info'

function Tex({ tex }: { tex: string }) {
  const html = useMemo(() => katex.renderToString(tex, { displayMode: true, throwOnError: false, strict: false }), [tex])
  return <div className="overflow-x-auto" dangerouslySetInnerHTML={{ __html: html }} />
}

/** Значок у метрики: «Что это», «Хорошо / плохо», «Как читать на практике». Ключ — из src/details/metrics.ts. */
export function MetricInfo({ k, doc, title }: { k?: string; doc?: MetricDoc; title?: string }) {
  const d = doc ?? (k ? METRICS[k] : undefined)
  if (!d) { if (import.meta.env.DEV && k) console.warn('[MetricInfo] нет описания', k); return null }
  const t = title ?? d.title
  return (
    <InfoPop title={t} aria={'Что это: ' + t} hint="Что это?" metric={k} className="ml-1">
      <PopRow k="Что это" v={<span className="text-fg">{d.what}</span>} />
      <PopRow plate k="Хорошо / плохо" v={d.good} />
      <PopRow k="Как читать на практике" v={d.read} />
      {d.formula && <div className="ipop-plate"><div className="ipop-k">Формула</div><Tex tex={d.formula} /></div>}
    </InfoPop>
  )
}

/** Подпись метрики со значком. */
export const ML = ({ k, children }: { k: string; children: ReactNode }) => <span className="inline-flex items-center">{children}<MetricInfo k={k} /></span>
