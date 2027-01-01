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
  const home = cat.id === 'terminal' ? '#/terminal' : '#/models'

  return (
    <div className="page-dense">
      <div className="mb-5">
        <p className="caps"><a href={home} className="hover:text-fg">{cat.id === 'terminal' ? 'Терминал' : 'Модели'}</a>{cat.id !== 'terminal' && <span className="text-fg-3">, {cat.name}</span>}</p>
        <h1 className="mt-3 text-[34px] leading-[1.08] text-fg md:text-[48px]">{model.name}</h1>
        <p className={'mt-2 leading-relaxed text-fg-2 ' + (cat.id === 'terminal' ? 'max-w-[130ch] text-[15px]' : 'max-w-[85ch] text-[17px]')}>{model.summary} <em className="text-fg-3">Тип: {TYPE_LABEL[model.type]}.</em></p>
        {REAL.has(model.id) && params.mode !== 'demo' && params.mode !== 'model' && <div className="mt-3"><RefreshButton onRun={() => { const a = model.id === 'asset-analysis' ? assetById(String(params.profile)) : undefined; void refreshNews(a?.id, a?.q) }} /></div>}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="lg:sticky lg:top-[88px] lg:max-h-[calc(100vh-104px)] lg:self-start lg:overflow-y-auto">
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
