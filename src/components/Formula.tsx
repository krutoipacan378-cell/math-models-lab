import katex from 'katex'
import { Fragment, useMemo } from 'react'
import type { Explanation as Ex } from '../models/types'

export function Tex({ tex, display = false, className = '' }: { tex: string; display?: boolean; className?: string }) {
  const html = useMemo(() => katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: false }), [tex, display])
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />
}

/** Блок с формулой (KaTeX, display mode) и необязательной подписью. */
export function FormulaBlock({ tex, caption }: { tex: string; caption?: string }) {
  return (
    <div className="rounded-md border border-line bg-surface-2 px-3 py-1.5">
      {caption && <div className="text-[11px] text-fg-3">{caption}</div>}
      <Tex tex={tex} display />
    </div>
  )
}

/** Текст с инлайн-формулами в $...$ и **жирным**. */
export function RichText({ text, className = '' }: { text: string; className?: string }) {
  const parts = text.split(/(\$[^$]+\$|\*\*[^*]+\*\*)/g)
  return (
    <span className={className}>
      {parts.map((p, i) => p.startsWith('$') && p.endsWith('$') && p.length > 1
        ? <Tex key={i} tex={p.slice(1, -1)} />
        : p.startsWith('**') ? <strong key={i} className="text-fg">{p.slice(2, -2)}</strong>
          : <Fragment key={i}>{p}</Fragment>)}
    </span>
  )
}

export function ExplanationBlock({ ex }: { ex: Ex }) {
  const Sec = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <div>
      <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-accent">{title}</h4>
      <div className="text-[13.5px] leading-relaxed text-fg-2">{children}</div>
    </div>
  )
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="space-y-4">
        <Sec title="Что моделируем"><Paragraphs text={ex.what} /></Sec>
        <Sec title="Что смотреть на графике"><Paragraphs text={ex.watch} /></Sec>
        <Sec title="Где применяется"><Paragraphs text={ex.applications} /></Sec>
      </div>
      <Sec title="Ключевые формулы">
        <div className="space-y-2">{ex.formulas.map((f, i) => <FormulaBlock key={i} tex={f.tex} caption={f.caption} />)}</div>
      </Sec>
    </div>
  )
}
function Paragraphs({ text }: { text: string }) {
  return <>{text.split(/\n\n+/).map((p, i) => <p key={i} className="mb-2 last:mb-0"><RichText text={p} /></p>)}</>
}

export type Step = { title: string; text?: string; tex?: string }
/** Пошаговое объяснение расчёта для аналитических моделей. */
export function Steps({ steps }: { steps: Step[] }) {
  return (
    <ol className="space-y-2.5">
      {steps.map((s, i) => (
        <li key={i} className="flex gap-3">
          <span className="num mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded border border-line text-[10px] text-fg-3">{i + 1}</span>
          <div className="min-w-0 flex-1 text-[13px] leading-relaxed text-fg-2">
            <div className="font-medium text-fg">{s.title}</div>
            {s.text && <div><RichText text={s.text} /></div>}
            {s.tex && <div className="overflow-x-auto"><Tex tex={s.tex} display /></div>}
          </div>
        </li>
      ))}
    </ol>
  )
}
