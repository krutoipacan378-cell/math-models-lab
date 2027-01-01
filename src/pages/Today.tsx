import { useEffect, useMemo, useState } from 'react'
import { assetById, GROUP_LABEL, REGISTRY } from '../lib/assets'
import { NEWS_TARGETS, startNewsScan, timeAgo, useNews } from '../lib/news'
import { hName, loadHist, MODEL_NAME, modeOf, money, NoForecast, pc, setAsset, spc, useHist, when, type Hist, type SummaryFile } from '../quant/data'
import type { ModelId } from '../quant/engine'
import { Fan } from '../quant/Fan'
import { AssetPicker, hstat, Section, strength, useChoice, useSeen, verdictLine } from '../quant/ui'
import { cut, forecast, useForecast } from '../quant/useForecast'

function News() {
  const news = useNews(), [all, setAll] = useState(false)
  const label = (a: string) => NEWS_TARGETS.find((t) => t.asset === a)?.label ?? a
  const items = news.items.slice(0, all ? 40 : 6)
  return (
    <section className="today-news mt-20">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="caps">Новости рынка</h2>
        <span className="text-[13px] italic text-fg-3">{news.running ? `собираем: ${news.done} из ${news.total}` : news.items.length ? `собрано: ${news.items.length}` : ''}</span>
      </div>
      {items.length ? (
        <ul className="mt-3 border-t border-line">
          {items.map((n, i) => (
            <li key={n.asset + n.url + i} className="border-b border-line">
              <a href={n.url} target="_blank" rel="noopener noreferrer" className="grid gap-x-5 py-3 hover:text-accent md:grid-cols-[110px_minmax(0,1fr)_auto]">
                <span className="text-[14px] italic text-fg-3">{label(n.asset)}</span>
                <span className="text-[16px] leading-snug">{n.title}</span>
                <span className="text-[13px] text-fg-3">{n.source}, {timeAgo(n.time)}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 border-t border-line py-4 text-[15px] text-fg-3">{news.running ? 'Источники ещё отвечают.' : 'Нет данных: источники новостей не ответили.'}</p>}
      {news.items.length > 6 && <button type="button" onClick={() => setAll(!all)} className="min-h-11 cursor-pointer text-[15px] italic text-fg-2 hover:text-fg">{all ? 'Свернуть' : 'Показать больше'}</button>}
    </section>
  )
}

/** Прошлый прогноз, который уже закончился: считаем заново по данным того момента и кладём поверх случившееся. */
function LastClosed({ h, model, H }: { h: Hist; model: ModelId; H: number }) {
  const past = useMemo(() => cut(h, H), [h.id, h.t[h.t.length - 1], H]) // eslint-disable-line react-hooks/exhaustive-deps
  const { f } = useForecast(past, { model, H, N: 4096, W: 560, R: 320, back: h.mode.kind === 'crypto' ? 48 : 60 })
  if (!f) return <p className="italic text-fg-2">Считаем пути.</p>
  const n = h.c.length, act = h.c.slice(n - H), s0 = f.h.c[f.h.c.length - 1], x = Math.log(act[H - 1] / s0), q = f.sum.q, up = f.sum.pUp >= 0.5
  const where = x >= q[2] && x <= q[4] ? 'в середину веера, где ждали половину путей' : x >= q[1] && x <= q[5] ? 'внутрь интервала 80 %' : x >= q[0] && x <= q[6] ? 'в край веера: за пределы 80 %, но внутри 95 %' : 'за пределы интервала 95 %. Такое бывает в одном случае из двадцати'
  return <>
    <p className="max-w-[62ch] text-[21px] leading-snug">{when(h.mode, h.t[n - 1 - H])} модель ставила на {up ? 'рост' : 'падение'} с вероятностью {pc(up ? f.sum.pUp : 1 - f.sum.pUp, 0)}. Цена {x >= 0 ? 'выросла' : 'упала'} на {pc(Math.abs(Math.expm1(x)), 2)} и попала {where}.</p>
    <Fan f={f} actual={act} compact share={0.6} className="is-compact mt-6" />
    <p className="text-[14px] text-fg-3">Прогноз пересчитан сейчас, но только по ценам до {when(h.mode, h.t[n - 1 - H])}.</p>
  </>
}

type Row = { price?: number; p?: number; note?: string }
function AllAssets({ stats }: { stats: SummaryFile | null }) {
  const { ref, seen } = useSeen<HTMLDivElement>(), [rows, set] = useState<Record<string, Row>>({})
  useEffect(() => {
    if (!seen || !stats) return
    let on = true; const todo = [...REGISTRY]
    const one = async () => { for (let a = todo.shift(); a && on; a = todo.shift()) { const id = a.id, m = modeOf(a); let r: Row
      try { const h = await loadHist(id, 60000), f = await forecast(h, { model: 'garch', H: m.def, N: 1024 }); r = { price: h.price, p: f.sum.pUp } } catch (e) { r = { note: e instanceof NoForecast ? e.message : 'Источник не ответил.' } }
      if (on) set((x) => ({ ...x, [id]: r })) } }
    void Promise.all([one(), one(), one(), one()]); return () => { on = false }
  }, [seen, stats])
  const status = (id: string) => { const s = stats?.assets[id], H = modeOf(assetById(id)!).def, e = hstat(s, H)?.m.garch; return !s ? 'нет данных' : s.skip || !e ? 'мало истории' : e.edge[0] > 0 && e.pHolm < 0.05 ? 'лучше монетки' : 'не лучше монетки' }
  return (
    <div ref={ref} className="scrollx"><table className="qt"><thead><tr><th>Актив</th><th className="r">Цена, $</th><th className="r">Вверх</th><th className="max-sm:hidden">Срок</th><th>На истории</th></tr></thead>
      {[...new Set(REGISTRY.map((a) => a.group))].map((g) => <tbody key={g}><tr><td colSpan={5} className="pt-7! text-[14px] italic text-fg-3">{GROUP_LABEL[g]}</td></tr>
        {REGISTRY.filter((a) => a.group === g).map((a) => { const r = rows[a.id]; return <tr key={a.id}><td><a className="link" href="#/forecast" onClick={() => setAsset(a.id)}>{a.name}</a></td>{r?.note ? <td colSpan={3} className="text-fg-3">{r.note}</td> : <><td className="r">{r ? money(r.price!) : '…'}</td><td className="r">{r ? pc(r.p!, 0) : '…'}</td><td className="text-fg-2 max-sm:hidden">{hName(modeOf(a), modeOf(a).def)}</td></>}<td className="text-fg-2">{status(a.id)}</td></tr> })}</tbody>)}
    </table></div>
  )
}

const DOORS = [
  ['#/analyze', 'Анализ', 'Актив, живая цена, новости и проверенное на истории правило.'],
  ['#/terminal', 'Терминал', 'Риск портфеля, бэктест, сравнение активов, поверхность волатильности.'],
] as const

export function Today() {
  const c = useChoice(), { a, mode, H, model, stat } = c, { data: h, error, loading, reload } = useHist(a.id, 15000)
  const { f, error: ferr, busy } = useForecast(c.ready ? h : null, { model, H, N: 4096, W: 760, R: 380, back: mode.kind === 'crypto' ? 96 : 120 })
  useEffect(() => { startNewsScan() }, [])
  const cr = mode.kind === 'crypto', ref = h ? h.c[h.c.length - (cr ? 289 : 2)] : 0, ch = h && ref ? h.price / ref - 1 : 0, ms = hstat(stat, H)?.m[model], hs = hstat(stat, H)
  return (
    <div className="page-dense">
      <h1 className="text-[22px] md:text-[26px]"><span className="sr-only">Сегодня: </span><AssetPicker /></h1>
      {h ? <>
        <p className="hero-num mt-5">{money(h.price)}<small> $</small></p>
        <p className="mt-3 text-[19px] italic text-fg-2">{ch >= 0 ? '↑ ' : '↓ '}{spc(ch)} {cr ? 'за сутки' : `за день, закрытие ${when(mode, h.t[h.t.length - 1])}`}</p>
      </> : <p className="mt-6 text-[20px] italic text-fg-2">{error || (loading ? 'Загружаем цену.' : 'Нет данных.')}</p>}
      {(error && !h || ferr) && <p className="mt-4">{ferr} <button type="button" className="btn" onClick={reload}>Загрузить заново</button></p>}
      {f && h && <>
        <Fan f={f} busy={busy} compact share={0.55} className="is-compact mt-8" />
        <p className={'text-[14px] ' + (h.stale ? 'text-warn' : 'text-fg-3')}>{h.stale ? `Источник цен не отвечает. Последние данные: ${when(mode, h.t[h.t.length - 1])}.` : `${h.source}. Прогноз от ${cr ? 'свечи' : 'закрытия'} ${when(mode, h.t[h.t.length - 1])}, срок ${hName(mode, H)}, модель ${MODEL_NAME[model]}.`}</p>
        <p className="display-1 mt-12">{verdictLine(f.sum.pUp).replace(strength(f.sum.pUp), '')}<em>{strength(f.sum.pUp)}</em></p>
        <p className="mt-6 max-w-[62ch] text-[18px] leading-relaxed text-fg-2">{ms ? `На истории, прогнозов ${hs!.n.toLocaleString('ru-RU')}: направление угадано в ${pc(ms.hit)} случаев, в интервал 80 % цена попала в ${pc(ms.cov[1].k)}.` : `Проверить модель на истории нельзя: ${stat?.skip ?? 'нет данных'}.`}</p>
        <p className="mt-6 flex flex-wrap gap-x-8 gap-y-2 text-[18px] italic"><a className="link" href="#/forecast">Открыть прогноз</a><a className="link" href="#/check">Насколько этому верить</a></p>
        {h.c.length > H + 120 && <Section title="Прошлый прогноз"><LastClosed h={h} model={model} H={H} /></Section>}
      </>}
      <Section title="Все активы" note="Монеты на 2 часа вперёд, остальные на 5 торговых дней. Модель GARCH, 1 024 пути."><AllAssets stats={c.stats} /></Section>
      <ul className="mt-16 border-t border-line">
        {DOORS.map(([to, t, d]) => <li key={to} className="border-b border-line"><a href={to} className="group grid items-baseline gap-x-8 gap-y-1 py-5 md:grid-cols-[220px_minmax(0,1fr)]"><span className="text-[26px] leading-tight group-hover:text-accent">{t}</span><span className="text-[16px] italic text-fg-2">{d}</span></a></li>)}
      </ul>
      <News />
    </div>
  )
}
