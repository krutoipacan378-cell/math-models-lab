import * as THREE from 'three'
import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { D } from '../../details/common'
import { CMAP, GalleryLayout, QUALITY, cmOf, cm01, num, q3 } from './common'

type P = { power: number; iter: number; pulse: boolean; glow: number; quality: string; cmap: string }

const VERT = `varying vec3 vPos; void main(){ vPos = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0); }`
const FRAG = `
precision highp float;
varying vec3 vPos;
uniform float uPower; uniform int uIter; uniform int uSteps; uniform float uGlow; uniform vec3 uCm[8]; uniform mat4 uInvModel;
vec3 cmap(float t){ t = clamp(t, 0.0, 1.0) * 7.0; int i = int(floor(t)); float f = fract(t); vec3 a = uCm[0], b = uCm[0];
  for (int k = 0; k < 8; k++) { if (k == i) a = uCm[k]; if (k == i + 1) b = uCm[k]; } if (i >= 7) b = uCm[7]; return mix(a, b, f); }
float DE(vec3 p, out float trap){
  vec3 z = p; float dr = 1.0, r = 0.0; trap = 1e9;
  for (int i = 0; i < 24; i++) { if (i >= uIter) break; r = length(z); if (r > 2.0) break;
    float th = acos(clamp(z.z / r, -1.0, 1.0)) * uPower, ph = atan(z.y, z.x) * uPower;
    dr = pow(r, uPower - 1.0) * uPower * dr + 1.0;
    z = pow(r, uPower) * vec3(sin(th) * cos(ph), sin(ph) * sin(th), cos(th)) + p; trap = min(trap, length(z)); }
  return 0.5 * log(max(r, 1e-6)) * r / dr;
}
void main(){
  vec3 ro = (uInvModel * vec4(cameraPosition, 1.0)).xyz, rd = normalize((uInvModel * vec4(vPos, 1.0)).xyz - ro);
  // пересечение с ограничивающей сферой радиуса 1.3
  float b = dot(ro, rd), c = dot(ro, ro) - 1.69, h = b * b - c; if (h < 0.0) discard;
  float t = max(0.0, -b - sqrt(h)), tEnd = -b + sqrt(h), trap = 0.0; int steps = 0; bool hit = false;
  for (int i = 0; i < 400; i++) { if (i >= uSteps) break; vec3 p = ro + rd * t; float d = DE(p.xzy, trap); steps = i;
    if (d < 0.0006 * (1.0 + t)) { hit = true; break; } t += d * 0.9; if (t > tEnd) break; }
  float glow = float(steps) / float(uSteps);
  if (!hit) { if (uGlow <= 0.0 || glow < 0.08) discard; gl_FragColor = vec4(cmap(0.85) * glow * uGlow * 1.6, glow * uGlow); return; }
  vec3 p = ro + rd * t; float e = 0.0008 * (1.0 + t), tr;
  vec3 n = normalize(vec3(DE((p + vec3(e,0,0)).xzy, tr) - DE((p - vec3(e,0,0)).xzy, tr), DE((p + vec3(0,e,0)).xzy, tr) - DE((p - vec3(0,e,0)).xzy, tr), DE((p + vec3(0,0,e)).xzy, tr) - DE((p - vec3(0,0,e)).xzy, tr)));
  vec3 L = normalize(vec3(0.6, 0.8, 0.5)); float dif = max(dot(n, L), 0.0), amb = 0.35 + 0.25 * n.y, ao = 1.0 - glow * 0.8;
  float spec = pow(max(dot(reflect(-L, n), -rd), 0.0), 24.0);
  vec3 col = cmap(clamp((trap - 0.4) / 0.9, 0.0, 1.0));
  gl_FragColor = vec4(col * (amb + 0.9 * dif) * ao + spec * 0.35, 1.0);
}`

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), steps = q3(p.quality, 70, 120, 220)
  return (
    <GalleryLayout
      scene={<Scene3D deps={[p.power, p.iter, p.pulse, p.glow, p.quality, p.cmap]} dist={4} pitch={0.35} build={(root, ctx) => {
        // шейдер тяжёлый: на низком и среднем качестве рисуем в пониженном разрешении
        ctx.renderer.setPixelRatio(q3(p.quality, 0.6, 1, Math.min(2, window.devicePixelRatio || 1)))
        const { w, h } = ctx.size(); ctx.renderer.setSize(w, h, false)
        const uni = {
          uPower: { value: p.power }, uIter: { value: Math.round(p.iter) }, uSteps: { value: steps }, uGlow: { value: p.glow },
          uCm: { value: Array.from({ length: 8 }, (_, i) => new THREE.Vector3(...cm01(cm, i / 7))) }, uInvModel: { value: new THREE.Matrix4() },
        }
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(1.3, 32, 16), new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: uni, side: THREE.BackSide, transparent: true, depthWrite: false }))
        mesh.onBeforeRender = () => { mesh.updateMatrixWorld(); uni.uInvModel.value.copy(mesh.matrixWorld).invert() }
        root.add(mesh)
        if (p.pulse) return (t) => { uni.uPower.value = p.power + 1.5 * Math.sin(t * 0.5) }
      }} />}
      tex={['\\vec z \\mapsto \\vec z^{\\,\\hl{n}} + \\vec c', '\\vec z^{\\,n} = r^n\\big(\\sin n\\theta\\cos n\\varphi,\\ \\sin n\\theta \\sin n\\varphi,\\ \\cos n\\theta\\big)', 'd \\approx \\tfrac12\\,\\frac{r \\ln r}{|\\partial z / \\partial c|}']}
      caption="Рендер лучами (raymarching) прямо на видеокарте: для каждого пикселя луч шагает на оценённое расстояние до фрактала. Цвет — «ловушка орбиты» (как близко итерации подходили к центру)."
      facts={[['Степень n', p.pulse ? `${p.power} ± 1.5` : String(p.power)], ['Итераций', String(Math.round(p.iter))], ['Шагов луча', String(steps)], ['Разрешение', q3(p.quality, '60%', '100%', 'Retina')]]}
      bar={{ name: cm, label: 'ловушка орбиты', range: [0, 1] }}
    />
  )
}

export const model = defineModel<P>({
  id: 'mandelbulb', name: 'Мандельбульб', category: 'gallery', type: 'dynamic', order: 20, View,
  summary: 'Трёхмерный аналог множества Мандельброта, отрисованный шейдером-raymarching на видеокарте.',
  paramsSchema: [
    num('power', 'Степень n', 2, 12, 0.1, 8, 'Степень в формуле z → zⁿ + c в сферических координатах.', 'Больше «почек» и лепестков (их примерно n−1 по кругу).', 'Форма проще; n = 2 — почти гладкое тело.', '6–10; классика 8.', 'n = 8 — знаменитая «луковица» Уайта–Нюландера.', '\\vec z^{\\,\\hl{n}} + \\vec c'),
    num('iter', 'Итераций', 3, 24, 1, 10, 'Сколько раз применять формулу для каждой точки.', 'Больше мелких деталей, но медленнее.', 'Гладкая, «размытая» форма.', '8–14.', 'Как увеличение лупы: больше итераций — мельче детали.', 'k \\le \\hl{N}'),
    { key: 'pulse', label: 'Пульсация степени', kind: 'boolean', default: false,
      details: D('Плавно меняет степень n со временем (±1.5), фрактал «дышит».', 'Включено — анимация.', 'Выключено — статичная форма.', '—', 'Как замедленная съёмка распускающегося цветка.', 'n(t) = \\hl{n_0} + 1.5\\sin(t/2)') },
    num('glow', 'Свечение', 0, 1, 0.05, 0.35, 'Ореол вокруг фрактала: лучи, прошедшие рядом с ним, светятся.', 'Яркий ореол.', '0 — без свечения, только тело.', '0.2–0.5.', 'Как туман, подсвеченный фонарём.', 'I_{\\text{glow}} = \\hl{g}\\cdot\\tfrac{\\text{шагов}}{N_{\\text{шаг}}}'),
    QUALITY, CMAP,
  ],
  presets: [{ name: 'Классика n=8', params: { power: 8, iter: 10, pulse: false } }, { name: 'Дыхание', params: { power: 6, iter: 8, pulse: true } }, { name: 'n = 3', params: { power: 3, iter: 12 } }],
  explanation: {
    what: 'Множество Мандельброта живёт на плоскости, потому что умножение комплексных чисел — это поворот и растяжение. В 3D такого умножения нет, но можно «возводить в степень» вектор в сферических координатах: длину — в степень n, углы — умножать на n. Точки, у которых итерации не улетают в бесконечность, образуют **Мандельбульб** (Уайт и Нюландер, 2009).',
    formulas: [{ tex: 'r = |\\vec z|,\\ \\theta = \\arccos(z/r),\\ \\varphi = \\operatorname{atan2}(y, x)' }, { tex: '\\vec c \\in M \\iff \\sup_k |\\vec z_k| < \\infty' }],
    watch: 'Приблизьте колесом мыши: поверхность бесконечно детализирована. Меняйте степень — количество почек меняется. «Высокое» качество — для скриншотов; на «Среднем» шейдер идёт в разрешении 1×.',
    applications: 'Компьютерная графика и генеративное искусство, теория фракталов, демонстрация GPU-рендеринга (raymarching, signed distance fields), фоны фильмов и игр.',
  },
})
