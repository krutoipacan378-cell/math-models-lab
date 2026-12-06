import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { Surface3D } from '../../components/Surface3D'
import { CsvButton, Panel, Segmented, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { blackScholes, type OptType } from '../../lib/finance'
import { linspace } from '../../lib/stats'
import { fmt, pct } from '../../lib/format'

type P = { S: number; r: number; atm0: number; atmInf: number; tau: number; skew: number; smile: number; type: string; surface: string; sliceT: number }

/** Параметрическая поверхность подразумеваемой волатильности: срочная структура ATM + наклон и кривизна улыбки. */
export function impliedVol(p: P, m: number, T: number) {
  const k = Math.log(m) // лог-монейность K/S
  const atm = p.atmInf + (p.atm0 - p.atmInf) * Math.exp(-T / p.tau)
  const sq = Math.sqrt(Math.max(T, 0.02))
  return Math.max(0.03, atm + (p.skew * k) / sq + (p.smile * k * k) / sq)
}

const SURF = [
  { value: 'iv', label: 'IV', z: 'подр. волатильность', f: (v: number) => pct(v, 1) },
  { value: 'price', label: 'Цена', z: 'цена опциона', f: (v: number) => fmt(v, 3) },
  { value: 'delta', label: 'Δ', z: 'дельта', f: (v: number) => fmt(v, 3) },
  { value: 'gamma', label: 'Γ', z: 'гамма', f: (v: number) => fmt(v, 3) },
  { value: 'vega', label: 'Vega', z: 'вега', f: (v: number) => fmt(v, 3) },
  { value: 'theta', label: 'Θ', z: 'тета (в год)', f: (v: number) => fmt(v, 3) },
] as const

function View({ params: p, setParam }: ViewProps<P>) {
  const ms = useMemo(() => linspace(0.6, 1.4, 33), [])
  const Ts = useMemo(() => linspace(0.05, 2, 30), [])
  const surf = SURF.find((s) => s.value === p.surface) ?? SURF[0]
  const { z, calArb, butArb } = useMemo(() => {
    const z = Ts.map((T) => ms.map((m) => {
      const iv = impliedVol(p, m, T)
      if (p.surface === 'iv') return iv
      const g = blackScholes(p.S, m * p.S, p.r, iv, T, p.type as OptType)
      return p.surface === 'price' ? g.price : p.surface === 'delta' ? g.delta : p.surface === 'gamma' ? g.gamma : p.surface === 'vega' ? g.vega : g.theta
    }))
    // проверки отсутствия арбитража: полная дисперсия растёт по T; цена колла выпукла по K
    let calArb = 0, butArb = 0
    for (const m of ms) for (let j = 1; j < Ts.length; j++) if (impliedVol(p, m, Ts[j]) ** 2 * Ts[j] < impliedVol(p, m, Ts[j - 1]) ** 2 * Ts[j - 1] - 1e-12) calArb++
    for (const T of Ts) for (let i = 1; i < ms.length - 1; i++) {
      const c = (m: number) => blackScholes(p.S, m * p.S, p.r, impliedVol(p, m, T), T, 'call').price
      if (c(ms[i - 1]) - 2 * c(ms[i]) + c(ms[i + 1]) < -1e-9) butArb++
    }
    return { z, calArb, butArb }
  }, [p, ms, Ts])
  const smileRows = ms.map((m) => ({ m, iv: impliedVol(p, m, p.sliceT), iv3m: impliedVol(p, m, 0.25), iv2y: impliedVol(p, m, 2) }))
  const termRows = Ts.map((T) => ({ T, atm: impliedVol(p, 1, T), put90: impliedVol(p, 0.9, T), call110: impliedVol(p, 1.1, T) }))
  const atm1y = impliedVol(p, 1, 1), rr = impliedVol(p, 0.9, 1) - impliedVol(p, 1.1, 1), bf = (impliedVol(p, 0.9, 1) + impliedVol(p, 1.1, 1)) / 2 - atm1y
  const atmOpt = blackScholes(p.S, p.S, p.r, atm1y, 1, p.type as OptType)
  return (
    <>
      <div className="rounded-[6px] border border-dashed border-line px-4 py-2 text-[12px] text-fg-2"><b>Модельные данные:</b> поверхность строится по параметрам модели (уровень, наклон, кривизна) из панели слева — это учебная модель, а не рыночные котировки опционов.</div>
      <StatsCard items={[
        { label: 'ATM IV · 1M', value: pct(impliedVol(p, 1, 1 / 12), 2), tone: 'accent' },
        { label: 'ATM IV · 1Y', value: pct(atm1y, 2), hint: `${p.type === 'call' ? 'колл' : 'пут'} ATM 1Y = ${fmt(atmOpt.price, 4)}` },
        { label: 'Skew 90/110 · 1Y', value: (rr >= 0 ? '+' : '') + fmt(rr * 100, 2) + ' vol', hint: 'IV(90%) − IV(110%)' },
        { label: 'Butterfly · 1Y', value: fmt(bf * 100, 2) + ' vol', hint: 'кривизна улыбки' },
        { label: 'Арбитраж', value: calArb + butArb === 0 ? 'нет' : `${calArb + butArb} узл.`, tone: calArb + butArb ? 'bad' : 'good', hint: `календарный ${calArb} · бабочка ${butArb}` },
      ]} />
      <Panel title={`Поверхность · ${surf.z}`} actions={<Segmented value={p.surface} options={SURF.map((s) => ({ value: s.value, label: s.label }))} onChange={(v) => setParam('surface', v)} />}>
        <Surface3D xs={ms} ys={Ts} z={z} xLabel="страйк K/S" yLabel="срок T, лет" zLabel={surf.z} xFmt={(v) => pct(v, 0)} yFmt={(v) => fmt(v, 2)} zFmt={surf.f} height={500}
          markers={[{ x: 1, y: Math.min(2, Math.max(0.05, p.sliceT)), z: z[Math.round(((p.sliceT - 0.05) / 1.95) * 29)][16], label: 'ATM · срез' }]} />
      </Panel>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={`Улыбка волатильности · T = ${fmt(p.sliceT, 2)}`} actions={<CsvButton rows={() => smileRows} />}>
          <LineChartBox data={smileRows} x="m" height={240} xLabel="страйк K/S" xFmt={(v) => pct(v, 0)} refX={[{ v: 1, label: 'ATM' }]}
            series={[{ key: 'iv', name: `T = ${fmt(p.sliceT, 2)}`, color: 'var(--accent)', width: 2.5 }, { key: 'iv3m', name: '3M', color: 'var(--s1)', dash: true }, { key: 'iv2y', name: '2Y', color: 'var(--s3)', dash: true }]} />
        </Panel>
        <Panel title="Срочная структура" actions={<CsvButton rows={() => termRows} />}>
          <LineChartBox data={termRows} x="T" height={240} xLabel="срок, лет"
            series={[{ key: 'atm', name: 'ATM', color: 'var(--accent)', width: 2.5 }, { key: 'put90', name: 'страйк 90%', color: 'var(--s8)' }, { key: 'call110', name: 'страйк 110%', color: 'var(--s3)' }]} />
        </Panel>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'vol-surface',
  name: 'Поверхность волатильности',
  category: 'terminal',
  type: 'analytic',
  View,
  order: 1,
  summary: 'Подразумеваемая волатильность по страйкам и срокам в 3D, поверхности цены и греков, улыбка, срочная структура и проверка на арбитраж.',
  paramsSchema: [
    { key: 'S', label: 'Спот S', kind: 'number', min: 10, max: 500, step: 1, default: 100 },
    { key: 'r', label: 'Ставка r', kind: 'number', min: 0, max: 0.15, step: 0.0025, default: 0.04 },
    { key: 'atm0', label: 'ATM IV, короткий срок', kind: 'number', min: 0.05, max: 1.2, step: 0.01, default: 0.28 },
    { key: 'atmInf', label: 'ATM IV, длинный срок', kind: 'number', min: 0.05, max: 1.2, step: 0.01, default: 0.2 },
    { key: 'tau', label: 'Скорость схождения τ, лет', kind: 'number', min: 0.05, max: 3, step: 0.05, default: 0.5 },
    { key: 'skew', label: 'Наклон (skew)', kind: 'number', min: -0.4, max: 0.4, step: 0.01, default: -0.12, hint: 'Отрицательный — путы дороже (акции)' },
    { key: 'smile', label: 'Кривизна улыбки', kind: 'number', min: 0, max: 1.5, step: 0.01, default: 0.25 },
    { key: 'type', label: 'Тип опциона', kind: 'select', default: 'call', options: [{ value: 'call', label: 'колл' }, { value: 'put', label: 'пут' }] },
    { key: 'surface', label: 'Поверхность', kind: 'select', default: 'iv', options: SURF.map((s) => ({ value: s.value, label: s.z })) },
    { key: 'sliceT', label: 'Срез улыбки T, лет', kind: 'number', min: 0.05, max: 2, step: 0.05, default: 0.5 },
  ],
  presets: [
    { name: 'Индекс акций', params: { atm0: 0.22, atmInf: 0.2, tau: 0.5, skew: -0.14, smile: 0.2 }, note: 'Классическая «ухмылка»: путы вне денег дороже' },
    { name: 'Стресс (VIX 45)', params: { atm0: 0.55, atmInf: 0.3, tau: 0.3, skew: -0.22, smile: 0.4 }, note: 'Инвертированная срочная структура: близкие сроки дороже' },
    { name: 'Валюта / крипто', params: { atm0: 0.6, atmInf: 0.55, tau: 1, skew: 0.02, smile: 0.9 }, note: 'Симметричная улыбка, высокая базовая волатильность' },
  ],
  explanation: {
    what: 'Рынок опционов не верит в одну волатильность Блэка–Шоулза: если по ценам опционов обратно вычислить $\\sigma$, она зависит от страйка и срока. Эта **поверхность подразумеваемой волатильности** — главный объект на деск-е деривативов: по ней оцениваются все опционы, по её форме читают страх рынка (наклон), ожидания событий (кривизна) и режим (срочная структура).\n\nЗдесь поверхность задана параметрически, а цена и греки на каждом узле считаются по Блэку–Шоулзу с «своей» волатильностью.',
    formulas: [
      { tex: '\\sigma(k,T) = \\sigma_{ATM}(T) + \\frac{\\beta\\,k + \\gamma\\,k^2}{\\sqrt T},\\quad k=\\ln\\frac KS' },
      { tex: '\\sigma_{ATM}(T) = \\sigma_\\infty + (\\sigma_0-\\sigma_\\infty)\\,e^{-T/\\tau}', caption: 'Срочная структура' },
      { tex: '\\partial_T\\big(\\sigma^2 T\\big) \\ge 0,\\qquad \\partial^2_K C \\ge 0', caption: 'Условия отсутствия календарного арбитража и «бабочки»' },
    ],
    watch: 'Вращайте поверхность мышью. Для индекса акций левое крыло (низкие страйки) поднято — рынок платит за защиту от падения. Переключите на Γ: гамма концентрируется у денег на коротких сроках — там риск хеджирования максимален. Счётчик арбитража загорается, если параметры дают «невозможные» цены.',
    applications: 'Деск-и деривативов в банках и хедж-фондах, маркет-мейкинг опционов, оценка экзотики, риск-менеджмент (вега-бакеты), индекс VIX и торговля волатильностью.',
  },
  preview(ctx, w, h, color, fg) {
    const nx = 16, ny = 10
    for (let j = ny; j >= 0; j--) {
      ctx.strokeStyle = j === 0 ? color : fg; ctx.globalAlpha = j === 0 ? 1 : 0.25 + 0.05 * (ny - j); ctx.lineWidth = j === 0 ? 2 : 1; ctx.beginPath()
      for (let i = 0; i <= nx; i++) {
        const k = (i / nx - 0.5) * 1.2, T = 0.1 + j / ny
        const v = 0.2 - 0.15 * k / Math.sqrt(T) + 0.3 * k * k / Math.sqrt(T)
        const X = 10 + (i / nx) * (w - 40) + j * 2.2, Y = h - 10 - j * 6 - v * h * 0.9
        i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y)
      }
      ctx.stroke()
    }
    ctx.globalAlpha = 1
  },
})
