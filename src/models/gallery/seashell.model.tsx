import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { D } from '../../details/common'
import { CMAP, GalleryLayout, QUALITY, WIRE, cmOf, fit, num, parametric, q3, surface, type Vec3 } from './common'

type P = { turns: number; k: number; H: number; A: number; ribs: number; rib: number; stripes: boolean; quality: string; cmap: string; wire: boolean }
const { cos, sin, exp, PI } = Math

/** Логарифмическая спираль с трубкой-устьем: радиус растёт как e^{kθ}, по оси спираль опускается со скоростью H. */
export const shell = (p: P) => (th: number, s: number): Vec3 => {
  const g = exp(p.k * th), r = p.A * g * (1 + p.rib * Math.max(0, sin(p.ribs * th)) ** 4)
  const cx = g * cos(th), cz = g * sin(th), cy = -p.H * g
  return [cx + r * cos(s) * cos(th), cy + r * sin(s), cz + r * cos(s) * sin(th)]
}

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), n = q3(p.quality, 60, 110, 200), T = 2 * PI * p.turns
  return (
    <GalleryLayout
      scene={<Scene3D deps={[p.turns, p.k, p.H, p.A, p.ribs, p.rib, p.stripes, p.quality, p.cmap, p.wire]} dist={6} pitch={0.35} build={(root) => {
        const g = parametric(shell(p), Math.round(n * p.turns), Math.round(n / 2.5), [0, T], [0, 2 * PI], (th) => p.stripes ? 0.55 * th / T + 0.45 * (0.5 + 0.5 * sin(th * 9)) : th / T, cm, [0, 1])
        const s = surface(g, p.wire); root.add(s); fit(s, 2.3)
      }} />}
      tex={['\\vec c(\\theta) = e^{\\hl{k}\\theta}\\,(\\cos\\theta,\\ -\\hl{H},\\ \\sin\\theta)', 'r(\\theta) = \\hl{A}\\,e^{k\\theta}\\big(1 + \\varepsilon\\,\\max(0,\\sin m\\theta)^4\\big)', '\\vec r = \\vec c + r\\,(\\cos s\\,\\vec e_\\rho + \\sin s\\,\\vec e_y)']}
      caption="Устье раковины — окружность, которая движется по логарифмической спирали и растёт в одной пропорции: раковина в каждом витке подобна самой себе."
      facts={[['Витков', String(p.turns)], ['Рост за виток', `×${exp(p.k * 2 * PI).toFixed(2)}`], ['Рёбер за виток', String(p.ribs)]]}
      bar={{ name: cm, label: 'возраст (θ)', range: [0, 1] }}
    />
  )
}

export const model = defineModel<P>({
  id: 'seashell', name: 'Морская раковина', category: 'gallery', type: 'analytic', order: 9, View,
  summary: 'Раковина как трубка, растущая вдоль логарифмической спирали: витки, скорость роста, рёбра и полосы.',
  paramsSchema: [
    num('turns', 'Витков', 1, 8, 0.25, 4.5, 'Сколько оборотов спирали делает раковина.', 'Раковина длиннее, больше мелких витков у вершины.', 'Короткая раковина.', '3–6.', 'Как «возраст» моллюска.', '\\theta \\in [0, 2\\pi\\,\\hl{n}]'),
    num('k', 'Скорость роста k', 0.05, 0.3, 0.005, 0.14, 'Показатель логарифмической спирали: во сколько раз увеличивается раковина за оборот (e^{2πk}).', 'Быстрый рост: широкое устье, мало витков на виду (как у ушка).', 'Медленный рост: много плотных витков (как у турителлы).', '0.1–0.2.', 'k = 0.14 — рост примерно в 2.4 раза за оборот, как у наутилуса.', 'e^{\\hl{k}\\theta}'),
    num('H', 'Вытянутость H', 0, 3, 0.05, 1.4, 'Насколько спираль опускается вдоль оси за единицу роста.', 'Высокий острый конус.', 'Плоская спираль, как у аммонита (H = 0).', '0–2.', 'Улитка (высокая) против наутилуса (плоский).', 'y = -\\hl{H} e^{k\\theta}'),
    num('A', 'Размер устья A', 0.2, 1.2, 0.02, 0.62, 'Радиус трубки относительно радиуса спирали.', 'Витки перекрываются, раковина «толстая».', 'Тонкая трубка, видны щели между витками.', '0.5–0.8.', 'Как толщина шланга, свёрнутого в спираль.', 'r = \\hl{A}e^{k\\theta}'),
    num('ribs', 'Рёбер за оборот', 0, 24, 1, 12, 'Сколько поперечных рёбер (утолщений) на один оборот.', 'Частые рёбра.', 'Редкие; 0 — гладкая.', '6–16.', 'Как гребни у морского гребешка.', '\\sin(\\hl{m}\\theta)'),
    num('rib', 'Высота рёбер', 0, 0.4, 0.01, 0.12, 'Насколько рёбра выступают над трубкой.', 'Рёбра рельефнее.', 'Гладкая раковина.', '0.05–0.2.', 'Высота «волн» на поверхности.', '1 + \\hl{\\varepsilon}\\,\\max(0, \\sin m\\theta)^4'),
    { key: 'stripes', label: 'Полосы роста', kind: 'boolean', default: true,
      details: D('Добавляет к цвету поперечные полосы, как линии роста на настоящих раковинах.', 'Включено — полосатый узор.', 'Выключено — плавный градиент от вершины к устью.', '—', 'Как кольца роста на спиле дерева.', '\\text{цвет} = \\mathrm{cmap}(\\theta/T + \\hl{\\sin 9\\theta})') },
    QUALITY, CMAP, WIRE,
  ],
  presets: [
    { name: 'Улитка', params: { turns: 4.5, k: 0.14, H: 1.4, A: 0.62, ribs: 12, rib: 0.12 } },
    { name: 'Наутилус', params: { turns: 3, k: 0.18, H: 0, A: 0.8, ribs: 0, rib: 0 } },
    { name: 'Турителла', params: { turns: 8, k: 0.07, H: 2.6, A: 0.55, ribs: 18, rib: 0.08 } },
  ],
  explanation: {
    what: 'Раковина растёт, добавляя материал к устью, но **не меняет формы** — только размер. Поэтому её образующая — **логарифмическая спираль**, единственная кривая, подобная самой себе. Четыре числа (рост, вытянутость, размер устья, рёбра) описывают огромное разнообразие реальных раковин — модель Рауп (1966).',
    formulas: [{ tex: 'r(\\theta) = r_0\\,e^{k\\theta}', caption: 'Логарифмическая спираль' }, { tex: '\\frac{r(\\theta + 2\\pi)}{r(\\theta)} = e^{2\\pi k} = \\text{const}' }],
    watch: 'Поставьте H = 0 — получится плоский наутилус или аммонит. Уменьшайте k — витков становится много, как у башенки-турителлы.',
    applications: 'Морфология и биология развития, палеонтология (пространство форм Раупа), рога и бивни, процедурная генерация в компьютерной графике.',
  },
})
