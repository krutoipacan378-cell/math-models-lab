import type { ComponentType } from 'react'

export type ModelType = 'stochastic' | 'dynamic' | 'analytic'
export type CategoryId = 'terminal' | 'montecarlo' | 'finance' | 'dynamics' | 'markov' | 'stats' | 'games' | 'optimization' | 'gallery'

export type ParamValue = number | string | boolean
export type Params = Record<string, ParamValue>

/** Справка «Подробнее» к параметру. В formula параметр выделяется макросом \hl{...}. */
export type ParamDetails = { simple: string; increase: string; decrease: string; range: string; example: string; formula?: string }
type Base = { key: string; label: string; hint?: string; details?: ParamDetails; /** не показывать в панели (редактируется внутри View) */ hidden?: boolean; /** показывать только при условии */ showIf?: (p: Params) => boolean }
export type ParamSpec =
  | (Base & { kind: 'number'; min: number; max: number; step?: number; default: number; unit?: string; log?: boolean; integer?: boolean })
  | (Base & { kind: 'select'; options: { value: string; label: string }[]; default: string })
  | (Base & { kind: 'boolean'; default: boolean })
  | (Base & { kind: 'text'; default: string; placeholder?: string; multiline?: boolean })

export type Preset = { name: string; params: Params; note?: string }

export type Explanation = {
  /** Что моделируем */
  what: string
  /** Ключевые формулы в TeX */
  formulas: { tex: string; caption?: string }[]
  /** Что смотреть на графике */
  watch: string
  /** Где применяется */
  applications: string
}

export type ViewProps<P extends Params = Params> = {
  params: P
  setParam: (key: string, value: ParamValue) => void
  setParams: (patch: Partial<P>) => void
  model: ModelDef<P>
}

export type PreviewFn = (ctx: CanvasRenderingContext2D, w: number, h: number, color: string, fg: string) => void

/**
 * Единый интерфейс модели. Чистые вычисления лежат в соседнем *.compute.ts
 * (их исполняет Web Worker), а этот объект описывает параметры, UI и объяснение.
 */
export interface ModelDef<P extends Params = Params> {
  id: string
  name: string
  category: CategoryId
  type: ModelType
  /** Короткое описание для карточки */
  summary: string
  /** Порядок внутри категории */
  order?: number
  paramsSchema: ParamSpec[]
  presets: Preset[]
  /** Синхронное лёгкое вычисление (опционально). Тяжёлое — через worker-задачи в *.compute.ts */
  compute?: (params: P) => unknown
  /** Точный ответ для сравнения (если есть) */
  exactAnswer?: (params: P) => number | null
  explanation: Explanation
  View: ComponentType<ViewProps<P>>
  preview?: PreviewFn
}

export function defineModel<P extends Params>(m: ModelDef<P>): ModelDef<P> {
  return m
}

export function defaultParams(schema: ParamSpec[]): Params {
  const p: Params = {}
  for (const s of schema) p[s.key] = s.default
  return p
}
