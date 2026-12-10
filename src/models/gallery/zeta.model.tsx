import * as THREE from 'three'
import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { useTask } from '../../hooks/useWorker'
import { D } from '../../details/common'
import { CMAP, GalleryLayout, QUALITY, cmOf, cm01, num, q3 } from './common'
import { domainColor } from './complex.model'

type P = { t0: number; span: number; sMin: number; sMax: number; clip: number; colorMode: string; quality: string; cmap: string }
type R = { abs: Float32Array; arg: Float32Array; line: Float32Array; nx: number; ny: number }

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), nx = q3(p.quality, 50, 80, 130), ny = q3(p.quality, 160, 260, 420)
  const s0 = Math.min(p.sMin, p.sMax - 0.2), s1 = p.sMax, t1 = p.t0 + p.span
  const { result, busy } = useTask<R>('gallery.zeta', { s0, s1, t0: p.t0, t1, nx, ny }, { debounce: 150 }) as { result: R | null; busy: boolean }
  // нули на критической прямой — локальные минимумы |ζ(1/2 + it)|
  const zeros: number[] = []
  if (result) for (let j = 1; j < result.ny - 1; j++) { const a = result.line; if (a[j] < a[j - 1] && a[j] <= a[j + 1] && a[j] < 0.25) zeros.push(p.t0 + ((t1 - p.t0) * j) / (result.ny - 1)) }
  const AX = 1.1, AZ = 2.6
  const X = (s: number) => ((s - s0) / (s1 - s0) * 2 - 1) * AX, Z = (t: number) => -((t - p.t0) / (t1 - p.t0) * 2 - 1) * AZ
  const H = (a: number) => Math.min(p.clip, Math.log1p(a)) * (1.4 / p.clip)
  return (
    <GalleryLayout
      scene={<Scene3D deps={[result, p.clip, p.colorMode, p.cmap]} dist={7.5} pitch={0.7} build={(root) => {
        if (!result) return
        const { nx, ny } = result // размеры берём из готового результата: при быстрой смене качества он может быть от прежней сетки
        const pos = new Float32Array(nx * ny * 3), col = new Float32Array(nx * ny * 3), idx: number[] = []
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
          const k = j * nx + i, s = s0 + ((s1 - s0) * i) / (nx - 1), t = p.t0 + ((t1 - p.t0) * j) / (ny - 1), a = result.abs[k]
          pos[k * 3] = X(s); pos[k * 3 + 1] = Number.isFinite(a) ? H(a) : 1.4; pos[k * 3 + 2] = Z(t)
          col.set(p.colorMode === 'arg' ? domainColor(a, result.arg[k], true) : cm01(cm, H(a) / 1.4), k * 3)
        }
        for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; idx.push(a, a + 1, a + nx + 1, a, a + nx + 1, a + nx) }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals()
        const grp = new THREE.Group(); grp.position.y = -0.6
        grp.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.05 })))
        // критическая прямая Re s = 1/2 — светящаяся линия по рельефу
        if (s0 < 0.5 && s1 > 0.5) {
          const pts: THREE.Vector3[] = []
          for (let j = 0; j < ny; j++) pts.push(new THREE.Vector3(X(0.5), H(result.line[j]) + 0.03, Z(p.t0 + ((t1 - p.t0) * j) / (ny - 1))))
          grp.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), ny, 0.022, 6), new THREE.MeshBasicMaterial({ color: 0xffffff })))
          for (const t of zeros) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 10), new THREE.MeshBasicMaterial({ color: 0xffd23f })); b.position.set(X(0.5), 0.05, Z(t)); grp.add(b) }
        }
        // границы критической полосы 0 < Re s < 1
        for (const s of [0, 1]) if (s > s0 && s < s1) {
          const lg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(X(s), 0.01, Z(p.t0)), new THREE.Vector3(X(s), 0.01, Z(t1))])
          grp.add(new THREE.Line(lg, new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.1, gapSize: 0.08, transparent: true, opacity: 0.6 })).computeLineDistances())
        }
        root.add(grp)
      }} />}
      tex={['\\zeta(s) = \\sum_{n=1}^{\\infty} \\frac{1}{n^s}', '\\zeta(s) = \\frac{1}{1 - 2^{1-s}}\\sum_{n=1}^{\\infty}\\frac{(-1)^{n-1}}{n^s}', '\\zeta(s) = 2^s\\pi^{s-1}\\sin\\tfrac{\\pi s}{2}\\,\\Gamma(1-s)\\,\\zeta(1-s)', '\\text{RH: нули при }\\mathrm{Re}\\,s = \\tfrac12']}
      caption="Рельеф ln(1+|ζ(s)|) над полосой. Белая линия — критическая прямая Re s = 1/2, жёлтые шары — найденные на ней нули (ямы до нуля). Пунктир — края критической полосы 0 < Re s < 1."
      facts={[['Re s', `${s0.toFixed(2)} … ${s1.toFixed(2)}`], ['Im s', `${p.t0} … ${t1}`], ['Нули на Re=½', zeros.length ? zeros.map((t) => t.toFixed(2)).join(', ') : 'нет в окне'], ['Статус', busy ? 'считается…' : 'готово']]}
      bar={p.colorMode === 'arg' ? undefined : { name: cm, label: 'ln(1+|ζ|)', range: [0, p.clip] }}
    />
  )
}

export const model = defineModel<P>({
  id: 'zeta-relief', name: 'Рельеф дзета-функции Римана', category: 'gallery', type: 'analytic', order: 41, View,
  summary: '|ζ(s)| над критической полосой: нули на прямой Re s = 1/2 видны как ямы.',
  paramsSchema: [
    num('t0', 'Im s от', 0, 200, 1, 5, 'Нижняя граница окна по мнимой части s.', 'Окно выше: нули гуще (их плотность растёт как ln t).', 'Ближе к началу; первый нуль — t ≈ 14.13.', '0–100.', 'Окно 10…50 содержит первые 10 нулей.', 't \\in [\\hl{t_0}, t_0 + \\Delta]'),
    num('span', 'Высота окна Δ', 5, 80, 1, 40, 'Сколько единиц мнимой оси показывать.', 'Больше нулей в кадре, детали мельче.', 'Крупнее, удобно разглядывать один нуль.', '20–50.', 'Δ = 40 при t₀ = 5 захватывает первые 8 нулей.', 't \\in [t_0, t_0 + \\hl{\\Delta}]'),
    num('sMin', 'Re s от', -2, 0.4, 0.05, -0.5, 'Левая граница окна по вещественной части.', 'Окно уже.', 'Видна левая часть, где |ζ| быстро растёт (из-за функционального уравнения).', '−1…0.', 'σ₀ = −0.5 — видно, как рельеф круто поднимается слева.', 's \\in [\\hl{\\sigma_0}, \\sigma_1]'),
    num('sMax', 'Re s до', 0.6, 3, 0.05, 1.5, 'Правая граница окна по вещественной части.', 'Справа |ζ| → 1, рельеф выравнивается.', 'Окно уже.', '1.2–2.', 'При Re s > 1 ряд сходится, нулей нет.', 's \\in [\\sigma_0, \\hl{\\sigma_1}]'),
    num('clip', 'Срез высоты', 0.5, 4, 0.1, 1.8, 'Максимальная высота рельефа ln(1+|ζ|).', 'Видны высокие участки слева.', 'Рельеф выразительнее у нулей.', '1.2–2.5.', 'Как ограничение высоты кадра у панорамы гор.', 'h = \\min(\\hl{h_{\\max}}, \\ln(1 + |\\zeta|))'),
    { key: 'colorMode', label: 'Цвет', kind: 'select', default: 'cmap', options: [{ value: 'cmap', label: '|ζ| — цветовая карта' }, { value: 'arg', label: 'arg ζ — domain coloring' }],
      details: D('Красить по модулю или по фазе ζ(s).', 'Не число.', 'Не число.', 'Фаза показывает нули как точки, где сходятся все цвета.', 'Как стрелка компаса в каждой точке.', '\\text{цвет} = \\hl{\\arg\\zeta}\\ \\text{или}\\ \\mathrm{cmap}(|\\zeta|)') },
    QUALITY, CMAP,
  ],
  presets: [{ name: 'Первые нули', params: { t0: 5, span: 40, sMin: -0.5, sMax: 1.5 } }, { name: 'Один нуль крупно', params: { t0: 11, span: 6, sMin: 0, sMax: 1 } }, { name: 'Выше: t 100…140', params: { t0: 100, span: 40 } }],
  explanation: {
    what: '**Дзета-функция Римана** связывает простые числа с анализом: ζ(s) = Π 1/(1 − p^{−s}). Её «нетривиальные» нули лежат в полосе 0 < Re s < 1, и **гипотеза Римана** (1859, одна из задач тысячелетия) утверждает, что все они на прямой Re s = 1/2. Вычисление: ряд Дирихле η(s) с ускорением Борвейна, слева — функциональное уравнение.',
    formulas: [{ tex: '\\zeta(s) = \\prod_p \\frac{1}{1 - p^{-s}}', caption: 'Произведение Эйлера' }, { tex: '\\pi(x) \\approx \\mathrm{Li}(x) - \\sum_\\rho \\mathrm{Li}(x^\\rho)', caption: 'Нули ρ управляют распределением простых' }],
    watch: 'Ямы (жёлтые шары) — нули: 14.13, 21.02, 25.01, 30.42, 32.94, 37.59, 40.92, 43.33, 48.01, 49.77… Все они ровно на белой линии. Слева от полосы |ζ| растёт, справа стремится к 1.',
    applications: 'Теория чисел (распределение простых), криптография, квантовый хаос (статистика нулей как у случайных матриц), статистическая физика.',
  },
})
