import { describe, expect, it } from 'vitest'
import { questionBody, questionOptions } from '../api/attention'
import { mapActivity } from '../api/agentStory'
import { answersIn } from '../components/chat/asked'
import { addressed, plainMessage, receiver } from '../lib/addressed'

const FLOWS = { 'W-3': 'Read the mail' }

describe('whom a message is for', () => {
  it.each([
    ['@Requester It is ready.', 'you', 'It is ready.'],
    ['@Requester, it is ready.', 'you', 'it is ready.'],
    ['@W-3 Builder Go ahead', 'W-3', 'Go ahead'],
    ['@Requester @Adaptation A-1: read it', 'adaptation', 'A-1: read it'],
    ['It is ready.', '', 'It is ready.'],
    ['@W-4.4 Builder: go ahead', 'W-4.4', 'go ahead'],
    ['@example.com is a domain', '', '@example.com is a domain'],
  ])('%s', (text, to, rest) => {
    expect(addressed(text)).toEqual({ to, text: rest })
  })
  it('the owner reads the names of the app', () => {
    expect(plainMessage('@Requester It is ready.')).toBe('It is ready.')
    expect(plainMessage('@W-3 Builder Go ahead', FLOWS)).toBe('To W3 Read the mail: Go ahead')
    expect(plainMessage('@W-9 Go ahead', FLOWS)).toBe('To W9: Go ahead')
    expect(plainMessage('@W-3.2.1 Builder: tell @W-3.1. Then stop.', FLOWS)).toBe('To W3.2.1: tell W3.1. Then stop.')
    expect(plainMessage('@Audit Please look, then tell @W-3 Builder and @Adaptation.', FLOWS)).toBe('To the Reviewer: Please look, then tell W3 Read the mail and the Planner.')
    expect(plainMessage("@Requester The Requester's answer came. The Requester has said it, so tell the Requester.")).toBe('Your answer came. You have said it, so tell you.')
    expect(plainMessage('Mail me@audit.example or run npx @audit-tool/x', FLOWS)).toContain('me@audit.example')
    expect(plainMessage('It is W-2.2.2 Offer a seat, after (W-12). See out/W-3.md, W-12.json and W-3/notes.', FLOWS)).toBe('It is W2.2.2 Offer a seat, after (W12). See out/W-3.md, W-12.json and W-3/notes.')
    expect([receiver('you'), receiver('')]).toEqual(['', ''])
  })
})

describe('a stored question and its answer', () => {
  const Q = '@Requester The money ran out.\nRaise it?\n   Option 1: Raise it by $5 [adds $5]\n   Option 2: Stop here (recommended)'
  const m = (id: string, role: 'user' | 'agent', text: string, kind: 'text' | 'question' = 'text') => ({ id, role, text, kind })
  it('is read without the address and without its choices', () => {
    expect(questionBody(Q)).toBe('The money ran out.\nRaise it?')
    expect(questionOptions(Q)).toEqual(['Raise it by $5 [adds $5]', 'Stop here (recommended)'])
    expect(questionOptions('Which colour?')).toEqual([])
  })
  it('marks the choice that was taken: by its number, or by its words', () => {
    const byNo = answersIn([m('q', 'agent', Q, 'question'), m('r', 'agent', 'A reminder'), m('u', 'user', 'Option 2')])
    expect(byNo.questions.get('q')).toMatchObject({ body: 'The money ran out.\nRaise it?', taken: 1 })
    expect(byNo.questions.get('q')!.options.map((o) => [o.label, o.note])).toEqual([['Raise it by $5', ''], ['Stop here', '']])
    expect(byNo.words.get('u')).toBe('Stop here')
    const byWords = answersIn([m('q', 'agent', Q, 'question'), m('u', 'user', 'stop here.')])
    expect([byWords.questions.get('q')!.taken, byWords.words.size]).toEqual([1, 0])
  })
  it('an answer that is only in the record of its run stays, also when a newer run has the page: each question has that of its own run', () => {
    const asked = 'Who is it for?', rows = [{ ...m('q', 'agent', asked, 'question'), said: 'Decide for me: typical choices.' }, m('r', 'agent', 'Thanks'), m('p', 'agent', asked, 'question')]
    const said = answersIn(rows, [{ question: asked, answer: 'For our guests' }]).questions
    expect([said.get('q')?.said, said.get('p')?.said]).toEqual(['Decide for me: typical choices.', 'For our guests'])
    expect(answersIn([{ ...m('q', 'agent', Q, 'question'), said: 'Stop here' }]).questions.get('q')).toMatchObject({ taken: 1 })
  })
  it('marks none while it is open, for an answer in other words, and for a number it never had; a later question is not answered by an earlier one', () => {
    for (const said of ['Neither', 'Option 7']) expect(answersIn([m('q', 'agent', Q, 'question'), m('u', 'user', said)]).questions.get('q')!.taken).toBe(-1)
    const two = answersIn([m('a', 'agent', Q, 'question'), m('b', 'agent', Q, 'question'), m('u', 'user', 'Option 1')])
    expect([two.questions.get('a')!.taken, two.questions.get('b')!.taken]).toEqual([-1, 0])
    const free = answersIn([m('a', 'agent', Q, 'question'), m('b', 'agent', 'Which colour?', 'question'), m('u', 'user', 'Option 1')])
    expect([free.questions.get('a')!.taken, free.words.size]).toEqual([-1, 0])
  })
})

describe('the messages in what one agent did, as the record writes them', () => {
  it('its own are its own, another one’s says whose, and one without a name says nothing', () => {
    const rows = mapActivity({ who: 'identity', events: [
      { kind: 'msg', t: '09:00', id: 1, msg: { who: 'identity', text: '@Audit Look' } },
      { kind: 'msg', t: '09:01', id: 2, msg: { who: 'audit', text: '@Identity Done' } },
      { kind: 'msg', t: '09:02', id: 3, msg: { text: 'Hm' } },
    ] })
    expect(rows.map((r) => [r.from, r.why, r.mark])).toEqual([['', '', 'dot'], ['audit', 'From audit', 'dot'], ['identity', '', 'check']])
  })
})
