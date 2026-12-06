import type { ModelDef } from './types'
import { CATEGORIES } from './categories'
import { attachDetails } from '../details'

// Любой файл *.model.tsx, экспортирующий `model`, автоматически попадает в приложение.
const modules = import.meta.glob<{ model: ModelDef<any> }>('./**/*.model.tsx', { eager: true })

const catOrder = Object.fromEntries(CATEGORIES.map((c, i) => [c.id, i]))

export const MODELS: ModelDef<any>[] = Object.values(modules)
  .map((m) => m.model)
  .filter(Boolean)
  .map(attachDetails)
  .sort((a, b) => catOrder[a.category] - catOrder[b.category] || (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name))

export const modelById = (id: string) => MODELS.find((m) => m.id === id)
