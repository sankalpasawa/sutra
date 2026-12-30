import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { emptyBox } from '../lib/keptRequest'
import { flushEffectsAfterAsyncUtils } from './asyncUtils'

// findBy* and waitFor give up after 1s by default. A lazy chunk (a Three.js scene, a screen) imported while 200+ test files run in parallel
// takes longer than that without anything being wrong, so the default turned green tests red under load. A real failure still fails at 5s.
configure({ asyncUtilTimeout: 5000 })

// A timeout cannot close the other way a loaded runner fails a test: acting on a screen whose effects have not run yet (src/test/asyncUtils.ts).
flushEffectsAfterAsyncUtils()

// The app holds ONE shared /api/events connection per document (api/events.ts) and closes it a second after the last subscriber leaves.
// Between two tests that second has not passed, so the next test would reuse the previous test's stream instead of opening its own.
// Loaded lazily and only with a DOM: the `@vitest-environment node` files (layout scripts, bundle check) have no document for api/config to read.
afterEach(async () => {
  if (typeof document === 'undefined') return
  const events = await import('../api/events')
  try {
    events.resetSharedStream()
  } catch {
    // A file that replaces the module with `vi.mock('../api/events', ...)` has no shared stream (vitest throws on a name the factory lacks).
  }
})

// jsdom has no scrollIntoView. A new Chrome gives back a promise from it, and an effect that hands this on breaks its page when it runs again
// (React calls it to clean up): so it does here.
if (typeof Element !== 'undefined') Element.prototype.scrollIntoView ??= () => Promise.resolve() as never

// jsdom has no object URLs. A test makes its own; one that was saved is let go of ten seconds later, when that test may be over.
if (typeof URL !== 'undefined') URL.revokeObjectURL ??= () => undefined

// What is written and not sent outlives its page (lib/keptRequest): the next test starts with empty boxes.
afterEach(() => {
  if (typeof document === 'undefined') return
  cleanup()
  emptyBox()
})
