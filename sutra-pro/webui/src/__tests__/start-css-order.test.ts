import home from '../styles/start-home.css?raw'
import live from '../styles/start-live.css?raw'
import screens from '../styles/screens.css?raw'

/** The output pick's hint is MUTED when it only informs and amber only for a real refusal. Both rules have the same
 *  specificity, so the later one in the bundle wins: they must live in ONE sheet, the plain one after the amber one. The
 *  hint was amber before because `.outpick-note-info` sat in start-live.css, which the bundle emits BEFORE start-home.css. */
const squash = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')

/** Index of the LAST rule whose selector list is exactly `selector`, or -1 (the last one is the one that wins a tie). */
function at(css: string, selector: string): number {
  const re = /([^{}]+)\{([^{}]*)\}/g
  const text = squash(css)
  let found = -1
  for (let m = re.exec(text); m; m = re.exec(text)) if (m[1].trim() === selector) found = m.index
  return found
}

describe('the output pick hint cascade', () => {
  it('defines .outpick-note-info in start-home.css, AFTER .outpick-note, and not in start-live.css', () => {
    const amber = at(home, '.outpick-note')
    const info = at(home, '.outpick-note-info')
    expect(amber).toBeGreaterThanOrEqual(0)
    expect(info).toBeGreaterThan(amber)
    expect(squash(home)).toMatch(/\.outpick-note-info \{ color: var\(--muted\); \}/)
    expect(squash(home)).toMatch(/\.outpick-note \{[^}]*color: var\(--amber\)/)
    expect(squash(live)).not.toContain('outpick-note')
  })
})

describe('the Start composer sheets carry no dead rules', () => {
  it.each(['.start-greet', '.np-title', '.tab-body', '.screen-scroll', '.composer-tools .hint'])('screens.css no longer defines %s', (sel) => {
    expect(squash(screens)).not.toContain(sel)
  })
})
