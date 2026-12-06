import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { D } from '../../details/common'
import { CMAP, GalleryLayout, QUALITY, WIRE, cmOf, fit, num, parametric, q3, surface, type Vec3 } from './common'

type P = { rmax: number; colorBy: string; quality: string; cmap: string; wire: boolean }
type C = [number, number]
const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]
const div = (a: C, b: C): C => { const d = b[0] * b[0] + b[1] * b[1] || 1e-12; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d] }
const pw = (a: C, k: number): C => { let r: C = [1, 0]; for (let i = 0; i < k; i++) r = mul(r, a); return r }

/** Параметризация Брайанта–Кузнера: w — точка единичного круга. */
export function boy(r: number, t: number): Vec3 {
  const w: C = [r * Math.cos(t), r * Math.sin(t)]
  const w3 = pw(w, 3), w4 = pw(w, 4), w6 = pw(w, 6)
  const den: C = [w6[0] + Math.sqrt(5) * w3[0] - 1, w6[1] + Math.sqrt(5) * w3[1]]
  const g1 = -1.5 * div(mul(w, [1 - w4[0], -w4[1]]), den)[1]
  const g2 = -1.5 * div(mul(w, [1 + w4[0], w4[1]]), den)[0]
  const g3 = div([1 + w6[0], w6[1]], den)[1] - 0.5
  const g = g1 * g1 + g2 * g2 + g3 * g3
  return [g1 / g, g3 / g, g2 / g]
}

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), n = q3(p.quality, 70, 140, 240)
  return (
    <GalleryLayout
      scene={<Scene3D deps={[p.rmax, p.colorBy, p.quality, p.cmap, p.wire]} dist={6} build={(root) => {
        const g = parametric(boy, Math.round(n / 2), n, [0, p.rmax], [0, 2 * Math.PI], p.colorBy === 'r' ? (u) => u : (_u, _v, q) => q[1], cm, p.colorBy === 'r' ? [0, 1] : undefined)
        const s = surface(g, p.wire); root.add(s); fit(s, 2.1)
      }} />}
      tex={['g_1 = -\\tfrac32\\,\\mathrm{Im}\\frac{w(1 - w^4)}{w^6 + \\sqrt5 w^3 - 1}', 'g_2 = -\\tfrac32\\,\\mathrm{Re}\\frac{w(1 + w^4)}{w^6 + \\sqrt5 w^3 - 1}', 'g_3 = \\mathrm{Im}\\frac{1 + w^6}{w^6 + \\sqrt5 w^3 - 1} - \\tfrac12', '(x,y,z) = \\frac{(g_1, g_2, g_3)}{g_1^2 + g_2^2 + g_3^2},\\quad |w| \\le \\hl{r}']}
      caption="Погружение проективной плоскости в 3D без особых точек: тройная симметрия, одна тройная точка самопересечения. Уменьшите «Радиус круга», чтобы увидеть, как поверхность вырастает из диска."
      facts={[['Эйлерова характеристика', '1'], ['Ориентируемость', 'нет'], ['Тройных точек', '1'], ['Симметрия', '3-го порядка']]}
      bar={{ name: cm, label: p.colorBy === 'r' ? '|w|' : 'высота', range: [0, 1] }}
    />
  )
}

export const model = defineModel<P>({
  id: 'boy-surface', name: 'Поверхность Боя', category: 'gallery', type: 'analytic', order: 3, View,
  summary: 'Проективная плоскость RP², «вставленная» в 3D без складок: одна тройная точка и симметрия третьего порядка.',
  paramsSchema: [
    num('rmax', 'Радиус круга |w| ≤ r', 0.2, 1, 0.01, 1, 'Какую часть единичного круга параметров отобразить. 1 — вся поверхность.', 'Поверхность замыкается целиком.', 'Видно, как поверхность растёт из маленького диска.', '0.6–1.', 'Как надувать шарик постепенно.', '|w| \\le \\hl{r}'),
    { key: 'colorBy', label: 'Окраска', kind: 'select', default: 'r', options: [{ value: 'r', label: 'По |w| (от центра диска)' }, { value: 'h', label: 'По высоте' }],
      details: D('Какую величину переводить в цвет.', 'Не число.', 'Не число.', '|w| показывает, как диск «оборачивается»; высота — форму.', 'Как раскрасить слои луковицы или горизонтали карты.', '\\text{цвет} = \\mathrm{cmap}(\\hl{|w|})') },
    QUALITY, CMAP, WIRE,
  ],
  presets: [{ name: 'Целиком', params: { rmax: 1 } }, { name: 'Рост из диска', params: { rmax: 0.62 } }],
  explanation: {
    what: '**Проективная плоскость** — поверхность, где диаметрально противоположные точки сферы считаются одной. В 3D её нельзя построить без самопересечений. Вернер Бой в 1901 г. нашёл погружение без особых точек — только гладкие самопересечения с одной тройной точкой.',
    formulas: [{ tex: '\\mathbb{RP}^2 = S^2 / (x \\sim -x)' }, { tex: '\\chi(\\mathbb{RP}^2) = 1' }],
    watch: 'Поверните модель «сверху» — видна симметрия третьего порядка. Уменьшая r, смотрите, как диск заворачивается сам в себя.',
    applications: 'Топология, выворачивание сферы наизнанку (поверхность Боя — промежуточный этап в «Outside In»), скульптура (памятник в Обервольфахе).',
  },
})
