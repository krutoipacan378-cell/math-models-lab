import { useEffect, useMemo, useState } from 'react'
import { usePersistentState } from '../lib/storage'
import { hName, MODEL_NAME, money, pc, spc, useHist, when } from '../quant/data'
import { race, type ModelId } from '../quant/engine'
import { Fan, type Levels } from '../quant/Fan'
import { ask, EXAMPLES, type Answer } from '../quant/ask'
import { AssetPicker, horizonItems, hstat, Section, Seg, strength, useChoice, useEdgeText } from '../quant/ui'
import { useForecast } from '../quant/useForecast'

const WHAT: Record<ModelId, [string, string]> = {
  rw: ['Цена шагает случайно с волатильностью последних шагов. Это планка: модель сложнее обязана быть лучше.', 'Не знает про всплески и тяжёлые хвосты.'],
  garch: ['Волатильность помнит прошлое: после резкого движения шаги крупнее, потом успокаиваются. Хвосты по Стьюденту.', 'Направление не предсказывает. Новости видит только после того, как цена уже дёрнулась.'],
  boot: ['Берёт куски настоящих доходностей и склеивает в новые пути под нынешнюю волатильность.', 'Чего не было в истории, того не покажет.'],
  ergo: ['Маленький трансформер: читает 96 последних свечей и даёт распределение следующей. Пути строит шаг за шагом.', 'Видит только цену одной монеты. Новостей, стакана и других рынков не знает.'],
}

export function Forecast() {
  const c = useChoice(), { a, mode, H, model, stat } = c, { data: h, error, loading, reload } = useHist(a.id)
  const [N, setN] = usePersistentState('q-n', 4096), [view, setView] = usePersistentState<'all' | 'near' | 'ahead'>('q-view', 'all'), [line, setLine] = usePersistentState<'line' | 'candles'>('q-line', 'line'), [look, setLook] = usePersistentState<'fan' | 'grid'>('q-look', 'fan')
  const back = view === 'ahead' ? 0 : view === 'near' ? (mode.kind === 'crypto' ? 24 : 40) : mode.ctx
  const { f, error: ferr, busy, step } = useForecast(c.ready ? h : null, { model, H, N, W: 760, R: 460, back, cols: mode.kind === 'crypto' ? 24 : H, rows: 24 })
  const [side, setSide] = useState<1 | -1>(1), [lv, setLv] = useState<Levels | null>(null), [fee, setFee] = usePersistentState<Record<string, number>>('q-fee', {})
  const cost = fee[mode.kind] ?? mode.taker, sum = f?.sum
  // новый актив, срок или модель: уровни ставим по ширине прогноза
  useEffect(() => { setLv(null) }, [a.id, H])
  const levels: Levels | null = sum ? { side, stop: lv?.stop ?? Math.expm1((sum.q[5] - sum.q[1]) / 2.56), take: lv?.take ?? Math.expm1((sum.q[5] - sum.q[1]) / 2.56) * 1.5 } : null
  const r = useMemo(() => (f && levels ? race(f.paths, f.H, side, levels.stop, levels.take, 2 * cost, f.vol) : null), [f, side, levels?.stop, levels?.take, cost]) // eslint-disable-line react-hooks/exhaustive-deps
  const edge = useEdgeText(sum, h, cost, H, stat, model), hs = hstat(stat, H), ms = hs?.m[model]
  const S = h ? h.c[h.c.length - 1] : 0, px = (x: number) => money(S * Math.exp(x)), up = (sum?.pUp ?? 0.5) >= 0.5
  const models = (['garch', ...(mode.kind === 'crypto' ? ['ergo'] : []), 'boot', 'rw'] as ModelId[])
  return (
    <div className="page-dense">
      <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-6">
        <div className="min-w-0">
          <h1 className="text-[22px] md:text-[26px]"><span className="sr-only">Прогноз: </span><AssetPicker /></h1>
          {sum ? <p className="hero-num is-model mt-5">{pc(up ? sum.pUp : 1 - sum.pUp).replace(' %', '')}<small> % {up ? 'вверх' : 'вниз'}</small></p> : <p className="mt-6 text-[20px] italic text-fg-2">{error || ferr || (loading ? 'Загружаем цены.' : 'Считаем пути.')}</p>}
          {sum && h && <p className="mt-3 max-w-[60ch] text-[19px] italic text-fg-2">{hName(mode, H)} от цены {money(S)}. {strength(sum.pUp)}</p>}
          {(error && !h || ferr) && <button type="button" className="btn mt-5" onClick={reload}>Загрузить заново</button>}
        </div>
        <div className="flex flex-col items-start gap-1 md:items-end">
          {mode.horizons.length > 1 && <Seg label="Срок" value={H} set={c.setH} items={horizonItems(a)} />}
          <div className="seg" role="group" aria-label="Модель">{models.map((m) => <button key={m} type="button" aria-pressed={m === model} disabled={m === 'ergo' && !c.hasErgo} title={m === 'ergo' && !c.hasErgo ? 'Модель ещё не обучена' : undefined} onClick={() => c.setModel(m)}>{MODEL_NAME[m]}{m === 'ergo' && !c.hasErgo ? ' (не обучена)' : ''}</button>)}</div>
          <Seg label="Число путей" value={N} set={setN} items={[[1024, '1 024'], [4096, '4 096'], [10240, '10 240 путей']] as const} />
        </div>
      </div>

      {f && h && levels && (
        <>
          <div className="mt-8 flex flex-wrap justify-between gap-x-8">
            <Seg label="Отрезок" value={view} set={setView} items={[['all', 'Всё'], ['near', 'Недавнее'], ['ahead', 'Вперёд']] as const} />
            <div className="flex flex-wrap gap-x-8"><Seg label="Прошлое" value={line} set={setLine} items={[['line', 'линия'], ['candles', 'свечи']] as const} /><Seg label="Будущее" value={look} set={setLook} items={[['fan', 'веер'], ['grid', 'сетка']] as const} /></div>
          </div>
          <Fan f={f} busy={busy} share={view === 'near' ? 0.62 : 0.5} candles={line === 'candles'} grid={look === 'grid'} levels={levels} onLevels={setLv} className="mt-3" />
          <p className={'text-[14px] ' + (h.stale ? 'text-warn' : 'text-fg-3')}>{h.stale ? `Источник цен не отвечает. Последние данные: ${when(mode, h.t[h.t.length - 1])}.` : mode.kind === 'crypto' ? `${h.source}, последняя закрытая свеча ${when(mode, h.t[h.t.length - 1])}. Цена сейчас ${money(h.price)}.` : `${h.source}, закрытие ${when(mode, h.t[h.t.length - 1])}.`} {busy && model === 'ergo' ? `Считаем: ${pc(step, 0)}.` : `Расчёт занял ${Math.round(f.ms).toLocaleString('ru-RU')} мс${f.device ? `, ${f.device}` : ''}.`}</p>

          <div className="mt-14 grid gap-x-16 gap-y-14 lg:grid-cols-2">
            <section>
              <h2 className="text-[26px] leading-tight">Где окажется цена</h2>
              <div className="scrollx mt-4"><table className="qt"><thead><tr><th>Вероятность</th><th className="r">от</th><th className="r">до</th><th className="r">ширина</th></tr></thead><tbody>
                {([['50 %', 2, 4], ['80 %', 1, 5], ['95 %', 0, 6]] as const).map(([t, l, u]) => <tr key={t}><td>{t}</td><td className="r">{px(sum!.q[l])}</td><td className="r">{px(sum!.q[u])}</td><td className="r">{pc(Math.expm1(sum!.q[u]) - Math.expm1(sum!.q[l]), 2)}</td></tr>)}
              </tbody></table></div>
              <p className="mt-4 text-[16px] leading-relaxed text-fg-2">Середина {px(sum!.q[3])}. Вверх {sum!.up.toLocaleString('ru-RU')} путей из {sum!.N.toLocaleString('ru-RU')}, погрешность самого счёта ±{pc(1.96 * sum!.se)}.</p>
              {ms && <p className="mt-3 text-[16px] leading-relaxed text-fg-2">На истории в интервал 80 % цена попадала в {pc(ms.cov[1].k)} случаев, прогнозов {hs!.n.toLocaleString('ru-RU')}.</p>}
            </section>
            <section>
              <div className="flex flex-wrap items-baseline justify-between gap-3"><h2 className="text-[26px] leading-tight">Стоп или тейк</h2><Seg label="Сторона" value={side} set={setSide} items={[[1, 'лонг'], [-1, 'шорт']] as const} /></div>
              {r && <>
                <div className="mt-5 flex h-9 w-full gap-[2px]" role="img" aria-label={`Стоп ${pc(r.stop, 0)}, ничего ${pc(r.none, 0)}, тейк ${pc(r.take, 0)}`}>
                  <span style={{ flexGrow: r.stop, background: 'var(--d2)' }} /><span style={{ flexGrow: r.none, background: 'var(--d0)' }} /><span style={{ flexGrow: r.take, background: 'var(--d4)' }} />
                </div>
                <dl className="mt-2 grid grid-cols-3 text-[15px]"><div><dt className="text-fg-3">стоп первым</dt><dd className="text-[24px]">{pc(r.stop)}</dd></div><div className="text-center"><dt className="text-fg-3">ни один</dt><dd className="text-[24px]">{pc(r.none)}</dd></div><div className="text-right"><dt className="text-fg-3">тейк первым</dt><dd className="text-[24px]">{pc(r.take)}</dd></div></dl>
                <div className="mt-6 grid gap-x-10 gap-y-3 sm:grid-cols-2">
                  {(['stop', 'take'] as const).map((k) => <label key={k} className="text-[15px] text-fg-2"><span className="flex justify-between"><span>{k === 'stop' ? 'Стоп' : 'Тейк'} {money(S * (1 + (k === 'take' ? side : -side) * levels[k]))}</span><span>{pc(levels[k], 2)}</span></span><input type="range" min={0.1} max={3} step={0.02} value={levels[k] / Math.expm1((sum!.q[5] - sum!.q[1]) / 2.56)} onChange={(e) => setLv({ ...levels, [k]: +e.target.value * Math.expm1((sum!.q[5] - sum!.q[1]) / 2.56) })} /></label>)}
                </div>
                <dl className="facts mt-4">
                  <div><dt>Ожидание сделки после комиссии</dt><dd>{spc(r.ev, 3)}</dd></div>
                  <div><dt><label htmlFor="fee">Комиссия за сторону, %</label></dt><dd><input id="fee" className="field field-dense w-20 text-right" inputMode="decimal" key={mode.kind} defaultValue={String(+(cost * 100).toFixed(4)).replace('.', ',')} onChange={(e) => { const v = parseFloat(e.target.value.replace(',', '.')); if (v >= 0 && v < 5) setFee((p) => ({ ...p, [mode.kind]: v / 100 })) }} /></dd></div>
                </dl>
                <p className="mt-3 text-[14px] leading-relaxed text-fg-3">Линии на графике можно двигать. Касания внутри шага оценены приближённо. Если шаг задел обе линии, засчитан стоп.</p>
              </>}
            </section>
          </div>
          {edge && <section className="mt-16 border-t border-line pt-8"><h2 className="text-[34px] leading-tight md:text-[44px]">{edge.title}</h2><p className="mt-3 max-w-[64ch] text-[18px] leading-relaxed text-fg-2">{edge.text}</p></section>}
        </>
      )}
      <Ask sel={a.id} stats={c.stats} />
      <Section title={MODEL_NAME[model]} note={WHAT[model][0]}>
        <dl className="facts max-w-[820px]">
          <div><dt>Данные</dt><dd>{mode.kind === 'crypto' ? '5-минутные свечи Binance' : 'дневные цены с поправкой на дивиденды и сплиты'}</dd></div>
          {model === 'garch' && f && <div><dt>Параметры</dt><dd>α {f.garch.alpha.toFixed(3).replace('.', ',')}, β {f.garch.beta.toFixed(3).replace('.', ',')}, степеней свободы {f.garch.nu.toFixed(1).replace('.', ',')}</dd></div>}
          {hs && <div><dt>Проверка на истории</dt><dd>{new Date(hs.from * 1000).toLocaleDateString('ru-RU')} – {new Date(hs.to * 1000).toLocaleDateString('ru-RU')}, прогнозов {hs.n.toLocaleString('ru-RU')}</dd></div>}
          {ms && <div><dt>Ошибка Брайера, у монетки 0,25</dt><dd>{ms.brier.toFixed(4).replace('.', ',')}</dd></div>}
          {ms && <div><dt>Угаданное направление</dt><dd>{pc(ms.hit)}, с погрешностью {pc(ms.hitCi[0])} – {pc(ms.hitCi[1])}</dd></div>}
          {!hs && c.ready && <div><dt>Проверка на истории</dt><dd>{stat?.skip ?? 'нет данных'}</dd></div>}
          <div><dt>Слабое место</dt><dd className="max-w-[46ch] text-right max-sm:text-left">{WHAT[model][1]}</dd></div>
        </dl>
        <p className="mt-6 flex flex-wrap gap-x-8 gap-y-2 text-[17px] italic"><a className="link" href="#/how">Как это работает</a><a className="link" href="#/check">Все результаты проверки</a></p>
      </Section>
    </div>
  )
}

function Ask({ sel, stats }: { sel: string; stats: Parameters<typeof ask>[2]['stats'] }) {
  const [q, setQ] = useState(''), [res, setRes] = useState<{ q: string; a: Answer | null } | null>(null)
  const run = async (t: string) => { if (!t.trim()) return; setQ(t); setRes({ q: t, a: null }); const r = await ask(t, sel, { stats }); setRes({ q: t, a: r }) }
  return (
    <Section title="Спросить модель" note="Вопрос разбирается по шаблонам, а ответ считает симулятор: 1 024 пути на каждый вопрос. Это не языковая модель.">
      <form className="flex max-w-[820px] items-end gap-4" onSubmit={(e) => { e.preventDefault(); void run(q) }}>
        <label className="min-w-0 flex-1"><span className="sr-only">Вопрос</span><input className="field w-full" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Вырастет ли биткоин за 2 часа?" enterKeyHint="send" /></label>
        <button className="btn btn-main" type="submit" disabled={!q.trim()}>Посчитать</button>
      </form>
      {res && <div className="mt-8 max-w-[820px]" aria-live="polite">{res.a ? <>{res.a.lines.length > 0 && <ol className="ask-lines">{res.a.lines.map((l, i) => <li key={l} style={{ animationDelay: `${i * 130}ms` }}>{l}</li>)}</ol>}<p className="mt-5 text-[21px] leading-snug">{res.a.text}</p></> : <p className="italic text-fg-2">Считаем пути.</p>}</div>}
      {(!res || res.a?.examples) && <ul className="mt-5 flex max-w-[820px] flex-col items-start gap-1">{EXAMPLES.map((e) => <li key={e}><button type="button" className="link min-h-9 cursor-pointer text-left text-[16px] italic text-fg-2 hover:text-fg" onClick={() => void run(e)}>{e}</button></li>)}</ul>}
    </Section>
  )
}
