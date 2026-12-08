// @vitest-environment node
import { CHROME_START, launchChrome } from '../../scripts/layout/cdp.mjs'
import type { ChromeChild, ChromeDeps } from '../../scripts/layout/cdp.mjs'

// The webui has no @types/node, so the Node built-ins are loaded untyped (as the other layout tests do).
/* eslint-disable @typescript-eslint/no-explicit-any */
const load = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { existsSync, mkdirSync, writeFileSync } = await load('node:fs')
const { join } = await load('node:path')

/** THE AUDIT'S CHROME START (scripts/layout/cdp.mjs launchChrome). It failed on CI runners three times in two release attempts with "Chrome did not open its debugging port in 15s":
 *  a hosted runner starts Chrome slowly and unevenly. A start now gets 60 s for the port and 30 s for the first page, and a start that does not come up is killed, its profile removed,
 *  and tried once more. These tests give launchChrome a Chrome that is slow, one that never comes up, one that comes up without a page and one that exits, on a clock that runs
 *  only when the launcher sleeps (a minute of waiting takes no time), and count the launches, the kills and the profile folders. */

interface Plan {
  /** when, after the spawn, Chrome writes its DevToolsActivePort file (never when absent) */
  portAfterMs?: number
  /** when, after the spawn, a page target shows in /json (never when absent) */
  pageAfterMs?: number
  /** when, after the spawn, the process exits by itself (never when absent) */
  exitAfterMs?: number
}

/** A machine whose Chrome follows one plan per launch (the last plan repeats), on a virtual clock. */
function machine(plans: Plan[]) {
  let t = 0
  const launches: { profile: string; spawnedAt: number; plan: Plan; killed: string[]; exited: boolean; port: number }[] = []
  const exitHandlers = new Map<number, (() => void)[]>()
  let nextPort = 9300

  /** What has happened by now: files written, processes that left. Runs whenever the launcher looks at the clock or sleeps. */
  const settle = (): void => {
    launches.forEach((l, i) => {
      const age = t - l.spawnedAt
      if (!l.exited && l.plan.portAfterMs !== undefined && age >= l.plan.portAfterMs && !existsSync(join(l.profile, 'DevToolsActivePort'))) {
        writeFileSync(join(l.profile, 'DevToolsActivePort'), `${l.port}\n/devtools/browser/x\n`)
      }
      if (!l.exited && l.plan.exitAfterMs !== undefined && age >= l.plan.exitAfterMs) {
        l.exited = true
        for (const fn of exitHandlers.get(i) ?? []) fn()
      }
    })
  }

  const deps: ChromeDeps = {
    spawn(_path, args) {
      const profile = args.find((a) => a.startsWith('--user-data-dir='))!.slice('--user-data-dir='.length)
      mkdirSync(profile, { recursive: true })
      const index = launches.length
      const l = { profile, spawnedAt: t, plan: plans[Math.min(index, plans.length - 1)]!, killed: [] as string[], exited: false, port: nextPort++ }
      launches.push(l)
      const child: ChromeChild = {
        on(event, fn) {
          if (event === 'exit') exitHandlers.set(index, [...(exitHandlers.get(index) ?? []), fn])
        },
        kill(signal = 'SIGTERM') {
          l.killed.push(signal)
          l.exited = true
          for (const fn of exitHandlers.get(index) ?? []) fn()
        },
      }
      return child
    },
    async sleep(ms) {
      t += ms
      settle()
    },
    now: () => {
      settle()
      return t
    },
    async fetchJson(url) {
      const l = launches.find((x) => url.includes(`:${x.port}/`))
      if (!l || l.exited) throw new Error('connection refused')
      return l.plan.pageAfterMs !== undefined && t - l.spawnedAt >= l.plan.pageAfterMs ? [{ type: 'page', webSocketDebuggerUrl: `ws://127.0.0.1:${l.port}/devtools/page/p` }] : []
    },
  }
  return { deps, launches, elapsed: () => t }
}

const okPage = { pageAfterMs: 0 }

describe('the numbers: about a minute for the port, half a minute for the page, one more launch', () => {
  it('are the ones the CI failures asked for', () => {
    expect(CHROME_START).toEqual({ portWaitMs: 60000, pageWaitMs: 30000, pollMs: 100, launches: 2 })
  })
})

describe('a slow Chrome is waited for', () => {
  it('a Chrome that opens its debugging port after 40 s (the old wait gave up at 15 s) is used, on the first launch', async () => {
    const m = machine([{ portAfterMs: 40000, ...okPage }])
    const chrome = await launchChrome('/x/chrome', {}, m.deps)
    expect(chrome.port).toBe(9300)
    expect(chrome.wsUrl).toBe('ws://127.0.0.1:9300/devtools/page/p')
    expect(m.launches).toHaveLength(1)
    expect(m.launches[0]!.killed).toEqual([])
    await chrome.close()
  })

  it('59 s is in time and 61 s is not: the limit is the minute', async () => {
    const inTime = machine([{ portAfterMs: 59000, ...okPage }])
    await (await launchChrome('/x/chrome', {}, inTime.deps)).close()
    expect(inTime.launches).toHaveLength(1)

    const late = machine([{ portAfterMs: 61000, ...okPage }, { portAfterMs: 61000, ...okPage }])
    await expect(launchChrome('/x/chrome', {}, late.deps)).rejects.toThrow('Chrome did not open its debugging port in 60s')
  })

  it('a first page that shows 20 s after the port opened (the old wait was 5 s) is waited for', async () => {
    const m = machine([{ portAfterMs: 1000, pageAfterMs: 21000 }])
    const chrome = await launchChrome('/x/chrome', {}, m.deps)
    expect(chrome.port).toBe(9300)
    expect(m.launches).toHaveLength(1)
    await chrome.close()
  })
})

describe('a start that does not come up is tried once more, and only once', () => {
  it('kills the first Chrome, removes its profile folder, and uses the second', async () => {
    const m = machine([{} /* never opens its port */, { portAfterMs: 3000, ...okPage }])
    const chrome = await launchChrome('/x/chrome', {}, m.deps)
    expect(m.launches).toHaveLength(2)
    const [first, second] = m.launches
    expect(first!.killed).toEqual(['SIGTERM'])
    expect(existsSync(first!.profile)).toBe(false)
    expect(second!.profile).not.toBe(first!.profile)
    expect(chrome.port).toBe(second!.port)
    expect(second!.killed).toEqual([])
    await chrome.close()
    expect(second!.killed).toEqual(['SIGTERM'])
    expect(existsSync(second!.profile)).toBe(false)
  })

  it('gives up after two launches (not three), says how long each waited, and leaves no Chrome and no folder behind', async () => {
    const m = machine([{}])
    const failed = launchChrome('/x/chrome', {}, m.deps)
    await expect(failed).rejects.toThrow('Chrome could not be started in 2 launches')
    await expect(failed).rejects.toThrow('launch 1: Chrome did not open its debugging port in 60s; launch 2: Chrome did not open its debugging port in 60s')
    expect(m.launches).toHaveLength(2)
    for (const l of m.launches) {
      expect(l.killed).toEqual(['SIGTERM'])
      expect(existsSync(l.profile)).toBe(false)
    }
    expect(m.elapsed()).toBeGreaterThanOrEqual(120000)
  })

  it('retries a Chrome that exited before it opened its port, and a Chrome that opened its port and never showed a page', async () => {
    const exits = machine([{ exitAfterMs: 2000 }, { portAfterMs: 500, ...okPage }])
    await (await launchChrome('/x/chrome', {}, exits.deps)).close()
    expect(exits.launches).toHaveLength(2)

    const pageless = machine([{ portAfterMs: 500 }, { portAfterMs: 500, ...okPage }])
    await (await launchChrome('/x/chrome', {}, pageless.deps)).close()
    expect(pageless.launches).toHaveLength(2)
    expect(pageless.launches[0]!.killed).toEqual(['SIGTERM'])

    const never = machine([{ portAfterMs: 500 }])
    await expect(launchChrome('/x/chrome', {}, never.deps)).rejects.toThrow('launch 2: Chrome has no page target after 30s')
  })

  it('does not retry a start that worked, and a single launch (launches: 1) is not retried', async () => {
    const worked = machine([{ portAfterMs: 100, ...okPage }])
    await (await launchChrome('/x/chrome', {}, worked.deps)).close()
    expect(worked.launches).toHaveLength(1)

    const once = machine([{}])
    await expect(launchChrome('/x/chrome', { start: { ...CHROME_START, launches: 1 } }, once.deps)).rejects.toThrow('Chrome did not open its debugging port in 60s')
    expect(once.launches).toHaveLength(1)
  })
})
