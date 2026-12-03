import type { Transition, Variants } from 'framer-motion'

/** Shared motion tokens so every transition in the app feels like one system.
 *  Reduced-motion is handled globally by <MotionConfig reducedMotion="user">
 *  (main.tsx): it drops transform animations and keeps opacity for users who
 *  ask for less motion, so individual components don't each branch on it. */

/** Expo-style ease-out — quick to settle, never springy/janky. */
export const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1]

export const DUR = { fast: 0.16, base: 0.24, slow: 0.34 } as const

export const pageTransition: Transition = { duration: DUR.base, ease: EASE_OUT }

/** Route/page enter + exit: a soft rise and fade (AnimatePresence mode="wait"). */
export const pageVariants: Variants = {
  initial: { opacity: 0, y: 8 },
  enter: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -6 },
}
