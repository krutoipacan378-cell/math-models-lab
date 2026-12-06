import { useMemo } from 'react'
import { useNews } from './news'
import { useNewsAI } from './newsAI'
import { background, isRelevant, newsId, score, type Scored } from './newsScore'

/** Новостной фон актива (те же расчёты, что в блоке «Разбор новостей»): для сводной карточки. */
export function useNewsBackground(asset: string, kw: RegExp) {
  const news = useNews(), ai = useNewsAI()
  return useMemo(() => {
    const rel = news.items.filter((n) => n.asset === asset && isRelevant(n.title, n.source))
    const done = rel.map((n) => { const r = ai.results[newsId(n.title, n.url)]; return r ? score(n.title, n.source, r, kw) : null }).filter(Boolean) as Scored[]
    const bg = background(done)
    return { ...bg, n: done.length, pending: rel.length - done.length, strongest: done.slice().sort((a, b) => b.strength - a.strength)[0] ?? null }
  }, [news.items, ai.results, asset, kw])
}
