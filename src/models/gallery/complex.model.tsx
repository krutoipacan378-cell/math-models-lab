import * as THREE from 'three'
import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { useTask } from '../../hooks/useWorker'
import { Note } from '../../components/ui'
import { cmap } from '../../lib/colormaps'
import { fmt } from '../../lib/format'
import { D } from '../../details/common'
import { CMAP, GalleryLayout, QUALITY, WIRE, cmOf, q3 } from './common'

type P = { fn: string; expr: string; R: number; clip: number; colorMode: string; rings: boolean; quality: string; cmap: string; wire: boolean }
export const FN_TEX: Record<string, string> = { sq: 'f(z) = z^2', inv: 'f(z) = \\dfrac{1}{z}', sin: 'f(z) = \\sin z', exp: 'f(z) = e^{z}', mob: 'f(z) = \\dfrac{z^2 - 1}{z^2 + 1}' }

/** Domain coloring: оттенок = arg f, яркость — «кольца» по log₂|f|. */
export function domainColor(abs: number, arg: number, rings: boolean): [number, number, number] {
  const c = new THREE.Color()
  const frac = rings && Number.isFinite(abs) && abs > 0 ? Math.log2(abs) - Math.floor(Math.log2(abs)) : 0.5
  c.setHSL(((arg / (2 * Math.PI)) + 1) % 1, 0.85, rings ? 0.38 + 0.22 * frac : 0.52)
  return [c.r, c.g, c.b]
}

/** Сетка-рельеф из массивов высоты и цвета (n×n, координаты [−R,R]²). */
export function reliefGeometry(n: number, R: number, height: (k: number) => number, color: (k: number) => [number, number, number], scale: number, aspect: [number, number] = [1, 1]) {
  const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), idx: number[] = []
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, h = height(k)
    pos[k * 3] = ((i / (n - 1)) * 2 - 1) * 2 * aspect[0]; pos[k * 3 + 1] = (Number.isFinite(h) ? h : 0) * scale; pos[k * 3 + 2] = -((j / (n - 1)) * 2 - 1) * 2 * aspect[1]
    const c = color(k); col.set(c, k * 3)
  }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; idx.push(a, a + 1, a + n + 1, a, a + n + 1, a + n) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals()
  void R
  return g
}

function View({ params: p }: ViewProps<P>) {
  const n = q3(p.quality, 90, 170, 280), cm = cmOf(p.cmap)
  const { result, busy, error } = useTask<{ abs: Float32Array; arg: Float32Array; n: number }>('gallery.complex', { fn: p.fn, expr: p.expr, R: p.R, n }, { debounce: 120 }) as { result?: { abs: Float32Array; arg: Float32Array; n: number }; busy: boolean; error?: string }
  const H = (a: number) => Math.min(p.clip, Math.log1p(a))
  return (
    <>
      {error && <Note tone="error">Ошибка в формуле: {error}</Note>}
      <GalleryLayout
        scene={<Scene3D deps={[result, p.clip, p.colorMode, p.rings, p.cmap, p.wire]} dist={6.8} pitch={0.6} build={(root) => {
          if (!result) return
          const N = result.n
          const g = reliefGeometry(N, p.R, (k) => H(result.abs[k]), (k) => p.colorMode === 'arg' ? domainColor(result.abs[k], result.arg[k], p.rings) : cmap(cm, H(result.abs[k]) / p.clip).map((v) => v / 255) as [number, number, number], 1.6 / p.clip)
          const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.05 }))
          mesh.position.y = -0.7; root.add(mesh)
          if (p.wire) { const w = new THREE.LineSegments(new THREE.WireframeGeometry(g), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08 })); w.position.y = -0.7; root.add(w) }
        }} />}
        tex={[p.fn === 'custom' ? `f(z) = ${p.expr.replace(/\*/g, '\\cdot ')}` : FN_TEX[p.fn], '\\text{высота} = \\ln(1 + |f(z)|)', '\\text{цвет} = \\arg f(z)']}
        caption="Нули функции — ямы, где сходятся все цвета радуги; полюса — бесконечные «башни» (срезаны на заданной высоте). Число оборотов радуги вокруг точки — порядок нуля или полюса."
        facts={[['Область', `|Re z|, |Im z| ≤ ${p.R}`], ['Сетка', `${n} × ${n}`], ['Срез высоты', `ln(1+|f|) ≤ ${fmt(p.clip, 2)}`], ['Статус', busy ? 'считается…' : 'готово']]}
      >
        {p.colorMode === 'arg' && (
          <div className="rounded-[6px] border border-line bg-surface p-3 text-[11px] text-fg-3">
            <div className="mb-1">Цвет = arg f(z)</div>
            <div className="h-2 rounded-[2px]" style={{ background: 'linear-gradient(90deg, hsl(180 85% 52%), hsl(240 85% 52%), hsl(300 85% 52%), hsl(0 85% 52%), hsl(60 85% 52%), hsl(120 85% 52%), hsl(180 85% 52%))' }} />
            <div className="num mt-0.5 flex justify-between"><span>−π</span><span>−π/2</span><span>0</span><span>π/2</span><span>π</span></div>
          </div>
        )}
      </GalleryLayout>
    </>
  )
}

export const model = defineModel<P>({
  id: 'complex-relief', name: 'Рельеф |f(z)| · domain coloring', category: 'gallery', type: 'analytic', order: 40, View,
  summary: 'Комплексная функция как ландшафт: высота — модуль |f(z)|, цвет — аргумент. Нули — ямы, полюса — башни.',
  paramsSchema: [
    { key: 'fn', label: 'Функция f(z)', kind: 'select', default: 'mob', options: [{ value: 'sq', label: 'z²' }, { value: 'inv', label: '1/z' }, { value: 'sin', label: 'sin z' }, { value: 'exp', label: 'eᶻ' }, { value: 'mob', label: '(z²−1)/(z²+1)' }, { value: 'custom', label: 'Своя функция' }],
      details: D('Какую комплексную функцию рисовать.', 'Не число.', 'Не число.', 'z² — двойной ноль; 1/z — полюс; sin z — бесконечная цепочка нулей на вещественной оси; eᶻ — нулей нет, модуль растёт вправо; (z²−1)/(z²+1) — два нуля (±1) и два полюса (±i).', 'Как разные рельефы местности: впадины и пики.', 'w = \\hl{f}(z),\\ z = x + iy') },
    { key: 'expr', label: 'Своя f(z)', kind: 'text', default: 'z^3 - 1', showIf: (q) => q.fn === 'custom', hint: 'Синтаксис mathjs: z^3, sin(z), exp(z), 1/(z-1), i',
      details: D('Формула функции от комплексного z (mathjs). Можно использовать i, sin, cos, exp, log, sqrt, ^.', 'Не число.', 'Не число.', 'Многочлены, рациональные функции, тригонометрия.', 'z^3 − 1 — три нуля (корни из единицы) под углами 120°.', 'f(z) = \\hl{\\text{ваша формула}}') },
    { key: 'R', label: 'Размер области R', kind: 'number', min: 0.5, max: 8, step: 0.1, default: 2.5,
      details: D('Половина стороны квадрата на комплексной плоскости: x и y от −R до R.', 'Видно больше нулей и полюсов, детали мельче.', 'Зум на центр: лучше видна структура около нуля.', '1.5–4 для рациональных функций; для sin z — 4–8.', 'R = 2.5 включает точки ±1 и ±i.', 'z \\in [-\\hl{R}, \\hl{R}]^2') },
    { key: 'clip', label: 'Срез высоты', kind: 'number', min: 0.5, max: 5, step: 0.1, default: 2.2,
      details: D('Максимальная высота рельефа ln(1+|f|): полюса уходят в бесконечность, поэтому их «башни» срезаются.', 'Видны более высокие части, но низины сплющиваются.', 'Рельеф выразительнее у нулей, полюса — плоские «столы».', '1.5–3.', 'Как ограничение высоты кадра у панорамы гор.', 'h = \\min\\big(\\hl{h_{\\max}},\\ \\ln(1 + |f|)\\big)') },
    { key: 'colorMode', label: 'Цвет', kind: 'select', default: 'arg', options: [{ value: 'arg', label: 'arg f(z) — domain coloring' }, { value: 'cmap', label: '|f(z)| — цветовая карта' }],
      details: D('Чем красить поверхность: аргументом (фазой) функции — классический domain coloring — или модулем по цветовой карте.', 'Не число.', 'Не число.', 'Аргумент показывает нули и полюса и их порядок; модуль — просто высоту.', 'Фаза как направление стрелки компаса в каждой точке.', '\\text{цвет} = \\hl{\\arg f(z)}\\ \\text{или}\\ \\mathrm{cmap}(|f|)') },
    { key: 'rings', label: 'Кольца по log₂|f|', kind: 'boolean', default: true, showIf: (q) => q.colorMode === 'arg',
      details: D('Затемнение полос, где |f| удваивается: получаются «изолинии модуля».', 'Включено — видны линии уровня |f| = 2ᵏ.', 'Выключено — чистая фаза.', 'Кольца сгущаются у нулей и полюсов.', 'Как горизонтали на топографической карте.', '\\text{яркость} \\propto \\{\\log_2 \\hl{|f|}\\}') },
    QUALITY, { ...CMAP, showIf: (q) => q.colorMode === 'cmap' }, WIRE,
  ],
  presets: [
    { name: '(z²−1)/(z²+1)', params: { fn: 'mob', R: 2.5, clip: 2.2 } },
    { name: 'sin z', params: { fn: 'sin', R: 6, clip: 3 } },
    { name: 'z³ − 1', params: { fn: 'custom', expr: 'z^3 - 1', R: 2, clip: 2.5 } },
  ],
  explanation: {
    what: 'Комплексная функция отображает плоскость в плоскость — график нужен четырёхмерный. Трюк: высоту берём из **модуля** |f(z)|, а цвет — из **аргумента** (фазы). Так видно всё сразу: где функция обнуляется, где уходит в бесконечность и как «закручена» фаза.',
    formulas: [{ tex: 'f(z) = |f(z)|\\,e^{i\\arg f(z)}' }, { tex: '\\frac{1}{2\\pi i}\\oint \\frac{f\'(z)}{f(z)}dz = N_{\\text{нулей}} - N_{\\text{полюсов}}', caption: 'Принцип аргумента: сколько раз радуга обходит контур' }],
    watch: 'Вокруг простого нуля радуга обходит круг один раз, вокруг двойного (z²) — дважды. У полюса цвета идут в обратном порядке. У eᶻ нулей нет: цвет меняется по вертикали полосами, модуль растёт вправо.',
    applications: 'Теория функций комплексного переменного, аэродинамика (конформные отображения), электростатика, обработка сигналов (нули и полюса передаточных функций), квантовая механика.',
  },
})
