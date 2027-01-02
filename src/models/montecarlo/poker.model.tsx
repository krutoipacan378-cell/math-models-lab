import { FONT } from '../../lib/font'
import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { Button, CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { ConvergenceChart } from '../../components/charts'
import { Marks } from '../../components/CanvasCharts'
import { CATEGORY_NAMES, RANKS, SUIT_SYM, cardName, parseCards } from './poker.compute'
import { pct } from '../../lib/format'

type P = { hand: string; board: string; opponents: number; iterations: number; seed: number }

function Card({ c, size = 'md', onClick, dim, sel }: { c: number | null; size?: 'sm' | 'md'; onClick?: () => void; dim?: boolean; sel?: 'hand' | 'board' }) {
  const red = c !== null && (Math.floor(c / 13) === 1 || Math.floor(c / 13) === 2)
  const cls = size === 'sm' ? 'h-[42px] w-full rounded-[9px] text-[14px]' : 'h-[72px] w-[52px] rounded-xl text-[18px]'
  if (c === null) return <div className={cls + ' border border-dashed border-[var(--ctl)] opacity-50'} />
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      className={`${cls} num flex flex-col items-center justify-center gap-0.5 border leading-none transition-[transform,border-color] duration-200 ${onClick ? 'cursor-pointer hover:-translate-y-0.5' : ''} ${dim ? 'opacity-25' : ''}`}
      style={{ color: red ? 'var(--bad)' : 'var(--fg)', borderColor: sel === 'hand' ? 'var(--s1)' : sel === 'board' ? 'var(--s2)' : 'transparent', background: sel ? 'var(--accent-soft)' : 'linear-gradient(180deg, var(--surface-3), var(--surface-2))', borderWidth: sel ? 2 : 1 }}>
      <span className="font-semibold">{RANKS[c % 13] === 'T' ? '10' : RANKS[c % 13]}</span>
      <span>{SUIT_SYM[Math.floor(c / 13)]}</span>
    </button>
  )
}

function View({ params: p, setParams }: ViewProps<P>) {
  const hand = parseCards(p.hand).slice(0, 2)
  const board = parseCards(p.board).filter((c) => !hand.includes(c)).slice(0, 5)
  const ready = hand.length === 2
  const sim = useSim('poker', { hand, board, opponents: p.opponents, seed: p.seed }, p.iterations)
  const s = sim.snap
  const toggle = (c: number) => {
    if (hand.includes(c)) setParams({ hand: hand.filter((x) => x !== c).map(cardName).join(' ') })
    else if (board.includes(c)) setParams({ board: board.filter((x) => x !== c).map(cardName).join(' ') })
    else if (hand.length < 2) setParams({ hand: [...hand, c].map(cardName).join(' ') })
    else if (board.length < 5) setParams({ board: [...board, c].map(cardName).join(' ') })
  }
  const stage = ['префлоп', '', '', 'флоп', 'тёрн', 'ривер'][board.length] || 'неполный борд'
  const catTotal = s ? s.n : 1
  return (
    <>
      <Panel title="Выбор карт" actions={<Button onClick={() => setParams({ hand: '', board: '' })}>Очистить</Button>}>
        <div className="mb-5 flex flex-wrap items-end gap-x-7 gap-y-4">
          <div><div className="sub">Ваша рука</div><div className="flex gap-1.5">{[0, 1].map((i) => <Card key={i} c={hand[i] ?? null} onClick={hand[i] !== undefined ? () => toggle(hand[i]) : undefined} />)}</div></div>
          <div><div className="sub">Борд ({stage})</div><div className="flex gap-1.5">{[0, 1, 2, 3, 4].map((i) => <Card key={i} c={board[i] ?? null} onClick={board[i] !== undefined ? () => toggle(board[i]) : undefined} />)}</div></div>
          <div className="pb-1 text-[14px] text-fg-3">против <span className="num text-fg">{p.opponents}</span> случ. {p.opponents === 1 ? 'руки' : 'рук'}</div>
        </div>
        <div className="max-w-[640px] space-y-2.5 sm:space-y-1.5">
          {[0, 1, 2, 3].map((suit) => (
            <div key={suit} className="grid grid-cols-7 gap-1.5 sm:grid-cols-[repeat(13,minmax(0,1fr))]">
              {Array.from({ length: 13 }, (_, r) => { const c = suit * 13 + (12 - r); return <Card key={c} c={c} size="sm" onClick={() => toggle(c)} sel={hand.includes(c) ? 'hand' : board.includes(c) ? 'board' : undefined} dim={false} /> })}
            </div>
          ))}
        </div>
        <div className="cap">Клик: первые 2 карты — в руку, следующие (до 5) — на борд. Повторный клик убирает карту.</div>
      </Panel>
      {!ready ? <Note>Выберите две карты в руку.</Note> : <>
        <Panel><RunControls sim={sim} extra={<CsvButton rows={() => (s?.history ?? []).map((h: any) => ({ n: h.n, equity: h.est, ci_low: h.lo, ci_high: h.hi }))} />} /></Panel>
        <StatsCard items={[
          { label: 'Эквити', value: s ? pct(s.equity) : '—', hint: s ? `± ${pct(s.half)} (95%)` : undefined, tone: 'accent' },
          { label: 'Победа', value: s ? pct(s.wins / s.n) : '—' },
          { label: 'Ничья (сплит)', value: s ? pct(s.ties / s.n) : '—' },
          { label: 'Поражение', value: s ? pct(1 - (s.wins + s.ties) / s.n) : '—' },
          { label: 'Справедливая доля', value: pct(1 / (p.opponents + 1)), hint: 'если бы руки были равны' },
        ]} />
        <div className="grid gap-4 xl:grid-cols-2">
          <Panel title="Сходимость эквити"><ConvergenceChart history={s?.history ?? []} label="эквити" height={290} /></Panel>
          <Panel title="Итоговая комбинация к риверу">
            <Marks items={[{ label: 'вы', color: 'var(--s1)', kind: 'bar' }, { label: 'соперник №1', color: 'var(--s2)', kind: 'bar' }]} />
            <div className="space-y-[9px]">
              {CATEGORY_NAMES.map((name, i) => {
                const a = s ? s.cats[i] / catTotal : 0, b = s ? s.oppCats[i] / catTotal : 0
                return (
                  <div key={i} className="grid grid-cols-[110px_1fr_56px] items-center gap-3 text-[14px]">
                    <span className="text-fg-2">{name}</span>
                    <div className="space-y-0.5">
                      <div className="h-2 rounded-full" style={{ width: a * 100 + '%', background: 'var(--s1)' }} />
                      <div className="h-2 rounded-full" style={{ width: b * 100 + '%', background: 'var(--s2)' }} />
                    </div>
                    <span className="num text-right text-fg">{pct(a, 1)}</span>
                  </div>
                )
              })}
            </div>
          </Panel>
        </div>
      </>}
    </>
  )
}

export const model = defineModel<P>({
  id: 'poker-equity',
  name: 'Покер: эквити руки',
  category: 'montecarlo',
  type: 'stochastic',
  View,
  order: 6,
  summary: "Texas Hold'em: выберите карты кликом, и симуляция посчитает вероятность выиграть против N случайных рук.",
  paramsSchema: [
    { key: 'hand', label: 'Рука', kind: 'text', default: 'As Ah', hidden: true },
    { key: 'board', label: 'Борд', kind: 'text', default: '', hidden: true },
    { key: 'opponents', label: 'Соперников', kind: 'number', min: 1, max: 8, step: 1, integer: true, default: 1 },
    { key: 'iterations', label: 'Раздач', kind: 'number', min: 1000, max: 1000000, default: 100000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 21, integer: true, step: 1 },
  ],
  presets: [
    { name: 'AA vs 1', params: { hand: 'As Ah', board: '', opponents: 1 }, note: 'Карманные тузы против случайной руки ≈ 85%' },
    { name: '72o vs 1', params: { hand: '7c 2d', board: '', opponents: 1 }, note: 'Худшая стартовая рука ≈ 35%' },
    { name: 'AKs vs 4', params: { hand: 'As Ks', board: '', opponents: 4 } },
    { name: 'Флеш-дро на флопе', params: { hand: 'Ah Th', board: '2h 7h Kc', opponents: 2 } },
  ],
  explanation: {
    what: 'Эквити — доля банка, которая в среднем достаётся руке, если все доходят до вскрытия. Перебрать все раскладки сложно (против одного соперника на префлопе — $\\binom{50}{2}\\binom{48}{5}\\approx 1.7$ млрд), поэтому раздаём недостающие карты случайно и считаем частоту побед; ничьи делят банк поровну.\n\nСила руки определяется лучшими 5 картами из 7 — оценщик проверяет стрит-флеш, каре, фул-хаус, флеш, стрит, сет, две пары, пару и кикеры.',
    formulas: [
      { tex: '\\text{Equity} = \\frac{1}{n}\\sum_{i=1}^n \\left(\\mathbf 1\\{\\text{победа}_i\\} + \\frac{\\mathbf 1\\{\\text{ничья}_i\\}}{k_i}\\right)', caption: 'k — число рук, деливших банк' },
      { tex: '\\text{Pot odds: колл выгоден, если } \\text{Equity} > \\frac{\\text{ставка}}{\\text{банк} + \\text{ставка}}' },
    ],
    watch: 'С ростом числа соперников эквити любой руки падает — сравните с «справедливой долей» 1/(N+1). На флопе с флеш-дро видно, как неготовая рука может быть сильнее готовой пары. Гистограмма показывает, какие комбинации собираются к риверу у вас и у соперника.',
    applications: 'Покерные солверы и тренажёры, оценка вероятностей в карточных и настольных играх, обучение ИИ для игр с неполной информацией (Libratus, Pluribus), общий приём «симулировать вместо перебора».',
  },
  preview(ctx, w, h, color, fg) {
    const cards = [['A', '♠'], ['A', '♥']]
    cards.forEach(([r, s], i) => {
      const x = w / 2 - 44 + i * 48, y = h / 2 - 30
      ctx.strokeStyle = i ? color : fg; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, 40, 58)
      ctx.fillStyle = i ? color : fg; ctx.font = '16px ' + FONT; ctx.textAlign = 'center'; ctx.fillText(r, x + 20, y + 25); ctx.fillText(s, x + 20, y + 46)
    })
  },
})
