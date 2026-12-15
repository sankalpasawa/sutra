/** What the confirmation after Create may promise (N07-CONFIRM): only what the project's own settings say.
 *
 *    GET /api/engine/settings?dept=<id>  -> effective.{usd_budget, send_mode, decide_for_me}   engine/api/settings.py settings_view
 *    D452 (docs/DECISIONS.md): a planned real run goes without approval, so "nothing runs until you say yes" is never written.
 */
import { runPromiseLines, runPromisesOf, sutraFolder } from '../api/newProject'
import type { RunPromises } from '../api/newProject'

const all = (over: Partial<RunPromises> = {}): RunPromises => ({ usd: 20, send: 'dry-run', decideForMe: false, ...over })

describe('runPromisesOf: the three settings, each only when it is of the type the engine writes', () => {
  it('reads them from `effective`', () => {
    expect(runPromisesOf({ effective: { usd_budget: 20, send_mode: 'live', decide_for_me: true } })).toEqual({ usd: 20, send: 'live', decideForMe: true })
  })

  it('takes a number only when it is positive and finite, a mode only when it is one of the three, a flag only when it is a boolean', () => {
    expect(runPromisesOf({ effective: { usd_budget: 0, send_mode: 'maybe', decide_for_me: 'yes' } })).toEqual({ usd: null, send: null, decideForMe: null })
    expect(runPromisesOf({ effective: { usd_budget: '20', send_mode: null, decide_for_me: 1 } })).toEqual({ usd: null, send: null, decideForMe: null })
    expect(runPromisesOf({ effective: { usd_budget: Infinity } }).usd).toBeNull()
    expect(runPromisesOf({ effective: { usd_budget: -5 } }).usd).toBeNull()
  })

  it('says nothing for an answer that is not the settings body', () => {
    for (const raw of [null, undefined, 'x', 7, [], {}, { effective: null }, { effective: 'x' }]) {
      expect(runPromisesOf(raw)).toEqual({ usd: null, send: null, decideForMe: null })
    }
  })
})

describe('runPromiseLines: one sentence per setting that was read, in order', () => {
  it('dry-run, the team asks: the team budget, the question, drafts only', () => {
    expect(runPromiseLines(all(), null)).toEqual([
      'A run stays inside $20 (API price) and asks you before it goes over.',
      'When the team needs a decision or hits a limit, it asks you in Attention and waits.',
      'Emails Sutra writes are drafts: nothing is sent. A program a team builds asks you before it sends anything.',
    ])
  })

  it('the owner’s own amount on the Budget chip wins over the team budget', () => {
    expect(runPromiseLines(all(), 12.5)[0]).toBe('This request may use up to $12.50 (API price) and asks you before it goes over.')
    expect(runPromiseLines(all({ usd: null }), 12.5)[0]).toBe('This request may use up to $12.50 (API price) and asks you before it goes over.')
  })

  it('live sending and Decide for me are said as they are', () => {
    expect(runPromiseLines(all({ send: 'live', decideForMe: true }), null)).toEqual([
      'A run stays inside $20 (API price) and asks you before it goes over.',
      'Decide for me is on for this team: it answers its own questions with the suggested option.',
      'Emails a team writes are sent for real, because the locked setting send_mode is live.',
    ])
  })

  it('mock sending is not called a draft', () => {
    const lines = runPromiseLines(all({ send: 'mock' }), null)
    expect(lines[2]).toBe('Emails a team writes are not sent: send_mode is mock, which only records them.')
    expect(lines.join(' ')).not.toMatch(/drafts/)
  })

  it('a setting that could not be read adds no sentence, and none of the output ever promises an approval', () => {
    expect(runPromiseLines({ usd: null, send: null, decideForMe: null }, null)).toEqual([])
    expect(runPromiseLines(all({ usd: null }), null)).toHaveLength(2)
    for (const send of ['dry-run', 'mock', 'live'] as const) {
      for (const decideForMe of [true, false, null]) {
        expect(runPromiseLines({ usd: 20, send, decideForMe }, 5).join(' ')).not.toMatch(/nothing runs|until you say|approve/i)
      }
    }
  })
})

describe('sutraFolder: the folder the server makes for a project with none (team_admin.py:288-294)', () => {
  it('is ~/Documents/Sutra Pro/<name>, and from Documents on Windows', () => {
    expect(sutraFolder('  Pulse   pilot ', false)).toBe('~/Documents/Sutra Pro/Pulse pilot')
    expect(sutraFolder('Pulse', true)).toBe('Documents\\Sutra Pro\\Pulse')
  })

  it('is empty until a name is typed, so no placeholder is ever drawn', () => {
    expect(sutraFolder('', false)).toBe('')
    expect(sutraFolder('   ', true)).toBe('')
  })
})
