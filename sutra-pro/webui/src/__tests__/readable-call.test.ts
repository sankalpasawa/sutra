import { describe, expect, it } from 'vitest'
import { detailsOf, givenOf, messagesOf, readCall, replyOf, splitAddressee, triggerOf, who } from '../components/session/readableCall'

// Trimmed copies of real calls.jsonl rows (a Pulse run): the fields readableCall reads, nothing else.
const coordination = {
  fn: 'coordination',
  raw: '{"say": "@Priority W-5 Architecture is ready now: W-1 to W-4, its four dependencies, are all done."}',
  inputs: [
    ['charter', 'Pulse (Testlify): 30 done-when items'],
    ['ledger', 'budget 190/3011 used, 2821 left'],
  ],
  reply: {
    say: '@Priority W-5 Architecture is ready now: W-1 to W-4, its four dependencies, are all done.',
    rule: 'Run a workflow only when every dependency is done.',
    order: ['W-1', 'W-2', 'W-3', 'W-4', 'W-5'],
    ready_now: ['W-5'],
    holds: [{ id: 'W-6', missing: 'W-5 must be done' }],
    also: null,
    reason: 'Only W-5 has all its dependencies done.',
  },
}

const identity = {
  fn: 'identity',
  reply: {
    to_requester: "@Requester Understood: we'll finish with the Pulse tool as it is now.",
    to_agents: '@Audit The Requester chose to finish as it is. Record the final state.',
    decision: 'ship',
    next: 'Audit',
  },
}

const builder = {
  fn: 'W-15',
  reply: {
    say: 'Wrote HANDOFF.md with the nine required headings.',
    human_output: 'I wrote HANDOFF.md, a plain-language guide for running Pulse on Windows.',
    blocked: false,
    blocked_reason: null,
    item_status: [
      { item: 28, status: 'built', reason: '' },
      { item: 29, status: 'built', reason: '' },
    ],
    next: 'Coordination',
  },
}

const audit = {
  fn: 'audit',
  reply: {
    say: '@Identity Not workable yet.',
    findings: [
      { id: 'F-1', verdict: 'PASS' },
      { id: 'F-2', verdict: 'BLOCKED_BY_EVIDENCE' },
      { id: 'F-3', verdict: 'PASS' },
      { id: 'F-4', verdict: 'NEEDS_REVISION' },
    ],
    check: { type: 'test-passed', target: 'tests/test_adapters.py' },
  },
}

describe('replyOf: where the reply object comes from', () => {
  it("takes the engine's own parsed reply first", () => {
    expect(replyOf(coordination)?.ready_now).toEqual(['W-5'])
  })
  it('finds the JSON in a raw reply that has prose before it', () => {
    expect(replyOf({ raw: 'The folder is empty, so this is a fresh build.\n\n{"say": "Fresh build."}' })).toEqual({ say: 'Fresh build.' })
  })
  it('finds the JSON inside a ```json fence', () => {
    expect(replyOf({ raw: '```json\n{"say": "Wrote specs/data_model.md."}\n```' })).toEqual({ say: 'Wrote specs/data_model.md.' })
  })
  it('gives null for text with no JSON object, and for broken JSON', () => {
    expect(replyOf({ raw: 'I fixed what I think was the failing check.' })).toBeNull()
    expect(replyOf({ raw: '{"say": "cut off' })).toBeNull()
  })
})

describe('splitAddressee: "@Name" at the start is who the text is for', () => {
  it('takes the name and leaves the rest', () => {
    expect(splitAddressee('@Priority W-5 is ready.')).toEqual({ to: 'Priority', text: 'W-5 is ready.' })
  })
  it('reads "@W-4 Builder" as W-4', () => {
    expect(splitAddressee('@W-4 Builder Envelope check for W-4: within limits.')).toEqual({ to: 'W-4', text: 'Envelope check for W-4: within limits.' })
  })
  it('calls the Requester "You"', () => {
    expect(splitAddressee('@Requester Stopped: budget reached.')).toEqual({ to: 'You', text: 'Stopped: budget reached.' })
  })
  it('leaves text without a leading @ alone, and a mention in the middle too', () => {
    expect(splitAddressee('Agreed. @Adaptation has the list.')).toEqual({ to: null, text: 'Agreed. @Adaptation has the list.' })
  })
})

describe('messagesOf: the messages of one call', () => {
  it('Identity: one message to you and one to the team, in that order', () => {
    expect(messagesOf(identity.reply)).toEqual([
      { to: 'You', text: "Understood: we'll finish with the Pulse tool as it is now." },
      { to: 'Audit', text: 'The Requester chose to finish as it is. Record the final state.' },
    ])
  })
  it("a builder: its words for a person are the message, not its words to the team", () => {
    expect(messagesOf(builder.reply)).toEqual([{ to: 'You', text: 'I wrote HANDOFF.md, a plain-language guide for running Pulse on Windows.' }])
  })
  it('a say without "@Name" is for the agent in `next`', () => {
    expect(messagesOf({ say: 'Wrote the rule.', next: 'Coordination' })).toEqual([{ to: 'Coordination', text: 'Wrote the rule.' }])
  })
  it('an empty say makes no message', () => {
    expect(messagesOf({ say: '', also: null })).toEqual([])
  })
})

describe('detailsOf: the labelled facts of a reply', () => {
  it('Coordination: what is ready, what waits and on what, the order, the rule and why; empty fields are left out', () => {
    expect(detailsOf(coordination.reply)).toEqual([
      { label: 'Ready now', value: 'W-5' },
      { label: 'Waiting', value: 'W-6: W-5 must be done' },
      { label: 'Run order', value: 'W-1, W-2, W-3, W-4, W-5' },
      { label: 'Rule it followed', value: 'Run a workflow only when every dependency is done.' },
      { label: 'Why', value: 'Only W-5 has all its dependencies done.' },
    ])
  })
  it("a builder: its checklist counted, not blocked, and its words to the team kept as a detail", () => {
    expect(detailsOf(builder.reply)).toEqual([
      { label: 'Checklist items', value: '2 built' },
      { label: 'Told the team', value: 'Wrote HANDOFF.md with the nine required headings.' },
    ])
  })
  it("Audit: findings counted in plain words, and the new check it gave", () => {
    expect(detailsOf(audit.reply)).toEqual([
      { label: 'Findings', value: "2 passed, 1 couldn't be checked, 1 need work" },
      { label: 'New check', value: 'Test-passed: tests/test_adapters.py' },
    ])
  })
  it('a blocked builder says why', () => {
    expect(detailsOf({ blocked: true, blocked_reason: 'The shell is disabled.' })).toEqual([{ label: 'Blocked', value: 'The shell is disabled.' }])
  })
  it('Priority: GRANT reads Granted', () => {
    expect(detailsOf({ decision: 'GRANT' })).toEqual([{ label: 'Decision', value: 'Granted' }])
  })
})

describe('givenOf: what the call was given, instead of the STATE prompt', () => {
  it("turns the engine's [label, text] pairs into lines, the ledger called Budget", () => {
    expect(givenOf(coordination)).toEqual([
      { label: 'Charter', value: 'Pulse (Testlify): 30 done-when items' },
      { label: 'Budget', value: '190/3011 used, 2821 left' },
    ])
  })
  it('keeps the first line of a value and drops a line that holds JSON', () => {
    const row = {
      inputs: [
        ['charter', 'Pulse (Testlify): 30 done-when items\nSecond line'],
        ['proposal', 'ON THE TABLE: [{"id": "eu-rule", "name": "EU data-access rule"}]'],
      ],
    }
    expect(givenOf(row)).toEqual([{ label: 'Charter', value: 'Pulse (Testlify): 30 done-when items' }])
  })
  it('leaves out the task (it is the prompt itself), counts a list of step states and cuts at the first ";"', () => {
    const row = {
      inputs: [
        ['task', 'YOU ARE W-16 Builder, the agent for one registered workflow.'],
        ['workflows', '18 registered: W-1 done, W-2 done, W-16 running, W-17 running, W-18 held'],
        ['findings', 'audit of v19: 20/30 pass; F-2 BLOCKED_BY_EVIDENCE; F-8 BLOCKED_BY_EVIDENCE'],
      ],
    }
    expect(givenOf(row)).toEqual([
      { label: 'Workflows', value: '18 registered (2 done, 2 running, 1 held)' },
      { label: 'Findings', value: 'audit of v19: 20/30 pass' },
    ])
  })
  it('gives nothing when the row has no inputs', () => {
    expect(givenOf({ fn: 'audit' })).toEqual([])
  })
})

describe('readCall: one call, readable', () => {
  it('puts the three parts together', () => {
    const c = readCall(coordination)
    expect(c.parsed).toBe(true)
    expect(c.messages).toEqual([{ to: 'Priority', text: 'W-5 Architecture is ready now: W-1 to W-4, its four dependencies, are all done.' }])
    expect(c.details.map((d) => d.label)).toEqual(['Ready now', 'Waiting', 'Run order', 'Rule it followed', 'Why'])
    expect(c.given).toHaveLength(2)
  })
  it('with no structured reply, the raw text is the one message and parsed is false: nothing is hidden', () => {
    expect(readCall({ raw: 'I fixed what I think was the failing check.' })).toEqual({
      from: '',
      trigger: null,
      messages: [{ to: null, text: 'I fixed what I think was the failing check.' }],
      details: [],
      given: [],
      parsed: false,
    })
  })
  it('never throws on an odd row', () => {
    const empty = { from: '', trigger: null, messages: [], details: [], given: [], parsed: false }
    expect(readCall(null)).toEqual(empty)
    expect(readCall({ reply: 'not an object', raw: 42 })).toEqual(empty)
  })
})

describe('who: the name the app shows for a role', () => {
  it('a person by their name, a backstage agent by its plain name, both with the agent after it', () => {
    expect(who('identity')).toBe('Asha (Identity)')
    expect(who('Audit')).toBe('Nora (Audit)')
    expect(who('adaptation')).toBe('Planner (Adaptation)')
    expect(who('Priority')).toBe('Budget lead (Priority)')
    expect(who('coordination')).toBe('Scheduler (Coordination)')
  })
  it('the Requester is You, a builder is its step, anything else as written', () => {
    expect(who('Requester (you)')).toBe('You')
    expect(who('You')).toBe('You')
    expect(who('W-14 Builder')).toBe('W-14')
    expect(who('System')).toBe('System')
  })
})

describe('triggerOf: what woke the agent, from its own prompt', () => {
  const STATE = 'STATE:\n{"charter": {}}\n\nCHAT:\n'
  it('a function agent: the last chat message before YOUR TURN, with who wrote it and who it is for', () => {
    const prompt =
      STATE +
      '[187] Identity: @Requester Keep going, or finish?\n[188] Coordination: @Priority W-14 is ready now.\nHOLD W-15: W-14 must be done\n\nYOUR TURN:\nRULES...'
    expect(triggerOf({ prompt })).toEqual({
      kind: 'chat',
      from: 'Coordination',
      to: 'Priority',
      title: '',
      text: 'W-14 is ready now.\nHOLD W-15: W-14 must be done',
    })
  })
  it("the Requester's answer", () => {
    const t = triggerOf({ prompt: STATE + '[188] Requester (you): Option 3\n\nYOUR TURN:\nYOU ASKED THE REQUESTER: [...]' })
    expect(t?.from).toBe('Requester (you)')
    expect(t?.text).toBe('Option 3')
  })
  it("a builder's first try: its task's name and purpose", () => {
    const prompt =
      'STATE:\n{}\n\nYOUR TURN:\nYOU ARE W-14 Builder, the agent for one registered workflow.\nYOUR WORKFLOW: {"id": "W-14", "name": "Chosen settings explained", "purpose": "config/chosen_settings.md does not exist (F-17)."}\nRULES'
    expect(triggerOf({ prompt })).toEqual({
      kind: 'task',
      from: null,
      to: null,
      title: 'Chosen settings explained',
      text: 'config/chosen_settings.md does not exist (F-17).',
    })
  })
  it("a builder's retry: which try it is and the first check that failed", () => {
    const prompt =
      'STATE:\n{}\n\nYOUR TURN:\nATTEMPT 3 OF 3. THESE CHECKS FAILED ON YOUR LAST ATTEMPT:\n- review exists (file-exists output/review.html, expect True): not found\n- tests pass: exited 1\n'
    expect(triggerOf({ prompt })).toEqual({
      kind: 'retry',
      from: null,
      to: null,
      title: 'Try 3 of 3',
      text: 'The last try failed: review exists (file-exists output/review.html, expect True): not found',
    })
  })
  it('nothing when the prompt has no YOUR TURN', () => {
    expect(triggerOf({ prompt: 'What does the client want?' })).toBeNull()
    expect(triggerOf(null)).toBeNull()
  })
})
