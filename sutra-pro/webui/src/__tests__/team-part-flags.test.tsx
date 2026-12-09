import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { mapPart } from '../api/teamRun'
import type { StudioPart } from '../api/teamRun'
import { PagePreview } from '../screens/team/PagePreview'
import { PartCard } from '../screens/team/PartCard'
import { freshlyDone, isSettled } from '../screens/team/phase'
import teamCss from '../styles/team.css?raw'

/* A part the engine calls done is not always a clean finish: one with a planned real run is "built, waiting for its real run" until that run passes
 * (D597), and one whose last checks failed is "checks failed", in amber (D598). The engine keeps the status `done`; the card says the rest in words,
 * not a colour alone, and never with a check mark. */

afterEach(cleanup)

const wire = (o: Record<string, unknown> = {}) => ({ sec: 's', name: 'Digest', doc: 'site', kind: 'writer', person: 'mira', st: 'done', fixing: false, fixes: 0, workflows: ['W-1'], ...o })
const chip = (part: StudioPart) => {
  const { container } = render(<PartCard part={part} index={1} waiting={false} onOpen={() => {}} />)
  return container.querySelector('.team-state') as HTMLElement
}

describe('mapPart carries the flags the engine stamps', () => {
  it('checks_failed true becomes checksFailed; an older run, or anything but true, adds nothing', () => {
    expect(mapPart(wire({ checks_failed: true }))?.checksFailed).toBe(true)
    expect(mapPart(wire({ checks_failed: false }))).not.toHaveProperty('checksFailed')
    expect(mapPart(wire())).not.toHaveProperty('checksFailed')
    expect(mapPart(wire({ checks_failed: ['W-1.a1'] }))).not.toHaveProperty('checksFailed')
  })

  it('awaiting_real_run true becomes awaitingRealRun; an older run, or false, adds nothing', () => {
    expect(mapPart(wire({ awaiting_real_run: true }))?.awaitingRealRun).toBe(true)
    expect(mapPart(wire({ awaiting_real_run: false }))).not.toHaveProperty('awaitingRealRun')
    expect(mapPart(wire())).not.toHaveProperty('awaitingRealRun')
    expect(mapPart(wire({ awaiting_real_run: 'yes' }))).not.toHaveProperty('awaitingRealRun')
  })
})

describe('the part chip', () => {
  it('a done part with no flag says Done with its check mark, as before', () => {
    const c = chip(mapPart(wire()) as StudioPart)
    expect(c.textContent).toBe('✓ Done')
    expect(c.getAttribute('data-st')).toBe('done')
    expect(c.hasAttribute('data-flag')).toBe(false)
  })

  it('a done part that waits for its real run says so, with no check mark', () => {
    const c = chip(mapPart(wire({ awaiting_real_run: true })) as StudioPart)
    expect(c.textContent).toBe('Built, waiting for its real run')
    expect(c.textContent).not.toContain('✓')
    expect(c.getAttribute('data-flag')).toBe('awaiting_real_run')
    expect(c.getAttribute('title')).toBe('Built. It waits for its real run on your own files.')
  })

  it('a done part whose checks failed says so, in amber words, with no check mark', () => {
    const c = chip(mapPart(wire({ checks_failed: true })) as StudioPart)
    expect(c.textContent).toBe('Checks failed')
    expect(c.getAttribute('data-flag')).toBe('checks_failed')
    expect(c.getAttribute('title')).toBe('Built, but its checks did not pass.')
  })

  it('a part with both flags is told by its failed checks', () => {
    const c = chip(mapPart(wire({ checks_failed: true, awaiting_real_run: true })) as StudioPart)
    expect(c.textContent).toBe('Checks failed')
    expect(c.getAttribute('data-flag')).toBe('checks_failed')
  })

  it('the flag changes only a done part: a part still being made says what it was saying', () => {
    expect(chip(mapPart(wire({ st: 'doing', awaiting_real_run: true, checks_failed: true })) as StudioPart).textContent).toBe('Working')
    expect(chip(mapPart(wire({ st: 'next', awaiting_real_run: true })) as StudioPart).hasAttribute('data-flag')).toBe(false)
  })
})

describe('its style', () => {
  it('the flag has its own rule after the done rule, so it wins', () => {
    const done = teamCss.indexOf(".team-state[data-st='done']")
    const flag = teamCss.indexOf(".team-state[data-flag='awaiting_real_run']")
    const failed = teamCss.indexOf(".team-state[data-flag='checks_failed']")
    expect(done).toBeGreaterThan(-1)
    expect(flag).toBeGreaterThan(done)
    expect(failed).toBeGreaterThan(done)
    expect(teamCss.slice(failed, teamCss.indexOf('}', failed))).toContain('var(--amber)')      // amber, never the green of Done
  })
})

/* D614: one rule for "settled". The server counts a flagged part out of `done` (`j2_studio.UNSETTLED`), so every count and every "just finished" in the
 * page counts the same way and never disagrees with the header. */
describe('one rule for settled', () => {
  const part = (o: Record<string, unknown> = {}) => mapPart(wire(o)) as StudioPart

  it('is done and not flagged', () => {
    expect(isSettled(part())).toBe(true)
    expect(isSettled(part({ awaiting_real_run: true }))).toBe(false)
    expect(isSettled(part({ checks_failed: true }))).toBe(false)
    expect(isSettled(part({ st: 'doing' }))).toBe(false)
  })

  it('agrees with the chip: a part wears a flag exactly when it is done and not settled', () => {
    for (const o of [{}, { awaiting_real_run: true }, { checks_failed: true }, { st: 'doing', checks_failed: true }, { st: 'next' }]) {
      const p = part(o)
      expect(isSettled(p)).toBe(p.st === 'done' && chip(p).getAttribute('data-flag') === null)
    }
  })

  it('a flagged part is not announced as just finished', () => {
    const parts = [part({ sec: 'a' }), part({ sec: 'b', checks_failed: true }), part({ sec: 'c', awaiting_real_run: true }), part({ sec: 'd' })]
    expect(freshlyDone(new Set<string>(), parts).map((p) => p.sec)).toEqual(['a', 'd'])
  })

  it('the page plan counts only settled parts as made', () => {
    const parts = [part({ sec: 'a' }), part({ sec: 'b', checks_failed: true }), part({ sec: 'c', awaiting_real_run: true })]
    const { container } = render(<PagePreview dept="web" run={undefined} parts={parts} list={null} live={false} waiting={false} />)
    expect(container.textContent).toContain('1 of 3 made')
  })
})

/* The review of 0.17.4 (lens ui): the flag was read by the part card and the counters only. The plan rail's tick, the drawer's state words, the records'
 * ticks and the activity list's tick said "finished" for the same part. They all read the one rule (`isSettled`, D614), which the server decides once per part
 * (`settled`): a flag added on the server needs no edit here. */
describe('every surface of the team page reads the one rule', () => {
  const part = (o: Record<string, unknown> = {}) => mapPart(wire(o)) as StudioPart

  it('the server decides: settled wins over the two flag names, and an older run (no settled) is read by the flags', () => {
    expect(isSettled(part({ settled: true }))).toBe(true)
    expect(isSettled(part({ settled: false }))).toBe(false)
    expect(isSettled(part({ settled: false, st: 'done' }))).toBe(false)
    expect(isSettled(part({ settled: 'yes' }))).toBe(true) // not a boolean: ignored, the flags decide
    expect(isSettled(part({ checks_failed: true }))).toBe(false)
  })

  it('a flag this page has no words for yet is still not finished: "Not finished", no tick', () => {
    const c = chip(part({ settled: false }))
    expect(c.textContent).toBe('Not finished')
    expect(c.getAttribute('data-flag')).toBe('unsettled')
    expect(c.textContent).not.toContain('✓')
  })
})
