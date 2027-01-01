import { useEffect, useState } from 'react'
import { MODELS } from '../models/registry'
import { plural } from './Models'

function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t) }, [])
  const t = (tz: string) => now.toLocaleTimeString('ru-RU', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit' })
  return <p className="num flex gap-6 text-[14px] text-fg-3"><span>Нью-Йорк {t('America/New_York')}</span><span>Москва {t('Europe/Moscow')}</span></p>
}

export function TerminalHome() {
  const items = MODELS.filter((m) => m.category === 'terminal')
  return (
    <div className="page-air">
      <div className="flex flex-wrap items-baseline justify-between gap-3"><p className="caps">Терминал</p><Clock /></div>
      <h1 className="display-1 mt-5">Риск портфеля<em>на одном экране</em></h1>
      <p className="mt-6 max-w-[60ch] text-[17px] leading-relaxed text-fg-2">{plural(items.length, 'модуль', 'модуля', 'модулей')}. Цены реальные: Yahoo Finance и Binance. Где расчёт идёт на синтетике или допущениях, это подписано на самом экране.</p>
      <ol className="toc mt-12">
        {items.map((m, i) => (
          <li key={m.id}><a href={'#/m/' + m.id}>
            <span>{m.name}</span><span>{i + 1}</span></a>
            <p className="toc-sum">{m.summary}</p></li>
        ))}
      </ol>
    </div>
  )
}
