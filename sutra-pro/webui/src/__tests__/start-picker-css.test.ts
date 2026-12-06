import home from '../styles/start-home.css?raw'
import tray from '../styles/start-tray.css?raw'

/** "or pick a project" sits BESIDE the heading (a sibling), not inside it. It was sized `0.5em`, which resolved against the page
 *  text (14px) to 7px: a speck next to a 48px heading. Fixed pixel size, and a column so it sits centred under the heading. */
const squash = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')
const rule = (css: string, selector: string): string => {
  const re = /([^{}]+)\{([^{}]*)\}/g
  const text = squash(css)
  let body = ''
  for (let m = re.exec(text); m; m = re.exec(text)) if (m[1].trim() === selector) body = m[2]
  return body
}

describe('the Start heading and its project link', () => {
  it('.pp-into is a readable fixed pixel size (12px or more), never em or %', () => {
    const size = /font-size:\s*([\d.]+)(px|em|rem|%)/.exec(rule(home, '.pp-into'))
    expect(size).not.toBeNull()
    expect(size![2]).toBe('px')
    expect(Number(size![1])).toBeGreaterThanOrEqual(12)
  })

  it('.start-headwrap stacks the heading and the link in a centred column', () => {
    const body = rule(home, '.start-headwrap')
    expect(body).toMatch(/flex-direction:\s*column/)
    expect(body).toMatch(/align-items:\s*center/)
  })
})

/** The menu row's dot is the sidebar's `.dot`, an EMPTY inline span: inside a plain wrapper it has no width and is not drawn (seen on the served page).
 *  The wrapper must be a flex box, so the dot is a flex item and gets its 10px. */
describe('the project menu rows', () => {
  // mutation: delete `display: inline-flex` from .pp-dot -> the dot is an inline span with no size and this goes red
  it('hold the dot in a flex box that does not shrink', () => {
    const body = rule(home, '.pp-dot')
    expect(body).toMatch(/display:\s*inline-flex/)
    expect(body).toMatch(/flex:\s*none/)
  })

  // mutation: delete `min-width: 0` or the ellipsis from .pp-label -> a long project name pushes the row wider than the menu and this goes red
  it('clip a long name on one line instead of wrapping it under the dot', () => {
    const body = rule(home, '.pp-label')
    expect(body).toMatch(/min-width:\s*0/)
    expect(body).toMatch(/text-overflow:\s*ellipsis/)
    expect(body).toMatch(/white-space:\s*nowrap/)
  })
})

/** Asha's face takes its paint from `.team` (team.css), which is also the team page's layout: the one wrapper must lose that layout. */
describe('the Asha greeting', () => {
  // mutation: delete `height: auto` from .start-asha-face.team -> the face is as tall as the page (`.team` is height 100%) and this goes red
  it('keeps the face paint of .team but none of its page layout', () => {
    const body = rule(tray, '.start-asha-face.team')
    expect(body).toMatch(/height:\s*auto/)
    expect(body).toMatch(/overflow:\s*visible/)
    expect(body).toMatch(/padding:\s*0/)
  })
})
