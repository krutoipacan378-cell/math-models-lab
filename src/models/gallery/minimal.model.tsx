import * as THREE from 'three'
import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { useTask } from '../../hooks/useWorker'
import { D } from '../../details/common'
import { CMAP, GalleryLayout, QUALITY, WIRE, cmOf, colorize, fit, num, parametric, q3, surface, type Vec3 } from './common'
import { IMPLICIT } from './gallery.compute'

type P = { kind: string; periods: number; iso: number; R: number; quality: string; cmap: string; wire: boolean }
const TEX: Record<string, string[]> = {
  gyroid: ['\\sin x\\cos y + \\sin y\\cos z', '{}+ \\sin z\\cos x = \\hl{c}'],
  schwarzP: ['\\cos x + \\cos y + \\cos z = \\hl{c}'],
  schwarzD: ['\\sin x\\sin y\\sin z + \\sin x\\cos y\\cos z', '{}+ \\cos x\\sin y\\cos z + \\cos x\\cos y\\sin z = \\hl{c}'],
  enneper: ['x = u - \\tfrac{u^3}{3} + u v^2', 'y = v - \\tfrac{v^3}{3} + v u^2', 'z = u^2 - v^2,\\quad u^2 + v^2 \\le \\hl{R}^2'],
}
const NAMES: Record<string, string> = { gyroid: 'Гироид Шёна', schwarzP: 'Шварц P', schwarzD: 'Шварц D (алмаз)', enneper: 'Поверхность Эннепера' }
const enneper = (r: number, t: number): Vec3 => { const u = r * Math.cos(t), v = r * Math.sin(t); return [u - u ** 3 / 3 + u * v * v, u * u - v * v, v - v ** 3 / 3 + v * u * u] }

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), implicit = p.kind !== 'enneper'
  const n = q3(p.quality, 30, 48, 72), L = p.periods * Math.PI
  const { result, busy } = useTask<{ pos: Float32Array }>('gallery.implicit', { kind: p.kind, n, L, iso: p.iso }, { debounce: 150, enabled: implicit }) as { result: { pos: Float32Array } | null; busy: boolean }
  const tri = implicit && result ? result.pos.length / 9 : 0
  return (
    <GalleryLayout
      scene={<Scene3D deps={[p.kind, implicit ? result : null, p.R, p.quality, p.cmap, p.wire]} dist={6.2} build={(root) => {
        if (!implicit) {
          const g = parametric(enneper, Math.round(n * 1.2), n * 3, [0, p.R], [0, 2 * Math.PI], (_u, _v, q) => q[1], cm)
          const s = surface(g, p.wire); root.add(s); fit(s, 2.1); return
        }
        if (!result || !result.pos.length) return
        const pos = result.pos, f = IMPLICIT[p.kind], m = pos.length / 3, nor = new Float32Array(pos.length), sc = new Float32Array(m), e = 1e-3
        for (let i = 0; i < m; i++) {
          const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]
          // нормаль — градиент неявной функции (гладко, без «граней»)
          const gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e), l = Math.hypot(gx, gy, gz) || 1
          nor[i * 3] = gx / l; nor[i * 3 + 1] = gz / l; nor[i * 3 + 2] = gy / l
          sc[i] = Math.hypot(x, y, z)
        }
        const swz = new Float32Array(pos.length)
        for (let i = 0; i < m; i++) { swz[i * 3] = pos[i * 3]; swz[i * 3 + 1] = pos[i * 3 + 2]; swz[i * 3 + 2] = pos[i * 3 + 1] }
        // marching tetrahedra даёт треугольники с разным обходом — разворачиваем их по направлению градиента
        const A = new THREE.Vector3(), B = new THREE.Vector3(), Cc = new THREE.Vector3(), Nn = new THREE.Vector3()
        for (let t = 0; t < m; t += 3) {
          A.fromArray(swz, t * 3); B.fromArray(swz, t * 3 + 3); Cc.fromArray(swz, t * 3 + 6)
          Nn.subVectors(B, A).cross(Cc.sub(A))
          if (Nn.x * nor[t * 3] + Nn.y * nor[t * 3 + 1] + Nn.z * nor[t * 3 + 2] < 0) {
            for (const arr of [swz, nor]) for (let c = 0; c < 3; c++) { const x = arr[(t + 1) * 3 + c]; arr[(t + 1) * 3 + c] = arr[(t + 2) * 3 + c]; arr[(t + 2) * 3 + c] = x }
            const x = sc[t + 1]; sc[t + 1] = sc[t + 2]; sc[t + 2] = x
          }
        }
        const g =new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(swz, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
        colorize(g, sc, cm, [0, L * Math.sqrt(3)])
        const s = surface(g, false); root.add(s); s.scale.setScalar(1.55 / L)
      }} />}
      tex={TEX[p.kind] ?? TEX.gyroid}
      caption={implicit ? 'Неявная поверхность f(x, y, z) = c, построенная в Web Worker методом marching tetrahedra (вариант marching cubes). Цвет — расстояние от центра куба.' : 'Минимальная поверхность Эннепера: средняя кривизна равна нулю в каждой точке. При больших R она самопересекается.'}
      facts={implicit
        ? [['Поверхность', NAMES[p.kind]], ['Сетка', `${n}³ = ${(n ** 3).toLocaleString('ru-RU')} ячеек`], ['Треугольников', tri.toLocaleString('ru-RU')], ['Статус', busy ? 'считается…' : 'готово']]
        : [['Поверхность', NAMES.enneper], ['Средняя кривизна H', '0'], ['Радиус R', String(p.R)], ['Цвет', 'высота']]}
      bar={{ name: cm, label: implicit ? 'расстояние от центра' : 'высота', range: implicit ? [0, L * Math.sqrt(3)] : [-p.R * p.R, p.R * p.R] }}
    />
  )
}

export const model = defineModel<P>({
  id: 'minimal-surfaces', name: 'Минимальные поверхности', category: 'gallery', type: 'analytic', order: 7, View,
  summary: 'Гироид, поверхности Шварца P и D (неявно, marching cubes в воркере) и поверхность Эннепера.',
  paramsSchema: [
    { key: 'kind', label: 'Поверхность', kind: 'select', default: 'gyroid', options: Object.entries(NAMES).map(([value, label]) => ({ value, label })),
      details: D('Какую минимальную поверхность строить. Первые три — трижды периодические (бесконечные решётки), Эннепер — одиночная.', 'Не число.', 'Не число.', 'Гироид — без зеркальных плоскостей; Шварц P — «кубическая» сеть трубок; D — «алмазная».', 'Как мыльная плёнка на проволочном каркасе.', 'H = \\tfrac12(\\kappa_1 + \\kappa_2) = 0') },
    num('periods', 'Размер куба, π', 1, 3, 0.25, 2, 'Половина стороны куба, в котором строится решётка, в единицах π.', 'Больше ячеек решётки, мельче детали.', 'Видна одна-две ячейки крупно.', '1.5–2.5.', 'Как кусок губки большего или меньшего размера.', 'x, y, z \\in [-\\hl{L}\\pi, \\hl{L}\\pi]', (q) => q.kind !== 'enneper'),
    num('iso', 'Уровень c', -0.9, 0.9, 0.05, 0, 'Значение, на котором берётся поверхность f = c. Ноль — настоящая минимальная поверхность; другие — параллельные «утолщённые» версии.', 'Трубки с одной стороны толще, с другой тоньше.', 'Наоборот.', '−0.5…0.5; при |c| > 1 у Шварца P трубки рвутся.', 'Как уровень воды в губке.', 'f(x,y,z) = \\hl{c}', (q) => q.kind !== 'enneper'),
    num('R', 'Радиус Эннепера R', 0.5, 2.6, 0.05, 1.6, 'Радиус круга параметров (u, v).', 'Поверхность разрастается и начинает самопересекаться (при R > √3).', 'Почти плоское седло.', '1–2.', 'Как размер вырезанного куска седла.', 'u^2 + v^2 \\le \\hl{R}^2', (q) => q.kind === 'enneper'),
    QUALITY, CMAP, { ...WIRE, showIf: (q) => q.kind === 'enneper' },
  ],
  presets: [{ name: 'Гироид', params: { kind: 'gyroid', periods: 2, iso: 0 } }, { name: 'Шварц P', params: { kind: 'schwarzP', periods: 2, iso: 0 } }, { name: 'Эннепер', params: { kind: 'enneper', R: 1.6 } }],
  explanation: {
    what: '**Минимальная поверхность** локально имеет наименьшую площадь при заданной границе — как мыльная плёнка. В каждой точке её главные кривизны равны и противоположны: средняя кривизна H = 0, поэтому она всюду «седловая». Гироид и поверхности Шварца бесконечно повторяются в трёх направлениях и делят пространство на два переплетённых лабиринта.',
    formulas: [{ tex: 'H = \\frac{\\kappa_1 + \\kappa_2}{2} = 0' }, { tex: '\\delta \\iint dA = 0', caption: 'Площадь стационарна' }],
    watch: 'Поверните гироид: две половины пространства по обе стороны поверхности конгруэнтны, но не зеркальны. Сдвиньте «Уровень c» — один лабиринт расширяется, другой сужается.',
    applications: 'Крылья бабочек (фотонные кристаллы гироида), мембраны клеток, 3D-печать лёгких прочных конструкций (заполнение-гироид в слайсерах), теплообменники, архитектура.',
  },
})
