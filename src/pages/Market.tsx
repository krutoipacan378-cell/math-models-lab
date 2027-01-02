import { useEffect, useMemo, useState } from 'react'
import { Panel } from '../components/ui'
import { GROUP_LABEL, REGISTRY, type AssetGroup, type RegistryAsset } from '../lib/assets'
import { usePersistentState } from '../lib/storage'
import { loadHist, modeOf, money, NoForecast, pc, setAsset, spc, type Hist, type SummaryFile } from '../quant/data'
import { hstat, Seg, useSeen } from '../quant/ui'
import { forecast } from '../quant/useForecast'
import { useFavs } from '../shell/favs'
import { Star } from '../shell/Star'

/** Изменение цены: у монет за сутки, у остальных за последний торговый день. */
export const change = (h: Hist) => { const k = h.mode.kind === 'crypto' ? 289 : 2, ref = h.c[h.c.length - k]; return ref ? h.price / ref - 1 : 0 }

type Cell = { h?: Hist; p?: number; lo?: number; hi?: number; vol?: number; note?: string }
function Spark({ h }: { h: Hist }) {
  const c = h.c.slice(-(h.mode.kind === 'crypto' ? 289 : 60)), st = Math.max(1, Math.floor(c.length / 60)), v = c.filter((_, i) => (c.length - 1 - i) % st === 0), lo = Math.min(...v), hi = Math.max(...v), d = v.map((x, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * 100).toFixed(1)} ${(27 - ((x - lo) / (hi - lo || 1)) * 24).toFixed(1)}`).join('')
  return <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden className="block h-9 w-full"><path d={d + 'L100 30L0 30Z'} fill="currentColor" opacity="0.1" /><path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></svg>
}
function Tile({ a, r }: { a: RegistryAsset; r?: Cell }) {
  const ch = r?.h ? change(r.h) : 0
  return (
    <div className="tile">
      <span className="flex items-baseline justify-between gap-2"><a href="#/forecast" onClick={() => setAsset(a.id)} className="tile-a truncate font-semibold">{a.name}</a><Star id={a.id} name={a.name} /></span>
      {r?.h ? <>
        <span className="mt-1 flex items-baseline justify-between gap-2"><span className="text-[17px]">{money(r.h.price)}</span><span className={'text-[13.5px] ' + (ch >= 0 ? 'text-good' : 'text-bad')}>{spc(ch)}</span></span>
        <span className={'mt-2 block ' + (ch >= 0 ? 'text-good' : 'text-bad')}><Spark h={r.h} /></span>
        <span className="mt-2 flex items-center gap-2 text-[13px] text-fg-3"><span className="odds is-thin flex-1"><span style={{ flexGrow: 1 - r.p! }} /><span style={{ flexGrow: r.p! }} /></span>{pc(r.p!, 0)} вверх</span>
      </> : <span className="mt-2 text-[13.5px] leading-snug text-fg-3">{r ? r.note : 'Считаем.'}</span>}
    </div>
  )
}
const ORDER: AssetGroup[] = ['crypto', 'stock', 'index', 'commodity', 'bond']
/** Годовая волатильность: у монет по шагам за сутки, у остальных по 60 торговым дням. */
function yearVol(h: Hist) { const cr = h.mode.kind === 'crypto', r = h.r.slice(-(cr ? 288 : 60)); let m = 0, s = 0; for (const x of r) m += x / r.length; for (const x of r) s += (x - m) ** 2 / (r.length - 1); return Math.sqrt(s * (cr ? 105120 : 252)) }

type Key = 'name' | 'price' | 'ch' | 'vol' | 'p' | 'width' | 'hit'
const COLS: [Key, string, string][] = [['name', 'Актив', ''], ['price', 'Цена, $', 'r'], ['ch', 'День', 'r'], ['p', 'Вверх', 'r'], ['width', 'Интервал 80 %', 'r'], ['vol', 'Волатильность', 'r'], ['hit', 'Угадано раньше', 'r']]

/** Рынок: плитки для взгляда, таблица для отбора. Сортировка по любому столбцу, избранное всегда доступно фильтром. */
export function Market({ stats, ready }: { stats: SummaryFile | null; ready: boolean }) {
  const { ref, seen } = useSeen<HTMLDivElement>(), [rows, set] = useState<Record<string, Cell>>({}), favs = useFavs()
  const [g, setG] = usePersistentState<'all' | 'fav' | AssetGroup>('mk-group', 'all'), [view, setView] = usePersistentState<'tiles' | 'table'>('mk-view', 'tiles'), [sort, setSort] = usePersistentState<{ k: Key; d: 1 | -1 } | null>('mk-sort', null)
  useEffect(() => {
    if (!seen || !ready) return
    let on = true; const todo = [...REGISTRY].sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group))
    const one = async () => { for (let a = todo.shift(); a && on; a = todo.shift()) { const id = a.id, m = modeOf(a); let r: Cell
      try { const h = await loadHist(id, 60000), f = await forecast(h, { model: 'garch', H: m.def, N: 1024 }); r = { h, p: f.sum.pUp, lo: Math.expm1(f.sum.q[1]), hi: Math.expm1(f.sum.q[5]), vol: yearVol(h) } } catch (e) { r = { note: e instanceof NoForecast ? e.message : 'Источник не ответил.' } }
      if (on) set((x) => ({ ...x, [id]: r })) } }
    void Promise.all([one(), one(), one(), one()]); return () => { on = false }
  }, [seen, ready])
  const hit = (a: RegistryAsset) => hstat(stats?.assets[a.id], modeOf(a).def)?.m.garch?.hit
  const list = useMemo(() => {
    const l = REGISTRY.filter((a) => g === 'all' || (g === 'fav' ? favs.includes(a.id) : a.group === g)).sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group))
    if (!sort || view === 'tiles') return l
    const v = (a: RegistryAsset) => { const r = rows[a.id]; return sort.k === 'name' ? a.name : sort.k === 'hit' ? hit(a) : !r?.h ? undefined : sort.k === 'price' ? r.h.price : sort.k === 'ch' ? change(r.h) : sort.k === 'width' ? r.hi! - r.lo! : r[sort.k] }
    return l.sort((a, b) => { const x = v(a), y = v(b); return x === undefined ? 1 : y === undefined ? -1 : (x < y ? -1 : x > y ? 1 : 0) * sort.d })
  }, [g, favs, sort, view, rows, stats]) // eslint-disable-line react-hooks/exhaustive-deps
  const by = (k: Key) => setSort(sort?.k === k ? (sort.d === -1 ? { k, d: 1 } : null) : { k, d: k === 'name' ? 1 : -1 })
  return (
    <Panel title="Рынок" actions={<>
      <Seg label="Группа" value={g} set={setG} items={[['all', 'Все'], ['fav', 'Избранное'], ...ORDER.map((x) => [x, GROUP_LABEL[x]] as const)]} />
      <Seg label="Вид" value={view} set={setView} items={[['tiles', 'Плитки'], ['table', 'Таблица']] as const} />
    </>}>
      <div ref={ref}>
        {!list.length ? <p className="py-6 text-[15px] text-fg-2">Здесь пусто. Отметь актив звёздочкой, и он появится тут.</p>
          : view === 'tiles' ? <div className="tiles">{list.map((a) => <Tile key={a.id} a={a} r={rows[a.id]} />)}</div>
          : <div className="scrollx"><table className="mk num">
            <thead><tr><th aria-label="Избранное" />{COLS.map(([k, t, c]) => <th key={k} className={c} aria-sort={sort?.k === k ? (sort.d === 1 ? 'ascending' : 'descending') : undefined}><button type="button" onClick={() => by(k)}>{t}{sort?.k === k && <span aria-hidden> {sort.d === 1 ? '↑' : '↓'}</span>}</button></th>)}<th aria-label="Анализ" /></tr></thead>
            <tbody>{list.map((a) => { const r = rows[a.id], c = r?.h ? change(r.h) : 0, hh = hit(a); return (
              <tr key={a.id} onClick={() => { setAsset(a.id); location.hash = '#/forecast' }}>
                <td><Star id={a.id} name={a.name} /></td>
                <td><a href="#/forecast" onClick={() => setAsset(a.id)} className="font-semibold">{a.name}</a> <span className="text-fg-3 max-sm:hidden">{a.ticker}</span></td>
                {r?.h ? <><td className="r">{money(r.h.price)}</td><td className={'r ' + (c >= 0 ? 'text-good' : 'text-bad')}>{spc(c)}</td>
                  <td className="r"><span className="inline-flex items-center gap-2.5"><span className="odds is-thin w-16 max-sm:hidden!"><span style={{ flexGrow: 1 - r.p! }} /><span style={{ flexGrow: r.p! }} /></span>{pc(r.p!, 0)}</span></td>
                  <td className="r text-fg-2">{spc(r.lo!, 1)} … {spc(r.hi!, 1)}</td><td className="r">{pc(r.vol!, 0)}</td></> : <td colSpan={5} className="text-fg-3">{r ? r.note : 'Считаем.'}</td>}
                <td className="r text-fg-2">{hh === undefined ? 'нет данных' : pc(hh, 0)}</td>
                <td className="r"><a href={'#/analyze/' + a.id} className="link text-fg-2" onClick={(e) => e.stopPropagation()}>анализ</a></td>
              </tr>) })}</tbody></table></div>}
      </div>
      <p className="mt-4 text-[13px] leading-relaxed text-fg-3">Вероятность и интервал: монеты на 2 часа вперёд, остальные на 5 торговых дней. Модель GARCH, 1 024 пути на актив.{view === 'table' ? ' Волатильность годовая. «Угадано раньше»: доля верных направлений на истории, у монетки 50 %. Акции растут чаще, чем падают, поэтому 53–56 % у них ещё не заслуга модели.' : ''}</p>
    </Panel>
  )
}
