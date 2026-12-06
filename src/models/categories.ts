import type { CategoryId } from './types'

export const CATEGORIES: { id: CategoryId; name: string; short: string; color: string }[] = [
  { id: 'terminal', name: 'Терминал · риск-аналитика', short: 'TRM', color: 'var(--accent)' },
  { id: 'montecarlo', name: 'Монте-Карло', short: 'MC', color: 'var(--s1)' },
  { id: 'finance', name: 'Финансы (квант)', short: 'FIN', color: 'var(--s3)' },
  { id: 'dynamics', name: 'Динамика и хаос', short: 'DYN', color: 'var(--s2)' },
  { id: 'markov', name: 'Цепи Маркова и очереди', short: 'MKV', color: 'var(--s7)' },
  { id: 'stats', name: 'Статистика', short: 'STAT', color: 'var(--s6)' },
  { id: 'games', name: 'Теория игр', short: 'GAME', color: 'var(--s5)' },
  { id: 'optimization', name: 'Оптимизация', short: 'OPT', color: 'var(--s4)' },
  { id: 'gallery', name: '3D-галерея', short: '3D', color: 'var(--s8)' },
]
export const categoryById = Object.fromEntries(CATEGORIES.map((c) => [c.id, c])) as Record<CategoryId, (typeof CATEGORIES)[number]>

export const TYPE_LABEL = { stochastic: 'стохастическая', dynamic: 'динамическая', analytic: 'аналитическая' } as const
