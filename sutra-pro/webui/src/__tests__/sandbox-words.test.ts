// @vitest-environment node
import { CHECK_HINT, SETUP_HINT } from '../test/fixtures/sandbox'

// The webui has no @types/node, so the Node built-ins are loaded untyped (as layout-baseline.test.ts does).
/* eslint-disable @typescript-eslint/no-explicit-any */
const load = (name: string): Promise<any> => import(/* @vite-ignore */ name)
const { readFileSync } = await load('node:fs')
const { fileURLToPath } = await load('node:url')

/** The words the page and the engine must agree on (D571): the card finds a refused real run by the engine's own words, and the fixtures' way-out
 *  sentences are the ones the server sends. Read from the Python source, so a reworded sentence on either side fails here. */
const py = readFileSync(fileURLToPath(new URL('../../../sutra_app/engine/llm.py', import.meta.url)), 'utf8')
const constant = (name: string): string | undefined => new RegExp(`${name} = "([^"]+)"`).exec(py)?.[1]

describe('the words the sandbox card and the engine share', () => {
  // mutation: REAL_RUN_REFUSAL_MARK in sutra_app/engine/llm.py reworded, or SANDBOX_REFUSAL_MARK in lib/sandboxRefusal.ts (red: the two drift apart)
  it('the refusal mark of lib/sandboxRefusal.ts is the engine\'s, and a refusal that holds it is found', async () => {
    const { SANDBOX_REFUSAL_MARK, isSandboxRefusal } = await import('../lib/sandboxRefusal')
    expect(constant('REAL_RUN_REFUSAL_MARK')).toBe(SANDBOX_REFUSAL_MARK)
    expect(isSandboxRefusal(`W-1's real run did not pass: ${SANDBOX_REFUSAL_MARK} (it needs one-time setup), so the real run was not started.`)).toBe(true)
    expect(isSandboxRefusal('Done: the folder is tidy.')).toBe(false)
  })

  it('the way-out sentences the fixtures use are the ones the server writes', () => {
    expect(constant('SETUP_HINT')).toBe(SETUP_HINT)
    expect(constant('CHECK_HINT')).toBe(CHECK_HINT)
  })
})
