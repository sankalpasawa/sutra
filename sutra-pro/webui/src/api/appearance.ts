/** Appearance: the team avatar style the owner chose, kept by the server for this app profile so it survives a restart
 *  and a new port (the old app's Settings › Appearance, sutra_app/ui/static/js/avatars.js).
 *
 *  The contract (sutra_app/orchestrator/api/appearance.py, model AppearanceIn):
 *    GET /api/appearance              -> {version, avatars}   read, no token; "classic" when nothing was saved
 *    PUT /api/appearance  {avatars}   -> {version, avatars}   the token; "classic" | "illustrated" (422 on anything else)
 *  The page server also writes the chosen style into the boot block (boot.ts `avatars`), so the first paint is already in
 *  the right style, also on a new port. This module reads it, writes it, and puts it on <html data-avatars> — the one
 *  place CSS keys the avatar style off. */
import { ApiError, api } from './client'
import { BOOT } from './config'

export const AVATAR_STYLES = ['classic', 'illustrated'] as const
export type AvatarStyle = (typeof AVATAR_STYLES)[number]
export const DEFAULT_AVATAR_STYLE: AvatarStyle = 'classic'
export const AVATAR_LABEL: Record<AvatarStyle, string> = { classic: 'Classic', illustrated: 'Illustrated' }

/** The appearance as the Settings group reads it (a thin wrapper around the style). */
export interface Appearance {
  avatars: AvatarStyle
}
/** The raw `{version, avatars}` the server returns. */
export interface LiveAppearance {
  version?: number
  avatars?: string
}
/** The appearance object (Settings shape) from a raw server reply. */
export function mapAppearanceObject(raw: unknown): Appearance {
  return { avatars: mapAppearance(raw) }
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/** One of the two known styles, else the default (avatars.js valid()). */
export function asAvatarStyle(value: unknown): AvatarStyle {
  return value === 'illustrated' ? 'illustrated' : 'classic'
}

/** The style the boot block carries for the first paint (boot.ts `avatars`). */
export function bootAvatarStyle(): AvatarStyle {
  return asAvatarStyle(BOOT.avatars)
}

/** Put the style on <html data-avatars> — where the avatar CSS reads it (avatars.js setStyle()). A no-op off a document
 *  (tests without one). Returns what was applied. */
export function applyAvatarStyle(style: AvatarStyle, doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): AvatarStyle {
  const v = asAvatarStyle(style)
  if (doc?.documentElement) doc.documentElement.dataset.avatars = v
  return v
}

/* ---------------- reads and the one write ---------------- */

export function mapAppearance(raw: unknown): AvatarStyle {
  return asAvatarStyle(isObj(raw) ? raw.avatars : undefined)
}

/** GET /api/appearance (read: no token). The server's "classic" when nothing was saved or the file is damaged. */
export async function fetchAppearance(): Promise<AvatarStyle> {
  return mapAppearance(await api.get<unknown>('/api/appearance'))
}

/** PUT /api/appearance (write: api.put attaches the token). Resolves to the style the server kept. */
export async function saveAppearance(style: AvatarStyle): Promise<AvatarStyle> {
  return mapAppearance(await api.put<unknown>('/api/appearance', { avatars: asAvatarStyle(style) }))
}

/** Why the style could not be saved, in words. */
export function appearanceErrorWords(err: unknown): string {
  if (err instanceof ApiError && err.status === 401) return 'Sutra Pro did not accept the change from this window. Reload it and try again.'
  if (err instanceof ApiError) return 'Sutra Pro did not keep that choice. Try again.'
  return 'Sutra Pro could not be reached. Check that it is still open.'
}
