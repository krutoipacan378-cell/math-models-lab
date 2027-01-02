import { useEffect, useState, type ReactNode } from 'react'
import { useCanvas } from '../hooks/useCanvas'
import { usePalette } from '../hooks/useTheme'
import { FONT } from '../lib/font'
import { loadHist, money, pc, spc, useFile, type Hist, type SummaryFile } from '../quant/data'
import { Fan } from '../quant/Fan'
import { explain, forecast, type Explain, type Forecast } from '../quant/useForecast'
import { Section } from '../quant/ui'

type Meta = { version: string; trained: string; params: number; layers: number; heads: number; d: number; split: Record<string, [string, string]>; valLoss: number; uniLoss: number }
const NAMES: Record<string, string> = { btc: 'Bitcoin', eth: 'Ethereum', sol: 'Solana', xrp: 'XRP', ton: 'Toncoin' }, c4 = (x: number) => x.toFixed(4).replace('.', ',').replace('-', '−')

const rgba = (c: string, a: number) => { const h = c.trim().replace('#', ''); return `rgba(${[0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(',')},${a})` }
function Price({ h }: { h: Hist }) {
  const pal = usePalette(), c = h.c.slice(-97), t = h.t.slice(-97), hm = (ms: number) => new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  const { ref } = useCanvas((x, w, hh) => {
    x.clearRect(0, 0, w, hh); const lo = Math.min(...c), hi = Math.max(...c), B = hh - 26, iw = w - 64, X = (i: number) => (i / 96) * iw, Y = (v: number) => 12 + (1 - (v - lo) / (hi - lo || 1)) * (B - 24)
    x.font = '13px ' + FONT; x.textBaseline = 'middle'; x.fillStyle = pal.fg3; x.strokeStyle = pal.grid
    for (const v of [lo, (lo + hi) / 2, hi]) { const yy = Math.round(Y(v)) + 0.5; x.beginPath(); x.moveTo(0, yy); x.lineTo(iw, yy); x.stroke(); x.fillText(money(v), iw + 12, yy) }
    const path = () => { x.beginPath(); c.forEach((v, i) => (i ? x.lineTo(X(i), Y(v)) : x.moveTo(X(i), Y(v)))) }, gr = x.createLinearGradient(0, 0, 0, B); gr.addColorStop(0, rgba(pal.market, 0.16)); gr.addColorStop(1, rgba(pal.market, 0))
    path(); x.lineTo(iw, B); x.lineTo(0, B); x.closePath(); x.fillStyle = gr; x.fill(); path(); x.strokeStyle = pal.market; x.lineWidth = 2; x.lineJoin = 'round'; x.stroke()
    x.fillStyle = pal.market; x.beginPath(); x.arc(iw, Y(c[96]), 4, 0, 7); x.fill(); x.fillStyle = pal.fg3; x.textBaseline = 'alphabetic'; x.textAlign = 'left'; x.fillText(hm(t[0]), 0, hh - 6); x.textAlign = 'right'; x.fillText(hm(t[96]), iw, hh - 6); x.textAlign = 'left'; x.lineWidth = 1
  }, [h, pal])
  return <canvas ref={ref} className="block h-[190px] w-full" role="img" aria-label="Цена Bitcoin за последние 96 свечей" />
}
function Tokens({ e }: { e: Explain }) {
  const pal = usePalette(), [at, set] = useState(95)
  const { ref } = useCanvas((x, w, hh) => { x.clearRect(0, 0, w, hh); const s = w / 96, mid = hh / 2; x.fillStyle = pal.line; x.fillRect(0, mid - 0.5, w, 1); e.tok.forEach((t, i) => { const v = (t - 127.5) / 127.5, len = Math.max(1.5, Math.abs(v) * (mid - 2)); x.fillStyle = i === at ? pal.market : rgba(v >= 0 ? pal.good : pal.bad, 0.85); x.beginPath(); x.roundRect(i * s, v >= 0 ? mid - len : mid, Math.max(1, s - 1.5), len, 1.5); x.fill() }) }, [e, pal, at])
  return <><canvas ref={ref} className="block h-[150px] w-full" role="img" aria-label={'Токены: ' + e.tok.slice(-12).join(', ')} onPointerMove={(p) => { const b = p.currentTarget.getBoundingClientRect(); set(Math.max(0, Math.min(95, Math.floor(((p.clientX - b.left) / b.width) * 96)))) }} /><p className="q-cap">Свеча {at + 1} из 96, токен {e.tok[at]} из 255. Ноль: самое сильное падение, 255: самый сильный рост.</p></>
}
function Next({ e, pick }: { e: Explain; pick: number }) {
  const pal = usePalette()
  const { ref } = useCanvas((x, w, hh) => { x.clearRect(0, 0, w, hh); const m = Math.max(...e.prob), s = w / 256; e.prob.forEach((p, i) => { const y = (p / m) * (hh - 8), bw = i === pick ? Math.max(3, s) : Math.max(1, s * 0.62); x.fillStyle = i === pick ? pal.market : rgba(i < 128 ? pal.bad : pal.good, 0.75); x.fillRect((i + 0.5) * s - bw / 2, hh - y, bw, y) }); x.fillStyle = pal.line; x.fillRect(0, hh - 1, w, 1) }, [e, pal, pick])
  return <canvas ref={ref} className="block h-[170px] w-full" role="img" aria-label="Вероятность каждого из 256 токенов следующей свечи" />
}
const Step = ({ n, title, text, children, span = 3 }: { n: number; title: string; text: ReactNode; children?: ReactNode; span?: 2 | 3 | 4 | 6 }) => (
  <li className={`card q-step is-${span}`}>
    <div className="q-step-h"><span>{n}</span><div><h2>{title}</h2><p>{text}</p></div></div>
    <div className="q-step-b">{children}</div>
  </li>
)

export function How() {
  const meta = useFile<Meta>('ergodic1.json').data, st = useFile<SummaryFile>('summary.json').data
  const [h, setH] = useState<Hist | null>(null), [e, setE] = useState<Explain | null>(null), [f, setF] = useState<Forecast | null>(null), [err, setErr] = useState(''), [pick, setPick] = useState(140), [go, setGo] = useState(0)
  useEffect(() => { void loadHist('btc').then(setH, () => setErr('Источник цен сейчас недоступен.')) }, [])
  useEffect(() => { if (!h || !go) return; let on = true; setErr(''); void (async () => { try { const x = await explain(h); if (!on) return; setE(x); roll(x); const y = await forecast(h, { model: 'ergo', H: 24, N: 1024, W: 560, R: 320, back: 48 }); if (on) setF(y) } catch (q) { if (on) setErr((q as Error).message) } })(); return () => { on = false } }, [h, go])
  // честный бросок по вероятностям модели, не заготовленный пример
  const roll = (x: Explain) => { let u = Math.random(), i = 0; while (i < 255 && (u -= x.prob[i]) > 0) i++; setPick(i) }
  const step = e ? e.vals[pick] * e.sigma : 0, S = h ? h.c[h.c.length - 1] : 0
  const soon = <p className="q-none">{err ? 'Нет данных.' : go ? 'Считаем.' : 'Появится после запуска модели.'}</p>
  const wait = <div className="q-none">{go ? <p role="status">{err || 'Загружаем модель, около 4 МБ.'}</p> : <button type="button" className="btn btn-main px-5!" disabled={!h} onClick={() => setGo(1)}>Запустить модель</button>}</div>
  return (
    <div className="page-dense grid gap-4">
      <section className="card q-top"><div className="q-head">
        <h1 className="mt-0!">Машина, которая читает свечи <em>и бросает кости с нужным перекосом</em></h1>
        <p className="mt-3 max-w-[88ch] text-[15.5px] leading-relaxed text-fg-2">Ergodic-1 устроена как языковая модель, только вместо слов у неё движения цены. Ниже она работает на настоящих свечах Bitcoin, прямо в вашем браузере.</p>
      </div></section>
      <ol className="q-steps">
        <Step n={1} title="Рынок" text="Берём 96 последних закрытых свечей по 5 минут, это 8 часов. Больше модель ничего не видит.">{h ? <Price h={h} /> : <p className="q-none">{err || 'Загружаем цену.'}</p>}</Step>
        <Step n={2} title="Токены" text="Каждый шаг цены делим на недавнюю волатильность и кладём в одну из 256 ячеек. Границы ячеек выбраны так, чтобы в обучающих данных все встречались одинаково часто.">{e ? <Tokens e={e} /> : wait}</Step>
        <Step n={3} title="Трансформер" text={meta ? `Сеть из ${meta.layers} слоёв по ${meta.heads} головы внимания, ${meta.params.toLocaleString('ru-RU')} параметров. Она сравнивает свечи между собой и ищет, какие из прошлых важны для следующей. Ещё она знает час суток и какая это монета.` : 'Модель не обучена.'}>
          <svg viewBox="0 0 604 170" className="mx-auto block w-full max-w-[640px]" role="img" aria-label="Схема: 96 токенов проходят слои внимания и дают один ответ"><defs><linearGradient id="q-att" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="var(--accent)" stopOpacity="0.15" /><stop offset="1" stopColor="var(--accent)" /></linearGradient></defs>{Array.from({ length: 6 }, (_, l) => <g key={l}>{Array.from({ length: 16 }, (_, i) => { const x = 20 + l * 112, y = 8 + i * 10; return l < 5 ? <path key={i} d={`M${x} ${y} C${x + 50} ${y} ${x + 62} ${8 + 150} ${x + 112} ${158}`} fill="none" stroke="url(#q-att)" strokeWidth="1" opacity={0.3 + i * 0.045} /> : null })}{Array.from({ length: 16 }, (_, i) => <circle key={i} cx={20 + l * 112} cy={8 + i * 10} r={i === 15 ? 4 : 2} fill={i === 15 ? 'var(--accent)' : 'var(--ctl)'} />)}</g>)}<circle cx="580" cy="158" r="10" fill="var(--accent)" opacity="0.2" /><circle cx="580" cy="158" r="5.5" fill="var(--accent)" /></svg>
          <p className="q-cap">Схема. Последняя свеча на каждом слое собирает сведения со всех предыдущих.</p>
        </Step>
        <Step n={4} title="Распределение" text="Ответ сети: не число, а вероятность каждой из 256 ячеек для следующей свечи.">{e ? <><Next e={e} pick={pick} /><p className="q-cap">Если бы модель ничего не поняла, столбики были бы ровными. Отличия небольшие, и это честная картина: рынок почти случаен.</p></> : soon}</Step>
        <Step n={5} span={2} title="Случайный шаг" text="Тянем одну ячейку по этим вероятностям и переводим обратно в движение цены.">{e ? <div><p className="num text-[38px] font-semibold leading-none tracking-[-0.035em] text-accent">{spc(Math.expm1(step), 3)}</p><p className="mt-3 text-[14.5px] leading-relaxed text-fg-2">Токен {pick}: цена изменится с {money(S)} на {money(S * Math.exp(step))}.</p><button type="button" className="btn mt-4" onClick={() => roll(e)}>Бросить ещё раз</button></div> : soon}</Step>
        <Step n={6} span={4} title="Повторить" text="Новый шаг дописываем в историю, сеть читает её заново и даёт следующее распределение. 24 шага по 5 минут складываются в один путь на 2 часа. Таких путей 1 024.">{f ? <Fan f={f} compact share={0.62} className="is-compact" /> : e ? <p className="q-none">{err || 'Строим пути.'}</p> : soon}</Step>
        <Step n={7} span={6} title="Вероятность" text="Считаем, сколько путей закончились выше нынешней цены. Это и есть прогноз.">{f ? <div className="flex flex-wrap items-end gap-x-10 gap-y-4"><p className="hero-num is-model">{pc(f.sum.pUp).replace('\u00a0%', '')}<small> %</small></p><div className="min-w-0 flex-1 basis-[280px] pb-1"><p className="text-[15px] text-fg-2">Вверх {f.sum.up} путей из {f.sum.N.toLocaleString('ru-RU')}</p><div className="odds mt-2.5 max-w-none!" role="img" aria-label={`Вверх ${pc(f.sum.pUp)}, вниз ${pc(1 - f.sum.pUp)}`}><span style={{ flexGrow: 1 - f.sum.pUp }} /><span style={{ flexGrow: f.sum.pUp }} /></div></div></div> : soon}</Step>
      </ol>
      <div className={meta ? 'q-two' : 'grid gap-4'}>
      {meta && <Section title="Как её учили" note="Деление строго по времени. Границы ячеек и все настройки взяты только из обучающей части, проверочную часть открыли один раз, когда модель уже была выбрана.">
        <dl className="facts">
          <div><dt>Обучение</dt><dd>5 монет, {meta.split.train.join(' – ')}</dd></div><div><dt>Выбор лучшей версии</dt><dd>{meta.split.val.join(' – ')}</dd></div><div><dt>Проверка</dt><dd>{meta.split.test.join(' – ')}</dd></div>
          <div><dt>Ошибка на один токен</dt><dd>{c4(meta.valLoss)}, если знать только частоты {c4(meta.uniLoss)}</dd></div><div><dt>Версия</dt><dd>{meta.version}</dd></div>
        </dl>
      </Section>}
      <Section title="Чего она не умеет"><ul className="q-list"><li>Не знает новостей, стакана заявок и других рынков.</li><li>Не обыгрывает монетку в вопросе «вверх или вниз»: её сила в том, насколько широким будет ход.</li><li>Училась на прошлом. Если рынок станет другим, ошибётся, и журнал это покажет.</li></ul><p className="mt-4"><a className="btn btn-main px-5!" href="#/forecast">Открыть прогноз</a></p></Section>
      </div>
      <Section title="Что показала проверка" note="Сравнение с GARCH на одних и тех же прогнозах на 2 часа. Если интервал разницы целиком выше нуля, сеть лучше.">
        <div className="scrollx"><table className="qt"><thead><tr><th>Монета</th><th className="r">Прогнозов</th><th className="r">Правдоподобие Ergodic-1</th><th className="r">GARCH</th><th className="r">Разница, 95 %</th><th>Итог</th></tr></thead><tbody>{Object.keys(NAMES).map((id) => { const x = st?.assets[id]?.h?.[24], a = x?.m.ergo, g = x?.m.garch, v = a?.vsGarch; return <tr key={id}><td>{NAMES[id]}</td>{a && g && v ? <><td className="r">{x!.n.toLocaleString('ru-RU')}</td><td className="r">{c4(a.ls)}</td><td className="r">{c4(g.ls)}</td><td className="r">{c4(v[1])} … {c4(v[2])}</td><td>{v[1] > 0 ? 'сеть лучше' : v[2] < 0 ? 'GARCH лучше' : 'разницы не видно'}</td></> : <td colSpan={5} className="text-fg-3">нет данных</td>}</tr> })}</tbody></table></div>
      </Section>
    </div>
  )
}
