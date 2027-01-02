import katex from 'katex'
import { Fragment, useLayoutEffect, useMemo, useRef } from 'react'
import type { Explanation as Ex } from '../models/types'

export function Tex({ tex, display = false, className = '' }: { tex: string; display?: boolean; className?: string }) {
  const html = useMemo(() => katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: false }), [tex, display])
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />
}

/** Длинная формула чуть уменьшается, чтобы влезть в плашку целиком (не мельче 13 px); дальше прокрутка. */
export function FitTex({ tex }: { tex: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return
    const fit = () => { const d = el.querySelector<HTMLElement>('.katex-display'); if (!d) return; el.style.fontSize = ''; const k = d.clientWidth / d.scrollWidth; if (k < 1) el.style.fontSize = Math.max(0.7, k * 0.985) * 100 + '%' }
    fit(); const ro = new ResizeObserver(fit); ro.observe(el.parentElement!)
    /* шрифты KaTeX догружаются позже первого замера */
    document.fonts?.addEventListener('loadingdone', fit)
    return () => { ro.disconnect(); document.fonts?.removeEventListener('loadingdone', fit) }
  }, [tex])
  return <div ref={ref}><Tex tex={tex} display /></div>
}

/** Плашка с формулой (KaTeX, display mode) и необязательной подписью. */
export function FormulaBlock({ tex, caption }: { tex: string; caption?: string }) {
  return (
    <div className="fplate">
      {caption && <p className="mb-1 text-[13px] leading-snug text-fg-3">{caption}</p>}
      <FitTex tex={tex} />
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
        : p.startsWith('**') ? <strong key={i} className="font-semibold text-fg">{p.slice(2, -2)}</strong>
          : <Fragment key={i}>{p}</Fragment>)}
    </span>
  )
}

const Sec = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="min-w-0"><h4>{title}</h4>{children}</section>
)
export function ExplanationBlock({ ex }: { ex: Ex }) {
  return (
    <div className="expl">
      <Sec title="Что моделируем"><Paragraphs text={ex.what} /></Sec>
      <Sec title="Ключевые формулы"><div className="grid gap-2">{ex.formulas.map((f, i) => <FormulaBlock key={i} tex={f.tex} caption={f.caption} />)}</div></Sec>
      <Sec title="Что смотреть на графике"><Paragraphs text={ex.watch} /></Sec>
      <Sec title="Где применяется"><Paragraphs text={ex.applications} /></Sec>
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
    <ol className="steps">
      {steps.map((s, i) => (
        <li key={i}>
          <span className="num" aria-hidden>{i + 1}</span>
          <div className="min-w-0 flex-1">
            <div className="font-medium text-fg">{s.title}</div>
            {s.text && <div className="mt-0.5"><RichText text={s.text} /></div>}
            {s.tex && <div className="fplate mt-2"><FitTex tex={s.tex} /></div>}
          </div>
        </li>
      ))}
    </ol>
  )
}
