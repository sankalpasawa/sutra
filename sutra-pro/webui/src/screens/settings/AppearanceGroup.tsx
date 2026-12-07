import type { ReactElement } from 'react'
import { AVATAR_LABEL, AVATAR_STYLES, saveAppearance } from '../../api/appearance'
import type { AvatarStyle } from '../../api/appearance'
import { failureWords } from '../../api/settings'
import { useAppearance, useWriter } from '../../hooks/useSettings'
import { setTheme, useTheme, type Theme } from '../../lib/theme'
import { START_STYLES, setStartStyle, useStartStyle } from '../../lib/startPrefs'
import { Group, LoadState, WriteLine } from './parts'
import { NEW_PROJECT_STYLES, setNewProjectStyle, useNewProjectStyle } from '../new/newProjectStyle'

const THEMES: { key: Theme; label: string }[] = [
  { key: 'system', label: 'System' },
  { key: 'light', label: 'Light' },
  { key: 'dark', label: 'Dark' },
]

/** The five team avatars (orchestrator/services team), with a disc hue and a compact silhouette for the illustrated
 *  style (the marks are a cut-down copy of avatars.js PEOPLE, self-contained so the preview needs no image asset). */
const PEOPLE: Array<{ key: string; name: string; disc: string; tone: string; mark: string }> = [
  {
    key: 'asha',
    name: 'Asha',
    disc: '#B3412E',
    tone: '#7c2a1d',
    mark: 'M10 51c3-5 9-8 17-10v-4c-5-3-8-8-8-13 0-4 2-8 5-10a6 6 0 1 1 9-6c7 0 13 5 13 13l4 6c1 1 0 3-2 3h-2c-1 6-4 9-8 9v3c7 2 13 5 16 10a30 30 0 0 1-44-1Z',
  },
  {
    key: 'mira',
    name: 'Mira',
    disc: '#93500E',
    tone: '#5f330a',
    mark: 'M5 50c5-5 11-6 15-8-6-3-8-8-7-14 0-8 4-15 10-19 8-5 18-4 24 2 5 5 6 11 5 18-1 5-1 10 3 14 6 6 4 13-2 17-4 2-9 1-12-1-6 2-18 1-25-2L5 50Z',
  },
  {
    key: 'kabir',
    name: 'Kabir',
    disc: '#3D5A80',
    tone: '#28405e',
    mark: 'M8 53c3-5 10-8 17-10v-5c-4-3-6-8-7-12l-2-2c-3-7 1-12 6-14 5-2 11-3 17-2 7 1 10 6 9 12l-2 7c-1 7-4 10-7 13v3c7 2 14 5 17 10-7 6-15 9-24 9s-17-3-24-9Z',
  },
  {
    key: 'dev',
    name: 'Dev',
    disc: '#2B4566',
    tone: '#1a2d45',
    mark: 'M7 52c3-5 10-8 18-10v-3c-3-2-5-5-6-8-4 0-7-3-7-7-2-3-1-7 2-9-1-4 2-8 6-8 2-4 7-5 11-3 3-3 8-2 11 1 5 0 8 4 8 7 4 2 5 5 4 9 1 3-1 7-4 8-1 6-4 10-9 12v2c7 2 13 5 16 9a32 32 0 0 1-50 0Z',
  },
  {
    key: 'nora',
    name: 'Nora',
    disc: '#2C6B45',
    tone: '#1b482e',
    mark: 'M7 52c4-6 9-8 18-10v-3H10l3-22c2-7 9-12 18-12 10 0 17 5 19 13l5 21H39v3c9 2 14 4 18 10a31 31 0 0 1-50 0Z',
  },
]

function Face({ style, person, size = 40 }: { style: AvatarStyle; person: (typeof PEOPLE)[number]; size?: number }): ReactElement {
  if (style === 'illustrated') {
    return (
      <svg className="av avill" width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={person.name}>
        <circle cx="32" cy="32" r="32" fill={person.disc} />
        <path fill={person.tone} d={person.mark} />
      </svg>
    )
  }
  return (
    <span className="avatar bric" style={{ background: person.disc, width: size, height: size, fontSize: Math.round(size * 0.42), borderRadius: Math.max(6, Math.round(size * 0.28)) }} role="img" aria-label={person.name}>
      {person.name[0]}
    </span>
  )
}

/** Appearance: the app theme and the team avatar style (classic faces, or the illustrated portraits Home and the team
 *  page draw). GET/PUT /api/appearance. The choice is kept by the server for this app profile, so it survives a
 *  restart; a small preview shows each style, like Home. */
export function AppearanceGroup(): ReactElement {
  const { theme } = useTheme()
  const startStyle = useStartStyle()
  const res = useAppearance()
  const w = useWriter()
  const data = res.state.status === 'ready' ? res.state.data : null
  const style = data?.avatars ?? 'classic'
  const newProject = useNewProjectStyle()

  const pick = (next: AvatarStyle): void => {
    if (next === style) return
    void w.run(
      async () => ({ avatars: await saveAppearance(next) }),
      (saved) => {
        res.replace(saved)
        try {
          document.documentElement.dataset.avatars = saved.avatars // Home and the team page follow on this page at once
        } catch {
          /* no document in a non-DOM test */
        }
        return `Saved. Team avatars are ${AVATAR_LABEL[saved.avatars].toLowerCase()}.`
      },
      (err) => failureWords(err, 'The avatar style could not be saved. Try again.'),
      'avatars',
    )
  }

  return (
    <Group id="appearance" title="Appearance">
      <h3 className="sg-sub sg-sub-first">Theme</h3>
      <div className="set-seg" role="group" aria-label="Theme">
        {THEMES.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`set-seg-btn ${theme === t.key ? 'on' : ''}`}
            aria-pressed={theme === t.key}
            onClick={() => setTheme(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <h3 className="sg-sub">Start screen</h3>
      <p className="sg-lede">How Home looks when you open Sutra. Kept in this browser, for you alone.</p>
      <div className="set-seg" role="group" aria-label="Start screen">
        {START_STYLES.map((s) => (
          <button
            key={s.key}
            type="button"
            className={`set-seg-btn ${startStyle === s.key ? 'on' : ''}`}
            aria-pressed={startStyle === s.key}
            onClick={() => setStartStyle(s.key)}
          >
            {s.label}
          </button>
        ))}
      </div>
      <p className="sg-lede" role="status">
        {START_STYLES.find((s) => s.key === startStyle)?.note}
      </p>

      <h3 className="sg-sub">Team avatars</h3>
      <p className="sg-lede">How the five teammates are drawn on Home, the team page and the live view.</p>
      <LoadState state={res.state} what="the avatar style" onRetry={() => void res.reload()} />
      {data && (
        <>
          <div className="set-seg" role="group" aria-label="Team avatars">
            {AVATAR_STYLES.map((s) => (
              <button key={s} type="button" className={`set-seg-btn ${style === s ? 'on' : ''}`} aria-pressed={style === s} disabled={w.busy} onClick={() => pick(s)}>
                {AVATAR_LABEL[s]}
              </button>
            ))}
          </div>
          <div className="set-avpreview" aria-label={`${AVATAR_LABEL[style]} avatars preview`}>
            {PEOPLE.map((p) => (
              <Face key={p.key} style={style} person={p} />
            ))}
          </div>
          <WriteLine note={w.note} target="avatars" />
        </>
      )}

      <h3 className="sg-sub">New project</h3>
      <p className="sg-lede">How New project asks: one form, or a conversation where Asha asks one question at a time. Kept in this browser only.</p>
      <div className="set-seg" role="group" aria-label="New project">
        {NEW_PROJECT_STYLES.map((s) => (
          <button
            key={s.key}
            type="button"
            className={`set-seg-btn ${newProject === s.key ? 'on' : ''}`}
            aria-pressed={newProject === s.key}
            onClick={() => setNewProjectStyle(s.key)}
          >
            {s.label}
          </button>
        ))}
      </div>
    </Group>
  )
}
