import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { BufferAttribute, Color, DoubleSide, DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, LinearSRGBColorSpace, Mesh, ShaderMaterial, Vector2, Vector4 } from 'three'
import { useTheme } from '../../lib/theme'
import { colourResolver } from '../scenePaint'
import { INKS, SIZE } from './shapes'
import type { Shapes } from './shapes'

/** The circles, marks, diamonds and lines of the picture, painted by Three.js: every shape is one instance of a square, and the edge of each
 *  is worked out for every pixel, so it is sharp at any size. The picture is made in screen pixels (picture.ts), so the camera is not used. */

const VERTEX = `
attribute vec4 box; attribute vec4 ink; attribute vec4 pen; attribute vec2 turn;
uniform vec2 size; uniform vec4 colour[${INKS.length}];
varying vec2 at; varying float radius; varying float kind; varying vec4 fill; varying vec4 line; varying vec4 stroke;
void main() {
  kind = box.w; radius = box.z; stroke = pen;
  float room = radius + pen.x + 3.0;
  vec2 half_ = kind > 5.5 ? vec2(room, pen.x * 0.5 + 2.0) : vec2(room);
  at = position.xy * half_;
  vec2 p = box.xy + vec2(at.x * turn.x - at.y * turn.y, at.x * turn.y + at.y * turn.x);
  fill = colour[int(ink.x + 0.5)]; fill.a *= ink.y;
  line = colour[int(ink.z + 0.5)]; line.a *= ink.w;
  gl_Position = vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, 0.0, 1.0);
}`
const FRAGMENT = `
precision highp float;
uniform float dot_; uniform vec4 colour[${INKS.length}];
varying vec2 at; varying float radius; varying float kind; varying vec4 fill; varying vec4 line; varying vec4 stroke;
float cover(float d) { return clamp(0.5 - d / dot_, 0.0, 1.0); }
float bar(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0.0, 1.0)); }
float box_(vec2 p, vec2 h, float r) { vec2 q = abs(p) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
vec4 over(vec4 a, vec4 b) { float o = a.a + b.a * (1.0 - a.a); return vec4((a.rgb * a.a + b.rgb * b.a * (1.0 - a.a)) / max(o, 1e-5), o); }
float dashes(float s) { if (stroke.y <= 0.0) return 1.0; float all = stroke.y + stroke.z, m = mod(s, all); return cover(abs(m - stroke.y * 0.5) - stroke.y * 0.5); }
void main() {
  vec4 inner = fill, edge = line;
  if (kind < 0.5) {
    float d = length(at) - radius;
    inner.a *= cover(d);
    edge.a *= stroke.x > 0.0 ? cover(abs(d) - stroke.x * 0.5) * dashes((atan(at.y, at.x) + 6.2831853) * radius + stroke.w) : 0.0;
  } else if (kind < 1.5) {
    vec2 p = at / radius * 8.0;
    inner.a *= cover(length(at) - radius);
    float d = min(bar(p, vec2(-3.5, 0.2), vec2(-1.1, 2.6)), bar(p, vec2(-1.1, 2.6), vec2(3.5, -2.2))) - 0.9;
    edge.a *= radius < 5.0 ? 0.0 : cover(d * radius / 8.0);
  } else if (kind < 3.5) {
    float d = length(at);
    inner.a *= cover(d - radius - 1.5);
    float mark = kind < 2.5 ? box_(at, vec2(2.8), 1.3) : bar(at, vec2(-3.0, 0.0), vec2(3.0, 0.0)) - 0.8;
    edge.a *= max(cover(abs(d - radius + 0.8) - 0.75), cover(mark));
  } else if (kind < 4.5) {
    float d = (abs(at.x) + abs(at.y) - radius) * 0.70710678;
    inner.a *= cover(d);
    edge.a *= cover(abs(d) - stroke.x * 0.5);
  } else if (kind < 5.5) {
    vec2 p = at / radius * 24.0 + 24.0;
    float d = p.y < 26.0 ? length(p - vec2(24.0, 26.0)) - 24.0 : box_(p - vec2(24.0, 22.0), vec2(24.0, 23.0), 12.0);
    vec4 rim = colour[11]; rim.a *= cover((abs(d) - 0.75) * radius / 24.0) * line.a;
    inner.a *= cover(d * radius / 24.0);
    inner = over(rim, inner);
    vec2 s = vec2(0.342, 0.940) * 4.8;
    float eyes = min(bar(p, vec2(16.0 + s.x, 25.0 - s.y), vec2(16.0 - s.x, 25.0 + s.y)), bar(p, vec2(32.0 + s.x, 25.0 - s.y), vec2(32.0 - s.x, 25.0 + s.y))) - 3.3;
    edge.a *= cover(eyes * radius / 24.0);
  } else {
    inner.a = 0.0;
    edge.a *= cover(bar(at, vec2(-radius, 0.0), vec2(radius, 0.0)) - stroke.x * 0.5) * dashes(at.x + radius + stroke.w);
  }
  gl_FragColor = over(edge, inner);
  if (gl_FragColor.a < 0.002) discard;
}`

const ROOMS = 1024

function meshOf(): { mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>; grow: (data: Float32Array) => void; free: () => void } {
  const geometry = new InstancedBufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    side: DoubleSide, // screen pixels count downwards, which turns every square over
    depthTest: false,
    depthWrite: false,
    uniforms: { size: { value: new Vector2(1, 1) }, dot_: { value: 1 }, colour: { value: INKS.map(() => new Vector4(0, 0, 0, 1)) } },
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  const grow = (data: Float32Array): void => {
    const all = new InstancedInterleavedBuffer(data, SIZE, 1)
    all.setUsage(DynamicDrawUsage)
    ;([['box', 4, 0], ['ink', 4, 4], ['pen', 4, 8], ['turn', 2, 12]] as const).forEach(([name, n, at]) => geometry.setAttribute(name, new InterleavedBufferAttribute(all, n, at)))
  }
  grow(new Float32Array(SIZE * ROOMS))
  return { mesh, grow, free: () => (geometry.dispose(), material.dispose()) }
}

/** What is painted: shapes, and word whenever they change. The circles have one (stage.ts), and the notes of the Vault (three/notes). */
export interface Painted {
  readonly shapes: Shapes
  subscribe: (fn: () => void) => () => void
}

function Paint({ stage, onLost, onDrawn }: { stage: Painted; onLost: () => void; onDrawn: () => void }): ReactElement {
  const { gl, scene, camera, size, invalidate } = useThree()
  const dpr = useThree((s) => s.viewport.dpr)
  const { effective } = useTheme()
  const { mesh, grow, free } = useMemo(meshOf, [])
  useEffect(() => free, [free])

  useLayoutEffect(() => {
    const u = mesh.material.uniforms as { size: { value: Vector2 }; dot_: { value: number } }
    u.size.value.set(size.width, size.height)
    u.dot_.value = 1 / dpr
    invalidate()
  }, [mesh, size.width, size.height, dpr, invalidate])

  useLayoutEffect(() => {
    const css = colourResolver(), c = new Color()
    const list = mesh.material.uniforms.colour!.value as Vector4[]
    INKS.forEach((ink, i) => {
      const said = css.of(ink === 'line-far' ? 'color-mix(in srgb, var(--idle) 50%, var(--bg))' : `var(--${ink})`)
      const [r = 0, g = 0, b = 0, a] = (said.match(/[\d.]+(?:e-?\d+)?/g) ?? []).map(Number), unit = said.startsWith('color(') ? 1 : 255
      c.setRGB(r / unit, g / unit, b / unit, LinearSRGBColorSpace) // the canvas shows the numbers as they are, like the page does
      list[i]!.set(c.r, c.g, c.b, a ?? 1)
    })
    css.dispose()
    invalidate()
  }, [mesh, effective, invalidate])

  // drawn in the same moment as the names on the page, so that the two never part
  useLayoutEffect(() => {
    const show = (): void => {
      const { data, count } = stage.shapes
      let buffer = (mesh.geometry.getAttribute('box') as InterleavedBufferAttribute).data
      if (buffer.array.length < data.length) {
        mesh.geometry.dispose()
        grow(new Float32Array(data.length))
        buffer = (mesh.geometry.getAttribute('box') as InterleavedBufferAttribute).data
      }
      ;(buffer.array as Float32Array).set(data.subarray(0, count * SIZE))
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0, count * SIZE)
      buffer.needsUpdate = true
      mesh.geometry.instanceCount = count
      gl.render(scene, camera)
    }
    show()
    onDrawn()
    invalidate()
    return stage.subscribe(show)
  }, [stage, mesh, grow, gl, scene, camera, invalidate, onDrawn])

  // after sleep or a new driver the graphics card gives the picture back in a moment, and three.js sets itself up again: then it is painted anew
  useEffect(() => {
    const el = gl.domElement
    let wait = 0
    const lost = (): void => void (wait = window.setTimeout(onLost, PATIENCE))
    const back = (): void => {
      clearTimeout(wait)
      gl.render(scene, camera)
    }
    el.addEventListener('webglcontextlost', lost)
    el.addEventListener('webglcontextrestored', back)
    return () => {
      clearTimeout(wait)
      el.removeEventListener('webglcontextlost', lost)
      el.removeEventListener('webglcontextrestored', back)
    }
  }, [gl, scene, camera, onLost])
  return <primitive object={mesh} />
}

/** So long the graphics card has to give the picture back before the list takes its place, in ms. */
const PATIENCE = 2500

let able = false
/** Asked until the first picture: React Three Fiber starts the renderer in a promise, so its failure would reach no boundary. */
function canDraw(): boolean {
  if (!able) {
    const gl = document.createElement('canvas').getContext('webgl2')
    able = gl !== null
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }
  return able
}

/** `onDrawn` is told when the first picture stands. */
export default function NestCanvas({ stage, onDrawn }: { stage: Painted; onDrawn: () => void }): ReactElement {
  const [lost, setLost] = useState(false)
  const onLost = useMemo(() => () => setLost(true), [])
  // WebGLBoundary shows the list instead
  if (lost || !canDraw()) throw new Error(lost ? 'the picture was taken away by the graphics card' : 'this browser has no WebGL')
  return (
    <Canvas orthographic frameloop="demand" dpr={[1, 3]} gl={{ alpha: true, antialias: false }} className="nest-canvas" aria-hidden="true">
      <Paint stage={stage} onLost={onLost} onDrawn={onDrawn} />
    </Canvas>
  )
}
