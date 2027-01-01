import { FONT } from '../../lib/font'
import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { bestResponses, dominance, findNash, iesds, parseBimatrix, serializeBimatrix, type Bimatrix } from './nash.compute'
import { Button, CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { Steps, type Step } from '../../components/Formula'
import { CanvasPlot } from '../../components/CanvasCharts'
import { fmt } from '../../lib/format'

type P = { payoffs: string; names1: string; names2: string }

const frac = (x: number) => {
  for (let d = 1; d <= 12; d++) { const n = Math.round(x * d); if (Math.abs(n / d - x) < 1e-9) return d === 1 ? String(n) : `${n}/${d}` }
  return fmt(x, 4)
}
const vec = (v: number[]) => '(' + v.map(frac).join(', ') + ')'

function MatrixEditor({ g, names1, names2, onChange, br }: { g: Bimatrix; names1: string[]; names2: string[]; onChange: (g: Bimatrix) => void; br: ReturnType<typeof bestResponses> }) {
  const set = (M: 'A' | 'B', i: number, j: number, v: string) => {
    const x = parseFloat(v); if (!Number.isFinite(x)) return
    const next = { A: g.A.map((r) => r.slice()), B: g.B.map((r) => r.slice()) }
    next[M][i][j] = x
    onChange(next)
  }
  const cell = 'num w-12  border border-line bg-surface-2 px-1 py-1 text-center text-[13px] outline-none focus:border-accent'
  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-1.5">
        <thead>
          <tr><th /><th colSpan={g.A[0].length} className="pb-1 text-[13px] font-normal text-fg-3">Игрок 2 (столбцы) — выигрыш справа</th></tr>
          <tr><th className="text-[13px] font-normal text-fg-3">Игрок 1 ↓</th>{g.A[0].map((_, j) => <th key={j} className="text-[13px] font-medium" style={{ color: 'var(--s2)' }}>{names2[j] ?? `C${j + 1}`}</th>)}</tr>
        </thead>
        <tbody>
          {g.A.map((row, i) => (
            <tr key={i}>
              <th className="pr-2 text-right text-[13px] font-medium" style={{ color: 'var(--s1)' }}>{names1[i] ?? `R${i + 1}`}</th>
              {row.map((a, j) => {
                const nash = br.br1[j].includes(i) && br.br2[i].includes(j)
                return (
                  <td key={j} className={' border p-1.5 ' + (nash ? 'border-accent bg-[var(--accent-soft)]' : 'border-line')}>
                    <div className="flex items-center gap-1">
                      <input key={'a' + a} defaultValue={a} className={cell + (br.br1[j].includes(i) ? ' underline decoration-2 underline-offset-4' : '')} style={{ color: 'var(--s1)' }} onBlur={(e) => set('A', i, j, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
                      <span className="text-fg-3">,</span>
                      <input key={'b' + g.B[i][j]} defaultValue={g.B[i][j]} className={cell + (br.br2[i].includes(j) ? ' underline decoration-2 underline-offset-4' : '')} style={{ color: 'var(--s2)' }} onBlur={(e) => set('B', i, j, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
                    </div>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-1 text-[13px] text-fg-3">Подчёркнуто — лучший ответ игрока; рамкой выделены чистые равновесия Нэша.</div>
    </div>
  )
}

function BRDiagram({ g, eqs }: { g: Bimatrix; eqs: ReturnType<typeof findNash> }) {
  // p = P(игрок 1 играет R1), q = P(игрок 2 играет C1)
  const { A, B } = g
  // игрок 1 предпочитает R1, если A00 q + A01 (1-q) > A10 q + A11(1-q)
  const d1 = (q: number) => A[0][0] * q + A[0][1] * (1 - q) - (A[1][0] * q + A[1][1] * (1 - q))
  const d2 = (p: number) => B[0][0] * p + B[1][0] * (1 - p) - (B[0][1] * p + B[1][1] * (1 - p))
  return (
    <CanvasPlot view={{ x0: -0.02, x1: 1.02, y0: -0.02, y1: 1.02 }} height={300} xLabel="q = P(C1)" yLabel="p = P(R1)" deps={[g, eqs]}
      onPointer={(q, p) => [`q = ${fmt(q, 3)}`, `p = ${fmt(p, 3)}`]}
      draw={(ctx, s, pal) => {
        const N = 400
        // BR игрока 1: p*(q)
        ctx.lineWidth = 3; ctx.strokeStyle = pal.s[0]; ctx.beginPath()
        for (let k = 0; k <= N; k++) {
          const q = k / N, d = d1(q)
          const p = Math.abs(d) < 1e-9 ? null : d > 0 ? 1 : 0
          if (p === null) { ctx.moveTo(s.sx(q), s.sy(0)); ctx.lineTo(s.sx(q), s.sy(1)); continue }
          k ? ctx.lineTo(s.sx(q), s.sy(p)) : ctx.moveTo(s.sx(q), s.sy(p))
        }
        ctx.stroke()
        ctx.lineWidth = 3; ctx.strokeStyle = pal.s[1]; ctx.setLineDash([7, 4]); ctx.beginPath()
        for (let k = 0; k <= N; k++) {
          const p = k / N, d = d2(p)
          const q = Math.abs(d) < 1e-9 ? null : d > 0 ? 1 : 0
          if (q === null) { ctx.moveTo(s.sx(0), s.sy(p)); ctx.lineTo(s.sx(1), s.sy(p)); continue }
          k ? ctx.lineTo(s.sx(q), s.sy(p)) : ctx.moveTo(s.sx(q), s.sy(p))
        }
        ctx.stroke(); ctx.setLineDash([])
        for (const e of eqs) {
          ctx.fillStyle = pal.fg; ctx.strokeStyle = pal.surface; ctx.lineWidth = 2
          ctx.beginPath(); ctx.arc(s.sx(e.q[0]), s.sy(e.p[0]), 6, 0, 7); ctx.fill(); ctx.stroke()
        }
      }} />
  )
}

function View({ params, setParam }: ViewProps<P>) {
  const parsed = useMemo(() => parseBimatrix(params.payoffs), [params.payoffs])
  const names1 = params.names1.split(',').map((s) => s.trim())
  const names2 = params.names2.split(',').map((s) => s.trim())
  if ('error' in parsed) return <Panel title="Платёжная матрица"><Note tone="error">{parsed.error}</Note></Panel>
  const g = parsed
  const m = g.A.length, n = g.A[0].length
  const eqs = findNash(g)
  const dom = dominance(g)
  const el = iesds(g)
  const br = bestResponses(g)
  const n1 = (i: number) => names1[i] || `R${i + 1}`, n2 = (j: number) => names2[j] || `C${j + 1}`
  const resize = (k: number) => {
    const A = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => g.A[i]?.[j] ?? 0))
    const B = Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => g.B[i]?.[j] ?? 0))
    setParam('payoffs', serializeBimatrix({ A, B }))
  }
  const pureEqs = eqs.filter((e) => e.pure), mixedEqs = eqs.filter((e) => !e.pure)

  const steps: Step[] = [
    { title: 'Платёжные матрицы', text: `Игрок 1 выбирает строку (${m} стратегии), игрок 2 — столбец (${n}). В клетке «a, b»: a — выигрыш игрока 1, b — игрока 2.`, tex: `A = \\begin{pmatrix}${g.A.map((r) => r.join('&')).join('\\\\')}\\end{pmatrix},\\quad B = \\begin{pmatrix}${g.B.map((r) => r.join('&')).join('\\\\')}\\end{pmatrix}` },
    { title: 'Доминирование', text: dom.length ? dom.map((d) => `Игрок ${d.player}: «${d.player === 1 ? n1(d.by) : n2(d.by)}» ${d.strict ? 'строго' : 'слабо'} доминирует «${d.player === 1 ? n1(d.dominated) : n2(d.dominated)}».`).join(' ') + (() => {
      const dom1 = g.A.map((_, b) => dom.filter((d) => d.player === 1 && d.by === b && d.strict).length).findIndex((c) => c === m - 1)
      const dom2 = g.A[0].map((_, b) => dom.filter((d) => d.player === 2 && d.by === b && d.strict).length).findIndex((c) => c === n - 1)
      return (dom1 >= 0 ? ` **Доминирующая стратегия игрока 1: ${n1(dom1)}.**` : '') + (dom2 >= 0 ? ` **Доминирующая стратегия игрока 2: ${n2(dom2)}.**` : '')
    })() : 'Ни одна чистая стратегия не доминирует другую.' },
    { title: 'Итеративное удаление строго доминируемых стратегий', text: el.log.length ? el.log.join('. ') + `. Остаются строки {${el.rows.map(n1).join(', ')}} и столбцы {${el.cols.map(n2).join(', ')}}.` : 'Удалять нечего — строго доминируемых стратегий нет.' },
    { title: 'Чистые равновесия (лучшие ответы)', text: pureEqs.length ? `Клетка — равновесие, если оба выигрыша в ней подчёркнуты (каждый игрок отвечает наилучшим образом). Найдено: ${pureEqs.map((e) => `(${n1(e.support[0][0])}, ${n2(e.support[1][0])}) с выигрышами ${fmt(e.u1)}, ${fmt(e.u2)}`).join('; ')}.` : 'Нет клетки, где оба выигрыша — лучшие ответы, значит чистых равновесий нет.' },
    ...mixedEqs.map((e, k): Step => {
      const [I, J] = e.support
      return {
        title: `Смешанное равновесие ${mixedEqs.length > 1 ? k + 1 : ''}: носители {${I.map(n1).join(', ')}} × {${J.map(n2).join(', ')}}`,
        text: `Игрок 2 смешивает так, чтобы игроку 1 было **безразлично** между стратегиями носителя: ожидаемые выигрыши строк равны $v = ${frac(e.u1)}$. Аналогично, смесь игрока 1 уравнивает столбцы на уровне $w = ${frac(e.u2)}$.`,
        tex: I.map((i) => `${J.map((j) => `${g.A[i][j]}\\,q_{${j + 1}}`).join(' + ')}`).join(' = ') + ` = v,\\quad ` + `p^* = ${vec(e.p)},\\; q^* = ${vec(e.q)}`,
      }
    }),
    { title: 'Итог', text: eqs.length ? `Всего равновесий: ${eqs.length} (${pureEqs.length} чистых, ${mixedEqs.length} смешанных). По теореме Нэша у любой конечной игры есть хотя бы одно; у невырожденной игры их число нечётно.` : 'Равновесий не найдено — игра вырождена (бесконечно много равновесий). Попробуйте слегка изменить выигрыши.' },
  ]

  return (
    <>
      <Panel title="Платёжная матрица" actions={<>
        <Button active={m === 2} onClick={() => resize(2)}>2×2</Button>
        <Button active={m === 3} onClick={() => resize(3)}>3×3</Button>
        <CsvButton rows={() => eqs.map((e, i) => ({ eq: i + 1, type: e.pure ? 'pure' : 'mixed', p: e.p.map((x) => x.toFixed(6)).join(' '), q: e.q.map((x) => x.toFixed(6)).join(' '), u1: e.u1, u2: e.u2 }))} />
      </>}>
        <MatrixEditor g={g} names1={names1} names2={names2} br={br} onChange={(ng) => setParam('payoffs', serializeBimatrix(ng))} />
      </Panel>
      <StatsCard items={[
        { label: 'Равновесий', value: eqs.length, tone: 'accent' },
        { label: 'Чистых', value: pureEqs.length },
        { label: 'Смешанных', value: mixedEqs.length },
        ...eqs.slice(0, 3).map((e, i) => ({ label: `NE ${i + 1}: p* | q*`, value: <span className="text-[13px]">{vec(e.p)} | {vec(e.q)}</span>, hint: `выигрыши ${frac(e.u1)}; ${frac(e.u2)}` })),
      ]} />
      <div className={'grid gap-4 ' + (m === 2 && n === 2 ? 'xl:grid-cols-2' : '')}>
        <Panel title="Пошаговый расчёт"><Steps steps={steps} /></Panel>
        {m === 2 && n === 2 && (
          <Panel title="Кривые лучших ответов">
            <div className="mb-1 flex gap-4 text-[13px] text-fg-2"><span style={{ color: 'var(--s1)' }}>━ BR игрока 1: p*(q)</span><span style={{ color: 'var(--s2)' }}>╍ BR игрока 2: q*(p)</span><span>● равновесия</span></div>
            <BRDiagram g={g} eqs={eqs} />
            <div className="mt-1 text-[13px] text-fg-3">Равновесия — точки пересечения кривых лучших ответов.</div>
          </Panel>
        )}
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'nash',
  name: 'Решатель игр 2×2 и 3×3',
  category: 'games',
  type: 'analytic',
  View,
  order: 1,
  summary: 'Введите платёжную матрицу — получите чистые и смешанные равновесия Нэша, доминирующие стратегии и пошаговый расчёт.',
  paramsSchema: [
    { key: 'payoffs', label: 'Матрица (a,b через пробел; строки с новой строки)', kind: 'text', multiline: true, default: '3,3 0,5\n5,0 1,1' },
    { key: 'names1', label: 'Названия стратегий игрока 1', kind: 'text', default: 'Молчать, Сдать' },
    { key: 'names2', label: 'Названия стратегий игрока 2', kind: 'text', default: 'Молчать, Сдать' },
  ],
  presets: [
    { name: 'Дилемма заключённого', params: { payoffs: '3,3 0,5\n5,0 1,1', names1: 'Молчать, Сдать', names2: 'Молчать, Сдать' } },
    { name: 'Камень-ножницы-бумага', params: { payoffs: '0,0 1,-1 -1,1\n-1,1 0,0 1,-1\n1,-1 -1,1 0,0', names1: 'Камень, Ножницы, Бумага', names2: 'Камень, Ножницы, Бумага' }, note: 'Единственное равновесие — (1/3, 1/3, 1/3)' },
    { name: 'Битва полов', params: { payoffs: '3,2 0,0\n0,0 2,3', names1: 'Опера, Футбол', names2: 'Опера, Футбол' }, note: 'Два чистых равновесия и одно смешанное' },
    { name: 'Орлянка', params: { payoffs: '1,-1 -1,1\n-1,1 1,-1', names1: 'Орёл, Решка', names2: 'Орёл, Решка' } },
    { name: 'Охота на оленя', params: { payoffs: '4,4 0,3\n3,0 3,3', names1: 'Олень, Заяц', names2: 'Олень, Заяц' } },
  ],
  explanation: {
    what: 'Равновесие Нэша — профиль стратегий, от которого ни одному игроку невыгодно отклоняться в одиночку. Чистые равновесия ищем по лучшим ответам; смешанные — из условия безразличия: соперник рандомизирует так, чтобы все стратегии в носителе давали игроку одинаковый ожидаемый выигрыш.\n\nАлгоритм — перебор носителей (support enumeration): для каждой пары подмножеств стратегий решаем линейную систему и проверяем, что вне носителя нет выгодного отклонения.',
    formulas: [
      { tex: 'u_1(p^*, q^*) \\ge u_1(p, q^*)\\;\\forall p,\\qquad u_2(p^*, q^*) \\ge u_2(p^*, q)\\;\\forall q', caption: 'Определение равновесия' },
      { tex: 'u_1(p,q) = p^\\top A q,\\qquad u_2(p,q) = p^\\top B q' },
      { tex: '(Aq)_i = v\\;\\; \\forall i \\in \\operatorname{supp} p,\\qquad (Aq)_i \\le v\\;\\; \\forall i', caption: 'Условие безразличия' },
      { tex: 'q^*_1 = \\frac{a_{22}-a_{12}}{a_{11}-a_{12}-a_{21}+a_{22}}', caption: 'Для 2×2 (внутреннее смешанное равновесие)' },
    ],
    watch: 'В таблице подчёркнуты лучшие ответы; клетка с двумя подчёркиваниями — чистое равновесие. На диаграмме для 2×2 сплошная ломаная — лучший ответ игрока 1 на смешанную стратегию игрока 2, пунктирная — наоборот. Их пересечения — все равновесия, включая смешанные.',
    applications: 'Ценовые войны и олигополии, аукционы, переговоры, кибербезопасность (атакующий vs защитник), биология (эволюционно стабильные стратегии), дизайн механизмов и рекомендательных систем.',
  },
  preview(ctx, w, h, color, fg) {
    const cw = 44, chh = 28, ox = w / 2 - cw, oy = h / 2 - chh
    ctx.font = '13px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    const v = [['3,3', '0,5'], ['5,0', '1,1']]
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      ctx.strokeStyle = i === 1 && j === 1 ? color : fg; ctx.lineWidth = i === 1 && j === 1 ? 2 : 1
      ctx.strokeRect(ox + j * cw, oy + i * chh, cw - 3, chh - 3)
      ctx.fillStyle = i === 1 && j === 1 ? color : fg
      ctx.fillText(v[i][j], ox + j * cw + cw / 2 - 1.5, oy + i * chh + chh / 2 - 1.5)
    }
  },
})
