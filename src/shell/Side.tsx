import { usePersistentState } from '../lib/storage'
import { GROUP_LABEL, REGISTRY, type AssetGroup, type RegistryAsset } from '../lib/assets'
import { CATEGORIES, TYPE_LABEL, categoryById } from '../models/categories'
import { MODELS } from '../models/registry'
import type { ModelDef } from '../models/types'
import { money, setAsset, spc, useAsset } from '../quant/data'
import { useFavs } from './favs'
import { Icon } from './icons'
import { useQuotes } from './quotes'

export const matchQuery = (m: ModelDef<any>, q: string) => {
  const s = (m.name + ' ' + m.summary + ' ' + categoryById[m.category].name + ' ' + TYPE_LABEL[m.type] + ' ' + m.id).toLowerCase()
  return q.toLowerCase().trim().split(/\s+/).every((w) => s.includes(w))
}
/** Имя для узкого списка: без уточнения после точки. Полное остаётся в подсказке и на странице. */
const short = (s: string) => s.split(' · ')[0].replace(/ \(.*\)$/, '')
const GROUPS: AssetGroup[] = ['crypto', 'stock', 'index', 'commodity', 'bond'], TONE: Record<AssetGroup, string> = { crypto: 'var(--s2)', stock: 'var(--s1)', index: 'var(--s3)', commodity: 'var(--s4)', bond: 'var(--s6)' }

/** Левая панель: поиск и список. В лаборатории и терминале модели, в прогнозе и проверке активы. Поиск ищет и там и там. */
export function Side({ kind, modelId, home, path, query, setQuery, onPick }: { kind: 'models' | 'assets'; modelId?: string; home?: boolean; path?: boolean; query: string; setQuery: (q: string) => void; onPick?: () => void }) {
  const quotes = useQuotes()
  const a = useAsset(), q = query.trim().toLowerCase(), favs = useFavs(), [shut, setShut] = usePersistentState<string[]>('side-shut', [])
  const assets = q ? REGISTRY.filter((x) => (x.name + ' ' + x.ticker + ' ' + x.id).toLowerCase().includes(q)) : kind === 'assets' ? REGISTRY : [], models = q ? MODELS.filter((m) => matchQuery(m, q)) : kind === 'models' ? MODELS : []
  const Group = ({ id, name, color, n, children }: { id: string; name: string; color: string; n: number; children: React.ReactNode }) => {
    const open = !!q || !shut.includes(id)
    return <div className="mt-3"><button type="button" className="side-h" aria-expanded={open} onClick={() => setShut(open ? [...shut, id] : shut.filter((x) => x !== id))}><i style={{ background: color }} /><span className="truncate">{name}</span><span className="num">{n}</span></button>{open && <ul>{children}</ul>}</div>
  }
  const Asset = (x: RegistryAsset) => { const z = quotes[x.id]; return <button type="button" className="side-a" style={{ '--c': TONE[x.group] } as React.CSSProperties} title={`${x.name}, ${x.ticker}`} aria-pressed={kind === 'assets' && x.id === a.id} onClick={() => { setAsset(x.id); if (kind === 'models') location.hash = '#/forecast'; onPick?.() }}><span className="truncate">{short(x.name)}</span>{z ? <span className="num ml-auto flex flex-none items-baseline gap-2 text-[13px]"><span className="text-fg-3">{money(z.price)}</span><span className={'w-[52px] text-right ' + (z.ch >= 0 ? 'text-good' : 'text-bad')}>{spc(z.ch, 1)}</span></span> : <span className="ml-auto text-[13px] text-fg-3">{x.ticker}</span>}</button> }
  return (
    <>
      <label className="side-find"><Icon name="analyze" size={16} /><span className="sr-only">Поиск</span><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={kind === 'models' ? 'Поиск модели' : 'Поиск актива'} /></label>
      {!q && kind === 'models' && <a href="#/" onClick={onPick} className="side-a" aria-current={home ? 'page' : undefined}>Обзор платформы</a>}
      {!q && kind === 'models' && <a href="#/path" onClick={onPick} className="side-a" aria-current={path ? 'page' : undefined}>С нуля до кванта</a>}
      {!q && kind === 'assets' && <a href="#/how" onClick={onPick} className="side-a">Как это работает</a>}
      {!q && kind === 'assets' && favs.length > 0 && Group({ id: 'fav', name: 'Избранное', color: 'var(--warn)', n: favs.length, children: REGISTRY.filter((x) => favs.includes(x.id)).map((x) => <li key={x.id}>{Asset(x)}</li>) })}
      {GROUPS.map((g) => { const items = assets.filter((x) => x.group === g); return items.length ? <div key={g}>{Group({ id: g, name: GROUP_LABEL[g], color: TONE[g], n: items.length, children: items.map((x) => <li key={x.id}>{Asset(x)}</li>) })}</div> : null })}
      {CATEGORIES.map((c) => { const items = models.filter((m) => m.category === c.id); return items.length ? <div key={c.id}>{Group({ id: c.id, name: c.name, color: c.color, n: items.length, children: items.map((m) => (
        <li key={m.id}><a href={'#/m/' + m.id} onClick={onPick} className="side-a" style={{ '--c': c.color } as React.CSSProperties} title={m.name} aria-current={m.id === modelId ? 'page' : undefined}><span className="line-clamp-2">{short(m.name)}</span></a></li>)) })}</div> : null })}
      {q && !assets.length && !models.length && <p className="px-3 py-4 text-[14px] text-fg-3">По запросу «{query}» ничего нет.</p>}
    </>
  )
}
