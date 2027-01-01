import { useEffect, useState } from 'react'
import { useCanvas } from '../hooks/useCanvas'
import { usePalette, useTheme } from '../hooks/useTheme'
import { useBtcDay, type BtcDay } from '../lib/btcLive'
import { FONT } from '../lib/font'
import { NEWS_TARGETS, startNewsScan, timeAgo, useNews } from '../lib/news'

const price = (v: number) => v.toLocaleString('ru-RU', { maximumFractionDigits: 0 })
const hhmm = (t: number) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })

/** Реальная цена за сутки: белая линия на чёрном (синий оставлен предсказаниям). */
function DayLine({ d }: { d: BtcDay }) {
  const pal = usePalette()
  const { ref } = useCanvas((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h)
    const R = 62, T = 14, B = 26, iw = w - R, ih = h - T - B
    const lo = Math.min(...d.c), hi = Math.max(...d.c), span = hi - lo || 1
    const t0 = d.t[0], t1 = d.t[d.t.length - 1]
    const x = (t: number) => ((t - t0) / (t1 - t0)) * iw, y = (v: number) => T + (1 - (v - lo) / span) * ih
    ctx.font = '13px ' + FONT; ctx.fillStyle = pal.fg3; ctx.strokeStyle = pal.line; ctx.lineWidth = 1
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left'
    for (const v of [hi, lo]) { const yy = Math.round(y(v)) + 0.5; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(iw, yy); ctx.stroke(); ctx.fillText(price(v), iw + 10, yy) }
    ctx.textBaseline = 'alphabetic'
    const n = w < 560 ? 3 : 5
    for (let i = 0; i < n; i++) { const t = t0 + ((t1 - t0) * i) / (n - 1); ctx.textAlign = i === 0 ? 'left' : i === n - 1 ? 'right' : 'center'; ctx.fillText(hhmm(t), x(t), h - 6) }
    ctx.strokeStyle = pal.market; ctx.lineWidth = 1.5; ctx.lineJoin = 'round'
    ctx.beginPath(); d.c.forEach((v, i) => (i ? ctx.lineTo(x(d.t[i]), y(v)) : ctx.moveTo(x(d.t[i]), y(v)))); ctx.stroke()
    const last = d.c[d.c.length - 1]
    ctx.fillStyle = pal.market; ctx.beginPath(); ctx.arc(iw, y(last), 3, 0, 7); ctx.fill()
  }, [d, pal])
  return <canvas ref={ref} className="block h-[220px] w-full md:h-[300px]" role="img" aria-label={`Цена BTC за сутки: от ${price(Math.min(...d.c))} до ${price(Math.max(...d.c))} долларов`} />
}

function News() {
  const news = useNews(), [all, setAll] = useState(false)
  const label = (a: string) => NEWS_TARGETS.find((t) => t.asset === a)?.label ?? a
  const items = news.items.slice(0, all ? 40 : 6)
  return (
    <section className="today-news mt-20">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="caps">Новости рынка</h2>
        <span className="text-[13px] italic text-fg-3">{news.running ? `собираем: ${news.done} из ${news.total}` : news.items.length ? `собрано: ${news.items.length}` : ''}</span>
      </div>
      {items.length ? (
        <ul className="mt-3 border-t border-line">
          {items.map((n, i) => (
            <li key={n.asset + n.url + i} className="border-b border-line">
              <a href={n.url} target="_blank" rel="noopener noreferrer" className="grid gap-x-5 py-3 hover:text-accent md:grid-cols-[110px_minmax(0,1fr)_auto]">
                <span className="text-[14px] italic text-fg-3">{label(n.asset)}</span>
                <span className="text-[16px] leading-snug">{n.title}</span>
                <span className="text-[13px] text-fg-3">{n.source}, {timeAgo(n.time)}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 border-t border-line py-4 text-[15px] text-fg-3">{news.running ? 'Источники ещё отвечают.' : 'Нет данных: источники новостей не ответили.'}</p>}
      {news.items.length > 6 && <button type="button" onClick={() => setAll(!all)} className="min-h-11 cursor-pointer text-[15px] italic text-fg-2 hover:text-fg">{all ? 'Свернуть' : 'Показать больше'}</button>}
    </section>
  )
}

const DOORS = [
  ['#/analyze', 'Анализ', 'Актив, живая цена, новости и проверенное на истории правило.'],
  ['#/terminal', 'Терминал', 'Риск портфеля, бэктест, сравнение активов, поверхность волатильности.'],
  ['#/alt', 'Alt Data', 'Суда, рейсы, электроэнергия, инсайдеры, события мира.'],
  ['#/models', 'Модели', 'Вероятность, процессы, опционы и теория игр с формулами.'],
] as const

export function Today() {
  const { data, error, loading } = useBtcDay()
  const dark = useTheme() === 'dark'
  useEffect(() => { startNewsScan() }, [])
  const ch = data ? data.price / data.c[0] - 1 : 0
  return (
    <div className="page-air">
      <h1 className="caps">Биткоин сейчас</h1>
      {data ? (
        <>
          <div className="hero-num mt-5" aria-live="off">{price(data.price)}<small> $</small></div>
          <p className="mt-3 text-[19px] italic text-fg-2">
            {ch === 0 ? 'без изменений' : <><span className={ch > 0 ? 'text-good' : 'text-bad'}>{ch > 0 ? '↑ +' : '↓ −'}{Math.abs(ch * 100).toFixed(2).replace('.', ',')} %</span> за сутки</>}
          </p>
          <div className="mt-10"><DayLine d={data} /></div>
          <p className={'mt-3 text-[14px] ' + (data.stale && error ? 'text-warn' : 'text-fg-3')}>
            {data.stale && error
              ? `Источник цен сейчас недоступен. Последние данные: ${new Date(data.at).toLocaleString('ru-RU')}.`
              : `Binance, BTC/USDT, обновлено в ${new Date(data.at).toLocaleTimeString('ru-RU')}. ${dark ? 'Белая' : 'Чёрная'} линия: то, что уже случилось.`}
          </p>
        </>
      ) : <p className="mt-6 text-[19px] italic text-fg-2">{loading ? 'Загружаем цену.' : 'Нет данных: источник цен недоступен.'}</p>}

      <section className="mt-20">
        <h2 className="caps">Разделы</h2>
        <ul className="mt-3 border-t border-line">
          {DOORS.map(([h, t, d]) => (
            <li key={h} className="border-b border-line">
              <a href={h} className="group grid items-baseline gap-x-8 gap-y-1 py-5 md:grid-cols-[220px_minmax(0,1fr)]">
                <span className="text-[26px] leading-tight group-hover:text-accent">{t}</span>
                <span className="text-[16px] italic text-fg-2">{d}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
      <News />
    </div>
  )
}
