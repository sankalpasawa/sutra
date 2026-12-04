/** Appearance: the team avatar style of this app profile (classic | illustrated).
 *
 *    GET /api/appearance            -> {version, avatars}                sutra_app/orchestrator/api/appearance.py:39
 *    PUT /api/appearance {avatars}  -> {version, avatars}  (classic|illustrated; 422 on anything else)   api/appearance.py:43
 *
 *  The read needs no token; the write attaches X-Sutra-Token through `api` (client.ts). The page server also reads the
 *  same file into each page's boot block, so a page draws the chosen style on its first paint. */
import { api } from './client'

export type AvatarStyle = 'classic' | 'illustrated'
export const AVATAR_STYLES: AvatarStyle[] = ['classic', 'illustrated']
export const AVATAR_LABEL: Record<AvatarStyle, string> = { classic: 'Classic', illustrated: 'Illustrated' }

export interface Appearance {
  avatars: AvatarStyle
}

const isStyle = (v: unknown): v is AvatarStyle => v === 'classic' || v === 'illustrated'

/** `{version, avatars}` — anything but "illustrated" is read as "classic" (the server's own default). */
export interface LiveAppearance {
  version?: number
  avatars?: string
}
export function mapAppearance(raw: LiveAppearance): Appearance {
  return { avatars: isStyle(raw?.avatars) ? raw.avatars : 'classic' }
}

export const fetchAppearance = async (): Promise<Appearance> => mapAppearance(await api.get<LiveAppearance>('/api/appearance'))

export const saveAppearance = async (avatars: AvatarStyle): Promise<Appearance> =>
  mapAppearance(await api.put<LiveAppearance>('/api/appearance', { avatars }))
