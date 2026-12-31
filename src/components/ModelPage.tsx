import { useCallback, useMemo, useState, useEffect } from 'react'
import type { ModelDef, ParamValue, Params } from '../models/types'
import { defaultParams } from '../models/types'
import { categoryById, TYPE_LABEL } from '../models/categories'
import { load, save } from '../lib/storage'
import { ParamPanel } from './ParamPanel'
import { Panel } from './ui'
import { RefreshButton } from './RefreshButton'
import { refreshNews } from '../lib/news'
import { assetById } from '../lib/assets'

/** Модели на реальных рыночных данных. */
const REAL = new Set(['asset-analysis', 'backtest', 'compare', 'portfolio-risk', 'aladdin'])
import { ExplanationBlock } from './Formula'

export function ModelPage({ model }: { model: ModelDef<any> }) {
  const defaults = useMemo(() => defaultParams(model.paramsSchema), [model])
  const [params, setParamsState] = useState<Params>(() => ({ ...defaults, ...pick(load<Params>('params:' + model.id, {}), defaults) }))
  useEffect(() => { save('params:' + model.id, params) }, [model.id, params])

  const setParam = useCallback((k: string, v: ParamValue) => setParamsState((p) => ({ ...p, [k]: v })), [])
  const setParams = useCallback((patch: Partial<Params>) => setParamsState((p) => ({ ...p, ...(patch as Params) })), [])
  const cat = categoryById[model.category]
  const View = model.View

  return (
    <div className="mx-auto max-w-[1560px] px-3 py-6 md:px-7">
      <div className="mb-5">
        <div className="eyebrow mb-2 flex flex-wrap items-center gap-2 text-fg-3">
          <a href="#/" className="hover:text-fg">MML</a><span>/</span>
          <span className="inline-flex items-center gap-1.5" style={{ color: cat.color }}>{cat.short}</span><span>/</span>
          <span className="text-fg-2">{model.id}</span>
          <span className="ml-2 rounded-[3px] border border-line px-1.5 py-px tracking-[0.14em]">{TYPE_LABEL[model.type]}</span>
        </div>
        <h1 className="font-display text-[34px] leading-[1.05] text-fg md:text-[42px]">{model.name}</h1>
        <p className="mt-1.5 max-w-3xl text-[13.5px] leading-relaxed text-fg-2">{model.summary}</p>
        {REAL.has(model.id) && params.mode !== 'demo' && params.mode !== 'model' && <div className="mt-3"><RefreshButton onRun={() => { const a = model.id === 'asset-analysis' ? assetById(String(params.profile)) : undefined; void refreshNews(a?.id, a?.q) }} /></div>}
        <div className="gold-rule mt-4" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-[100px] lg:max-h-[calc(100vh-116px)] lg:self-start lg:overflow-y-auto">
          <Panel title="Параметры">
            <ParamPanel schema={model.paramsSchema} params={params} onChange={setParam}
              onReset={() => setParamsState({ ...defaults })} presets={model.presets}
              onPreset={(p) => setParamsState({ ...defaults, ...p.params })} />
          </Panel>
        </div>
        <div className="min-w-0 space-y-4">
          <View params={params} setParam={setParam} setParams={setParams} model={model} />
          <Panel title="Объяснение"><ExplanationBlock ex={model.explanation} /></Panel>
        </div>
      </div>
    </div>
  )
}

function pick(saved: Params, defaults: Params): Params {
  const out: Params = {}
  for (const k of Object.keys(defaults)) if (k in saved && typeof saved[k] === typeof defaults[k]) out[k] = saved[k]
  return out
}
