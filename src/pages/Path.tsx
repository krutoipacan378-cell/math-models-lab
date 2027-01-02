import { FitTex } from '../components/Formula'
import { Preview } from '../components/Preview'
import { usePersistentState } from '../lib/storage'
import { modelById } from '../models/registry'
import { LESSONS, PATH } from '../models/path'
import { plural } from './Home'

const hrefOf = (l: { id: string; href?: string }) => l.href ?? '#/m/' + l.id, nameOf = (l: { id: string; name?: string }) => l.name ?? modelById(l.id)?.name.split(' · ')[0].replace(/ \(.*\)$/, '') ?? l.id
const useDone = () => usePersistentState<string[]>('path-done', [])
const Tick = ({ on }: { on: boolean }) => <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden opacity={on ? 1 : 0}><path d="m2.500 7.500 3 3 6-7" /></svg>

/** «С нуля до кванта»: все модели одной дорогой из семи этапов. */
export function Path() {
  const [done, setDone] = useDone(), n = LESSONS.filter((l) => done.includes(l.id)).length, next = LESSONS.find((l) => !done.includes(l.id)) ?? LESSONS[0]
  const flip = (id: string) => setDone(done.includes(id) ? done.filter((x) => x !== id) : [...done, id])
  return (
    <div className="page-dense grid gap-4">
      <section className="card path-top">
        <div><h1 className="text-[30px] leading-tight md:text-[38px]">С нуля до кванта</h1>
          <p className="mt-3 max-w-[62ch] text-[15.5px] leading-relaxed text-fg-2">{plural(LESSONS.length, 'шаг', 'шага', 'шагов')} от монетки до проверки прогнозов. У каждого идея простыми словами, формула, ползунки и место в трейдинге.</p>
          <p className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3"><a className="btn btn-main px-5!" href={hrefOf(next)}>{n ? (n === LESSONS.length ? 'Начать сначала' : 'Продолжить') : 'Начать'}</a><span className="text-[14.5px] text-fg-2">{n === LESSONS.length ? 'Весь путь пройден.' : <>Дальше: {nameOf(next)}</>}</span></p></div>
        <nav className="path-map" aria-label="Этапы">{PATH.map((s) => { const k = s.items.filter((l) => done.includes(l.id)).length; return <button key={s.id} type="button" onClick={() => document.getElementById('st-' + s.id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}><span>{s.name}</span><i><u style={{ width: (k / s.items.length) * 100 + '%' }} /></i><span className="num text-fg-3">{k} из {s.items.length}</span></button> })}</nav>
      </section>
      {PATH.map((s) => (
        <section key={s.id} id={'st-' + s.id} className="path-st">
          <header><h2 className="text-[24px] leading-tight">{s.name}</h2><p className="mt-1 text-[15px] text-fg-2">{s.about}</p></header>
          <ol className="card">{s.items.map((l) => { const m = modelById(l.id), on = done.includes(l.id), tex = l.tex ?? m?.explanation.formulas[0]?.tex; return (
            <li key={l.id} className="path-i">
              <button type="button" className="path-n num" aria-pressed={on} aria-label={`${nameOf(l)}: ${on ? 'пройдено' : 'отметить пройденным'}`} title={on ? 'Пройдено' : 'Отметить пройденным'} onClick={() => flip(l.id)}>{on ? <Tick on /> : LESSONS.findIndex((x) => x.id === l.id) + 1}</button>
              <div className="min-w-0">
                <h3 className="text-[18px] leading-snug"><a href={hrefOf(l)}>{nameOf(l)}</a></h3>
                <p className="mt-1.5 max-w-[68ch] text-[15px] leading-relaxed text-fg-2">{l.idea}</p>
                <p className="mt-2 max-w-[68ch] text-[14.5px] leading-relaxed"><span className="text-fg-3">В трейдинге. </span>{l.use}</p>
              </div>
              <a href={hrefOf(l)} className="path-f" tabIndex={-1} aria-hidden>{m && <Preview model={m} className="h-20" />}{tex && <div className="path-tex"><FitTex tex={tex} /></div>}</a>
            </li>) })}</ol>
        </section>))}
    </div>
  )
}

/** Низ страницы модели: где мы на пути и что дальше. Переход вперёд отмечает шаг пройденным. */
export function PathNav({ id }: { id: string }) {
  const [done, setDone] = useDone(), i = LESSONS.findIndex((l) => l.id === id); if (i < 0) return null
  const l = LESSONS[i], a = LESSONS[i - 1], b = LESSONS[i + 1]
  return (
    <section className="card path-nav">
      <div className="min-w-0"><p className="text-[14px] text-fg-3"><a className="text-accent" href="#/path">С нуля до кванта</a>, шаг {i + 1} из {LESSONS.length}, {l.stage.name.toLowerCase()}</p><p className="mt-2 max-w-[70ch] text-[15.5px] leading-relaxed"><span className="text-fg-2">В трейдинге. </span>{l.use}</p></div>
      <p className="flex flex-wrap gap-2.5">{a && <a className="btn" href={hrefOf(a)} title={nameOf(a)}>Назад</a>}{b && <a className="btn btn-main px-5!" href={hrefOf(b)} onClick={() => { if (!done.includes(id)) setDone([...done, id]) }}>Дальше: {nameOf(b)}</a>}</p>
    </section>
  )
}
