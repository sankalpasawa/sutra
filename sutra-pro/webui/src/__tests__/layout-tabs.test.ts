// @vitest-environment node
import { pageWsUrl, withFreshTab } from '../../scripts/layout/cdp.mjs'

/** One browser tab per audited page (scripts/layout/cdp.mjs withFreshTab). The live audit hung on its fourth navigation because the
 *  pages shared ONE tab: the app's three `/api/events` streams per document pinned Chrome's six connections to the host. These tests
 *  drive withFreshTab with a fake browser session that records every `Target.*` call, so a page that reuses a tab, or a tab that is
 *  never closed, is a red test and not a 30-second hang on someone's machine. */

type Call = [method: string, params: Record<string, unknown>]

/** A browser session that answers createTarget with t1, t2, ... and emits Target.targetDestroyed when a target is closed. */
function fakeBrowser(options: { neverDestroyed?: boolean } = {}) {
  const calls: Call[] = []
  const handlers = new Map<string, Set<(p: any) => void>>()
  let n = 0
  return {
    calls,
    send: async (method: string, params: Record<string, unknown> = {}) => {
      calls.push([method, params])
      if (method === 'Target.createTarget') return { targetId: `t${++n}` }
      if (method === 'Target.closeTarget' && !options.neverDestroyed) {
        queueMicrotask(() => [...(handlers.get('Target.targetDestroyed') ?? [])].forEach((fn) => fn({ targetId: params.targetId })))
      }
      return {}
    },
    on: (event: string, fn: (p: any) => void) => {
      if (!handlers.has(event)) handlers.set(event, new Set())
      handlers.get(event)!.add(fn)
      return () => handlers.get(event)!.delete(fn)
    },
  }
}

/** openTab for the test: records which target each tab belongs to and when it was closed. */
function fakeTabs(log: string[]) {
  return async (targetId: string) => {
    log.push(`open ${targetId}`)
    return { targetId, close: () => log.push(`close-socket ${targetId}`) }
  }
}

describe('withFreshTab', () => {
  it('opens a new target for every page and closes it before the next page starts', async () => {
    const browser = fakeBrowser()
    const log: string[] = []
    const seen: string[] = []
    for (const route of ['/', '/attention', '/work']) {
      await withFreshTab(browser, fakeTabs(log), async (tab) => {
        seen.push(`${route} on ${tab.targetId}`)
        log.push(`audit ${route}`)
      })
    }
    expect(seen).toEqual(['/ on t1', '/attention on t2', '/work on t3'])
    expect(browser.calls).toEqual([
      ['Target.createTarget', { url: 'about:blank' }],
      ['Target.closeTarget', { targetId: 't1' }],
      ['Target.createTarget', { url: 'about:blank' }],
      ['Target.closeTarget', { targetId: 't2' }],
      ['Target.createTarget', { url: 'about:blank' }],
      ['Target.closeTarget', { targetId: 't3' }],
    ])
    // the page socket is dropped inside each page's own window, before the next target is created
    expect(log).toEqual(['open t1', 'audit /', 'close-socket t1', 'open t2', 'audit /attention', 'close-socket t2', 'open t3', 'audit /work', 'close-socket t3'])
  })

  it('closes the target even when the audit of the page throws, and rethrows that error', async () => {
    const browser = fakeBrowser()
    await expect(
      withFreshTab(browser, fakeTabs([]), async () => {
        throw new Error('page script failed')
      }),
    ).rejects.toThrow('page script failed')
    expect(browser.calls.map(([m, p]) => `${m} ${JSON.stringify(p)}`)).toEqual(['Target.createTarget {"url":"about:blank"}', 'Target.closeTarget {"targetId":"t1"}'])
  })

  it('closes the target when the tab could not be attached', async () => {
    const browser = fakeBrowser()
    await expect(
      withFreshTab(
        browser,
        async () => {
          throw new Error('could not open the DevTools WebSocket')
        },
        async () => 'unreached',
      ),
    ).rejects.toThrow('could not open the DevTools WebSocket')
    expect(browser.calls.map(([m]) => m)).toEqual(['Target.createTarget', 'Target.closeTarget'])
  })

  it('waits for Chrome to say the target is gone, but only up to destroyedWithinMs', async () => {
    const browser = fakeBrowser({ neverDestroyed: true })
    const started = Date.now()
    await withFreshTab(browser, fakeTabs([]), async () => 'ok', { destroyedWithinMs: 60 })
    const waited = Date.now() - started
    expect(waited).toBeGreaterThanOrEqual(50)
    expect(waited).toBeLessThan(2000)
  })

  it('returns what the audit returned', async () => {
    expect(await withFreshTab(fakeBrowser(), fakeTabs([]), async (tab) => ({ on: tab.targetId }))).toEqual({ on: 't1' })
  })
})

describe('pageWsUrl', () => {
  it('is the DevTools socket of that one page target', () => {
    expect(pageWsUrl(9222, 'ABC123')).toBe('ws://127.0.0.1:9222/devtools/page/ABC123')
  })
})
