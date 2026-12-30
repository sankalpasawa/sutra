/** Settings, Notices: GET/PUT /api/ops/attention (quiet hours and the most in an hour), sutra_app/ops/attention_api.py. */
import { api } from './client'
import { clean, HM, isObj, num } from './settings'

const ATTENTION_PATH = '/api/ops/attention'

export interface QuietHours {
  start: string
  end: string
}
export interface AttentionPrefs {
  quietHours: QuietHours | null
  nudgesPerHour: number
  maxNudges: number
}

/** GET /api/ops/attention (ops/attention_api.py:3): {quiet_hours, nudges_per_hour, default_nudges_per_hour, max_nudges_per_hour, quiet_now}. */
export interface LiveAttention {
  quiet_hours?: { start?: string; end?: string } | null
  nudges_per_hour?: number
  default_nudges_per_hour?: number
  max_nudges_per_hour?: number
  quiet_now?: boolean
}

export function mapAttentionPrefs(raw: LiveAttention): AttentionPrefs {
  const q = isObj(raw.quiet_hours) ? raw.quiet_hours : null
  const start = clean(q?.start)
  const end = clean(q?.end)
  return {
    quietHours: HM.test(start) && HM.test(end) ? { start, end } : null,
    nudgesPerHour: num(raw.nudges_per_hour) ?? num(raw.default_nudges_per_hour) ?? 3,
    maxNudges: num(raw.max_nudges_per_hour) ?? 10,
  }
}


/** The PUT body of /api/ops/attention; a key left out is kept and `quiet_hours: null` clears the window. */
export interface AttentionBody {
  quiet_hours?: QuietHours | null
  nudges_per_hour?: number
}

/** Pure: a time as it is typed ("9", "9:30", "21.15") as the server writes it; what is no time stays as it is. */
export function asTime(raw: string): string {
  const [, h, m = '00'] = /^(\d{1,2})(?:[:.](\d{2}))?$/.exec(clean(raw)) ?? []
  return h ? `${h.padStart(2, '0')}:${m}` : clean(raw)
}

/** Pure: the form → the PUT body, checked by the server's own rules (both times or neither, HH:MM, start ≠ end, a whole
 *  number from 0 to the ceiling). */
export function noticesBody(
  form: { start: string; end: string; nudges: string },
  max = 10,
): { ok: boolean; body: AttentionBody | null; error: string; field?: 'quiet' | 'nudges' } {
  const start = asTime(form.start)
  const end = asTime(form.end)
  const wrong = (field: 'quiet' | 'nudges', error: string) => ({ ok: false, body: null, error, field })
  const body: AttentionBody = {}
  if (start === '' && end === '') body.quiet_hours = null
  else if (start === '' || end === '') return wrong('quiet', 'Write both times for the quiet hours, or neither.')
  else if (!HM.test(start) || !HM.test(end)) return wrong('quiet', 'Write the quiet hours like 21:00.')
  else if (start === end) {
    return wrong('quiet', 'Quiet hours that start and end at the same time could mean all day or no time at all: choose different times.')
  } else body.quiet_hours = { start, end }
  const n = clean(form.nudges)
  if (!/^\d{1,3}$/.test(n) || Number(n) > max) return wrong('nudges', `How much finished work is told in an hour is a whole number from 0 to ${max}.`)
  body.nudges_per_hour = Number(n)
  return { ok: true, body, error: '' }
}

export const fetchAttentionPrefs = async (): Promise<AttentionPrefs> => mapAttentionPrefs(await api.get<LiveAttention>(ATTENTION_PATH))

export const saveAttentionPrefs = async (body: AttentionBody): Promise<AttentionPrefs> =>
  mapAttentionPrefs(await api.put<LiveAttention>(ATTENTION_PATH, body))
