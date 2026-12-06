import type { ModelDef, ParamDetails } from '../models/types'
import { TERMINAL } from './terminal'
import { MONTECARLO } from './montecarlo'
import { FINANCE } from './finance'
import { DYNAMICS } from './dynamics'
import { MARKOV, STATS } from './markov-stats'
import { GAMES, OPTIMIZATION } from './games-opt'

/** Справки «Подробнее» для параметров существующих моделей: modelId → key → details. */
export const DETAILS: Record<string, Record<string, ParamDetails>> = { ...TERMINAL, ...MONTECARLO, ...FINANCE, ...DYNAMICS, ...MARKOV, ...STATS, ...GAMES, ...OPTIMIZATION }

/** Подставляет справки в paramsSchema (если модель не задала свои). */
export function attachDetails(m: ModelDef<any>) {
  for (const s of m.paramsSchema) if (!s.details) s.details = DETAILS[m.id]?.[s.key]
  return m
}
