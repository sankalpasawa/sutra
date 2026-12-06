import { describe, expect, it } from 'vitest'
import team from '../styles/team.css?raw'

/** TEAM-14. jsdom does not run media queries, so the phone dock's breakpoint is pinned on the stylesheet itself: the dock's Plan and
 *  Chat buttons are not drawn above 820px, and below it the plan is shut until the Plan button opens it. (The look is the layout
 *  audit's: `npm run test:layout` draws the team page at 768px.) */
const css = team.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')

/** The text between the braces of the first `@media (max-width: 820px) {` block that holds the dock. */
function phoneBlock(): string {
  const start = css.indexOf('@media (max-width: 820px) {')
  expect(start).toBeGreaterThan(-1)
  let depth = 0
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++
    if (css[i] === '}' && --depth === 0) return css.slice(css.indexOf('{', start) + 1, i)
  }
  throw new Error('the 820px block is not closed')
}

describe('the team page below 820px', () => {
  it('draws the dock buttons only inside the phone block', () => {
    expect(css).toMatch(/\.team-dock-btns \{ display: none; \}/)
    expect(phoneBlock()).toMatch(/\.team-dock-btns \{ display: flex;/)
  })

  it('shuts the plan there until the Plan button opens it', () => {
    expect(phoneBlock()).toMatch(/\.team-plan:not\(\.phone-open\) \{ display: none; \}/)
    expect(css.replace(phoneBlock(), '')).not.toMatch(/\.team-plan:not\(\.phone-open\)/)
  })
})
