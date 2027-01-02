import { useMemo, useState } from 'react'
import { REGISTRY } from '../lib/assets'
import { StatsCard } from '../components/ui'
import { usePersistentState } from '../lib/storage'
import { hName, modeOf, MODEL_NAME, pc, setAsset, spc, useFile, type Detail, type Stat, type SummaryFile } from '../quant/data'
import { Bell, Calib, Cover, Curves, One, Wall, type Done } from '../quant/checkviz'
import { done, gaps, useJournal } from '../quant/journal'
import { Advice, Signals } from '../quant/SignalsAdvice'
import { blockCi, brier, coinTraders, logLoss, money as trade, reliability, wilson } from '../quant/score'
import { AssetPicker, Ctl, horizonItems, hstat, Section, Seg, useChoice } from '../quant/ui'

const day = (s: number) => new Date(s * 1000).toLocaleDateString('ru-RU'), c4 = (x: number) => x.toFixed(4).replace('.', ',').replace('-', '−')
/** Вывод словами строится из чисел, а не пишется руками. */
function verdict(n: number, edge: { lo: number; hi: number }, holm: number, cov: { k: number; ci: [number, number] }): [string, string] {
  if (n < 200) return ['Рано судить,', `прогнозов пока ${n.toLocaleString('ru-RU')}`]
  const a = edge.lo > 0 && holm < 0.05 ? 'Направление угадывает чуть лучше монетки,' : edge.hi < 0 ? 'Направление угадывает хуже монетки,' : 'Направление не угадывает,'
  const b = Math.abs(cov.k - 0.8) <= 0.03 || (cov.ci[0] <= 0.8 && cov.ci[1] >= 0.8) ? 'а разброс цены называет честно' : cov.k < 0.8 ? 'а разброс цены занижает' : 'а разброс цены завышает'
  return [a, b]
}
const FEES = [['none', 'без комиссии'], ['limit', 'лимитная 0,02 %'], ['market', 'рыночная 0,05 %'], ['own', 'своя']] as const

export function Check() {
  const c = useChoice(), { a, mode, H, model, stat } = c, j = useJournal(), hs = hstat(stat, H), st: Stat | undefined = hs?.m[model]
  const live = useMemo(() => done(j.book, a.id, mode.kind === 'crypto' ? 24 : 1, model), [j.book, a.id, model, mode.kind])
  const det = useFile<Detail>(hs ? `bt/${a.id}.json` : null), raw = det.data?.id === a.id ? det.data.h[H] : undefined
  const d = useMemo<Done | null>(() => (raw?.m[model] ? { t: raw.t, s: raw.s, r: raw.r.map((x) => x / 1e6), p: raw.m[model].p, q: raw.m[model].q?.map((q) => q.map((x) => x / 1e5)) } : null), [raw, model])
  const v = hs && st ? verdict(hs.n, { lo: st.edge[1], hi: st.edge[2] }, st.pHolm, st.cov[1]) : null
  return (
    <div className="page-dense grid gap-4">
      <section className="card q-top">
        <div className="q-head">
          <p className="flex items-baseline gap-3 text-[15px] text-fg-2"><span className="hidden lg:inline">{a.name}<span className="text-fg-3"> {a.ticker}</span></span><span className="lg:hidden"><AssetPicker className="text-[17px]" /></span></p>
          <h1>{v ? <>{v[0]} <em>{v[1]}</em></> : c.ready ? <>Проверить нельзя: <em>{stat?.skip ?? 'нет расчётов'}</em></> : 'Загружаем проверку'}</h1>
          {hs && <p className="mt-3 max-w-[88ch] text-[15.5px] leading-relaxed text-fg-2">{a.name}, {hName(mode, H)}, модель {MODEL_NAME[model]}. Это прогон на прошлых данных: {hs.n.toLocaleString('ru-RU')} прогнозов подряд с {day(hs.from)} по {day(hs.to)}. Модель каждый раз видела только то, что было известно в тот момент.</p>}
        </div>
        <div className="q-bar">
          {mode.horizons.length > 1 && <Ctl label="Срок"><Seg label="Срок" value={H} set={c.setH} items={horizonItems(a)} /></Ctl>}
          <Ctl label="Модель"><Seg label="Модель" value={model} set={c.setModel} items={(['ai', 'garch', ...(c.hasErgo ? ['ergo'] : []), 'boot', 'rw'] as const).map((m) => [m, MODEL_NAME[m]] as [typeof model, string])} /></Ctl>
        </div>
      </section>

      {hs && st && <StatsCard items={[
        { label: 'Угадано направлений', value: pc(st.hit), hint: `погрешность ${pc(st.hitCi[0])} – ${pc(st.hitCi[1])}` },
        { label: 'Цена росла сама по себе', value: pc(hs.up), hint: 'доля моментов, после которых цена выросла' },
        { label: 'Ошибка Брайера', value: c4(st.brier), hint: 'у монетки 0,2500, меньше значит лучше' },
        { label: 'Логарифмическая ошибка', value: c4(st.logloss), hint: 'у монетки 0,6931, меньше значит лучше' },
      ]} />}

      <Live gap={gaps(j.book, a.id, mode.kind === 'crypto' ? 24 : 1, 300)} wait={(j.book?.f ?? []).filter((f) => f.a === a.id && f.m.startsWith(model) && !j.book!.r.has(f.id)).length} live={live} state={j.state} mode={mode} H={mode.kind === 'crypto' ? 24 : 1} model={MODEL_NAME[model]} />

      {hs && st && <>
        <div className="q-two">
          <Section title="Сбывается ли названная вероятность">
            {d ? <Calib bins={reliability(d.p, d.r.map((x) => x > 0))} /> : <div className="q-wait is-short">{det.error || 'Загружаем прогнозы.'}</div>}
            <p className="q-cap">По горизонтали: вероятность, которую назвала модель, %. По вертикали: как часто это сбывалось, %. Честная модель лежит на пунктире. Чем крупнее точка, тем больше прогнозов, черта показывает погрешность.</p>
          </Section>
          <Section title="Попадает ли цена в интервал" note="Полоса: как часто цена попала. Риска: сколько обещала модель."><Cover cov={st.cov} /></Section>
        </div>
        {d && <Section title="Каждый прогноз" note={`Угадано ${pc(st.hit)}. У монетки была бы такая же стена с ${pc(0.5, 0)} ярких клеток.`}><Wall key={a.id + H + model} d={d} mode={mode} /></Section>}
        {d && <Money d={d} taker={mode.taker} />}
        <div className="q-wide">
        <Section title="Против простых моделей" note="Логарифм правдоподобия: насколько плотно модель поставила на то, что случилось. Больше значит лучше. Последний столбец сравнивает с GARCH.">
          <div className="scrollx"><table className="qt"><thead><tr><th>Модель</th><th className="r">Правдоподобие</th><th className="r">Ошибка CRPS</th><th className="r">Брайер</th><th className="r">В интервале 80 %</th><th className="r">Разница с GARCH, 95 %</th></tr></thead><tbody>
            <tr><td className="text-fg-2">Монетка</td><td className="r text-fg-3">нет</td><td className="r text-fg-3">нет</td><td className="r">0,2500</td><td className="r text-fg-3">нет</td><td className="r text-fg-3">нет</td></tr>
            {Object.entries(hs.m).map(([m, x]) => <tr key={m} className={m === model ? 'is-on' : ''}><td>{MODEL_NAME[m]}</td><td className="r">{c4(x.ls)}</td><td className="r">{pc(x.crps, 3)}</td><td className="r">{c4(x.brier)}</td><td className="r">{pc(x.cov[1].k)}</td><td className="r">{x.vsGarch ? `${c4(x.vsGarch[1])} … ${c4(x.vsGarch[2])}` : ''}</td></tr>)}
          </tbody></table></div>
        </Section>
        <Section title="Стоп и тейк" note={`Что обещала GARCH для лонга и что вышло по настоящим максимумам и минимумам, прогнозов ${hs.n.toLocaleString('ru-RU')}. Уровни заданы в долях обычного хода σ за весь срок.`}>
          <div className="scrollx"><table className="qt"><thead><tr><th>Уровни</th><th className="r">Стоп: обещала</th><th className="r">вышло</th><th className="r">Тейк: обещала</th><th className="r">вышло</th></tr></thead><tbody>{hs.race.map((x, i) => <tr key={i}><td>стоп {String(x.s).replace('.', ',')} σ, тейк {x.k} σ</td>{[0, 1].map((k) => [<td key={k + 's'} className="r text-fg-2">{pc(x.said[k])}</td>, <td key={k + 'w'} className="r">{pc(x.was[k])} <span className="text-[13px] text-fg-3">({pc(x.ci[k][0], 0)} – {pc(x.ci[k][1], 0)})</span></td>])}</tr>)}</tbody></table></div>
        </Section>
        </div>
        {d && <Misses d={d} mode={mode} />}
      </>}
      {c.stats && <All s={c.stats} model={model} />}
      <Signals />
      <Advice />
    </div>
  )
}

function Live({ gap, wait, live, state, mode, H, model }: { gap: ReturnType<typeof gaps>; wait: number; live: Done; state: string; mode: ReturnType<typeof modeOf>; H: number; model: string }) {
  const n = live.r.length, up = live.r.map((x) => x > 0), k = live.p.filter((p, i) => p > 0.5 === up[i]).length
  const crypto = mode.kind === 'crypto', miss = crypto ? gap.miss : 0, late = crypto && gap.last > 0 && Date.now() / 1000 - gap.last > 4 * 3600
  return (
    <Section title="Открытый журнал" note="Прогноз записывается до того, как известен исход, и потом не меняется. Задним числом в журнал ничего не попадает.">
      {n ? <>
        <p className="text-[15.5px] leading-relaxed">{n < 200 ? `Рано судить: исходов ${n}.` : `Исходов ${n.toLocaleString('ru-RU')}.`} {model}, {hName(mode, H)}. Угадано {k}, это {pc(k / n)}, погрешность {pc(wilson(k, n)[0])} – {pc(wilson(k, n)[1])}. Брайер {c4(brier(live.p, up))}, логарифмическая ошибка {c4(logLoss(live.p, up))}.{wait > 0 && ` Ждут исхода: ${wait}.`}</p>
        <div className="mt-4"><Wall d={live} mode={mode} /></div>
      </> : <p className="q-weak mt-0!"><span className={'dot mr-2.5 inline-block align-middle ' + (wait ? 'is-on' : '')} />{state === 'wait' ? 'Загружаем журнал.' : state === 'none' ? 'Журнал ещё не начат: первая запись появится после запуска расписания. Ниже проверка на прошлых данных, в журнал она не входит.' : (wait ? `Записано прогнозов: ${wait}, исходов пока нет.` : 'По этому активу и модели записей пока нет.') + ' Ниже проверка на прошлых данных, в журнал она не входит.'}</p>}
      {gap.last > 0 && <p className="q-cap">Последняя запись: {new Date(gap.last * 1000).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.{miss > 0 ? ` Пропущено сроков: ${miss}.` : crypto ? ' Пропусков нет.' : ''}{gap.errors > 0 && ` Источник цен не ответил: ${gap.errors} раз.`}{late && ' Журнал сейчас не пополняется.'} Пропуски остаются пропусками, задним числом их никто не заполняет.</p>}
    </Section>
  )
}

function Money({ d, taker }: { d: Done; taker: number }) {
  const [fee, setFee] = usePersistentState<(typeof FEES)[number][0]>('q-cfee', 'market'), [own, setOwn] = useState('0,05'), [slip, setSlip] = useState('0'), [as, setAs] = useState<'sum' | 'eq'>('sum')
  const num = (s: string) => Math.max(0, parseFloat(s.replace(',', '.')) || 0) / 100, per = (fee === 'none' ? 0 : fee === 'limit' ? 0.0002 : fee === 'market' ? taker : num(own)) + num(slip), cost = 2 * per
  const x = useMemo(() => { const r = d.r.map(Math.expm1), side = d.p.map((p) => (p > 0.5 ? 1 : -1)), m = trade(side, r, cost), coins = coinTraders(r, cost), ci = blockCi(r.map((v, i) => side[i] * v - cost)), hold = trade(r.map(() => 1), r, 0), beat = coins.filter((v) => v < m.sum).length / coins.length; return { m, coins, ci, hold, beat, long: side.filter((s) => s > 0).length / side.length } }, [d, cost])
  const t = useMemo(() => d.t.map(day), [d]), y = as === 'sum' ? x.m.curve : x.m.eq, hold = as === 'sum' ? x.hold.curve : x.hold.eq
  return (
    <Section title="Если торговать каждый прогноз" note={`Сделка в сторону модели на каждый прогноз, вход и выход по ценам закрытия. За те же моменты бросили монетку 1 000 случайных трейдеров. Модель обошла ${pc(x.beat, 0)} из них.`}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3"><Ctl label="Комиссия за сторону"><Seg label="Комиссия за сторону" value={fee} set={setFee} items={FEES} /></Ctl>
        {fee === 'own' && <label className="q-ctl"><span>комиссия, %</span><input className="field field-dense w-18" inputMode="decimal" value={own} onChange={(e) => setOwn(e.target.value)} /></label>}
        <label className="q-ctl"><span>проскальзывание, %</span><input className="field field-dense w-18" inputMode="decimal" value={slip} onChange={(e) => setSlip(e.target.value)} /></label></div>
      <dl className="q-tiles mt-4">
        <div className="q-tile"><dt>Средняя сделка после издержек</dt><dd className={x.ci.mean >= 0 ? 'text-good' : 'text-bad'}>{spc(x.ci.mean, 3)}<small>погрешность {spc(x.ci.lo, 3)} … {spc(x.ci.hi, 3)}</small></dd></div>
        <div className="q-tile"><dt>Прибыльных сделок</dt><dd>{pc(x.m.win)}<small>из {x.m.n.toLocaleString('ru-RU')}</small></dd></div>
        <div className="q-tile"><dt>Сколько раз модель ставила на рост</dt><dd>{pc(x.long, 0)}<small>остальное ставки на падение</small></dd></div>
      </dl>
      <div className="mt-5 grid gap-x-8 gap-y-6 lg:grid-cols-2">
        <div><h3 className="q-sub flex min-h-[38px] items-center">Модель среди случайных трейдеров</h3><Bell sums={x.coins} mine={x.m.sum} label={`модель ${spc(x.m.sum, 0)}`} /><p className="q-cap mt-2!">Сумма результатов всех сделок по $1. Синяя часть: трейдеры, которых модель обошла.</p></div>
        <div><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="q-sub mb-0!">Итог по времени</h3><Seg label="Что показать" value={as} set={setAs} items={[['sum', 'Сумма по $1 на сделку'], ['eq', 'Рост счёта']] as const} /></div><Curves log={as === 'eq'} height={272} t={t} fmt={(v) => (as === 'sum' ? spc(v, 0) : '$' + v.toPrecision(3).replace('.', ','))} lines={[{ name: 'Модель', y, kind: 'model' }, { name: 'Просто держать', y: hold, kind: 'market' }]} /></div>
      </div>
    </Section>
  )
}

function Misses({ d, mode }: { d: Done; mode: ReturnType<typeof modeOf> }) {
  const worst = useMemo(() => { const z = d.r.map((r, i) => { const q = d.q?.[i], w = q ? (q[5] - q[1]) / 2.56 : 1; return [q ? Math.abs(r - q[3]) / w : Math.abs(r), i] }); return z.sort((x, y) => y[0] - x[0]).slice(0, 5) }, [d])
  return <Section title="Худшие промахи" note="Пять раз, когда цена ушла от прогноза дальше всего, в обычных ходах σ."><ul className="q-miss">{worst.map(([z, i]) => <li key={i}><span className="q-sigma">{d.q ? z.toFixed(1).replace('.', ',') + ' σ' : pc(z, 1)}</span><One d={d} i={i} mode={mode} /></li>)}</ul></Section>
}

function All({ s, model }: { s: SummaryFile; model: string }) {
  const rows = REGISTRY.flatMap((a) => modeOf(a).horizons.map((H) => ({ a, H, h: s.assets[a.id]?.h?.[H], skip: s.assets[a.id]?.skip }))).filter((x, i, all) => x.h || all.findIndex((y) => y.a === x.a) === i), [open, setOpen] = useState(false)
  const k = rows.filter((x) => { const e = x.h?.m[model] ?? x.h?.m.garch; return e && e.edge[0] > 0 && e.pHolm < 0.05 }), n = rows.filter((x) => x.h).length
  return (
    <Section title="Все активы сразу" note={`Проверок ${n}. С поправкой на их число направление лучше монетки: ${k.length ? k.map((x) => `${x.a.name}, ${hName(modeOf(x.a), x.H)}`).join('; ') : 'нигде'}. Общего вывода по всем рынкам не делаем: у каждого своя история.`}>
      <div className="scrollx"><table className="qt"><thead><tr><th>Актив</th><th>Срок</th><th className="r">Прогнозов</th><th className="r">Угадано</th><th className="r">Рост сам по себе</th><th className="r">Брайер</th><th className="r">В интервале 80 %</th><th>Направление</th></tr></thead><tbody>
        {(open ? rows : rows.slice(0, 12)).map(({ a, H, h, skip }) => { const e = h?.m[model] ?? h?.m.garch; return <tr key={a.id + H}><td><button type="button" className="link cursor-pointer" onClick={() => { setAsset(a.id); window.scrollTo(0, 0) }}>{a.name}</button></td>{!h || !e ? <td colSpan={7} className="text-fg-3">{skip ?? 'нет данных'}</td> : <><td className="text-fg-2">{hName(modeOf(a), H)}</td><td className="r">{h.n.toLocaleString('ru-RU')}</td><td className="r">{pc(e.hit)}</td><td className="r text-fg-2">{pc(h.up)}</td><td className="r">{c4(e.brier)}</td><td className="r">{pc(e.cov[1].k)}</td><td className={h.n >= 200 && e.edge[0] > 0 && e.pHolm < 0.05 ? 'text-good' : 'text-fg-2'}>{h.n < 200 ? 'рано судить' : e.edge[0] > 0 && e.pHolm < 0.05 ? 'лучше монетки' : 'не лучше монетки'}</td></>}</tr> })}
      </tbody></table></div>
      {rows.length > 12 && <button type="button" className="btn mt-4" onClick={() => setOpen(!open)}>{open ? 'Свернуть' : `Показать все ${rows.length}`}</button>}
    </Section>
  )
}
