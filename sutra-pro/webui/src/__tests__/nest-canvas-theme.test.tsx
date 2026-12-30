import { act, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ShaderMaterial, Vector4 } from 'three'
import { setTheme } from '../lib/theme'
import NestCanvas from '../three/nest/NestCanvas'
import { INKS, Shapes } from '../three/nest/shapes'

/** The picture is painted with the colours of the theme in force, and again when the theme changes. jsdom has no WebGL, so the canvas is a div here and
 *  the picture is never drawn: what is read is what the painter gives the graphics card. */

const made = vi.hoisted(() => [] as unknown[])
vi.mock('three', async (importOriginal) => {
  const three = await importOriginal<typeof import('three')>()
  return { ...three, ShaderMaterial: class extends three.ShaderMaterial { constructor(o: object) { super(o); made.push(this) } } }
})
vi.mock('@react-three/fiber', () => {
  const state = { gl: { domElement: document.createElement('canvas'), render: () => undefined }, scene: {}, camera: {}, size: { width: 900, height: 500 }, viewport: { dpr: 1 }, invalidate: () => undefined }
  return { Canvas: ({ children }: { children: ReactNode }) => <div>{children}</div>, useThree: (pick?: (s: unknown) => unknown) => (pick ? pick(state) : state) }
})

const root = document.documentElement
const ground = (css: string): void => root.style.setProperty('--bg', css)
beforeEach(() => {
  // jsdom leaves a var() as it is: the colour a token has on the root is read here
  const read = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
    const token = /^var\((--[\w-]+)\)$/.exec((el as HTMLElement).style.color)?.[1]
    return token === undefined ? read(el) : ({ color: root.style.getPropertyValue(token) } as CSSStyleDeclaration)
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ getExtension: () => null } as never)
  vi.spyOn(console, 'error').mockImplementation(() => undefined) // <primitive> is no element of the page
})
afterEach(() => {
  root.removeAttribute('style')
  root.removeAttribute('data-theme')
  vi.restoreAllMocks()
})

it('takes the colours of the theme, and takes them again when the theme changes', () => {
  const painted = (): number[] => ((made.at(-1) as ShaderMaterial).uniforms.colour!.value as Vector4[])[INKS.indexOf('bg')]!.toArray()
  act(() => setTheme('light'))
  ground('rgb(255, 255, 255)')
  render(<NestCanvas stage={{ shapes: new Shapes(), subscribe: () => () => undefined }} onDrawn={() => undefined} />)
  expect(painted()).toEqual([1, 1, 1, 1])
  ground('rgb(0, 51, 255)')
  act(() => setTheme('dark'))
  expect(painted()).toEqual([0, 0.2, 1, 1])
})
