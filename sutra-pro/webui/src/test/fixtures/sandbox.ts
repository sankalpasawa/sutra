/** Bodies of GET /api/engine/sandbox (sutra_app/engine/api/sandbox.py), shaped as that route writes them. Test-only. */
import type { Json } from '../liveHarness'

export interface SandboxWire {
  schema: string
  platform: string
  state: string
  reason: string
  hint: string
  setup_possible: boolean
  setup: { phase: string; sentence: string | null; exit: number | null }
  prompt: string
  builder_note: string | null
  bypass: { available: boolean; on: boolean }
}

const IDLE = { phase: 'idle', sentence: null, exit: null }
export const SETUP_HINT =
  'Open Settings > Engine and press Set up the sandbox, or turn on Run without the sandbox there for a PC that uses made-up data'
export const CHECK_HINT =
  'Open Settings > Engine and press Check again, or turn on Run without the sandbox there for a PC that uses made-up data'
/** D768: what the server says of builders' commands when the sandbox is ready, and when it is not. */
export const BUILDER_NOTE = 'Builders run their commands in the sandbox too.'
export const BUILDER_NOTE_NOT_READY = 'Builders run no commands on this PC while the sandbox is not ready.'
const NO_SWITCH = { available: false, on: false }
const SWITCH = { available: true, on: false }

/** macOS with the sandbox on: nothing to set up, nothing to say about builders, no switch. */
export const SANDBOX_MAC: SandboxWire = {
  schema: 'engine-sandbox/1',
  platform: 'darwin',
  state: 'ready',
  reason: 'The sandbox is on: bundled srt 0.0.83, node 24.22.1.',
  hint: '',
  setup_possible: false,
  setup: IDLE,
  prompt: 'ask',
  builder_note: null,
  bypass: NO_SWITCH,
}

const WINDOWS = { schema: 'engine-sandbox/1', platform: 'win32', setup: IDLE, prompt: 'ask', builder_note: BUILDER_NOTE_NOT_READY }

export const SANDBOX_WIN_NEEDS_SETUP: SandboxWire = {
  ...WINDOWS,
  state: 'needs_setup',
  reason: 'The sandbox needs one-time setup on this PC.',
  hint: SETUP_HINT,
  setup_possible: true,
  bypass: SWITCH,
}
export const SANDBOX_WIN_READY: SandboxWire = { ...WINDOWS, builder_note: BUILDER_NOTE, state: 'ready', reason: 'The sandbox is ready on this PC.', hint: '', setup_possible: false, bypass: NO_SWITCH }
export const SANDBOX_WIN_OFF: SandboxWire = {
  ...WINDOWS,
  state: 'off',
  reason: 'The sandbox is off because J2_SANDBOX=0 is set.',
  hint: '',
  setup_possible: false,
  bypass: NO_SWITCH,
}
export const SANDBOX_WIN_IMPOSSIBLE: SandboxWire = {
  ...WINDOWS,
  state: 'needs_setup',
  reason:
    'The sandbox needs one-time setup on this PC. This PC does not allow it: the Secondary Logon service is disabled on this PC, and the sandbox needs it.',
  hint: CHECK_HINT,
  setup_possible: false,
  bypass: SWITCH,
}
export const SANDBOX_WIN_BROKEN: SandboxWire = {
  ...WINDOWS,
  state: 'broken',
  reason: 'The sandbox is broken: srt-win.exe did not answer within 15 seconds.',
  hint: CHECK_HINT,
  setup_possible: false,
  bypass: SWITCH,
}

export const withSetup = (base: SandboxWire, phase: string, sentence: string | null, exit: number | null = null): SandboxWire => ({
  ...base,
  setup: { phase, sentence, exit },
})
/** The same body with the owner's switch on (what the server answers after a confirmed PUT, and on every read until the sandbox is ready). */
export const withBypassOn = (base: SandboxWire): SandboxWire => ({ ...base, bypass: { available: true, on: true } })
export const RUNNING = 'Setting up the sandbox. Windows will ask for permission once; this can take a few minutes.'

export const asJson = (b: SandboxWire): Json => b as unknown as Json
