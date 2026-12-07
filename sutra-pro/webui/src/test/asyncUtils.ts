import { act, configure, getConfig } from '@testing-library/react'

/** What a test sees when `findBy*` / `waitFor` returns: the DOM of the commit that satisfied it, AND (since this file) the effects of that commit.
 *
 *  The flake this closes (CI run 47810703600, settings-writes-live "saves a typed path"): a screen that fills a field from what it loaded with
 *  `useEffect(() => setValue(stored), [stored])` commits the loaded text first and runs the effect a macrotask later, in React's scheduler. `findByText`
 *  resolves on the commit; Testing Library then waits one `setTimeout(0)` and the test goes on. Normally the scheduler's turn comes first. On a loaded
 *  runner (a slow first render makes the scheduler yield after the commit, and the event loop is late by the time it turns) the timer comes first:
 *  the test types into the field, THEN the effect runs and puts the stored text back, and the test saves the old folder. Raising the timeout
 *  (`asyncUtilTimeout`, 5 s here) cannot help: nothing is slow, the order is wrong (the failing test waited its 5 s for a folder it never saved).
 *
 *  So after every async util has returned, the test waits for `act` once more: an async `act` lets one more real macrotask through (Node runs `setImmediate`
 *  callbacks in the order they were queued, and the scheduler's turn was queued first), so the commit's effects have run and whatever they set is rendered. */

/** Wrap Testing Library's async wrapper (the one that `findBy*`, `waitFor` and `waitForElementToBeRemoved` run through). Call it once (src/test/setup.ts does). */
export function flushEffectsAfterAsyncUtils(): void {
  const { asyncWrapper } = getConfig()
  configure({
    asyncWrapper: async (cb) => {
      const result = await asyncWrapper(cb)
      await act(async () => {})
      return result
    },
  })
}

const clock = performance.now.bind(performance)

/** Busy CPU for `ms`, as on a loaded runner: a component that renders slowly for 5+ ms makes React's scheduler yield right after the commit, which leaves the
 *  commit's effects for its next turn. */
export function slowRender(ms: number): void {
  const end = clock() + ms
  while (clock() < end) {
    /* the CPU is busy */
  }
}

/** The late event loop of a loaded CI runner, on demand: every `setTimeout(fn, 0)` (Testing Library's drain after an async util) is followed by `ms` of busy CPU,
 *  so the timer is already due when the loop turns and runs BEFORE the scheduler's pending turn. Returns the function that puts the real `setTimeout` back. */
export function lateEventLoop(ms = 3): () => void {
  const real = globalThis.setTimeout
  globalThis.setTimeout = ((fn: () => void, delay?: number, ...args: unknown[]) => {
    const timer = real(fn, delay, ...args)
    if (delay === 0) slowRender(ms)
    return timer
  }) as typeof setTimeout
  return () => {
    globalThis.setTimeout = real
  }
}
