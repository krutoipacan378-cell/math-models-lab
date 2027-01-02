import { useEffect, useMemo, useRef, useState } from 'react'
import { usePersistentState } from '../lib/storage'
import { fontsReady } from '../lib/font'
import { assetById } from '../lib/assets'
import { hName, MODEL_NAME, pc, useFile, useHist, when, type Detail } from '../quant/data'
import { coinTraders, money } from '../quant/score'
import { AssetPicker, Ctl, horizonItems, hstat, Seg, useChoice } from '../quant/ui'
import { cut, useForecast } from '../quant/useForecast'
import { bars, bell, C, fan, frame, H as VH, W as VW, wall, type Scene } from '../studio/scenes'

const KINDS = [['fan', 'Веер путей'], ['fact', 'Прогноз и факт'], ['wall', 'Стена прогнозов'], ['signals', 'Сигналы'], ['bell', 'Колокол']] as const
type Kind = (typeof KINDS)[number][0]
type Sig = { made: string; fee: number; tested: number; pass: number; signals: { id: string; name: string }[]; assets: Record<string, { from?: number; to?: number; rows?: Record<string, { mid?: number; k?: number }> }> }
const MAX = 4000, day = (s: number) => new Date(s * 1000).toLocaleDateString('ru-RU', { timeZone: 'UTC' }), int = (x: number) => x.toLocaleString('ru-RU')
const mime = () => (typeof MediaRecorder === 'undefined' ? '' : ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '')

function useScene(kind: Kind, skip: number): { scene: Scene | null; why: string } {
  const c = useChoice(), { a, mode, H, model, stat } = c, hs = hstat(stat, H), st = hs?.m[model], hist = useHist(a.id, 3600000)
  const need = kind === 'fan' || kind === 'fact', base = hist.data, k = kind === 'fact' ? H + skip : 0, room = base ? base.c.length - mode.ctx - 2 - H : 0
  const h = useMemo(() => (base && need ? (k ? cut(base, H + (skip % Math.max(1, room))) : base) : null), [base, need, k, room, H, skip])
  const F = useForecast(h, { model, H, N: model === 'ergo' ? 1024 : 4096, W: 900, R: 650, back: mode.kind === 'crypto' ? 60 : 40 }), f = F.f
  const det = useFile<Detail>((kind === 'wall' || kind === 'bell') && hs ? `bt/${a.id}.json` : null), raw = det.data?.id === a.id ? det.data.h[H] : undefined, sig = useFile<Sig>(kind === 'signals' ? 'signals.json' : null)
  const scene = useMemo<Scene | null>(() => {
    const score = hs && st ? `На истории: ${int(hs.n)} прогнозов с ${day(hs.from)} по ${day(hs.to)}, направление угадано в ${pc(st.hit)} случаев.` : 'Проверки на истории для этого актива нет.'
    if (need) {
      if (!f || !h || !base || f.h.id !== a.id || f.H !== H || f.model !== model || f.h.t[f.h.t.length - 1] !== h.t[h.t.length - 1]) return null
      const at = h.t[h.t.length - 1], up = f.sum.pUp, who = `${a.name}, модель ${MODEL_NAME[model]}, ${int(f.sum.N)} путей, срок ${hName(mode, H)}.`
      if (kind === 'fan') return fan(f, a.name, { title: `${int(f.sum.N)} вариантов будущего`, say: Math.abs(up - 0.5) < 0.02 ? 'Это монетка, и модель так и говорит' : `Чаще ${up > 0.5 ? 'вверх' : 'вниз'}: ${pc(Math.max(up, 1 - up))}`, note: `${who} Данные на ${when(mode, at)}. ${score}` })
      const i0 = h.c.length, act = base.c.slice(i0, i0 + H); if (act.length < H) return null
      const r = Math.log(act[H - 1] / h.c[i0 - 1]), inside = r >= f.sum.q[1] && r <= f.sum.q[5]
      return fan(f, a.name, { title: 'Что обещала модель и что случилось', say: inside ? 'Цена осталась в интервале 80 %' : `Мимо: цена ушла ${r > 0 ? 'выше' : 'ниже'} интервала 80 %`, tone: inside ? C.good : C.bad, actual: act, note: `${who} Прогноз пересчитан по ценам до ${when(mode, at)}, это не запись из журнала. ${score}` })
    }
    if (kind === 'signals') {
      const d = sig.data, x = d?.assets[a.id]; if (!d || !x?.rows) return null
      const rows = d.signals.flatMap((s) => { const m = x.rows![s.id]?.mid; return m === undefined ? [] : [{ name: s.name, v: m - d.fee }] }).sort((p, q) => q.v - p.v), plus = rows.filter((z) => z.v > 0).length
      return bars(rows, { title: 'Сигналы из учебников против истории', say: plus ? `В плюсе после комиссии ${plus} из ${rows.length}` : `После комиссии в минусе все ${rows.length}`, tone: plus * 2 > rows.length ? C.good : C.bad, note: `${a.name}, ${day(x.from!)} – ${day(x.to!)}, комиссия ${pc(d.fee)} за вход и выход, среднее по всем вариантам правила. Всего проверено ${int(d.tested)} вариантов на всех активах, поправку на число попыток выдержали ${d.pass}.` })
    }
    const m = raw?.m[model]; if (!raw || !m || !hs || !st) return null
    if (kind === 'wall') {
      const ok = m.p.map((p, i) => p > 0.5 === raw.r[i] > 0).slice(-MAX), hit = ok.filter(Boolean).length
      return wall(ok, { title: `${int(ok.length)} прогнозов подряд`, say: `Угадано ${pc(hit / ok.length)}. У монетки 50 %`, note: `${a.name}, модель ${MODEL_NAME[model]}, срок ${hName(mode, H)}. Прогон на истории, ${day(raw.t[raw.t.length - ok.length])} – ${day(raw.t[raw.t.length - 1])}, прогнозов ${int(ok.length)}${ok.length < raw.t.length ? `, последние из ${int(raw.t.length)}` : ''}. Погрешность ±${pc(1.96 * Math.sqrt(0.25 / ok.length))}.` })
    }
    const r = raw.r.map((v) => Math.expm1(v / 1e6)), cost = 2 * mode.taker, sum = money(m.p.map((p) => (p > 0.5 ? 1 : -1)), r, cost).sum, sums = coinTraders(r, cost), beat = sums.filter((v) => v < sum).length / sums.length
    return bell(sums, sum, { title: 'Модель против тысячи монеток', say: sum > 0 ? `Обошла ${pc(beat, 0)} случайных трейдеров` : `Обошла ${pc(beat, 0)}, но сама в минусе`, tone: sum > 0 ? C.good : C.bad, note: `${a.name}, модель ${MODEL_NAME[model]}, срок ${hName(mode, H)}. Прогон на истории, ${day(raw.t[0])} – ${day(raw.t[raw.t.length - 1])}, прогнозов ${int(r.length)}. Сумма сделок по $1, комиссия ${pc(mode.taker, 2)} за сторону.` })
  }, [kind, need, f, h, base, a, H, model, mode, hs, st, raw, sig.data])
  const why = scene ? '' : need ? F.error || hist.error || (F.busy && F.step ? `Ergodic-1 считает, шаг ${F.step} из ${H}.` : 'Считаем пути.') : kind === 'signals' ? sig.error || (sig.data ? 'Для этого актива сигналы не проверялись.' : 'Загружаем расчёты.') : c.ready && !hs ? `Проверки нет: ${stat?.skip ?? 'нет расчётов'}.` : det.error || 'Загружаем прогнозы.'
  return { scene, why }
}

/** Студия роликов 9:16. Открывается только по адресу #/studio. */
export function Studio() {
  const c = useChoice(), [kind, setKind] = usePersistentState<Kind>('studio-kind', 'fan'), [titles, setTitles] = usePersistentState<Record<string, string>>('studio-title', {}), [sec, setSec] = usePersistentState('studio-sec', 15), [skip, setSkip] = useState(0)
  const { scene, why } = useScene(kind, skip), ref = useRef<HTMLCanvasElement>(null), raf = useRef(0), rec = useRef<MediaRecorder | null>(null), [at, setAt] = useState(1), [run, setRun] = useState<'' | 'play' | 'rec'>(''), [file, setFile] = useState<{ url: string; name: string; size: number } | null>(null), [err, setErr] = useState('')
  const title = (titles[kind] ?? '').slice(0, 90), type = mime()
  const paint = (k: number) => { const x = ref.current?.getContext('2d'); if (x && scene) frame(x, scene, title, k) }, paintRef = useRef(paint); paintRef.current = paint
  const stop = () => { cancelAnimationFrame(raf.current); const r = rec.current; rec.current = null; if (r && r.state !== 'inactive') { r.onstop = null; r.stop() } setRun('') }
  useEffect(() => { void fontsReady.then(() => Promise.all(['600 40px ', '700 90px '].map((f) => document.fonts.load(f + '"Onest Variable"', 'Аа0'))).catch(() => undefined)).then(() => { if (!run) paintRef.current(at) }) }, [scene, title, at, run])
  useEffect(() => { stop(); setAt(1) }, [scene]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => stop, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url) }, [file])

  const play = (save: boolean) => {
    if (!scene || !ref.current) return
    stop(); setErr(''); let done = () => setRun('')
    if (save) try {
      const s = ref.current.captureStream(30), r = new MediaRecorder(s, { mimeType: type, videoBitsPerSecond: 12_000_000 }), parts: Blob[] = [], ext = type.includes('mp4') ? 'mp4' : 'webm'
      r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
      r.onerror = () => { stop(); setErr('Браузер прервал запись.') }
      r.onstop = () => { s.getTracks().forEach((t) => t.stop()); const b = new Blob(parts, { type: type.split(';')[0] }); setFile({ url: URL.createObjectURL(b), name: `ergodic-${kind}-${c.a.id}.${ext}`, size: b.size }); setRun('') }
      rec.current = r; paintRef.current(0); r.start(500); done = () => { rec.current = null; setTimeout(() => r.stop(), 200) }
    } catch { rec.current = null; setErr('Браузер не смог начать запись.'); return }
    setRun(save ? 'rec' : 'play'); const t0 = performance.now()
    const tick = () => { const k = Math.min(1, (performance.now() - t0) / 1000 / sec); paintRef.current(k); setAt(k); if (k < 1) raf.current = requestAnimationFrame(tick); else done() }
    raf.current = requestAnimationFrame(tick)
  }
  const busy = run === 'rec'
  return (
    <div className="page-dense studio">
      <div className="st-view"><canvas ref={ref} width={VW} height={VH} role="img" aria-label={scene ? `${title || scene.title}. ${scene.say}. ${scene.note}` : 'Кадр ролика'} style={{ visibility: scene ? 'visible' : 'hidden' }} />{!scene && <p role="status">{why}</p>}</div>
      <div className="grid content-start gap-4">
        <section className="card grid gap-5 p-5">
          <div><h1 className="text-[28px] leading-tight">Студия роликов</h1><p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-fg-2">Вертикальное видео 1080×1920 из настоящих данных. Менять можно заголовок, актив и срок. Числа, вывод и подпись с периодом считает сайт, их не поправить.</p></div>
          <fieldset disabled={busy} className="grid gap-5">
            <Ctl label="Сцена"><Seg label="Сцена" value={kind} set={setKind} items={KINDS} /></Ctl>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-4"><Ctl label="Актив"><AssetPicker /></Ctl>
              {kind !== 'signals' && c.mode.horizons.length > 1 && <Ctl label="Срок"><Seg label="Срок" value={c.H} set={c.setH} items={horizonItems(assetById(c.a.id)!)} /></Ctl>}</div>
            {kind !== 'signals' && <Ctl label="Модель"><Seg label="Модель" value={c.model} set={c.setModel} items={(['ai', 'garch', ...(c.hasErgo ? ['ergo'] : []), 'boot', 'rw'] as const).map((m) => [m, MODEL_NAME[m]] as [typeof c.model, string])} /></Ctl>}
            {kind === 'fact' && <p className="flex flex-wrap items-center gap-3 text-[14px] text-fg-2"><button type="button" className="btn" onClick={() => setSkip(1 + Math.floor(Math.random() * 800))}>Другой случайный момент</button>{skip > 0 && <button type="button" className="btn" onClick={() => setSkip(0)}>Последний</button>}</p>}
            <label className="grid gap-2 text-[14px] text-fg-2">Заголовок<input className="field text-[16px]" maxLength={90} value={titles[kind] ?? ''} placeholder={scene?.title ?? 'Свой заголовок'} onChange={(e) => setTitles({ ...titles, [kind]: e.target.value })} /></label>
            <label className="grid gap-2 text-[14px] text-fg-2"><span className="flex justify-between">Длина<b className="num text-fg">{sec} с</b></span><input type="range" min={11} max={25} step={1} value={sec} onChange={(e) => setSec(+e.target.value)} /></label>
          </fieldset>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" className="btn btn-main px-5!" disabled={!scene || !type || busy} onClick={() => play(true)}>{busy ? `Пишем, ${Math.round(at * sec)} из ${sec} с` : 'Записать видео'}</button>
            {run ? <button type="button" className="btn" onClick={stop}>Остановить</button> : <button type="button" className="btn" disabled={!scene} onClick={() => play(false)}>Посмотреть</button>}
          </div>
          {busy && <p className="text-[14px] text-fg-2" role="status">Не сворачивайте вкладку: браузер остановит рисование.</p>}
          {!type && <p className="text-[14px] text-warn">Этот браузер не умеет записывать видео. Откройте страницу в Chrome или Edge.</p>}
          {err && <p className="text-[14px] text-bad" role="alert">{err}</p>}
        </section>
        {file && <section className="card flex flex-wrap items-center justify-between gap-4 p-5"><p className="text-[15px]"><b className="font-semibold">Видео готово</b><span className="num block text-[14px] text-fg-2">{file.name}, {(file.size / 1e6).toFixed(1).replace('.', ',')} МБ</span></p><a className="btn btn-main px-5!" href={file.url} download={file.name}>Скачать</a></section>}
      </div>
    </div>
  )
}
