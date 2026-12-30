/** The card of every question (components/ask/Question): what counts as the answer, and that no typed word is lost. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Question } from '../components/ask/Question'
import { emptyBox } from '../lib/keptRequest'

const onAnswer = vi.fn()
beforeEach(() => void render(<Question box="ask-1" big q="Which look?" own="Or type your own answer" options={[{ label: 'Clean', suggested: true }, { label: 'Warm' }]} onAnswer={onAnswer} />))
afterEach(() => {
  cleanup()
  emptyBox()
  onAnswer.mockClear()
})
const words = (): HTMLTextAreaElement => screen.getByRole('textbox', { name: 'Or type your own answer' })
const option = (name: RegExp): HTMLElement => screen.getByRole('radio', { name })
const type = (value: string): void => void fireEvent.change(words(), { target: { value } })
const answer = (): void => void fireEvent.click(screen.getByRole('button', { name: 'Answer' }))
const MINE = 'The second, with the logo at the left'

it('an option that is pressed after words were typed counts, and the words stay in the box', () => {
  type(MINE)
  expect(option(/Clean/)).not.toBeChecked()
  fireEvent.click(option(/Warm/))
  expect(option(/Warm/)).toBeChecked()
  expect(words()).toHaveValue(MINE)
  answer()
  expect(onAnswer.mock.calls).toEqual([[{ index: 1 }]])
})

it('the same with a number key, from outside the box', () => {
  type(MINE)
  fireEvent.keyDown(document.body, { key: '2' })
  expect(option(/Warm/)).toBeChecked()
  expect(words()).toHaveValue(MINE)
})

it.each([
  ['a press into the box', () => fireEvent.click(words())],
  ['one letter more', () => type(`${MINE}.`)],
])('%s makes the words count again', (_, back) => {
  type(MINE)
  fireEvent.click(option(/Warm/))
  back()
  expect(option(/Warm/)).not.toBeChecked()
  answer()
  expect(onAnswer.mock.calls).toEqual([[{ text: words().value }]])
})

it('Enter in a box that does not count makes the words count again and sends nothing; the next Enter sends them', () => {
  type(MINE)
  fireEvent.click(option(/Warm/))
  words().focus()
  expect(option(/Warm/)).toBeChecked()
  fireEvent.keyDown(words(), { key: 'Enter' })
  expect(onAnswer).not.toHaveBeenCalled()
  expect(option(/Warm/)).not.toBeChecked()
  expect(words()).not.toHaveAttribute('data-aside')
  fireEvent.keyDown(words(), { key: 'Enter' })
  expect(onAnswer.mock.calls).toEqual([[{ text: MINE }]])
})
