import { useLayoutEffect, useRef } from 'react'
import { useAnimationControls } from 'framer-motion'
import type { AnimationControls } from 'framer-motion'
import { useMotion } from '../lib/theme'

/** How the app moves when you go somewhere. What comes in fades, and glides the last 8 px when it comes from a side; what leaves is gone at once, so the
 *  focus, Escape and a second press never meet a thing on its way out. `Movement` gives every movement its time and follows the pick in Settings, Look:
 *  with `little` nothing glides, with `none` a thing stands where it belongs from its first frame. */

/** Expo-style ease-out: quick to settle, never springy. */
export const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1]

export const DUR = { fast: 0.16, base: 0.24 } as const

type Place = { opacity: number; x?: number; y?: number }
const WAY = { below: { y: 8 }, right: { x: 8 } }

/** For a `motion` element that comes in when it is mounted (a page, a panel, a window, a menu). */
export function useEnter(from?: keyof typeof WAY): { initial: false | Place; animate: Place } {
  const still = useMotion() === 'none'
  return { initial: still ? false : { opacity: 0, ...(from && WAY[from]) }, animate: { opacity: 1, ...(from && { x: 0, y: 0 }) } }
}

/** For the `animate` of a `motion` element that stays and shows something else (the body under the tabs): it fades in anew each time `of` names another
 *  thing. Nothing in it is mounted anew for that, so a canvas and a scroll place are kept. */
export function useFade(of: string | undefined): AnimationControls {
  const fade = useAnimationControls()
  const still = useMotion() === 'none'
  const shown = useRef(of)
  useLayoutEffect(() => {
    if (shown.current === of) return
    shown.current = of
    if (still || !of) return
    fade.set({ opacity: 0 })
    void fade.start({ opacity: 1 })
  }, [of, still, fade])
  return fade
}
