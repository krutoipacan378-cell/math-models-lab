/** Разделы, которые ещё строятся (этапы 5 и 6). Никаких примерных цифр: только что здесь будет. */
const TEXT = {
  forecast: { name: 'Прогноз', a: 'Вероятность движения BTC', b: 'на ближайшие два часа', p: 'Раздел ещё строится. Здесь будут тысячи возможных путей цены, шанс роста и падения, интервалы и расчёт стопа и тейка после комиссии.' },
  check: { name: 'Проверка', a: 'Насколько можно верить', b: 'этим вероятностям', p: 'Раздел ещё строится. Здесь будут журнал прогнозов, калибровка и сравнение с монеткой. Проверенных прогнозов пока 0.' },
} as const
export function Soon({ tab }: { tab: keyof typeof TEXT }) {
  const t = TEXT[tab]
  return (
    <div className="page-air">
      <p className="caps">{t.name}</p>
      <h1 className="display-1 mt-5">{t.a}<em>{t.b}</em></h1>
      <p className="mt-8 max-w-[56ch] text-[18px] leading-relaxed text-fg-2">{t.p}</p>
      <p className="mt-8 text-[17px] italic"><a href="#/analyze" className="link">Пока работает Анализ</a></p>
    </div>
  )
}
