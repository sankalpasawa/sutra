import type { ProjectRow } from '../api/project'
import { answeredWords, reasonWords, stopWords, textOf, toolWords } from '../lib/projectText'

describe('projectText — the owner’s words', () => {
  it('stopWords turns engine phrasing into the owner’s words', () => {
    expect(stopWords('Stopped: stopped by you', null)).toBe('You stopped it')
    expect(stopWords('waiting task x did not finish', null)).toBe('A team before it did not finish')
    expect(stopWords('cancelled: a step it needed did not finish', null)).toBe('A team before it did not finish')
    expect(stopWords('no step finished', null)).toBe('No team finished')
    expect(stopWords('stopped: this step ran out of time (limit: 5 hours of working time)', null)).toBe('This team ran out of time (limit: 5 hours of working time)')
    expect(stopWords('Stopped: budget reached (120 of 120)', null)).toBe('Its budget was reached')
    expect(stopWords('Not signed in to Claude. Please run /login', null)).toBe('The account was signed out')
    expect(stopWords('the kill switch file was written', null)).toBe('The kill switch was used')
    expect(stopWords('', null)).toBe('')
    // what the server has already put into words for a card of the company chat (orchestrator/stopwords.py) comes through as it is
    expect(stopWords('You stopped it', null)).toBe('You stopped it')
    expect(stopWords('The kill switch was used', null)).toBe('The kill switch was used')
    expect(stopWords('It was stopped before it finished', null)).toBe('It was stopped before it finished')
    expect(stopWords('It stopped: it found nothing to build for this request.', null)).toBe('It stopped: it found nothing to build for this request')
    expect(stopWords('The step before it did not finish', null)).toBe('A team before it did not finish')
  })

  it('the text of a program is never shown: it stays in the run report', () => {
    for (const raw of ['the team process stopped unexpectedly (exit code 1): Traceback (most recent call last): File "x.py", line 88, in main RuntimeError: rate_limit_error', 'KeyError: atoms']) expect(stopWords(raw, null)).toBe('Something went wrong')
  })

  it('toolWords reads a tool-use reason into a plain line', () => {
    expect(toolWords('run, 7 times')).toContain('ran commands')
    expect(toolWords('read report.md, 1 times')).toBe('A team read a project file, once')
    expect(toolWords('edit src/app.ts, 2 times')).toBe('A team wrote src/app.ts, 2 times')
  })

  it('reasonWords hides noise and maps gate/verdict rows', () => {
    expect(reasonWords({ seq: 1, at: '', action: 'node.spawned', reason: 'whatever' }, null)).toBe('')
    expect(reasonWords({ seq: 2, at: '', action: 'verdict.received', reason: 'changes' }, null)).toBe('asks for changes')
    expect(reasonWords({ seq: 3, at: '', action: 'gate.decided', reason: 'decided_by owner' }, null)).toBe('you answered')
  })

  it('what Decide for me answered is said like the question; an answer of a rule that is new here keeps the words of the server', () => {
    const says = (rule: string, project: Partial<ProjectRow> = {}): string => answeredWords({ seq: 1, at: '', node_id: 'n', decision: 'yes', rule, why: 'it is allowed' }, 'Look', { id: 'p', status: 'running', teams: 4, ...project })
    expect(says('estimate_within_ceiling')).toBe('Yes, the plan with 4 teams may begin. It has no budget.')
    expect(says('estimate_within_ceiling', { budget_usd: 12, caps: { usd_from_month: true } })).toBe('Yes, the plan with 4 teams may begin. It may use what was left of your month.')
    expect(says('estimate_within_ceiling', { budget_usd: 80 })).toBe('Yes, the plan with 4 teams may begin.')
    expect(says('tier_4_github')).toBe('Yes, Look may read GitHub with your login.')
    expect(says('scope_violation')).toBe('No, the work of Look is set aside. It changed files that no team was given.')
    expect(says('tier_9')).toBe('Yes. It is allowed.')
  })

  it('a hand-off names the files a step made, never the plumbing', () => {
    const body = { node_id: 'n1', status: 'done', files: [{ path: 'digest/reader.py' }, { path: 'events.jsonl' }], changes: ['digest/reader.py'] }
    const out = textOf(body)
    expect(out).toContain('handed in its work')
    expect(out).toContain('digest/reader.py')
    expect(out).not.toContain('events.jsonl')
    expect(out).toContain('changed 1 file')
  })

  it('textOf drops the engine’s own wording', () => {
    expect(textOf('The rubric says the atoms must pass')).toBe('')
    expect(textOf({ summary: 'Trim the digest to five lines.' })).toBe('Trim the digest to five lines.')
  })
})
