import type { ReactElement } from 'react'
import { useAppearance } from '../../hooks/useAppearance'
import { AVATAR_STYLES } from '../../api/appearance'

const LABEL: Record<string, string> = { classic: 'Classic', illustrated: 'Illustrated' }
const BLURB: Record<string, string> = {
  classic: 'The simple faces Sutra Pro has always drawn.',
  illustrated: 'Portrait artwork for each teammate.',
}

/** Team avatars › Appearance (the old Settings panel, avatars.js): pick the style the whole app draws teammates in.
 *  Kept by the server for this app profile (PUT /api/appearance) and applied to the page at once. Mount it on the
 *  Settings screen (see the integration snippet). */
export function AppearanceControl(): ReactElement {
  const { style, choose, saving, error } = useAppearance()
  return (
    <div className="appearance">
      <h3 className="bric">Team avatars</h3>
      <p className="appearance-sub">How Sutra Pro draws your five teammates. Kept for this app.</p>
      <div className="appearance-choices" role="radiogroup" aria-label="Team avatar style">
        {AVATAR_STYLES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={style === s}
            className={`appearance-choice${style === s ? ' sel' : ''}`}
            disabled={saving}
            onClick={() => choose(s)}
          >
            <span className={`appearance-swatch av-${s}`} aria-hidden="true" />
            <span className="appearance-name">{LABEL[s]}</span>
            <span className="appearance-blurb">{BLURB[s]}</span>
          </button>
        ))}
      </div>
      {error && (
        <p className="appearance-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
