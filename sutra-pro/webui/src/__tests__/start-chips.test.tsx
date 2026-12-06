import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { routeFetch, type Harness } from '../test/liveHarness'
import { startReads } from '../test/startKit'
import extras from '../styles/start-extras.css?raw'
import chips from '../styles/new-project-chips.css?raw'

/** S02-CHIP: each file chip on Start carries what the file weighs and a tile for what it is, exactly as New project's chip does: both
 *  mount components/FileChipMarks, so there is one chip, not two copies. The uploads are stubbed on the harness (POST
 *  /api/chats/cs_org/attachments); nothing here starts a run. */

let net: Harness
afterEach(() => {
  const stray = net.unmatched()
  net.restore()
  expect(stray).toEqual([])
})

function fileOf(name: string, bytes: number): File {
  const file = new File(['x'.repeat(bytes)], name)
  // jsdom's File has no arrayBuffer(); the app reads the bytes with it for the upload body
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new TextEncoder().encode('x'.repeat(bytes)).buffer })
  return file
}

describe('Start file chips', () => {
  it('show the size and the kind tile beside the name, in the order name, size, tile', async () => {
    net = routeFetch(
      startReads({
        'POST /api/chats/cs_org/attachments': ({ body }) => {
          const name = (JSON.parse(String(body)) as { name: string }).name
          return { id: 'a'.repeat(64), name, kind: 'pdf', size: 1 }
        },
      }),
    )
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    await screen.findByRole('option', { name: 'Website' })
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [fileOf('brief.pdf', 5), fileOf('shot.png', 2048), fileOf('notes.md', 3 * 1024 * 1024)] } })

    const marks = (name: string): string[] => {
      const chip = screen.getByText(name).closest('.file-chip')!
      return [chip.querySelector('.fc-name')!.textContent!, chip.querySelector('.fc-size')!.textContent!, chip.querySelector('.fc-tile')!.textContent!]
    }
    expect(marks('brief.pdf')).toEqual(['brief.pdf', '(5 B)', 'PDF'])
    expect(marks('shot.png')).toEqual(['shot.png', '(2.0 KB)', 'IMG'])
    expect(marks('notes.md')).toEqual(['notes.md', '(3.0 MB)', 'TXT'])
    expect(screen.getByText('brief.pdf').closest('.file-chip')!.querySelector('.fc-tile')).toHaveAttribute('aria-hidden', 'true')
    await waitFor(() => expect(screen.getByText('brief.pdf').closest('.file-chip')).toHaveClass('file-chip-ready'))
    expect(net.calls().filter((c) => c.method === 'POST').map((c) => c.url)).toEqual(Array(3).fill('/api/chats/cs_org/attachments'))
  })

  it('keep the marks after the upload is ready (the marks do not depend on the upload state)', async () => {
    net = routeFetch(startReads({ 'POST /api/chats/cs_org/attachments': { id: 'b'.repeat(64), name: 'deck.pdf', kind: 'pdf', size: 9 } }))
    render(
      <MemoryRouter>
        <StartScreen />
      </MemoryRouter>,
    )
    await screen.findByRole('option', { name: 'Website' })
    fireEvent.change(document.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [fileOf('deck.pdf', 9)] } })
    const chip = screen.getByText('deck.pdf').closest('.file-chip')!
    expect(chip).toHaveClass('file-chip-uploading')
    expect(chip.querySelector('.fc-size')).toHaveTextContent('(9 B)')
    await waitFor(() => expect(chip).toHaveClass('file-chip-ready'))
    expect(chip.querySelector('.fc-size')).toHaveTextContent('(9 B)')
    expect(chip.querySelector('.fc-tile')).toHaveTextContent('PDF')
  })
})

describe('the chip marks stylesheet', () => {
  const squash = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')

  it('is defined once, for every chip, in start-extras.css, and not again under .npf', () => {
    expect(squash(extras)).toContain('.file-chip .fc-size {')
    expect(squash(extras)).toContain('.file-chip .fc-tile {')
    expect(squash(extras)).toContain('.start .file-chip { max-width: 320px; }')
    expect(squash(chips)).not.toContain('.npf .file-chip .fc-size')
    expect(squash(chips)).not.toContain('.npf .file-chip .fc-tile')
  })
})
