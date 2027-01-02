import { useState } from 'react'
import { assetById, REGISTRY } from '../lib/assets'
import { pc, spc, useFile } from './data'
import { Curves } from './checkviz'
import { Section } from './ui'

type Cell = { skip?: string; k?: number; mid?: number; plus?: number; pass?: number; base?: { p: Record<string, number>; hold: number; n: number; hit: number; hc: [number, number]; m: number; lo: number; hi: number; ph: number } }
type Sig = { made: string; fee: number; tested: number; raw: number; pass: number; plus: number; signals: { id: string; name: string; rule: string; n: number }[]; assets: Record<string, { skip?: string; from?: number; to?: number; rows?: Record<string, Cell> }> }
const year = (t: number) => new Date(t * 1000).getUTCFullYear()

export function Signals() {
  const { data: d, error } = useFile<Sig>('signals.json'), [s, setS] = useState<[string, string]>(['btc', 'rsi'])
  if (!d) return <Section title="Сигналы из учебников"><p className="text-fg-2">{error || 'Загружаем расчёты.'}</p></Section>
  const a = d.assets[s[0]], x = a?.rows?.[s[1]], sg = d.signals.find((q) => q.id === s[1])!, cr = assetById(s[0])?.group === 'crypto'
  const lvl = (v: number) => Math.round(Math.max(-1, Math.min(1, v / 0.004)) * 4), tone = (v: number) => { const k = lvl(v); return k ? `color-mix(in srgb, var(${k > 0 ? '--good' : '--bad'}) ${[0, 13, 24, 35, 47][Math.abs(k)]}%, var(--surface-2))` : 'var(--surface-2)' }, show = (v: number) => { const t = (v * 100).toFixed(2); return (+t === 0 ? '0,00' : t).replace('.', ',').replace('-', '−') }
  return (
    <Section title="Сигналы из учебников" note={`Правила записали заранее, потом прогнали по истории всех активов: ${d.tested.toLocaleString('ru-RU')} вариантов. Если бы сигналы были пустышкой, случайно «сработали» бы около ${Math.round(d.tested * 0.05).toLocaleString('ru-RU')}. Сработали ${d.raw.toLocaleString('ru-RU')}. С поправкой на число попыток ${d.pass === 0 ? 'не остался ни один' : `осталось ${d.pass}`}.`}>
      <p className="mb-3 max-w-[100ch] text-[14px] leading-normal text-fg-3">Средний результат одной сделки после комиссии 0,1 % за вход и выход, в процентах. Среднее по всем вариантам сигнала, а не лучший из них. Нажмите на клетку.</p>
      <div className="scrollx"><table className="sig"><thead><tr><th />{d.signals.map((q) => <th key={q.id}>{q.name}</th>)}</tr></thead><tbody>
        {REGISTRY.map((r) => { const y = d.assets[r.id]; return <tr key={r.id}><th scope="row">{r.name}</th>{!y?.rows ? <td colSpan={10} className="text-left! text-fg-3">{y?.skip ?? 'нет данных'}</td> : d.signals.map((q) => { const c = y.rows![q.id], v = c?.mid === undefined ? null : c.mid - d.fee; return <td key={q.id}>{v === null ? <span className="text-[13px] text-fg-3">{c?.skip ?? 'нет'}</span> : <button type="button" aria-pressed={s[0] === r.id && s[1] === q.id} style={{ background: tone(v) }} onClick={() => setS([r.id, q.id])} aria-label={`${r.name}, ${q.name}: ${spc(v, 2)}`}>{show(v)}</button>}</td> })}</tr> })}
      </tbody></table></div>
      {x?.base && <div className="q-sig-x" aria-live="polite">
        <div><h3 className="text-[17px] leading-snug">{sg.name}, {assetById(s[0])!.name}</h3><p className="mt-1.5 max-w-[62ch] text-[14.5px] leading-relaxed text-fg-2">{sg.rule} Вход по открытию следующей свечи, выход через {x.base.hold} {cr ? 'свечей по 5 минут' : 'торг. дн.'}.</p><p className="mt-1.5 text-[13.5px] text-fg-3">{cr ? '5-минутные свечи' : 'Дневные данные'}, {year(a.from!)}–{year(a.to!)}.</p></div>
        <dl className="facts"><div><dt>Сделок</dt><dd>{x.base.n.toLocaleString('ru-RU')}</dd></div><div><dt>Прибыльных до комиссии</dt><dd>{pc(x.base.hit)}, погрешность {pc(x.base.hc[0])} – {pc(x.base.hc[1])}</dd></div><div><dt>Средняя сделка до комиссии</dt><dd>{spc(x.base.m, 3)}, погрешность {spc(x.base.lo, 3)} … {spc(x.base.hi, 3)}</dd></div><div><dt>После комиссии</dt><dd className={x.base.m - d.fee >= 0 ? 'text-good' : 'text-bad'}>{spc(x.base.m - d.fee, 3)}</dd></div><div><dt>Вариантов в плюсе после комиссии</dt><dd>{x.plus} из {x.k}, с поправкой {x.pass}</dd></div></dl>
      </div>}
      <p className="q-cap max-w-[110ch]">На акциях плюс у сигнала часто значит только то, что акция росла: лонг почти в любой день давал прибыль. Дивиденды и сплиты учтены. Данные до {new Date(d.made).toLocaleDateString('ru-RU')}.</p>
    </Section>
  )
}

type Run = { cagr: number; dd: number; trades: number; time: number; total: number }
type Adv = { made: string; assets: Record<string, { skip?: string; from: string; to: string; hold: Run; fear: Run & { yFear: number | null; yAll: number | null; nFear: number; now: number }; time: { m10: number; m30: number; first: number; best: number; months: number }; cut: Run; crises: { y: string; skip?: string; hold: number; fear: number; cut: number }[]; t: string[]; eq: number[][] }> }
export function Advice() {
  const { data, error } = useFile<Adv>('advice.json'), [id, setId] = useState('spy'), d = data?.assets[id], ru = (s: string) => s.split('-').reverse().join('.')
  const verdict = (x: Run, h: Run) => (x.cagr > h.cagr + 0.002 ? `заработал больше: ${pc(x.cagr)} в год против ${pc(h.cagr)}` : x.cagr < h.cagr - 0.002 ? `заработал меньше: ${pc(x.cagr)} в год против ${pc(h.cagr)}` : `дал столько же: ${pc(x.cagr)} в год`)
  return (
    <Section title="Советы великих инвесторов" note="Каждый совет превратили в точное правило и сравнили с тем, чтобы просто купить и держать." actions={<label className="text-[15px]"><span className="sr-only">Актив для проверки советов</span><select className="picker" value={id} onChange={(e) => setId(e.target.value)}>{REGISTRY.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>}>
      {!d ? <p className="text-fg-2">{error || 'Загружаем расчёты.'}</p> : d.skip ? <p className="text-[15px]">{d.skip}.</p> : <>
        <div><Curves log height={360} t={d.t.map(ru)} fmt={(v) => '$' + (v >= 100 ? Math.round(v).toLocaleString('ru-RU') : v.toFixed(2).replace('.', ','))} lines={[{ name: 'Держать', y: d.eq[0], kind: 'market' }, { name: 'Покупать страх', y: d.eq[1], kind: 'model' }, { name: 'Резать убытки', y: d.eq[2], kind: 'base' }]} /></div>
        <p className="q-cap mt-2!">Во что превратился 1 доллар. Шкала логарифмическая, {ru(d.from)} – {ru(d.to)}, комиссия 0,05 % за сделку.</p>
        <div className="q-advice">
          <article className="q-tile"><h3>«Покупай, когда другие боятся»</h3><p>Сидим в деньгах, покупаем при падении на 20 % от максимума, продаём на новом максимуме. Такой способ {verdict(d.fear, d.hold)}. В рынке он был {pc(d.fear.time, 0)} времени.{d.fear.yFear !== null && d.fear.yAll !== null && ` Год после покупки в просадке давал в среднем ${spc(d.fear.yFear, 1)}, год после покупки в любой день ${spc(d.fear.yAll, 1)}.`}</p></article>
          <article className="q-tile"><h3>«Время в рынке важнее выбора момента»</h3><p>Держать всё время: {pc(d.hold.cagr)} в год. Пропустить 10 лучших дней: {pc(d.time.m10)}. Пропустить 30: {pc(d.time.m30)}. Кто покупал каждый месяц в первый день, получил {d.time.first.toFixed(2).replace('.', ',')} на вложенный доллар. Кто чудом угадывал дно каждого месяца: {d.time.best.toFixed(2).replace('.', ',')}.</p></article>
          <article className="q-tile"><h3>«Режь убытки, дай прибыли расти»</h3><p>Продаём при падении на 10 % от максимума, возвращаемся через 20 дней. Такой способ {verdict(d.cut, d.hold)}. Худшая просадка {pc(d.cut.dd, 0)} против {pc(d.hold.dd, 0)}, сделок {d.cut.trades.toLocaleString('ru-RU')}.</p></article>
        </div>
        <div className="scrollx mt-4"><table className="qt"><thead><tr><th>Кризис</th><th className="r">Держать</th><th className="r">Покупать страх</th><th className="r">Резать убытки</th></tr></thead><tbody>{d.crises.map((c) => <tr key={c.y}><td>{c.y}</td>{c.skip ? <td colSpan={3} className="text-fg-3">{c.skip}</td> : <>{[c.hold, c.fear, c.cut].map((v, i) => <td key={i} className={'r ' + (v >= 0 ? 'text-good' : 'text-bad')}>{spc(v, 0)}</td>)}</>}</tr>)}</tbody></table></div>
      </>}
    </Section>
  )
}
