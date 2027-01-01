import { useState } from 'react'
import { MODELS } from '../models/registry'
import { CATEGORIES, TYPE_LABEL, categoryById } from '../models/categories'
import type { ModelDef } from '../models/types'

const matchQuery = (m: ModelDef<any>, q: string) => {
  const s = (m.name + ' ' + m.summary + ' ' + categoryById[m.category].name + ' ' + TYPE_LABEL[m.type] + ' ' + m.id).toLowerCase()
  return q.toLowerCase().split(/\s+/).every((w) => s.includes(w))
}
/** «1 модель», «3 модели», «25 моделей». */
export const plural = (n: number, a: string, b: string, c: string) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c}`

/** Список моделей как оглавление книги. gone — пришли по ссылке на удалённую модель. */
export function Models({ gone }: { gone?: boolean }) {
  const [q, setQ] = useState('')
  const found = MODELS.filter((m) => matchQuery(m, q.trim()))
  let n = 0
  return (
    <div className="page-air">
      <p className="caps">Модели</p>
      {gone && <p role="status" className="mt-5 border-l-2 border-warn pl-4 text-[17px]">Этой модели больше нет. <span className="italic text-fg-2">Ниже всё, что осталось.</span></p>}
      <h1 className="display-1 mt-5">{plural(MODELS.length, 'модель', 'модели', 'моделей')}<em>от вероятности до риска</em></h1>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Поиск модели" placeholder="Найти: опцион, VaR, Марков"
        className="field mt-10 w-full max-w-[460px]" />
      {CATEGORIES.map((c) => {
        const items = found.filter((m) => m.category === c.id)
        if (!items.length) return null
        return (
          <section key={c.id} className="mt-14">
            <h2 className="caps">{c.name}</h2>
            <ol className="toc mt-3">
              {items.map((m) => (
                <li key={m.id}><a href={'#/m/' + m.id}>
                  <span>{m.name}</span><span>{++n}</span></a>
                  <p className="toc-sum">{m.summary}</p></li>
              ))}
            </ol>
          </section>
        )
      })}
      {!found.length && <p className="mt-12 text-[17px] italic text-fg-2">По запросу «{q}» ничего нет.</p>}
    </div>
  )
}
