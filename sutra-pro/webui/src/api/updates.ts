/** Software updates (Settings → About): is a newer Sutra Pro out, and whether the app checks by itself.
 *
 *    GET  /api/ops/update-setting            -> {auto, chosen, default, desktop, offline, last, install, notes_url}   sutra_app/ops/update_api.py:126 (open read)
 *    PUT  /api/ops/update-setting {auto}     -> the same                                                    update_api.py:131 (needs the token)
 *    POST /api/ops/update-check              -> {current, latest, newer, url, notes_url, how, kind, error, tag, said}   update_api.py:104 (needs the token)
 *
 *  update-check is a POST on purpose (it makes an outbound request to GitHub), downloads nothing, and answers 200 with
 *  `error` set when GitHub could not be asked (the page shows the sentence, not an error). Offline it is a 409. */
import { api } from './client'

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
const clean = (v: unknown): string =>
  text(v)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** `update_state.set_last` record: when, what state, the version and the owner's sentence. */
export interface LastCheck {
  at: number | null
  state: string
  version: string
  message: string
}
export interface UpdateSetting {
  /** whether the desktop app checks for updates by itself. */
  auto: boolean
  /** true once the owner has set it (vs the default). */
  chosen: boolean
  /** this build is the desktop app (an update check is only meaningful here). */
  desktop: boolean
  /** the app runs offline, so no check is possible. */
  offline: boolean
  last: LastCheck | null
  /** this copy only says that there is a new version: it cannot tell who signed one, so it never fetches it. */
  tellsOnly: boolean
  /** the page that says what the version you have brought; '' when the server names none. */
  notesUrl: string
}

/** GET /api/ops/update-setting answer. */
export interface LiveSetting {
  auto?: boolean
  chosen?: boolean
  default?: boolean
  desktop?: boolean
  offline?: boolean
  last?: { at?: number | null; state?: string; version?: string | null; message?: string } | null
  install?: { can?: boolean; why?: string } | null
  notes_url?: string
}

export function mapSetting(raw: LiveSetting): UpdateSetting {
  const l = isObj(raw.last) ? raw.last : null
  return {
    auto: raw.auto !== false,
    chosen: raw.chosen === true,
    desktop: raw.desktop === true,
    offline: raw.offline === true,
    last: l ? { at: num(l.at), state: clean(l.state), version: clean(l.version), message: clean(l.message) } : null,
    tellsOnly: isObj(raw.install) && raw.install.can === false,
    notesUrl: clean(raw.notes_url),
  }
}

export interface UpdateCheck {
  current: string
  latest: string
  newer: boolean
  url: string
  notesUrl: string
  how: string
  /** the owner's one-line answer ("Sutra Pro 0.11.0 is out.", "You are up to date."). */
  said: string
  /** set when GitHub could not be asked (a 200 with the sentence). */
  error: string
}
/** `Answer` + `said` (update_check.py:78, update_api.py:112). */
export interface LiveCheck {
  current?: string
  latest?: string | null
  newer?: boolean
  url?: string
  notes_url?: string | null
  how?: string
  kind?: string
  error?: string | null
  tag?: string | null
  said?: string
}

export function mapCheck(raw: LiveCheck): UpdateCheck {
  return {
    current: clean(raw.current),
    latest: clean(raw.latest),
    newer: raw.newer === true,
    url: clean(raw.url),
    notesUrl: clean(raw.notes_url),
    how: clean(raw.how),
    said: clean(raw.said),
    error: clean(raw.error),
  }
}

export const fetchUpdateSetting = async (): Promise<UpdateSetting> => mapSetting(await api.get<LiveSetting>('/api/ops/update-setting'))

export const saveUpdateSetting = async (auto: boolean): Promise<UpdateSetting> =>
  mapSetting(await api.put<LiveSetting>('/api/ops/update-setting', { auto }))

/** POST /api/ops/update-check: ask GitHub now (downloads nothing). */
export const checkForUpdate = async (): Promise<UpdateCheck> => mapCheck(await api.post<LiveCheck>('/api/ops/update-check'))

export const UPDATE_REFUSED: Partial<Record<number, string>> = {
  409: 'Update check is not available while the app runs offline.',
}
