# Math Models Lab

**Сайт:** https://krutoipacan378-cell.github.io/math-models-lab/ · обновить публикацию: `npm run deploy`

Песочница математических моделей в браузере: 36 интерактивных моделей в 8 категориях — **Терминал риск-аналитики** (3D-поверхность волатильности, риск портфеля в стиле Aladdin, анализ актива), Монте-Карло, финансы, динамические системы, цепи Маркова и очереди, статистика, теория игр, оптимизация. Вверху бежит лента реальных новостей: при открытии сайт около минуты сам собирает свежие заголовки по активам (GDELT, Hacker News). «Анализ актива» охватывает 24 актива: акции (NVIDIA, Apple, Microsoft, Tesla, Palantir, Meta…), крипту (BTC, ETH, SOL, TON), золото и серебро. Сервер не нужен: всё считается в браузере, тяжёлые симуляции идут в Web Worker, настройки сохраняются в `localStorage`.

Стек: Vite + React + TypeScript, Tailwind CSS, Recharts и `<canvas>`, KaTeX для формул, mathjs для пользовательских функций.

## Как запустить

Нужен [Node.js](https://nodejs.org) версии 20 или новее.

```powershell
npm install
```

```powershell
npm run dev
```

Откройте http://localhost:5173 в браузере.

Другие команды:

| Команда | Что делает |
|---|---|
| `npm run build` | Проверка типов и сборка в папку `dist/` (её можно выложить на любой статический хостинг) |
| `npm run preview` | Локальный просмотр собранной версии |
| `npm run typecheck` | Только проверка типов TypeScript |
| `node scripts/smoke.mjs` | Смоук-тест: открывает каждую модель в Chrome без окна, жмёт «Запуск», печатает итоговые числа и ошибки консоли (нужен запущенный `npm run dev`) |
| `node scripts/check-presets.mjs <id>` | То же для всех пресетов одной модели, например `node scripts/check-presets.mjs pi` |

Скрипты проверки используют установленный Google Chrome. Путь меняется переменной окружения `CHROME`.

## Что внутри

```
src/
  models/            модели: по папке на категорию
    types.ts         единый интерфейс модели (ModelDef)
    categories.ts    список категорий и их цвета
    registry.ts      автоматически собирает все *.model.tsx
    terminal/  montecarlo/  finance/  dynamics/  markov/  stats/  games/  optimization/
  worker/worker.ts   Web Worker: автоматически подхватывает все *.compute.ts
  components/        общие компоненты: ParamPanel, RunControls, PlaybackBar,
                     StatsCard, ConvergenceChart, LineChartBox, Histogram,
                     PhasePortrait, CanvasPlot, StateGraph, FormulaBlock…
  hooks/             useSim / useTask (связь с воркером), usePlayback, useCanvas, useTheme
  lib/               утилиты: rng (seed-генератор mulberry32), ode (RK4),
                     linalg (матрицы, Холецкий, собственные векторы),
                     stats (среднее, квантили, ДИ, распределения), contour, format, csv
```

Каждая модель — один файл `<имя>.model.tsx` (параметры, пресеты, объяснение, интерфейс). Если модели нужны тяжёлые вычисления, рядом лежит `<имя>.compute.ts`: этот код выполняется в Web Worker, и интерфейс не подвисает.

Три типа моделей:

- **стохастическая**: кнопки Запуск / Пауза / Сброс, число итераций, seed, живое обновление, оценка с 95% ДИ, график сходимости;
- **динамическая**: анимация Play / Pause, ползунки сразу пересчитывают модель;
- **аналитическая**: ввод данных и мгновенный результат с пошаговым объяснением.

## Как добавить новую модель

Ничего регистрировать вручную не нужно: достаточно положить файл `*.model.tsx` в любую папку внутри `src/models/`. Модель сама появится в боковом меню, на главной и в поиске.

### Пример: стохастическая модель «Сумма двух кубиков»

**1. Вычисления в воркере** — `src/models/montecarlo/dice.compute.ts`:

```ts
import { makeRng, type RNG } from '../../lib/rng'
import { ConvLog } from '../../lib/mc'
import { Welford } from '../../lib/stats'
import type { SimDef } from '../../worker/protocol'

type Args = { target: number; seed: number }
type S = { a: Args; rng: RNG; n: number; hit: Welford; log: ConvLog }

// Ключ 'dice' — имя симуляции; воркер находит его автоматически.
export const sims: Record<string, SimDef<Args, S>> = {
  dice: {
    init: (a) => ({ a, rng: makeRng(a.seed), n: 0, hit: new Welford(), log: new ConvLog() }),
    done: (s) => s.n,                       // сколько итераций уже сделано
    step(s, k) {                            // сделать ещё k итераций
      for (let i = 0; i < k; i++) {
        const sum = 1 + s.rng.int(6) + 1 + s.rng.int(6)
        s.hit.push(sum === s.a.target ? 1 : 0)
        s.n++
        if (s.log.due(s.n)) s.log.push(s.n, s.hit.mean, s.hit.ci95)
      }
    },
    snapshot: (s) => ({ p: s.hit.mean, half: s.hit.ci95, history: s.log.history }), // что увидит интерфейс
  },
}
```

**2. Описание и интерфейс** — `src/models/montecarlo/dice.model.tsx`:

```tsx
import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { Panel, StatsCard } from '../../components/ui'
import { ConvergenceChart } from '../../components/charts'
import { pct } from '../../lib/format'

type P = { target: number; iterations: number; seed: number }

function View({ params: p }: ViewProps<P>) {
  // 'dice' — имя из dice.compute.ts; при смене параметров симуляция сбрасывается сама
  const sim = useSim('dice', { target: p.target, seed: p.seed }, p.iterations, () => {})
  const s = sim.snap
  const exact = (6 - Math.abs(p.target - 7)) / 36
  return (
    <>
      <Panel><RunControls sim={sim} /></Panel>
      <StatsCard items={[
        { label: 'Монте-Карло', value: s ? pct(s.p) : '—', hint: s ? `± ${pct(s.half)}` : undefined, tone: 'accent' },
        { label: 'Точно', value: pct(exact), hint: `${6 - Math.abs(p.target - 7)} / 36` },
      ]} />
      <Panel title="Сходимость">
        <ConvergenceChart history={s?.history ?? []} exact={exact} label="P(сумма)" />
      </Panel>
    </>
  )
}

export const model = defineModel<P>({
  id: 'dice',                    // уникальный id, станет адресом #/m/dice
  name: 'Сумма двух кубиков',
  category: 'montecarlo',        // terminal | montecarlo | finance | dynamics | markov | stats | games | optimization
  type: 'stochastic',            // stochastic | dynamic | analytic
  order: 10,                     // место внутри категории
  summary: 'Вероятность выбросить заданную сумму на двух кубиках.',
  View,                          // не забудьте: без View модель не откроется
  paramsSchema: [
    { key: 'target', label: 'Сумма', kind: 'number', min: 2, max: 12, step: 1, default: 7 },
    { key: 'iterations', label: 'Бросков', kind: 'number', min: 1000, max: 1000000, step: 1000, default: 100000, log: true },
    { key: 'seed', label: 'Seed', kind: 'number', min: 1, max: 9999, step: 1, default: 1 },
  ],
  presets: [
    { name: 'Семёрка', params: { target: 7 }, note: 'Самая частая сумма: 6/36' },
    { name: 'Дубль шестёрок', params: { target: 12 } },
  ],
  explanation: {
    what: 'Бросаем два кубика и считаем, как часто выпадает сумма $s$.',
    formulas: [{ tex: 'P(s) = \\frac{6 - |s - 7|}{36}' }],
    watch: 'Оценка сходится к точному значению со скоростью $1/\\sqrt n$.',
    applications: 'Настольные игры, азартные игры, введение в теорию вероятностей.',
  },
})
```

Сохраните оба файла — при запущенном `npm run dev` модель сразу появится в разделе «Монте-Карло».

### Поля модели

| Поле | Назначение |
|---|---|
| `id`, `name`, `summary` | адрес, заголовок и описание для карточки |
| `category`, `type`, `order` | категория, тип и порядок в меню |
| `paramsSchema` | параметры: `number` (ползунок и поле; `log: true` для логарифмической шкалы), `select`, `boolean`, `text` (`multiline: true` — многострочный). `showIf` — показывать по условию, `hidden` — параметр редактируется внутри интерфейса модели |
| `presets` | 2–3 готовых набора параметров |
| `explanation` | блок «Объяснение»: `what`, `formulas`, `watch`, `applications`. В тексте работают `$формула$` и `**жирный**` |
| `View` | React-компонент с графиками; получает `params`, `setParam`, `setParams` |
| `preview` | необязательно: мини-картинка для карточки на главной (рисование на canvas) |

### Полезные строительные блоки

- **Стохастика**: `useSim(имя, аргументы, итерации, onSnap)` + `RunControls` + `ConvergenceChart`; в `*.compute.ts` — `makeRng(seed)`, `Welford` (среднее и ДИ), `ConvLog` (история для графика сходимости), `histogram`.
- **Динамика**: `rk4(f, y0, t0, t1, h)` из `lib/ode`, `usePlayback(n)` + `PlaybackBar` для анимации, `LineChartBox`, `PhasePortrait`.
- **Аналитика**: `Steps` для пошагового решения, `Tex` и `FormulaBlock` для формул, `tryCompile(expr, ['x'])` для пользовательских функций.
- **Разовая тяжёлая задача** (не симуляция): экспортируйте `tasks = { 'имя': (args) => результат }` из `*.compute.ts` и вызывайте `useTask('имя', args)` во `View`.
- **Таблицы и экспорт**: `StatsCard` для ключевых чисел, `CsvButton` для кнопки «Копировать CSV».
- **3D-поверхность**: `Surface3D` (xs, ys, z[j][i]) — вращение мышью, масштаб колесом, значение при наведении.
- **Свой график на canvas**: `CanvasPlot` уже рисует оси и сетку; цвета темы берутся из `pal` (`pal.s[0]`…`pal.s[7]` — цвета серий).

После добавления модели проверьте её:

```powershell
npm run typecheck
```

```powershell
node scripts/smoke.mjs dice
```

## Реальные рыночные данные

Анализ активов, бэктест, сравнение и риск портфеля по умолчанию работают на **реальных ценах**. Ключи API не нужны.

| Что | Откуда | Как обновляется |
|---|---|---|
| Акции, индексы (SPY, QQQ), золото (GC=F), серебро (SI=F), облигационные ETF (IEF, LQD): 10 лет дневных свечей OHLCV | Yahoo Finance через Python-библиотеку `yfinance` | GitHub Actions каждый будний день в 22:30 UTC (после закрытия биржи США) и вручную |
| Фундаментал акций: P/E, Forward P/E, PEG, P/S, EV/EBITDA, рост выручки, маржа, FCF, долг/капитал, дивиденды, дата отчёта, консенсус и целевые цены аналитиков, повышения/понижения рейтингов, квартальная отчётность, история сюрпризов EPS, прогнозы EPS и выручки, шорт, владельцы, сделки инсайдеров | Yahoo Finance (`yfinance`) | там же |
| Дивиденды (10 лет выплат) и новости Yahoo Finance (до 30 по каждому активу) | Yahoo Finance (`yfinance`) | GitHub Actions вместе с ценами |
| Крипта BTC, ETH, SOL, XRP: дневные свечи с 2017 года | Binance (спот) — прямо из браузера при открытии; если Binance недоступен — файл Yahoo | при каждом открытии |
| TON | CoinGecko (365 дней, только закрытия): на Binance и в Yahoo торгов больше нет | GitHub Actions |
| Ставка финансирования и открытый интерес | Binance Futures | при открытии |
| Индекс страха и жадности | alternative.me (запасной — файл) | при открытии |
| Капитализация и объём крипты | CoinGecko (запасной — файл) | при открытии |

Файлы лежат в `public/data/`: `prices/<id>.json`, `fundamentals.json`, `crypto.json`, `meta.json` (когда и что обновлено, ошибки). Под каждым графиком и метрикой написаны источник и дата данных. Если данных нет (например, SpaceX — частная компания), так и написано: «нет данных». Синтетика осталась только в явных режимах «Демо» («Анализ актива») и «Модель» («Риск портфеля»).

### Как добавить актив

Одна строка в `src/lib/assets.config.json`:

```json
{ "id": "uber", "name": "Uber", "yf": "UBER", "group": "stock" },
```

- `id` — латиницей, уникальный;
- `yf` — тикер Yahoo Finance (как на finance.yahoo.com: `BRK-B`, `GC=F`, `BTC-USD`);
- `group` — `stock`, `crypto`, `commodity`, `index` или `bond`;
- `binance` — для крипты пара Binance, например `"DOGEUSDT"` (необязательно).

Актив сразу появится в поиске, анализе, бэктесте, сравнении и портфеле. Цены подтянутся при следующем запуске GitHub Actions — или сразу, если запустить локально:

```powershell
pip install yfinance
python scripts/fetch_data.py
```

Можно обновить только часть активов: `python scripts/fetch_data.py nvda btc`.

### Обновление по расписанию (GitHub Actions)

Файл `.github/workflows/data.yml`: по будням в 22:30 UTC и по выходным в 12:00 UTC (крипта торгуется всегда) он скачивает данные, коммитит `public/data/` в `main` и выкладывает обновлённые файлы на сайт (ветка `gh-pages`) без пересборки. Запустить вручную: вкладка **Actions** на GitHub → «Обновить рыночные данные» → **Run workflow**.

### Что считается на реальных данных

- **Мини-Aladdin** (раздел «Терминал», первая модель): ваш портфель на реальных ценах — позиции и P&L, распределение по классам и секторам, вклад каждого актива в риск, сигналы-факты, 8 методов построения портфеля (равные веса, обратная волатильность, минимальная дисперсия, паритет риска, максимум Sharpe, ротация по моментуму, дивидендный) с walk-forward тестом против SPY и 60/40, облако «риск–доходность», калькулятор ребалансировки, корреляции, стресс-тесты, прогноз, дивидендный доход по месяцам и новости по позициям. Позиции хранятся только в браузере.
- **Анализ актива**:
  - свечи и объём; SMA 20/50/200, EMA 20, золотой крест и крест смерти; RSI(14), MACD, полосы Боллинджера, ATR;
  - поддержка и сопротивление по локальным экстремумам; доходности 1D–3Y; расстояние до 52-недельных максимума и минимума;
  - фундаментал против медианы сектора; аналитики; funding, открытый интерес и страх/жадность для крипты;
  - относительная сила к SPY или BTC; Sharpe, Sortino, просадки, бета, VaR и CVaR; прогноз бутстрепом реальных дней.
  - **Вывод «аргументы за и против»**: список фактов из всех блоков (тренд, техника, объём, волатильность, сезонность, похожие ситуации в прошлом, оценка против сектора, рост, маржа, долг, отчёты, прогнозы, шорт, инсайдеры).
  - **Техническая сводка** из 18 индикаторов: RSI, Стохастик, Williams %R, CCI, ADX/±DI, MACD, ROC, MFI, SMA/EMA 10–200, подтверждение объёмом (OBV); графики осцилляторов.
  - **Статистика по истории актива**: конус волатильности, крупнейшие просадки со сроком восстановления, «что было после похожих ситуаций» (RSI < 30, уход под SMA200, просадка > 20%, крест смерти и др. — через 5/20/60 дней против обычного дня), сезонность по месяцам и дням недели.
  - **Отчётность** (акции): выручка, прибыль и маржа по кварталам, сюрпризы EPS и реакция цены на каждый отчёт, прогнозы аналитиков на EPS и выручку, шорт и владельцы, сделки инсайдеров, сравнение с конкурентами по сектору.
- **Сводная оценка** вверху: Тренд, Импульс, Риск, Оценка, Новостной фон — баллы −2…+2 с объяснением и итог 0–100. Правила в `src/lib/scores.ts`. Не является инвестиционной рекомендацией.
- **Проверка на реальности** в разборе новостей: фактическое движение цены через 1 и 3 торговых дня после публикации.
- **Бэктест стратегий**: 11 стратегий — buy & hold; тренд (SMA, MACD, пробой канала «черепах», моментум 12−1); риск (SMA200 + таргет волатильности, таргет волатильности); возврат к среднему (RSI 30/70, RSI(2) Коннорса, полосы Боллинджера); дивидендная (доходность выше 5-летней медианы). Режим лонг/шорт, таблица всех стратегий, доходность по годам, дивиденды с реинвестированием и без. Сигнал по закрытию дня без заглядывания в будущее.
- **Сравнение активов**: 2–5 активов, нормированные цены, таблица метрик, матрица корреляций.
- **Риск портфеля**: ковариация, исторический VaR/ES, бутстреп и стресс-тесты 2020–2025 по фактическим ценам.

Справки ⓘ у всех метрик («Что это / Хорошо–плохо / Как читать») лежат в `src/details/metrics.ts`.

## Новости: перевод и оценка влияния

В «Анализе актива» под лентой новостей есть панель «Разбор новостей». Всё считается в браузере, без ключей и без сервера:

- **Фильтр.** Техблоги, туториалы и Show HN скрываются под строкой «Скрыто: N нерелевантных».
- **Нейросети.** В Web Worker (`src/lib/newsAI.worker.ts`) через transformers.js работают две модели:
  - **FinBERT** (`Xenova/finbert`) — тональность 🟢/⚪/🔴;
  - **opus-mt-en-ru** — перевод, с переключателем «Оригинал / Перевод».
- **Загрузка.** Модели (~230 МБ) скачиваются один раз: на компьютере сразу, на телефоне по кнопке. Прогресс загрузки показан в панели.
- **Кэш.** Результаты по каждой новости лежат в IndexedDB (база `mml-news`).
- **Сила 1–10.** Считается по формуле:

```
сила = 1 + 9 · (уверенность модели × вес события × вес источника × [актив в заголовке ? 1 : 0.6]) ^ 0.75
```

### Как настроить веса

Все веса собраны в одном файле: `src/lib/newsWeights.ts`.

| Что | Где | Как менять |
|---|---|---|
| Типы событий | `EVENTS` | `re` — шаблон по английскому заголовку, `w` — вес от 0 до 1, `dir` — подсказка направления (−1, 0, +1), `label` — подпись. Из совпавших берётся событие с наибольшим весом. |
| Новость без типа | `DEFAULT_EVENT` | вес «Общая новость» |
| Источники | `SOURCES` | пары `['часть домена', вес]`; неизвестный домен получает `DEFAULT_SOURCE_WEIGHT` |
| Актив не упомянут в заголовке | `NOT_IN_TITLE` | множитель, по умолчанию 0.6 |
| Форма шкалы | `STRENGTH_GAMMA` | меньше 1 — слабые новости получают больше баллов |
| Подсказка против «нейтрально» | `HINT_CONFIDENCE` | уверенность, если событие однозначное (взлом, банкротство), а FinBERT ответил «нейтрально» |
| Что скрывать | `IRRELEVANT_TITLE`, `IRRELEVANT_SOURCE` | шаблоны заголовков и доменов |

Кэш хранит только перевод и вероятности FinBERT. Сила пересчитывается из весов при каждом показе, поэтому новые веса действуют сразу, без повторной загрузки моделей.

Проверка (`node scripts/_newstest.mjs` при запущенном `npm run dev`; в режиме разработки в консоли браузера есть `__mmlNewsTest`):

| Заголовок | Итог |
|---|---|
| Nvidia delays quarterly earnings report | 🔴, сила 7+ |
| Crypto exchange hacked, $230M stolen | 🔴, сила 7+ |
| Why I think Bitcoin could double (medium.com) | сила 1–3 |

## 3D-галерея: как добавить модель

Категория `gallery` лежит в папке `src/models/gallery/`. Общие помощники — в `common.tsx`:

- `GalleryLayout` — раскладка «сцена + формула + показатели + шкала цветов»;
- `QUALITY`, `CMAP`, `WIRE` — стандартные параметры (качество, цветовая карта, сетка);
- `num(...)` — числовой параметр сразу со справкой «Подробнее»;
- `parametric(f, nu, nv, uRange, vRange, scalar, cmap)` — параметрическая поверхность с раскраской;
- `surface`, `glowLine`, `fit`, `colorize`, `cm01`, `q3(quality, low, med, high)`.

Сцена — `src/components/Scene3D.tsx`. Перетаскивание вращает, колесо масштабирует, сцена сама вращается, пока её не тронули. Функция `build(root, ctx)` наполняет группу `root` объектами three.js. Если она вернёт `tick(t, dt)`, это будет анимация на каждый кадр.

Минимальная модель — файл `src/models/gallery/torus.model.tsx`:

```tsx
import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { CMAP, GalleryLayout, QUALITY, WIRE, cmOf, fit, num, parametric, q3, surface } from './common'

type P = { R: number; quality: string; cmap: string; wire: boolean }
function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), n = q3(p.quality, 40, 80, 160)
  return (
    <GalleryLayout
      scene={<Scene3D deps={[p.R, p.quality, p.cmap, p.wire]} build={(root) => {
        const g = parametric((u, v) => [(p.R + Math.cos(v)) * Math.cos(u), Math.sin(v), (p.R + Math.cos(v)) * Math.sin(u)],
          n, n / 2, [0, 2 * Math.PI], [0, 2 * Math.PI], (u) => u, cm, [0, 2 * Math.PI])
        const s = surface(g, p.wire); root.add(s); fit(s, 2)
      }} />}
      tex={'\\vec r = ((R + \\cos v)\\cos u,\\ \\sin v,\\ (R + \\cos v)\\sin u)'}
      bar={{ name: cm, label: 'u', range: [0, 2 * Math.PI] }}
    />
  )
}
export const model = defineModel<P>({
  id: 'torus', name: 'Тор', category: 'gallery', type: 'analytic', order: 50, View,
  summary: 'Бублик.',
  paramsSchema: [num('R', 'Радиус R', 1.2, 4, 0.1, 2, 'Что это', 'Если больше', 'Если меньше', 'Диапазон', 'Пример', '\\hl{R}'), QUALITY, CMAP, WIRE],
  explanation: { what: '…', formulas: [], watch: '…', applications: '…' },
})
```

Тяжёлые расчёты (сетки, marching cubes, выборки) выносите в задачу воркера в `gallery.compute.ts`, по образцу `'gallery.zeta'`, и вызывайте через `useTask('gallery.имя', args)`. Новая модель сама появится в меню. Выделение параметра в формуле: `\\hl{...}`.

## Alt Data: ключи API

Раздел **Alt Data** (`#/alt`) — терминал альтернативных данных. Все цифры берутся из бесплатных публичных источников; если источник недоступен, экран пишет «Источник недоступен», а не подставляет выдуманные числа. Внизу каждого экрана: источник, время последнего обновления (UTC) и задержка данных.

Обзорный экран работает **без ключей**: землетрясения USGS и дневные цены сайта. Часть будущих экранов требует бесплатный ключ. Ключи вписываются в файл `public/config.js` (после сборки он лежит в корне сайта как `config.js`; его можно править прямо на ветке `gh-pages` без пересборки):

```js
window.ALT_CONFIG = {
  AISSTREAM_API_KEY: 'ваш_ключ',
  // ...
}
```

| Ключ | Экран | Обязателен | Где взять бесплатно |
|---|---|---|---|
| `AISSTREAM_API_KEY` | Ships | да | https://aisstream.io → войти через GitHub → API Keys → Create |
| `OPENSKY_CLIENT_ID`, `OPENSKY_CLIENT_SECRET` | Jets | нет (без них лимит ниже) | https://opensky-network.org → регистрация → Account → API Client |
| `N2YO_API_KEY` | Orbit | нет (орбиты есть в CelesTrak без ключа) | https://www.n2yo.com/login/register/ → профиль → API key |
| `FINNHUB_API_KEY` | Insiders | да | https://finnhub.io/register → Dashboard → API key |
| `EIA_API_KEY` | Power | да | https://www.eia.gov/opendata/register.php → ключ приходит на почту |

Пока ключа нет, экран показывает «Добавь ключ X в config.js» и ссылку, где его получить; остальной сайт работает как обычно.

**Важно:** сайт статический, поэтому всё, что лежит в `config.js`, видно любому посетителю. Кладите туда только бесплатные ключи с ограниченными правами и при утечке перевыпускайте их.

Карта — MapLibre GL с подложками без ключей: Esri World Dark Gray (Dark) и Esri World Imagery (Satellite). Ответы API кэшируются в `localStorage` (`fetchWithCache(url, ttl)`); при сбое сети показывается последняя сохранённая копия с пометкой, что она устарела.

## Проверенные эталонные ответы

| Модель | Ожидание | Получено |
|---|---|---|
| Оценка π (100 000 точек) | 3.1416 | 3.138 (π внутри 95% ДИ) |
| Парадокс Монти Холла, менять дверь | 2/3 | 66.80% |
| Опцион колл: S=100, K=100, r=5%, σ=20%, T=1 | Блэк–Шоулз 10.4506 | МК 10.488 ± 0.065 |
| Логистическое отображение, первая бифуркация | r = 3 | 2.99999 |
| Камень-ножницы-бумага, равновесие Нэша | (1/3, 1/3, 1/3) | (1/3, 1/3, 1/3) |
| M/M/1, λ = 0.8, μ = 1 | L = 4 | 4.022 (симуляция) |
| Аукционы, n = 3 | доход 0.5 в обоих форматах | 0.5002 / 0.4995 |
| Отжиг, 40 городов на окружности | 2.82453 | 2.82453 |
| Метод Ньютона, √2 | порядок сходимости 2 | 1.999 |
