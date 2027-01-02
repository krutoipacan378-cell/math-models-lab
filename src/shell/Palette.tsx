import { useEffect, useMemo, useRef, useState } from 'react'
import { REGISTRY } from '../lib/assets'
import { categoryById } from '../models/categories'
import { MODELS } from '../models/registry'
import { setAsset } from '../quant/data'
import { useFavs } from './favs'
import { Icon, type IconName } from './icons'
import { matchQuery } from './Side'

type Item = { key: string; icon: IconName; title: string; note: string; go: () => void }
const open = (href: string) => () => { location.hash = href }
const PAGES: [IconName, string, string, string][] = [
  ['lab', 'Лаборатория', '#/', 'обзор главная рынок новости'], ['forecast', 'Прогноз', '#/forecast', 'веер вероятность стоп тейк'], ['check', 'Проверка', '#/check', 'история точность сигналы советы'],
  ['analyze', 'Анализ', '#/analyze', 'лонг шорт вход сделка'], ['terminal', 'Терминал', '#/terminal', 'риск портфель'], ['alt', 'Alt Data', '#/alt', 'суда рейсы события инсайдеры'], ['lab', 'С нуля до кванта', '#/path', 'путь курс обучение учиться'], ['forecast', 'Как это работает', '#/how', 'модель обучение'],
]

/** Быстрый поиск: Ctrl+K или «/». Одна строка ведёт в любой раздел, к активу и к модели. */
export function Palette({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState(''), [at, setAt] = useState(0), favs = useFavs(), list = useRef<HTMLUListElement>(null), box = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal() }, [])
  const items = useMemo<Item[]>(() => {
    const t = q.trim().toLowerCase(), has = (s: string) => t.split(/\s+/).every((w) => s.toLowerCase().includes(w))
    const act = (id: string, name: string, ticker: string): Item[] => [
      { key: 'f' + id, icon: 'forecast', title: `Прогноз: ${name}`, note: ticker, go: () => { setAsset(id); location.hash = '#/forecast' } },
      { key: 'a' + id, icon: 'analyze', title: `Анализ: ${name}`, note: ticker, go: open('#/analyze/' + id) },
    ]
    const pages = PAGES.filter(([, n, , w]) => !t || has(n + ' ' + w)).map(([icon, n, href]): Item => ({ key: 'p' + href, icon, title: n, note: 'раздел', go: open(href) }))
    if (!t) return [...REGISTRY.filter((a) => favs.includes(a.id)).map((a) => act(a.id, a.name, a.ticker)[0]), ...pages]
    const assets = REGISTRY.filter((a) => has(a.name + ' ' + a.ticker + ' ' + a.id + ' прогноз анализ')).slice(0, 6).flatMap((a) => act(a.id, a.name, a.ticker)).filter((x) => !/^(прогноз|анализ)/.test(t) || x.title.toLowerCase().startsWith(t.slice(0, 4)))
    return [...assets, ...pages, ...MODELS.filter((m) => matchQuery(m, t)).slice(0, 12).map((m): Item => ({ key: 'm' + m.id, icon: m.category === 'terminal' ? 'terminal' : 'lab', title: m.name, note: categoryById[m.category].name, go: open('#/m/' + m.id) }))]
  }, [q, favs])
  useEffect(() => setAt(0), [q])
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: 'nearest' }) }, [at])
  const pick = (i?: Item) => { if (i) { i.go(); onClose() } }
  return (
    <dialog ref={box} className="palette" aria-label="Быстрый поиск" onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette-in">
        <label className="palette-q"><Icon name="analyze" size={18} /><span className="sr-only">Поиск</span>
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Актив, модель или раздел" role="combobox" aria-expanded aria-controls="palette-list" aria-activedescendant={items[at] ? 'pi' + at : undefined}
            onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(items.length - 1, at + 1)) } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, at - 1)) } else if (e.key === 'Enter') { e.preventDefault(); pick(items[at]) } }} />
          <button type="button" className="kbd" onClick={onClose}>Esc</button></label>
        <ul ref={list} id="palette-list" role="listbox" aria-label="Результаты">
          {items.map((x, i) => <li key={x.key} id={'pi' + i} role="option" aria-selected={i === at} onPointerMove={() => i !== at && setAt(i)} onClick={() => pick(x)}><Icon name={x.icon} size={18} /><span className="truncate">{x.title}</span><span className="ml-auto flex-none text-[13px] text-fg-3">{x.note}</span></li>)}
        </ul>
        {!items.length && <p className="px-5 pb-5 text-[14.5px] text-fg-2">По запросу «{q}» ничего нет.</p>}
      </div>
    </dialog>
  )
}
