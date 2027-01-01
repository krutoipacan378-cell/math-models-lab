import type { ModelDef } from './types'
import { CATEGORIES } from './categories'
import { attachDetails } from '../details'

// Любой файл *.model.tsx, экспортирующий `model`, автоматически попадает в приложение.
const modules = import.meta.glob<{ model: ModelDef<any> }>('./**/*.model.tsx', { eager: true })

const catOrder = Object.fromEntries(CATEGORIES.map((c, i) => [c.id, i]))

/** Не относятся к кванту: скрыты из списка, поиска и счётчиков. Код и прямые ссылки #/m/<id> работают; вернуть — убрать id отсюда. */
export const HIDDEN = new Set(['birthday', 'logistic-map', 'lorenz', 'lotka-volterra', 'sir-seir', 'population-growth', 'pagerank', 'hawk-dove', 'tsp-annealing'])
/** Удалены насовсем (бывшая 3D-галерея): старые ссылки ведут на «Модели» с пояснением. */
export const REMOVED = new Set(['klein-bottle', 'mobius-strip', 'boy-surface', 'tesseract', 'clifford-torus', 'hopf-fibration', 'minimal-surfaces', 'dini-breather', 'seashell', 'strange-attractors', 'mandelbulb', 'mandelbrot-relief', 'chladni', 'heat-plate', 'hydrogen-orbitals', 'complex-relief', 'zeta-relief'])

const ALL: ModelDef<any>[] = Object.values(modules)
  .map((m) => m.model)
  .filter(Boolean)
  .map(attachDetails)
  .sort((a, b) => catOrder[a.category] - catOrder[b.category] || (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name))

/** Видимые модели: от них считаются все списки и счётчики. */
export const MODELS = ALL.filter((m) => !HIDDEN.has(m.id))

export const modelById = (id: string) => ALL.find((m) => m.id === id)
