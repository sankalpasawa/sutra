/** The faces of the team (D896): one bright shape per job, the same white dome for every builder, two stitches for eyes. The shapes and the
 *  movements are data, so the SVG face (components/ui/Face) and the map's painter draw the very same face. Everything is in 48 units. */
import type { AgentKey } from '../api/types'

export type FaceKind = AgentKey | 'builder'

/** What each of the five functions is called in the app: the job, never a person's name. */
export const JOB: Record<AgentKey, string> = {
  identity: 'Chief of Staff',
  adaptation: 'Planner',
  priority: 'Budget Manager',
  coordination: 'Orchestrator',
  audit: 'Reviewer',
}
/** What each function is there for. */
export const DOES: Readonly<Record<AgentKey, string>> = {
  identity: 'Makes sure that your request is clear, and speaks for the team',
  adaptation: 'Splits the work into workflows, and splits them again when that is better',
  priority: 'Keeps the work within the money you gave',
  coordination: 'Says who does what, and when',
  audit: 'Checks what was built against what you asked for',
}
export const JOBS = Object.keys(JOB) as AgentKey[]
export const isJob = (key: string): key is AgentKey => Object.prototype.hasOwnProperty.call(JOB, key)

/** Whose face a name on the wire has: a function's key, a workflow's id (its builder), or one of the names the app gave its people before it
 *  called them by their jobs (older chats keep them). Anything else has none. */
const WHOSE: Record<string, FaceKind> = { asha: 'identity', sutra: 'identity', nora: 'audit', mira: 'builder', kabir: 'builder', dev: 'builder', builder: 'builder' }
export function faceOf(who: string | null | undefined): FaceKind | undefined {
  const key = (who ?? '').trim().toLowerCase()
  if (isJob(key)) return key
  return /^w-?\d/.test(key) ? 'builder' : WHOSE[key]
}

/** What a chat is called. The server names the chat of an agent by its key ("Identity · Build a page", "W-2 · The menu"): here it has its job, as
 *  everywhere, and the one chat of the company its own name. */
export function chatName(sid: string, title: string): string {
  if (sid === 'cs_org') return 'Company chat'
  const [key, ...about] = title.split(' · ')
  const who = faceOf(key), of = about.join(' · ')
  return who && of ? `${who === 'builder' ? 'Builder' : JOB[who]}, ${of}` : title
}

/** The outline of each face and the height its eyes sit at. Its colour is the token `--face-<kind>`. */
export const FACE: Record<FaceKind, { d: string; eyes: number }> = {
  identity: { d: 'M24 0a24 24 0 1 0 0 48a24 24 0 1 0 0-48Z', eyes: 24 },
  adaptation: { d: 'M14 8Q24 -5 34 8Q43 20 47 33Q51 47 34 47H14Q-3 47 1 33Q5 20 14 8Z', eyes: 28 },
  priority: { d: 'M24 0C44 0 48 4 48 24S44 48 24 48S0 44 0 24S4 0 24 0Z', eyes: 24 },
  coordination: { d: 'M24 4C38 -7 55 10 44 24C55 38 38 55 24 44C10 55 -7 38 4 24C-7 10 10 -7 24 4Z', eyes: 24 },
  audit: { d: 'M17 7H31a17 17 0 0 1 0 34H17a17 17 0 0 1 0-34Z', eyes: 24 },
  builder: { d: 'M0 33V26C0 12 10 2 24 2S48 12 48 26V33Q48 45 36 45H12Q0 45 0 33Z', eyes: 25 },
}

/** How a face moves: it reads (a function at work), it types (a builder at work), or it works at a thread (the one large face that stands
 *  for a whole page). One round is six seconds. */
export type Move = 'read' | 'type' | 'thread'
export const ROUND = 6000

export interface Pose {
  /** where the eyes look */
  x: number
  y: number
  /** the head: turned (degrees), nodded */
  tilt: number
  drop: number
  /** the eyes: slanted (degrees), open 1 to shut 0, and each one pressed down 0 to 1 while typing */
  angle: number
  open: number
  left: number
  right: number
  /** the thread under the face, to the left or the right */
  thread: number
}

const soft = (x: number): number => x * x * (3 - 2 * x)
/** A value that walks from one point to the next: [the end of the step in ms, the value there]. */
function track(t: number, points: ReadonlyArray<readonly [number, number]>): number {
  for (let i = 1; i < points.length; i++) {
    const [start, a] = points[i - 1]
    const [end, b] = points[i]
    if (t <= end) return a + (b - a) * soft((t - start) / (end - start))
  }
  return points[points.length - 1][1]
}
/** 1 at the moment `at`, 0 from `half` ms before and after it. */
function beat(t: number, at: number, half: number): number {
  const x = Math.abs(t - at) / half
  return x >= 1 ? 0 : 1 - soft(x)
}
const LINES = [[0, -2.5], [260, -2.5], [430, 0.1], [640, 0.1], [860, 2.75], [1050, 2.75], [1210, -2.5], [1440, -2.5], [1610, 0.7], [1810, 0.7], [2010, 2.4], [2250, 2.4], [2470, 0], [2750, 0], [3000, -2.5]] as const

/** The face at `t` milliseconds (0 to ROUND) of its round, at work or waiting. */
export function pose(move: Move, t: number, working: boolean): Pose {
  const p: Pose = { x: 0, y: 0, tilt: 0, drop: 0, angle: working ? 15 : 0, open: 1, left: 0, right: 0, thread: 0 }
  if (move === 'read' && working) {
    const u = t % 3000
    const nod = beat(u, 2350, 210)
    p.x = track(u, LINES)
    p.y = track(u, [[0, 0.65], [1050, 0.65], [1210, 2.95], [2250, 2.95], [2530, 0.65]]) - nod
    p.tilt = p.x * 0.54
    p.angle = 13 + p.x * 0.95
    p.drop = 0.8 * nod + 0.4
    p.open = 1 - 0.87 * beat(t, 5360, 95)
  } else if (move === 'read') {
    p.x = track(t, [[0, 3.1], [1900, 3.1], [2150, -1.8], [3080, -1.8], [3410, 3.1]])
    p.tilt = track(t, [[0, 5], [1930, 5], [2390, -2], [3180, -2], [3700, 5]])
    p.y = -0.65
    p.open = 1 - 0.89 * beat(t, 3300, 140)
  } else if (move === 'type' && working) {
    const u = t % 1500
    p.left = beat(u, 130, 120) + beat(u, 545, 125) + beat(u, 975, 120)
    p.right = beat(u, 350, 130) + beat(u, 770, 135)
    p.drop = 0.65 * (p.left + p.right)
    p.tilt = 1.2 * (p.right - p.left)
    p.y = 1.65
    p.angle = 11
  } else if (move === 'type') {
    p.x = 1.85
    p.y = -0.5
    p.open = 1 - 0.94 * beat(t, 2240, 250)
    p.drop = 0.8 * beat(t, 2340, 410)
    p.tilt = -3.5 + 2 * beat(t, 2350, 750)
  } else if (working) {
    p.thread = -11 * Math.cos((t * Math.PI) / 1500)
    p.x = p.thread * 0.25
    p.y = 1.8
    p.angle = 14 + 5 * Math.sin((t * Math.PI) / 1500)
  } else {
    p.y = -1.3
    p.x = 2.3 - 3.5 * beat(t, 3210, 890)
    p.open = 1 - 0.9 * beat(t, 2470, 145)
  }
  return p
}

/** A face that stands still: its eyes slanted at work, round and to the side while it waits. */
export const STILL = { work: 20, wait: 2 } as const
