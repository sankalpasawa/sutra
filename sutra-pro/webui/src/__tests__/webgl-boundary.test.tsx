/** A picture that could not be drawn says so over what stands in its place, and is drawn again when the owner asks. */
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { NestList } from '../three/nest/NestList'
import type { NestCircle } from '../three/nest/circle'
import { WebGLBoundary } from '../three/WebGLBoundary'

const one = (id: string, over: Partial<NestCircle> = {}): NestCircle => ({ id, name: id, tag: '', state: 'done', word: 'ready', done: 0, total: 1, files: 0, fileWord: '', kids: [], ...over })
const tree = one('Company', { word: '2 teams', done: 1, total: 2, kids: [one('Shop', { news: true }), one('Card', { state: 'next', word: 'waits' })] })

describe('a picture that could not be drawn', () => {
  it('has a line over the list, and a press draws it again', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const shown = vi.fn()
    let works = false
    const Picture = (): JSX.Element => {
      if (!works) throw new Error('the picture was taken away by the graphics card')
      return <p>The circles</p>
    }
    render(
      <WebGLBoundary fallback={<NestList tree={tree} at="Company" onStep={() => {}} onShown={shown} />}>
        <Picture />
      </WebGLBoundary>,
    )
    expect(screen.getByRole('status')).toHaveTextContent('The picture could not be drawn.')
    expect(screen.getByRole('button', { name: /Company/ })).toHaveTextContent('1 of 2 done')
    expect(screen.getByRole('button', { name: /Shop/ })).toHaveTextContent('Shop, a message you have not read')
    expect(shown).toHaveBeenLastCalledWith(true)
    works = true
    fireEvent.click(screen.getByRole('button', { name: 'Show it again' }))
    expect(screen.getByText('The circles')).toBeInTheDocument()
    expect(shown).toHaveBeenLastCalledWith(false)
    vi.restoreAllMocks()
  })
})
