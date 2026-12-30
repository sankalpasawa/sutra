import { describe, expect, it } from 'vitest'
import { splitQuestion } from '../components/ask/splitQuestion'

/** The parts of a team's question on its card. The texts have the form that the engine gives them (`_ask_user`). */

describe('several questions', () => {
  const LIST = '\nPlease send these:\n1. Who is it for?\n2. What must it do?\nWith an example, please.\n3. Any rules?'
  const PARTS = ['Who is it for?', 'What must it do?\nWith an example, please.', 'Any rules?']

  it('stay a list, and what the team says before them is the headline', () => {
    expect(splitQuestion(`I need a few details first. If you have none yet, say so.${LIST}`)).toEqual({ q: 'I need a few details first.', why: 'If you have none yet, say so.', parts: PARTS })
  })
  it('get a headline that counts them when the words before them are too long for one, or missing', () => {
    const long = `It is written${', and tried'.repeat(16)}.`
    expect(splitQuestion(long + LIST)).toEqual({ q: 'The team has 3 questions.', why: long, parts: PARTS })
    expect(splitQuestion(LIST.trim())).toEqual({ q: 'The team has 3 questions.', why: '', parts: PARTS })
  })
})

describe('one question', () => {
  it('is the last sentence that asks, with the rest under it', () => {
    const list = 'Still not right (2):\n- the tests (failing)\n- the page'
    expect(splitQuestion(`The page is built. ${list}\nShould the team go on, or is it good as it is?`)).toEqual({ q: 'Should the team go on, or is it good as it is?', why: `The page is built. ${list}`, parts: [] })
  })
  it('may hold a numbered list: the question stays the headline, and the list stands whole under it', () => {
    const checks = 'Two checks still fail:\n1. the total of March is wrong\n2. the mail has no subject'
    expect(splitQuestion(`${checks}\nShould the team go on?`)).toEqual({ q: 'Should the team go on?', why: checks, parts: [] })
  })
  it('that is short stands as it is', () => {
    expect(splitQuestion(' Which look? ')).toEqual({ q: 'Which look?', why: '', parts: [] })
  })
})
