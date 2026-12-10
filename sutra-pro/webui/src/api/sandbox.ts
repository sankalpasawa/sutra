/** The sandbox as the owner sees it (D571; backend sutra_app/engine/api/sandbox.py). The wire:
 *
 *    GET  /api/engine/sandbox[?fresh=1]  -> {schema, platform, state, reason, hint, setup_possible, setup, prompt, builder_note, builder_shell}   (a read, no token)
 *    POST /api/engine/sandbox/setup      -> the same body; 202 when the one-time setup started, 200 when it already runs   (the owner's click, token)
 *    PUT  /api/engine/sandbox/prompt     {"answer": "not_now"} -> the same body                                             (token)
 *    PUT  /api/engine/sandbox/bypass     {"on": true, "confirm": true} | {"on": false} -> the same body                     (token; D574)
 *
 *  `state` is ready, needs_setup (Windows: srt-win is there, the sandbox user is not), broken or off; `reason` is one plain sentence the server wrote;
 *  `setup` is the one-time setup's progress with the sentence to read; `prompt` is `ask` until the owner said "Not now" (kept on the server).
 *  `bypass` is the owner's switch "run without the sandbox" (D574): `available` only on Windows while the sandbox is on and not ready, `on` when a run started now would run
 *  without the sandbox. The server refuses to turn it on without `confirm: true`, so the only call this client makes for ON is the one the confirmation dialog's "Yes" sends.
 *  `builder_shell` is {offered, line} (D628): while builders have no shell on this computer (`offered` false), `line` is the server's sentence that says so and why.
 *  Every field is read defensively: a value that is not what the wire promises is the quiet default, never a thrown error. */
import { api } from './client'

export const SANDBOX_PATH = '/api/engine/sandbox'
export const SANDBOX_SETUP_PATH = '/api/engine/sandbox/setup'
export const SANDBOX_PROMPT_PATH = '/api/engine/sandbox/prompt'
export const SANDBOX_BYPASS_PATH = '/api/engine/sandbox/bypass'
export const SANDBOX_FRESH_PATH = `${SANDBOX_PATH}?fresh=1`

export type SandboxStateName = 'ready' | 'needs_setup' | 'broken' | 'off'
export type SetupPhase = 'idle' | 'running' | 'done' | 'cancelled' | 'blocked' | 'failed'

export interface SandboxSetup {
  phase: SetupPhase
  /** What to read to the owner about the setup, or null when it never started. */
  sentence: string | null
  exit: number | null
}

export interface SandboxBypass {
  /** Windows, and the sandbox is on and not ready: the switch may be drawn. */
  available: boolean
  /** The owner chose it and it applies now: runs started now are not fenced. */
  on: boolean
}

export interface SandboxInfo {
  platform: string
  state: SandboxStateName
  reason: string
  hint: string
  setupPossible: boolean
  setup: SandboxSetup
  prompt: 'ask' | 'not_now'
  /** "Builder commands on this PC are not fenced." on Windows; null elsewhere. */
  builderNote: string | null
  /** The server's sentence while builders have no shell on this computer (D628); null while they have one. */
  builderShellOff: string | null
  bypass: SandboxBypass
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const STATES: SandboxStateName[] = ['ready', 'needs_setup', 'broken', 'off']
const PHASES: SetupPhase[] = ['idle', 'running', 'done', 'cancelled', 'blocked', 'failed']

/** The body as the page reads it; null when it is not a sandbox answer at all (a read that failed shows nothing). */
export function parseSandbox(raw: unknown): SandboxInfo | null {
  if (!isObj(raw) || !STATES.includes(raw.state as SandboxStateName)) return null
  const setup = isObj(raw.setup) ? raw.setup : {}
  const phase = PHASES.includes(setup.phase as SetupPhase) ? (setup.phase as SetupPhase) : 'idle'
  const bypass = isObj(raw.bypass) ? raw.bypass : {}
  const shell = isObj(raw.builder_shell) ? raw.builder_shell : {}
  return {
    platform: str(raw.platform),
    state: raw.state as SandboxStateName,
    reason: str(raw.reason),
    hint: str(raw.hint),
    setupPossible: raw.setup_possible === true,
    setup: { phase, sentence: str(setup.sentence) || null, exit: typeof setup.exit === 'number' ? setup.exit : null },
    prompt: raw.prompt === 'not_now' ? 'not_now' : 'ask',
    builderNote: str(raw.builder_note) || null,
    builderShellOff: shell.offered === false ? str(shell.line) || null : null,
    bypass: { available: bypass.available === true, on: bypass.available === true && bypass.on === true },
  }
}

/** The one rule for asking the owner up front: Windows, the sandbox needs its one-time setup, setup could work on this PC (not a managed PC that
 *  blocks it), the owner has not said "Not now", and no setup is running. Never on macOS or Linux, never ready, off on purpose or broken. */
export function shouldAsk(s: SandboxInfo): boolean {
  return s.platform === 'win32' && s.state === 'needs_setup' && s.setupPossible && s.prompt === 'ask' && s.setup.phase === 'idle'
}

const read = (raw: unknown): SandboxInfo => {
  const got = parseSandbox(raw)
  if (!got) throw new Error('the sandbox answer was not readable')
  return got
}

/** GET the live state. `fresh` asks srt-win again (the "Check again" button) instead of using what the server knew a moment ago. */
export async function fetchSandbox(fresh = false): Promise<SandboxInfo> {
  return read(await api.get<unknown>(fresh ? SANDBOX_FRESH_PATH : SANDBOX_PATH))
}

/** The owner's click on "Yes, set it up" / "Set up the sandbox": POST starts the one-time setup (one Windows prompt); the body says it is running. */
export async function startSandboxSetup(): Promise<SandboxInfo> {
  return read(await api.post<unknown>(SANDBOX_SETUP_PATH))
}

/** "Not now": the server keeps the answer, so the question does not come back by itself after a reload or an update. */
export async function answerNotNow(): Promise<SandboxInfo> {
  return read(await api.put<unknown>(SANDBOX_PROMPT_PATH, { answer: 'not_now' }))
}

/** The owner's switch "run without the sandbox" (D574). ON is sent only after the confirmation dialog's "Yes" and carries the explicit `confirm: true` the server insists on;
 *  OFF is one click and sends nothing else. The body that comes back is the sandbox state with the switch as it is now. */
export async function setBypass(on: boolean): Promise<SandboxInfo> {
  return read(await api.put<unknown>(SANDBOX_BYPASS_PATH, on ? { on: true, confirm: true } : { on: false }))
}
