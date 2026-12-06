import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { D } from '../../details/common'
import { CMAP, GalleryLayout, QUALITY, WIRE, cmOf, fit, num, parametric, q3, surface, type Vec3 } from './common'

type P = { variant: string; a: number; b: number; turns: number; ba: number; quality: string; cmap: string; wire: boolean }
const { cos, sin, cosh, sinh, sqrt, log, tan } = Math

const dini = (a: number, b: number) => (u: number, v: number): Vec3 => [a * cos(u) * sin(v), a * (cos(v) + log(tan(v / 2))) + b * u, a * sin(u) * sin(v)]
/** Бризер — поверхность постоянной отрицательной кривизны K = −1, соответствует решению-бризеру уравнения синус-Гордона. */
const breather = (a: number) => (u: number, v: number): Vec3 => {
  const w = sqrt(1 - a * a), den = a * ((w * cosh(a * u)) ** 2 + (a * sin(w * v)) ** 2)
  return [-u + (2 * (1 - a * a) * cosh(a * u) * sinh(a * u)) / den,
    (2 * w * cosh(a * u) * (-(w * sin(v) * cos(w * v)) + cos(v) * sin(w * v))) / den,
    (2 * w * cosh(a * u) * (-(w * cos(v) * cos(w * v)) - sin(v) * sin(w * v))) / den]
}

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), n = q3(p.quality, 80, 160, 280), isD = p.variant === 'dini'
  const vMax = 74.8
  return (
    <GalleryLayout
      scene={<Scene3D deps={[p.variant, p.a, p.b, p.turns, p.ba, p.quality, p.cmap, p.wire]} dist={6.4} build={(root) => {
        const g = isD
          ? parametric(dini(p.a, p.b), Math.round(n * p.turns / 2), Math.round(n / 2), [0, 2 * Math.PI * p.turns], [0.02, 2.2], (u) => u, cm)
          : parametric(breather(p.ba), Math.round(n * 0.6), n * 3, [-13.2, 13.2], [-vMax / 2, vMax / 2], (u) => Math.abs(u), cm)
        const s = surface(g, p.wire); root.add(s); fit(s, 2.2)
        if (!isD) s.rotation.z = Math.PI / 2
      }} />}
      tex={isD
        ? ['x = \\hl{a}\\cos u \\sin v', 'y = \\hl{a}\\sin u \\sin v', 'z = \\hl{a}\\big(\\cos v + \\ln\\tan\\tfrac v2\\big) + \\hl{b}\\,u', 'K = -1/a^2']
        : ['w = \\sqrt{1 - \\hl{a}^2},\\ \\ d = \\hl{a}\\big((w\\cosh au)^2 + (a\\sin wv)^2\\big)', 'x = -u + \\tfrac{2(1-a^2)\\cosh au \\sinh au}{d}', 'K \\equiv -1']}
      caption={isD ? 'Скрученная псевдосфера: кривизна всюду отрицательна и постоянна. Цвет — номер витка u.' : 'Бризер — «дышащий» солитон уравнения синус-Гордона, превращённый в поверхность. Цвет — расстояние от центра по u.'}
      facts={isD ? [['Гауссова кривизна', `−1/a² = ${(-1 / (p.a * p.a)).toFixed(3)}`], ['Витков', String(p.turns)], ['Шаг b', String(p.b)]] : [['Гауссова кривизна', '−1'], ['Параметр a', String(p.ba)], ['w = √(1−a²)', sqrt(1 - p.ba * p.ba).toFixed(3)]]}
      bar={{ name: cm, label: isD ? 'u' : '|u|', range: isD ? [0, 2 * Math.PI * p.turns] : [0, 13.2] }}
    />
  )
}

export const model = defineModel<P>({
  id: 'dini-breather', name: 'Поверхность Дини и бризер', category: 'gallery', type: 'analytic', order: 8, View,
  summary: 'Две поверхности постоянной отрицательной кривизны: спираль Дини и «дышащий» бризер синус-Гордона.',
  paramsSchema: [
    { key: 'variant', label: 'Поверхность', kind: 'select', default: 'dini', options: [{ value: 'dini', label: 'Поверхность Дини' }, { value: 'breather', label: 'Бризер (синус-Гордон)' }],
      details: D('Какую псевдосферическую поверхность (кривизна K < 0 постоянна) показать.', 'Не число.', 'Не число.', 'Дини — закрученная псевдосфера; бризер — связана с солитоном.', 'Как два разных узора на одной и той же «седловой» ткани.', 'K = \\hl{-1}') },
    num('a', 'Радиус a', 0.5, 2, 0.05, 1, 'Масштаб поверхности Дини: радиус широкой части.', 'Поверхность шире, кривизна по модулю меньше.', 'Уже, кривизна сильнее.', '0.8–1.5.', 'Как ширина воронки.', 'K = -1/\\hl{a}^2', (q) => q.variant === 'dini'),
    num('b', 'Шаг закрутки b', 0, 0.6, 0.01, 0.2, 'Насколько поверхность поднимается за один радиан поворота.', 'Витки разнесены, спираль вытянута.', 'Витки сливаются; b = 0 — обычная псевдосфера.', '0.1–0.3.', 'Как шаг резьбы винта.', 'z = \\dots + \\hl{b}\\,u', (q) => q.variant === 'dini'),
    num('turns', 'Витков', 1, 4, 0.5, 2, 'Сколько полных оборотов спирали рисовать.', 'Длиннее спираль.', 'Короче.', '1.5–3.', 'Как число витков пружины.', 'u \\in [0, 2\\pi\\,\\hl{n}]', (q) => q.variant === 'dini'),
    num('ba', 'Параметр бризера a', 0.2, 0.8, 0.01, 0.4, 'Частота «дыхания» бризера: от неё зависит число лепестков и форма.', 'Поверхность короче, лепестков меньше.', 'Длиннее, больше лепестков; при a→0 вырождается.', '0.3–0.6; классика 0.4.', 'Как частота пульсации солитона.', 'w = \\sqrt{1 - \\hl{a}^2}', (q) => q.variant === 'breather'),
    QUALITY, CMAP, WIRE,
  ],
  presets: [{ name: 'Дини', params: { variant: 'dini', a: 1, b: 0.2, turns: 2 } }, { name: 'Бризер a=0.4', params: { variant: 'breather', ba: 0.4 } }, { name: 'Бризер a=0.6', params: { variant: 'breather', ba: 0.6 } }],
  explanation: {
    what: 'Обе поверхности имеют **постоянную отрицательную гауссову кривизну** — в каждой точке они устроены как седло одинаковой «крутизны». Это модели геометрии Лобачевского. Такие поверхности соответствуют решениям уравнения синус-Гордона: бризер — «дышащему» солитону.',
    formulas: [{ tex: 'K = \\kappa_1 \\kappa_2 = -1' }, { tex: '\\varphi_{uv} = \\sin\\varphi', caption: 'Уравнение синус-Гордона' }],
    watch: 'У Дини увеличьте шаг b — спираль вытягивается. У бризера меняйте a: число «лепестков» и длина поверхности меняются, но кривизна остаётся −1 везде.',
    applications: 'Геометрия Лобачевского, солитоны в оптике и физике конденсированного состояния, теория упругих оболочек, архитектура (гиперболические перекрытия).',
  },
})
