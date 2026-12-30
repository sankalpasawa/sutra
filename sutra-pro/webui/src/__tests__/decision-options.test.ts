import { describe, expect, it } from 'vitest'
import { decisionOption } from '../screens/project/decisionOptions'

describe('decisionOption: what the engine marks inside an option', () => {
  it('a plain option has its words and nothing else', () => {
    expect(decisionOption('Use the blue theme')).toEqual({ label: 'Use the blue theme', note: '', recommended: false })
  })

  it('the engine\'s "(recommended)" mark is the highlight, and is not part of the words', () => {
    expect(decisionOption('No, it must run without it (recommended)')).toEqual({ label: 'No, it must run without it', note: '', recommended: true })
    expect(decisionOption('Leave it  (Recommended) ')).toEqual({ label: 'Leave it', note: '', recommended: true })
  })

  it('"(recommended)" in the middle of the words is the words', () => {
    expect(decisionOption('Pick the (recommended) one for later').recommended).toBe(false)
  })

  it('a budget raise says how much it adds, from the engine\'s own "[adds $Z]" tail', () => {
    expect(decisionOption('Add and keep going [adds $5]')).toEqual({ label: 'Add and keep going', note: 'Adds $5 to the budget', recommended: false })
    expect(decisionOption('Go up to $125 [adds $12.50]').note).toBe('Adds $12.50 to the budget')
    expect(decisionOption('Raise budget by $12.50 and go on [adds $12.50]').note).toBe('') // the label has said it
  })

  it('both marks, in either order', () => {
    expect(decisionOption('Keep going [adds $3] (recommended)')).toEqual({ label: 'Keep going', note: 'Adds $3 to the budget', recommended: true })
    expect(decisionOption('Keep going (recommended) [adds $3]')).toEqual({ label: 'Keep going', note: 'Adds $3 to the budget', recommended: true })
  })

  it('a note is drawn only when the wire has one: no tail, no note', () => {
    expect(decisionOption('Add $5 and keep going').note).toBe('')
  })
})
