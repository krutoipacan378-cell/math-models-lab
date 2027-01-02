import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { REGISTRY } from '../lib/assets'
import { usePersistentState } from '../lib/storage'
import { hName, type HStat, MODEL_NAME, money, pc, setAsset, spc, useAsset, useHist, when } from '../quant/data'
import { race, type ModelId, type Summary } from '../quant/engine'
import { Fan, type Levels } from '../quant/Fan'
import { ask, EXAMPLES, type Answer } from '../quant/ask'
import { AssetPicker, Ctl, edgeOf, horizonItems, hstat, Section, Seg, strength, useChoice, useEdgeText } from '../quant/ui'
import { useForecast } from '../quant/useForecast'
import type { Res } from '../quant/worker'

const WHAT: Record<ModelId, [string, string]> = {
  ai: ['GARCH строит пути, а маленькая нейросеть смотрит на рынок и на свои последние промахи и правит их разброс.', 'Направление не предсказывает: меняется только ширина веера. Новостей не видит.'],
  rw: ['Цена шагает случайно с волатильностью последних шагов. Это планка: модель сложнее обязана быть лучше.', 'Не знает про всплески и тяжёлые хвосты.'],
  garch: ['Волатильность помнит прошлое: после резкого движения шаги крупнее, потом успокаиваются. Хвосты по Стьюденту.', 'Направление не предсказывает. Новости видит только после того, как цена уже дёрнулась.'],
  boot: ['Берёт куски настоящих доходностей и склеивает в новые пути под нынешнюю волатильность.', 'Чего не было в истории, того не покажет.'],
  ergo: ['Маленький трансформер: читает 96 последних свечей и даёт распределение следующей. Пути строит шаг за шагом.', 'Видит только цену одной монеты. Новостей, стакана и других рынков не знает.'],
}

export function Forecast() {
  const c = useChoice(), { a, mode, H, model, stat } = c, { data: h, error, loading, reload } = useHist(a.id)
  const [nAll, setNAll] = usePersistentState('q-n', 4096), [nErgo, setNErgo] = usePersistentState('q-n-ergo', 1024), [view, setView] = usePersistentState<'all' | 'near' | 'ahead'>('q-view', 'all'), [line, setLine] = usePersistentState<'line' | 'candles'>('q-line', 'line'), [look, setLook] = usePersistentState<'fan' | 'grid'>('q-look', 'fan')
  const N = model === 'ergo' ? nErgo : nAll, setN = model === 'ergo' ? setNErgo : setNAll // нейросеть медленнее, у неё свой счёт путей
  const back = view === 'ahead' ? 0 : view === 'near' ? (mode.kind === 'crypto' ? 24 : 40) : mode.ctx
  const { f, error: ferr, busy, step } = useForecast(c.ready ? h : null, { model, H, N, W: 760, R: 460, back, cols: mode.kind === 'crypto' ? 24 : H, rows: 24 })
  const wait = model === 'ergo' ? `Нейросеть строит пути прямо в браузере. Готово ${Math.round(step * 100)}\u00a0%.` : 'Считаем пути.'
  const [side, setSide] = useState<1 | -1>(1), [lv, setLv] = useState<Levels | null>(null), [fee, setFee] = usePersistentState<Record<string, number>>('q-fee', {})
  const cost = fee[mode.kind] ?? mode.taker, sum = f?.sum
  // новый актив, срок или модель: уровни ставим по ширине прогноза
  useEffect(() => { setLv(null) }, [a.id, H])
  const levels: Levels | null = sum ? { side, stop: lv?.stop ?? Math.expm1((sum.q[5] - sum.q[1]) / 2.56), take: lv?.take ?? Math.expm1((sum.q[5] - sum.q[1]) / 2.56) * 1.5 } : null
  const r = useMemo(() => (f && levels ? race(f.paths, f.H, side, levels.stop, levels.take, 2 * cost, f.vol) : null), [f, side, levels?.stop, levels?.take, cost]) // eslint-disable-line react-hooks/exhaustive-deps
  const edge = useEdgeText(sum, h, cost, H, stat, model), hs = hstat(stat, H), ms = hs?.m[model]
  const S = h ? h.c[h.c.length - 1] : 0, px = (x: number) => money(S * Math.exp(x)), up = (sum?.pUp ?? 0.5) >= 0.5
  const models = (['ai', 'garch', ...(mode.kind === 'crypto' ? ['ergo'] : []), 'boot', 'rw'] as ModelId[])
  const ref = h ? h.c[h.c.length - (h.mode.kind === 'crypto' ? 289 : 2)] : 0, ch = h && ref ? h.price / ref - 1 : 0, p = sum?.pUp ?? 0.5, unit = sum ? Math.expm1((sum.q[5] - sum.q[1]) / 2.56) : 1
  return (
    <div className="page-dense grid gap-4">
      <section className="card q-top">
        <div className="q-top-a">
          <div className="min-w-0">
            <h1 className="flex items-baseline gap-3"><span className="sr-only">Прогноз: </span><span className="q-name">{a.name}</span><span className="lg:hidden"><AssetPicker className="text-[18px]" /></span><span className="text-[15px] font-medium tracking-normal text-fg-3">{a.ticker}</span><Step /></h1>
            {h && <p className="num mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px] text-fg-2"><span className="mr-1 text-[28px] font-semibold leading-none tracking-[-0.03em] text-fg">{money(h.price)}<span className="ml-1 text-[17px] font-medium text-fg-3">$</span></span><span className={'pill ' + (ch >= 0 ? 'is-good' : 'is-bad')}>{spc(ch)}</span>{mode.kind === 'crypto' ? 'за сутки' : `за день, закрытие ${when(mode, h.t[h.t.length - 1])}`}</p>}
          </div>
          <div className={'q-top-p ' + (busy ? 'opacity-60' : '')}>
            {sum && h ? <>
              <p className="hero-num is-model">{pc(up ? sum.pUp : 1 - sum.pUp).replace('\u00a0%', '')}<small> % {up ? 'вверх' : 'вниз'}</small></p>
              <div className="min-w-0">
                <p className="text-[15.5px] leading-snug">{hName(mode, H)} от цены {money(S)}. <b className="font-semibold">{strength(sum.pUp)}</b></p>
                <div className="odds mt-3 max-w-none!" role="img" aria-label={`Вверх ${pc(p)}, вниз ${pc(1 - p)}`}><span style={{ flexGrow: 1 - p }} /><span style={{ flexGrow: p }} /></div>
                <p className="num mt-2 flex justify-between gap-3 text-[13px] text-fg-2"><span>вниз {pc(1 - p)}</span><span>вверх {pc(p)}</span></p>
              </div>
            </> : <div className="py-3"><p className="text-[17px] text-fg-2" role="status">{error || ferr || (loading ? 'Загружаем цены.' : wait)}</p>{(error && !h || ferr) && <button type="button" className="btn mt-4" onClick={reload}>Загрузить заново</button>}</div>}
          </div>
        </div>
        <div className="q-bar">
          {mode.horizons.length > 1 && <Ctl label="Срок"><Seg label="Срок" value={H} set={c.setH} items={horizonItems(a)} /></Ctl>}
          <Ctl label="Модель"><div className="seg" role="group" aria-label="Модель">{models.map((m) => <button key={m} type="button" aria-pressed={m === model} disabled={m === 'ergo' && !c.hasErgo} title={m === 'ergo' && !c.hasErgo ? 'Эта модель обучена только на монетах и на 2 часа вперёд' : undefined} onClick={() => c.setModel(m)}>{MODEL_NAME[m]}{m === 'ergo' && !c.hasErgo ? ' (только монеты)' : ''}</button>)}</div></Ctl>
          <Ctl label="Число путей"><Seg label="Число путей" value={N} set={setN} items={[[1024, '1 024'], [4096, '4 096'], [10240, '10 240']] as const} /></Ctl>
        </div>
      </section>

      <div className="q-desk">
      <Section title={`Цена на ${hName(mode, H)} вперёд`} className="q-fan" actions={<>
        <Seg label="Отрезок" value={view} set={setView} items={[['all', 'Всё'], ['near', 'Недавнее'], ['ahead', 'Вперёд']] as const} />
        <Seg label="Прошлое" value={line} set={setLine} items={[['line', 'Линия'], ['candles', 'Свечи']] as const} />
        <Seg label="Будущее" value={look} set={setLook} items={[['fan', 'Веер'], ['grid', 'Сетка']] as const} />
      </>}>
        {f && h && levels ? <>
          <Fan f={f} busy={busy} share={view === 'near' ? 0.62 : 0.5} candles={line === 'candles'} grid={look === 'grid'} levels={levels} onLevels={setLv} />
          <p className={'mt-1 text-[14px] leading-normal ' + (h.stale ? 'text-warn' : 'text-fg-3')}>{h.stale ? `Источник цен не отвечает. Последние данные: ${when(mode, h.t[h.t.length - 1]).replace(/\.$/, '')}.` : mode.kind === 'crypto' ? `${h.source}, последняя закрытая свеча ${when(mode, h.t[h.t.length - 1])}. Цена сейчас ${money(h.price)}.` : `${h.source}, закрытие ${when(mode, h.t[h.t.length - 1]).replace(/\.$/, '')}.`} {busy && model === 'ergo' ? `Считаем: ${pc(step, 0)}.` : `Расчёт занял ${Math.round(f.ms).toLocaleString('ru-RU')} мс${f.device ? `, ${f.device}` : ''}.`}</p>
        </> : <div className="q-wait">{error || ferr || (loading ? 'Загружаем цены.' : wait)}</div>}
      </Section>
        <div className="q-rail">
          {f && h && levels ? <>
          <Section title="Стоп или тейк" actions={<Seg label="Сторона" value={side} set={setSide} items={[[1, 'Лонг'], [-1, 'Шорт']] as const} />}>
            {r && <>
              <div className="q-race" role="img" aria-label={`Стоп ${pc(r.stop, 0)}, ничего ${pc(r.none, 0)}, тейк ${pc(r.take, 0)}`}><span style={{ flexGrow: r.stop, background: 'var(--bad)' }} /><span style={{ flexGrow: r.none, background: 'var(--surface-3)' }} /><span style={{ flexGrow: r.take, background: 'var(--good)' }} /></div>
              <dl className="q-race-n"><div><dt>стоп первым</dt><dd className="text-bad">{pc(r.stop)}</dd></div><div><dt>ни один</dt><dd>{pc(r.none)}</dd></div><div><dt>тейк первым</dt><dd className="text-good">{pc(r.take)}</dd></div></dl>
              <div className="q-levels">
                {(['stop', 'take'] as const).map((k) => <label key={k} className="q-level" data-k={k}><span className="flex items-baseline justify-between gap-2"><span>{k === 'stop' ? 'Стоп' : 'Тейк'} <b>{money(S * (1 + (k === 'take' ? side : -side) * levels[k]))}</b></span><span className="text-fg-3">{pc(levels[k], 2)}</span></span><input type="range" min={0.1} max={3} step={0.02} value={levels[k] / unit} style={{ '--p': `${Math.max(0, Math.min(100, ((levels[k] / unit - 0.1) / 2.9) * 100))}%` } as CSSProperties} onChange={(e) => setLv({ ...levels, [k]: +e.target.value * unit })} /></label>)}
              </div>
              <dl className="facts mt-4">
                <div><dt>Ожидание сделки после комиссии</dt><dd className={'text-[18px]! font-semibold ' + (r.ev > 0 ? 'text-good' : r.ev < 0 ? 'text-bad' : '')}>{spc(r.ev, 3)}</dd></div>
                <div className="items-center!"><dt><label htmlFor="fee">Комиссия за сторону, %</label></dt><dd><input id="fee" className="field field-dense w-20 text-right" inputMode="decimal" key={mode.kind} defaultValue={String(+(cost * 100).toFixed(4)).replace('.', ',')} onChange={(e) => { const v = parseFloat(e.target.value.replace(',', '.')); if (v >= 0 && v < 5) setFee((p) => ({ ...p, [mode.kind]: v / 100 })) }} /></dd></div>
              </dl>
              <p className="mt-3 text-[13.5px] leading-relaxed text-fg-3">Линии на графике можно двигать. Касания внутри шага оценены приближённо. Если шаг задел обе линии, засчитан стоп.</p>
            </>}
          </Section>
          {edge && sum && <Edge edge={edge} e={edgeOf(sum, cost, hs, model)} />}
          </> : <Section title="Стоп или тейк"><p className="text-[14.5px] text-fg-3">{error || ferr ? 'Нет данных.' : 'Появится вместе с прогнозом.'}</p></Section>}
        </div>
      </div>

      {f?.ai && h && sum && <Fixed ai={f.ai} sum={sum} px={px} hs={hs} name={hName(mode, H)} H={H} />}

      <div className="q-grid">
        {f && h && levels && <Section title="Где окажется цена">
            <Ranges sum={sum!} hist={f.hist} px={px} now={money(S)} />
            <p className="mt-4 text-[14.5px] leading-relaxed text-fg-2">Середина {px(sum!.q[3])}. Вверх {sum!.up.toLocaleString('ru-RU')} путей из {sum!.N.toLocaleString('ru-RU')}, погрешность самого счёта ±{pc(1.96 * sum!.se)}.{ms && ` На истории в интервал 80 % цена попадала в ${pc(ms.cov[1].k)} случаев, прогнозов ${hs!.n.toLocaleString('ru-RU')}.`}</p>
          </Section>}
        <Section title={MODEL_NAME[model]} note={WHAT[model][0]} className="q-model">
          <dl className="facts">
            <div><dt>Данные</dt><dd>{mode.kind === 'crypto' ? '5-минутные свечи Binance' : 'дневные цены с поправкой на дивиденды и сплиты'}</dd></div>
            {(model === 'garch' || model === 'ai') && f && <div><dt>Параметры</dt><dd>α {f.garch.alpha.toFixed(3).replace('.', ',')}, β {f.garch.beta.toFixed(3).replace('.', ',')}, степеней свободы {f.garch.nu.toFixed(1).replace('.', ',')}</dd></div>}
            {hs && <div><dt>Проверка на истории</dt><dd>{new Date(hs.from * 1000).toLocaleDateString('ru-RU')} – {new Date(hs.to * 1000).toLocaleDateString('ru-RU')}, прогнозов {hs.n.toLocaleString('ru-RU')}</dd></div>}
            {ms && <div><dt>Ошибка Брайера, у монетки 0,25</dt><dd>{ms.brier.toFixed(4).replace('.', ',')}</dd></div>}
            {ms && <div><dt>Угаданное направление</dt><dd>{pc(ms.hit)}, с погрешностью {pc(ms.hitCi[0])} – {pc(ms.hitCi[1])}</dd></div>}
            {!hs && c.ready && <div><dt>Проверка на истории</dt><dd>{stat?.skip ?? 'нет данных'}</dd></div>}
          </dl>
          <div className="q-weak"><b>Слабое место.</b> {WHAT[model][1]}</div>
          <p className="mt-4 flex flex-wrap gap-2.5"><a className="btn" href="#/how">Как это работает</a><a className="btn" href="#/check">Все результаты проверки</a></p>
        </Section>
        <Ask sel={a.id} stats={c.stats} />
      </div>
    </div>
  )
}

const WHY: Record<string, [string, string]> = { vol: ['Как рынок двигался только что', 'размах последних часов и дней'], miss: ['Свои последние промахи', '20 прошлых прогнозов против факта'], same: ['Этот же час раньше', 'вчера, позавчера и неделю назад'], hour: ['Время суток', 'ночью тише, на открытии США громче'], day: ['День недели', 'выходные и понедельник отличаются'] }
/** Что ИИ поправил в Монте-Карло: до и после, причины, последние промахи и доказательство. */
function Fixed({ ai, sum, px, hs, name, H }: { ai: NonNullable<Res['ai']>; sum: Summary; px: (x: number) => string; hs?: HStat; name: string; H: number }) {
  const d = ai.k - 1, lo = Math.min(ai.was[0], sum.q[1]), hi = Math.max(ai.was[1], sum.q[5]), span = hi - lo || 1e-9, at = (v: number) => ((v - lo) / span) * 100, v = hs?.m.ai?.vsGarch, mx = Math.max(0.04, ...ai.parts.map((p) => Math.abs(p.d))), mm = Math.max(2, ...ai.miss), big = ai.miss.filter((z) => z > 1).length
  const parts = [...ai.parts].sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
  if (!ai.seen) return <Section title="ИИ не вмешался"><p className="text-[15px] text-fg-2">Слишком мало истории цен, чтобы оценить последние промахи. Показан чистый прогноз GARCH.</p></Section>
  return (
    <Section title={Math.abs(d) < 0.015 ? 'ИИ почти не тронул разброс' : `ИИ ${d > 0 ? 'расширил' : 'сузил'} разброс на ${pc(Math.abs(d), 0)}`} note="GARCH построил пути, нейросеть проверила их и поправила ширину веера. Направление она не меняет. Пересчитывается с каждой новой свечой.">
      <div className="ai-fix">
        <div>
          <h3>Интервал 80 % на {name}</h3>
          {([['до поправки', ai.was[0], ai.was[1], 'var(--surface-3)'], ['после', sum.q[1], sum.q[5], 'var(--accent)']] as const).map(([t, a, b, c]) => <div key={t} className="ai-iv"><p><span>{t}</span><b className="num">{px(a)} – {px(b)}</b></p><i><u style={{ left: at(a) + '%', width: at(b) - at(a) + '%', background: c }} /></i></div>)}
          <p className="q-cap">{!v ? 'Проверки на истории для этого срока нет.' : v[1] > 0 ? `Проверка: ${hs!.n.toLocaleString('ru-RU')} прогнозов, которых сеть при обучении не видела. С поправкой точнее, чем без неё, и это не случайность.` : v[2] < 0 ? `Проверка на ${hs!.n.toLocaleString('ru-RU')} прогнозах: для этого актива и срока с поправкой хуже. Лучше выбрать GARCH.` : `Проверка на ${hs!.n.toLocaleString('ru-RU')} прогнозах: для этого актива и срока ${v[0] > 0 ? 'чуть точнее, но разница в пределах случайности' : 'лучше не стало'}.`}</p>
        </div>
        <div>
          <h3>Почему</h3>
          <ul className="ai-why">{parts.map((p) => <li key={p.key}><span>{WHY[p.key][0]}<small>{WHY[p.key][1]}</small></span><i aria-hidden><u className={p.d > 0 ? 'is-up' : ''} style={{ width: (Math.abs(p.d) / mx) * 50 + '%' }} /></i><b className="num">{Math.abs(p.d) < 0.005 ? '0\u00a0%' : spc(p.d, 0)}</b></li>)}</ul>
        </div>
        <div>
          <h3>Последние промахи GARCH</h3>
          <div className="ai-miss" role="img" aria-label={`Из ${ai.miss.length} прошлых прогнозов ${big} раз цена ушла дальше обычного хода`}>{ai.miss.map((z, i) => <i key={i} className={z > 1 ? 'is-big' : ''} style={{ height: Math.max(3, (z / mm) * 100) + '%' }} title={`ход ${z.toFixed(1).replace('.', ',')} от обычного`} />)}<span style={{ bottom: (1 / mm) * 100 + '%' }}>обычный ход</span></div>
          <p className="q-cap">{ai.miss.length} прошлых сроков подряд, последний справа. {big} из {ai.miss.length} раз цена ушла дальше, чем обычно ждёт модель. В среднем так бывает примерно в трети случаев{H === 20 ? ', но сроков по 20 дней мало' : ''}.</p>
        </div>
      </div>
    </Section>
  )
}

/** Соседний актив: кнопками или клавишами [ и ]. */
function Step() {
  const a = useAsset(), go = (d: number) => { const i = REGISTRY.findIndex((x) => x.id === a.id); setAsset(REGISTRY[(i + d + REGISTRY.length) % REGISTRY.length].id) }, ref = useRef(go); ref.current = go
  useEffect(() => { const on = (e: KeyboardEvent) => { if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || e.ctrlKey || e.metaKey || e.altKey) return; if (e.code === 'BracketLeft') ref.current(-1); else if (e.code === 'BracketRight') ref.current(1) }; addEventListener('keydown', on); return () => removeEventListener('keydown', on) }, [])
  return <span className="ml-auto flex gap-1.5 self-center">{([[-1, 'Предыдущий актив, клавиша [', 'M10 3.5 5.5 8l4.500 4.500'], [1, 'Следующий актив, клавиша ]', 'M6 3.500 10.500 8 6 12.500']] as const).map(([d, t, p]) => <button key={d} type="button" className="step-btn" title={t} aria-label={t} onClick={() => go(d)}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={p} /></svg></button>)}</span>
}

/** Вывод о преимуществе: слова и две полосы одной шкалы, ход против издержек. */
function Edge({ edge, e }: { edge: { title: string; text: string }; e: ReturnType<typeof edgeOf> }) {
  const m = Math.max(e.gross, e.need, 1e-12)
  return (
    <section className={'card q-edge ' + (e.yes ? 'is-yes' : '')}>
      <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden className="flex-none"><circle cx="22" cy="22" r="21" fill="var(--tone-soft)" stroke="var(--tone)" strokeOpacity="0.5" /><path d={e.yes ? 'M14 22.5l5.5 5.5L30.5 17' : 'M14 18.5h16M14 25.5h16'} stroke="var(--tone)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>
      <div className="min-w-0 flex-1 basis-[210px]"><h2 className="text-[20px] leading-tight">{edge.title}</h2><p className="mt-1.5 text-[15px] leading-relaxed text-fg-2">{edge.text}</p></div>
      <div className="q-edge-b" aria-hidden><span>средний ход</span><i><u style={{ width: (e.gross / m) * 100 + '%', background: 'var(--accent)' }} /></i><span>комиссия и погрешность</span><i><u style={{ width: (e.need / m) * 100 + '%', background: 'var(--tone)' }} /></i></div>
    </section>
  )
}

/** Плотность цен в конце срока и три интервала под ней, всё на одной шкале. */
function Ranges({ sum, hist, px, now }: { sum: Summary; hist: Float32Array; px: (x: number) => string; now: string }) {
  const lo = sum.q[0], hi = sum.q[6], span = hi - lo || 1e-9, a = lo - span * 0.31, b = hi + span * 0.31, at = (v: number) => ((v - a) / (b - a)) * 100, x0 = Math.max(0, Math.min(100, at(0)))
  const d = useMemo(() => {
    const n = 96, ct = new Float64Array(n); for (const v of hist) { const i = Math.floor(((v - a) / (b - a)) * n); if (i >= 0 && i < n) ct[i]++ }
    const sm = Array.from(ct, (_, i) => { let s = 0, k = 0; for (let j = -6; j <= 6; j++) if (ct[i + j] !== undefined) { const g = Math.exp((-j * j) / 9); s += g * ct[i + j]; k += g } return s / k }), m = Math.max(...sm, 1)
    return sm.map((v, i) => `${i ? 'L' : 'M'}${(((i + 0.5) / n) * 100).toFixed(2)} ${(98 - (v / m) * 92).toFixed(2)}`).join('')
  }, [hist, a, b])
  return (
    <div className="q-ranges">
      <span className="q-now" style={{ left: x0 + '%' }}><span>{now}</span></span>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <defs><linearGradient id="q-hi" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--good)" stopOpacity="0.5" /><stop offset="1" stopColor="var(--good)" stopOpacity="0.06" /></linearGradient><linearGradient id="q-lo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--bad)" stopOpacity="0.5" /><stop offset="1" stopColor="var(--bad)" stopOpacity="0.06" /></linearGradient><clipPath id="q-cl"><rect x="0" y="0" width={x0} height="100" /></clipPath><clipPath id="q-cr"><rect x={x0} y="0" width={100 - x0} height="100" /></clipPath></defs>
        {(['lo', 'hi'] as const).map((k) => <g key={k} clipPath={`url(#${k === 'lo' ? 'q-cl' : 'q-cr'})`}><path d={d + 'L100 98L0 98Z'} fill={`url(#q-${k})`} /><path d={d} fill="none" stroke={k === 'lo' ? 'var(--bad)' : 'var(--good)'} strokeWidth="2" vectorEffect="non-scaling-stroke" /></g>)}
      </svg>
      <ul>
        {([['50 %', 2, 4, 'var(--accent)'], ['80 %', 1, 5, 'color-mix(in srgb, var(--accent) 62%, var(--surface))'], ['95 %', 0, 6, 'color-mix(in srgb, var(--accent) 34%, var(--surface))']] as const).map(([t, l, u, col]) => (
          <li key={t}>
            <p><b>{t}</b><span>ширина {pc(Math.expm1(sum.q[u]) - Math.expm1(sum.q[l]), 2)}</span></p>
            <div><em style={{ right: 100 - at(sum.q[l]) + '%' }}>{px(sum.q[l])}</em><i style={{ left: at(sum.q[l]) + '%', width: at(sum.q[u]) - at(sum.q[l]) + '%', background: col }} /><em style={{ left: at(sum.q[u]) + '%' }}>{px(sum.q[u])}</em></div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Ask({ sel, stats }: { sel: string; stats: Parameters<typeof ask>[2]['stats'] }) {
  const [q, setQ] = useState(''), [res, setRes] = useState<{ q: string; a: Answer | null } | null>(null)
  const run = async (t: string) => { if (!t.trim()) return; setQ(t); setRes({ q: t, a: null }); const r = await ask(t, sel, { stats }); setRes({ q: t, a: r }) }
  return (
    <Section title="Спросить модель" note="Вопрос разбирается по шаблонам, а ответ считает симулятор: 1 024 пути на каждый вопрос. Это не языковая модель." className="q-ask">
      <form className="flex flex-wrap gap-2.5" onSubmit={(e) => { e.preventDefault(); void run(q) }}>
        <label className="min-w-0 flex-1 basis-[190px]"><span className="sr-only">Вопрос</span><input className="field w-full" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Вырастет ли биткоин за 2 часа?" enterKeyHint="send" /></label>
        <button className="btn btn-main min-h-[46px]! px-5!" type="submit" disabled={!q.trim()}>Посчитать</button>
      </form>
      <ul className="mt-3 flex flex-wrap gap-2">{EXAMPLES.map((e) => <li key={e}><button type="button" className="chip text-left" aria-pressed={res?.q === e} onClick={() => void run(e)}>{e}</button></li>)}</ul>
      <div className={'q-answer ' + (res ? '' : 'is-empty')} aria-live="polite">{!res ? 'Ответ появится здесь.' : res.a ? <><p className="text-[16.5px] font-medium leading-snug">{res.a.text}</p>{res.a.lines.length > 0 && <ol className="ask-lines">{res.a.lines.map((l, i) => <li key={l} style={{ animationDelay: `${i * 130}ms` }}>{l}</li>)}</ol>}</> : <p className="text-fg-2">Считаем пути.</p>}</div>
    </Section>
  )
}
