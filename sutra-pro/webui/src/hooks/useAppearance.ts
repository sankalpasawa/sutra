import { useCallback, useEffect, useState } from 'react'
import { LIVE } from '../api/config'
import {
  appearanceErrorWords,
  applyAvatarStyle,
  bootAvatarStyle,
  fetchAppearance,
  saveAppearance,
} from '../api/appearance'
import type { AvatarStyle } from '../api/appearance'

export interface AppearanceView {
  /** The team avatar style now (optimistic while a save is on its way). */
  style: AvatarStyle
  /** Choose a style: shows at once, puts it on <html data-avatars>, and saves it (PUT /api/appearance). On a refusal the
   *  old style comes back and `error` says why. */
  choose: (style: AvatarStyle) => void
  saving: boolean
  error: string
}

/** The team avatar style of this app profile (GET/PUT /api/appearance). Served app: starts from the boot block (so the
 *  first paint is already right), confirms with the server, and writes the owner's choice through; applied to
 *  <html data-avatars> on every change, where the avatar CSS reads it. Vite dev / tests: starts from the boot default and
 *  keeps the choice in memory, applied the same way — nothing is sent. */
export function useAppearance(): AppearanceView {
  const [style, setStyle] = useState<AvatarStyle>(() => bootAvatarStyle())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // first paint already carries the boot style; keep <html> in step with it
  useEffect(() => {
    applyAvatarStyle(style)
    // only on mount: later changes are applied inside choose()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // confirm with the server once (it is the truth across ports); a failure keeps the boot style
  useEffect(() => {
    if (!LIVE) return
    let alive = true
    fetchAppearance()
      .then((kept) => {
        if (!alive) return
        setStyle(kept)
        applyAvatarStyle(kept)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const choose = useCallback(
    (next: AvatarStyle) => {
      setError('')
      setStyle((before) => {
        if (next === before) return before
        applyAvatarStyle(next)
        if (!LIVE) return next
        setSaving(true)
        saveAppearance(next)
          .then((kept) => {
            setStyle(kept)
            applyAvatarStyle(kept)
          })
          .catch((err: unknown) => {
            setError(appearanceErrorWords(err))
            setStyle(before)
            applyAvatarStyle(before)
          })
          .finally(() => setSaving(false))
        return next
      })
    },
    [],
  )

  return { style, choose, saving, error }
}
