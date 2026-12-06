import * as THREE from 'three'
import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { useTask } from '../../hooks/useWorker'
import { D } from '../../details/common'
import { CMAP, GalleryLayout, QUALITY, WIRE, cmOf, cm01, num, q3 } from './common'
import { reliefGeometry } from './complex.model'

type P = { place: string; zoom: number; maxIter: number; height: number; quality: string; cmap: string; wire: boolean }
const PLACES: Record<string, { label: string; cx: number; cy: number; R: number }> = {
  full: { label: 'Всё множество', cx: -0.6, cy: 0, R: 1.5 },
  seahorse: { label: 'Долина морских коньков', cx: -0.745, cy: 0.11, R: 0.06 },
  elephant: { label: 'Долина слонов', cx: 0.282, cy: 0.01, R: 0.03 },
  spiral: { label: 'Спираль', cx: -0.7436, cy: 0.1318, R: 0.006 },
  mini: { label: 'Мини-копия', cx: -1.7586, cy: 0, R: 0.02 },
}

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), n = q3(p.quality, 120, 220, 360), pl = PLACES[p.place] ?? PLACES.full, R = pl.R / p.zoom
  const { result, busy } = useTask<{ h: Float32Array; n: number }>('gallery.mandel', { cx: pl.cx, cy: pl.cy, R, n, maxIter: Math.round(p.maxIter) }, { debounce: 120 }) as { result: { h: Float32Array; n: number } | null; busy: boolean }
  const M = Math.round(p.maxIter)
  return (
    <GalleryLayout
      scene={<Scene3D deps={[result, p.height, p.cmap, p.wire]} dist={8} pitch={0.75} build={(root) => {
        if (!result) return
        const H = (k: number) => { const v = result.h[k]; return v >= M ? 1 : Math.log1p(Math.max(0, v)) / Math.log1p(M) }
        const g = reliefGeometry(result.n, 1, H, (k) => result.h[k] >= M ? [0.04, 0.04, 0.06] : cm01(cm, H(k) * 1.15), p.height)
        const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.55, metalness: 0.05 }))
        mesh.position.y = -0.6; root.add(mesh)
        if (p.wire) { const w = new THREE.LineSegments(new THREE.WireframeGeometry(g), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.06 })); w.position.y = -0.6; root.add(w) }
      }} />}
      tex={['z_{k+1} = z_k^2 + c,\\quad z_0 = 0', 'h(c) = \\frac{\\ln\\big(1 + k + 1 - \\log_2 \\ln|z_k|\\big)}{\\ln(1 + \\hl{N})}']}
      caption="Высота — сглаженное число итераций до ухода точки на бесконечность. Само множество — чёрное плато наверху; самые высокие «хребты» вокруг него — точки, долго не решавшие, убегать ли."
      facts={[['Центр', `${pl.cx} ${pl.cy >= 0 ? '+' : '−'} ${Math.abs(pl.cy)}i`], ['Полуширина', R.toExponential(2)], ['Сетка', `${n} × ${n}`], ['Статус', busy ? 'считается…' : 'готово']]}
      bar={{ name: cm, label: 'ln итераций (норм.)', range: [0, 1] }}
    />
  )
}

export const model = defineModel<P>({
  id: 'mandelbrot-relief', name: 'Рельеф Мандельброта', category: 'gallery', type: 'analytic', order: 21, View,
  summary: 'Множество Мандельброта как горный ландшафт: высота — число итераций до ухода на бесконечность.',
  paramsSchema: [
    { key: 'place', label: 'Место', kind: 'select', default: 'full', options: Object.entries(PLACES).map(([value, v]) => ({ value, label: v.label })),
      details: D('Какую область комплексной плоскости показать.', 'Не число.', 'Не число.', 'Долины коньков и слонов — самые узнаваемые места; «мини-копия» — уменьшенный двойник множества на вещественной оси.', 'Как известные смотровые площадки в горах.', 'c \\in \\hl{c_0} + [-R, R]^2') },
    num('zoom', 'Увеличение', 1, 20, 0.5, 1, 'Дополнительное приближение к центру выбранного места.', 'Ближе, мельче детали (нужно больше итераций).', 'Шире обзор.', '1–10.', 'Как зум фотоаппарата.', 'R = R_0 / \\hl{\\text{zoom}}'),
    num('maxIter', 'Макс. итераций N', 30, 1000, 10, 160, 'Сколько шагов ждать, прежде чем решить, что точка в множестве.', 'Граница точнее, видны тонкие нити; считается дольше.', 'Граница «размыта», лишние точки попадают в плато.', '100–300; при сильном зуме — 500+.', 'Как терпение: сколько ждать ответа.', 'k \\le \\hl{N}'),
    num('height', 'Высота рельефа', 0.2, 2.5, 0.05, 1.1, 'Вертикальный масштаб ландшафта.', 'Горы круче.', 'Ландшафт площе — ближе к обычной 2D-картинке.', '0.8–1.5.', 'Как вертикальное преувеличение на рельефной карте.', 'y = \\hl{s}\\cdot h(c)'),
    QUALITY, CMAP, WIRE,
  ],
  presets: [{ name: 'Всё множество', params: { place: 'full', zoom: 1, maxIter: 160 } }, { name: 'Морские коньки', params: { place: 'seahorse', zoom: 1, maxIter: 400 } }, { name: 'Спираль', params: { place: 'spiral', zoom: 1, maxIter: 800 } }],
  explanation: {
    what: '**Множество Мандельброта** — точки c, для которых последовательность z → z² + c не уходит на бесконечность. Его граница бесконечно сложна. Здесь вместо цвета мы делаем рельеф: чем дольше точка «раздумывала» перед уходом, тем она выше. Получаются хребты, спирали и долины.',
    formulas: [{ tex: 'M = \\{c \\in \\mathbb C : \\sup_k |z_k| < \\infty\\}' }, { tex: '|z_k| > 2 \\Rightarrow \\text{уход}' }],
    watch: 'Чёрное плато — само множество. Хребты окружают его вдоль границы. В «Долине морских коньков» видны спирали; в «Мини-копии» — уменьшенный двойник всего множества.',
    applications: 'Комплексная динамика, теория хаоса, генеративное искусство, тест производительности вычислений, обучение (самый известный фрактал).',
  },
})
