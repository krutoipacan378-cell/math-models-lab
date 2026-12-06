import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { D } from '../../details/common'
import { CMAP, GalleryLayout, QUALITY, WIRE, cmOf, fit, parametric, q3, surface, type Vec3 } from './common'

type P = { variant: string; r: number; cut: number; quality: string; cmap: string; wire: boolean }
const { cos, sin, PI } = Math

/** Классическая «бутылка» (погружение в R³ с самопересечением). u ∈ [0, π], v ∈ [0, 2π]. */
const bottle = (u: number, v: number): Vec3 => {
  const cu = cos(u), su = sin(u), cv = cos(v), sv = sin(v)
  const x = (-2 / 15) * cu * (3 * cv - 30 * su + 90 * cu ** 4 * su - 60 * cu ** 6 * su + 5 * cu * cv * su)
  const y = (-1 / 15) * su * (3 * cv - 3 * cu ** 2 * cv - 48 * cu ** 4 * cv + 48 * cu ** 6 * cv - 60 * su + 5 * cu * cv * su - 5 * cu ** 3 * cv * su - 80 * cu ** 5 * cv * su + 80 * cu ** 7 * cv * su)
  const z = (2 / 15) * (3 + 5 * cu * su) * sv
  return [x, y, z]
}
/** «Восьмёрка»: окружность-восьмёрка, повёрнутая на пол-оборота при обходе. */
const eight = (r: number) => (u: number, v: number): Vec3 => {
  const w = r + cos(u / 2) * sin(v) - sin(u / 2) * sin(2 * v)
  return [w * cos(u), sin(u / 2) * sin(v) + cos(u / 2) * sin(2 * v), w * sin(u)]
}

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), n = q3(p.quality, 60, 130, 240)
  return (
    <GalleryLayout
      scene={<Scene3D deps={[p.variant, p.r, p.cut, p.quality, p.cmap, p.wire]} dist={6.5} build={(root) => {
        const frac = 1 - p.cut / 100
        const g = p.variant === 'eight'
          ? parametric(eight(p.r), n, Math.round(n / 2), [0, 2 * PI * frac], [0, 2 * PI], (u) => u, cm, [0, 2 * PI])
          : parametric(bottle, Math.round(n * 0.7), n, [0, PI * frac], [0, 2 * PI], (u) => u, cm, [0, PI])
        const s = surface(g, p.wire); root.add(s); fit(s, 2)
      }} />}
      tex={p.variant === 'eight'
        ? ['\\vec r(u,v) = \\begin{pmatrix} (r + \\cos\\tfrac u2 \\sin v - \\sin\\tfrac u2 \\sin 2v)\\cos u \\\\ \\sin\\tfrac u2 \\sin v + \\cos\\tfrac u2 \\sin 2v \\\\ (r + \\cos\\tfrac u2 \\sin v - \\sin\\tfrac u2 \\sin 2v)\\sin u \\end{pmatrix}']
        : ['z = \\tfrac{2}{15}(3 + 5\\cos u \\sin u)\\sin v', 'u\\in[0,\\pi],\\ v\\in[0,2\\pi]', '\\chi(K) = 0,\\ \\text{неориентируема}']}
      caption="Цвет — параметр u вдоль поверхности: видно, как «горлышко» проходит сквозь стенку и соединяется с дном изнутри."
      facts={[['Эйлерова характеристика', '0'], ['Ориентируемость', 'нет'], ['Граница', 'нет'], ['Вершин сетки', String((n + 1) * (n + 1))]]}
      bar={{ name: cm, label: 'u', range: p.variant === 'eight' ? [0, 2 * PI] : [0, PI] }}
    />
  )
}

export const model = defineModel<P>({
  id: 'klein-bottle', name: 'Бутылка Клейна', category: 'gallery', type: 'analytic', order: 1, View,
  summary: 'Замкнутая поверхность без внутренней и внешней стороны: классическая «бутылка» и погружение «восьмёрка» в 3D.',
  paramsSchema: [
    { key: 'variant', label: 'Вариант', kind: 'select', default: 'classic', options: [{ value: 'classic', label: 'Классическая бутылка' }, { value: 'eight', label: '«Фигура восьмёрки»' }],
      details: D('Два разных способа поместить бутылку Клейна в трёхмерное пространство. Сама поверхность одна и та же — меняется только её «поза».', 'Не число.', 'Не число.', 'Классическая — с самопересечением горлышка; «восьмёрка» — тоже самопересекается, но симметрична.', 'Как одну и ту же верёвку можно завязать разными узлами.', '\\vec r = \\hl{\\vec r_{\\text{вариант}}}(u, v)') },
    { key: 'r', label: 'Радиус «восьмёрки» r', kind: 'number', min: 1.5, max: 5, step: 0.1, default: 2.5, showIf: (q) => q.variant === 'eight',
      details: D('Радиус окружности, вдоль которой движется сечение-восьмёрка.', 'Бублик шире, самопересечения меньше заметны.', 'Поверхность сжимается к центру, при r < 1.5 сильно перекручивается.', '2–3 — наглядно.', 'Как радиус бублика при том же сечении.', 'x = (\\hl{r} + \\cos\\tfrac u2\\sin v - \\dots)\\cos u') },
    { key: 'cut', label: 'Разрез, % поверхности', kind: 'number', min: 0, max: 60, step: 1, default: 0,
      details: D('Убирает часть поверхности по параметру u, чтобы заглянуть внутрь и увидеть самопересечение.', 'Вырезается больше — видна внутренняя структура.', 'Поверхность целая.', '0–40%; при 50% у «восьмёрки» видна лента Мёбиуса — половина бутылки Клейна.', 'Как разрезать матрёшку, чтобы увидеть, что внутри.', 'u \\in [0, (1 - \\hl{c})\\,u_{\\max}]') },
    QUALITY, CMAP, WIRE,
  ],
  presets: [
    { name: 'Классика', params: { variant: 'classic', cut: 0 } },
    { name: 'Классика в разрезе', params: { variant: 'classic', cut: 35 } },
    { name: 'Восьмёрка', params: { variant: 'eight', r: 2.5, cut: 0 } },
  ],
  explanation: {
    what: 'Бутылка Клейна — замкнутая поверхность, у которой **нет внутренней и внешней стороны**: муравей, ползущий по ней, вернётся в исходную точку «вверх ногами». В нашем трёхмерном мире её нельзя построить без самопересечения — горлышко проходит сквозь стенку. В 4D пересечения нет.',
    formulas: [{ tex: '\\chi = V - E + F = 0', caption: 'Эйлерова характеристика, как у тора' }, { tex: 'K = M \\cup_{\\partial} M', caption: 'Склеена из двух лент Мёбиуса по границе' }],
    watch: 'Цвет меняется вдоль параметра u. Поставьте «Разрез» 30–40%, чтобы увидеть, как горлышко входит внутрь. У «восьмёрки» обведите взглядом поверхность: сторона «снаружи» плавно переходит в «внутри».',
    applications: 'Топология и классификация поверхностей, теория узлов, физика (пространства конфигураций), компьютерная графика и стеклодувное искусство (стеклянные бутылки Клейна — музейные экспонаты).',
  },
})
