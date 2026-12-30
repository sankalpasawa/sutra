/** What a screen reader hears of the headline of a run. */
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Headline } from '../screens/team/run/Headline'
import type { Standing } from '../screens/team/run/standing'

it('the hidden line says the news once and does not keep a sentence that no longer holds', () => {
  const at = (kind: string, h1: string): Standing => ({ kind, h1, sub: '', word: '', badge: 'live', step: 1 }) as unknown as Standing
  const show = (s: Standing): JSX.Element => <Headline standing={s} words={null} usd={null} worked={null} />
  const { rerender } = render(show(at('stopped', 'The app was closed while it ran.')))
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  rerender(show(at('working', 'It goes on from where it stopped.')))
  expect(screen.getByRole('status')).toHaveTextContent('It goes on from where it stopped.')
  rerender(show(at('working', '2 builders are at work.')))
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  rerender(show(at('asks', 'Which colour?')))
  expect(screen.getByRole('status')).toHaveTextContent('Which colour?')
  rerender(show(at('asks', 'Which size?')))
  expect(screen.getByRole('status')).toHaveTextContent('Which size?')
})
