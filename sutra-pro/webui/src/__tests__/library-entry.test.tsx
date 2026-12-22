import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { libraryRoute } from '../lib/routes'
import { entryOf, entryWords, isEntry, libraryEntry } from '../screens/library/libraryParams'
import { libraryPage, wireSkill } from '../test/fixtures/library'
import { mountLibrary, teardownLibrary, trail, where } from '../test/libraryKit'

/** A part's "Runs on" row links each skill its builder read to `/library?entry=<name>@<version>&tab=skills` (the routes.ts builder). The Library opens on
 *  that tab with the list narrowed to that name, the entry's card selected (and focused), and says so plainly when the entry is not there. */

afterEach(teardownLibrary)

const S = (qs: string) => `GET /api/vault/library?kind=skill${qs}`
const cards = () => Array.from(document.querySelectorAll<HTMLElement>('.grid > .card'))
const selected = () => cards().filter((c) => c.getAttribute('aria-current') === 'true')
const skillRows = (from: number, count: number) => Array.from({ length: count }, (_, i) => wireSkill(from + i, 1))

/** Two versions of one skill and a neighbour whose name only starts alike: what a search for "prd-problem" answers. */
const MATCHES = [
  wireSkill(1, 1, { title: 'prd-problem', version: 1 }),
  wireSkill(2, 1, { title: 'prd-problem', version: 2 }),
  wireSkill(3, 1, { title: 'prd-problem-extra', version: 2 }),
]

describe('the address is what the step\'s link builds', () => {
  it('libraryRoute: every tab, with and without an entry, keys in alphabetical order, values encoded', () => {
    expect(libraryRoute()).toBe('/library')
    expect(libraryRoute({ tab: 'skills' })).toBe('/library?tab=skills')
    expect(libraryRoute({ tab: 'catalog' })).toBe('/library?tab=catalog')
    expect(libraryRoute({ tab: 'rules' })).toBe('/library?tab=rules')
    expect(libraryRoute({ tab: 'skills', entry: 'prd-problem@2' })).toBe('/library?entry=prd-problem%402&tab=skills')
    expect(libraryRoute({ tab: 'skills', entry: 'Payments rules' })).toBe('/library?entry=Payments%20rules&tab=skills')
    expect(libraryRoute({ entry: 'a/b&c' })).toBe('/library?entry=a%2Fb%26c')
    expect(libraryRoute({ tab: 'skills', entry: '' })).toBe('/library?tab=skills')
  })

  it('libraryEntry writes name@version and the address reads it back; an @ inside a name stays in the name', () => {
    expect(libraryEntry('prd-problem', '2')).toBe('prd-problem@2')
    expect(libraryEntry('prd-problem', 12)).toBe('prd-problem@12')
    expect(libraryEntry('prd-problem', '')).toBe('prd-problem')
    expect(libraryEntry('prd-problem', null)).toBe('prd-problem')
    expect(libraryEntry('prd-problem', 'generic')).toBe('prd-problem')
    expect(libraryEntry('a@b', '3')).toBe('a@b@3')
    const read = (qs: string) => entryOf(new URLSearchParams(qs))
    expect(read('entry=prd-problem%402')).toEqual({ name: 'prd-problem', version: 2 })
    expect(read('entry=prd-problem')).toEqual({ name: 'prd-problem', version: null })
    expect(read('entry=a%40b%403')).toEqual({ name: 'a@b', version: 3 })
    expect(read('entry=a%40b')).toEqual({ name: 'a@b', version: null })
    expect(read('entry=prd%40two')).toEqual({ name: 'prd@two', version: null })
    expect(read('entry=')).toBeNull()
    expect(read('entry=%20%20')).toBeNull()
    expect(read('tab=skills')).toBeNull()
  })

  it('an item is the entry by its name and, when the address names one, its version', () => {
    const v2 = { name: 'prd-problem', version: 'v2' }
    expect(isEntry(v2, { name: 'prd-problem', version: 2 })).toBe(true)
    expect(isEntry(v2, { name: 'prd-problem', version: 1 })).toBe(false)
    expect(isEntry(v2, { name: 'prd-problem', version: null })).toBe(true)
    expect(isEntry(v2, { name: 'prd-problem-extra', version: null })).toBe(false)
    expect(isEntry({ name: 'x', version: null }, { name: 'x', version: 2 })).toBe(false)
    expect(isEntry(v2, null)).toBe(false)
    expect(entryWords({ name: 'prd-problem', version: 2 })).toBe('prd-problem v2')
    expect(entryWords({ name: 'prd-problem', version: null })).toBe('prd-problem')
  })
})

describe('the Library opens on the entry', () => {
  it('opens on the Skills tab, asks for the entry\'s name, shows it in the search box and selects exactly that version', async () => {
    const { net } = await mountLibrary(libraryRoute({ tab: 'skills', entry: libraryEntry('prd-problem', '2') }), {
      [S('&q=prd-problem&offset=0&limit=12')]: libraryPage('skill', MATCHES, 3, 0, 12),
    })
    await screen.findByText('prd-problem-extra')
    expect(net.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=skill&q=prd-problem&offset=0&limit=12' }])
    expect(screen.getByRole('tab', { name: 'Skills' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('searchbox', { name: 'Search skills' })).toHaveValue('prd-problem')
    expect(cards()).toHaveLength(3)
    const [only] = selected()
    expect(selected()).toHaveLength(1)
    expect(only).toHaveTextContent('prd-problem')
    expect(within(only).getByText('v2')).toBeInTheDocument()
    expect(cards()[0]).not.toHaveAttribute('aria-current') // the same name at v1 is not the entry
    expect(cards()[2]).not.toHaveAttribute('aria-current') // a name that only starts alike is not either
    await waitFor(() => expect(only).toHaveFocus())
    expect(where()).toBe('/library?entry=prd-problem%402&tab=skills')
    expect(screen.queryByText(/does not list|is not on this page/)).toBeNull()
  })

  it('an entry with no version selects every version of that name', async () => {
    await mountLibrary(libraryRoute({ tab: 'skills', entry: 'prd-problem' }), {
      [S('&q=prd-problem&offset=0&limit=12')]: libraryPage('skill', MATCHES, 3, 0, 12),
    })
    await screen.findByText('prd-problem-extra')
    expect(selected().map((c) => c.querySelector('.ver')?.textContent)).toEqual(['v1', 'v2'])
  })

  it('an entry the library does not list says so, in its own words, and selects nothing', async () => {
    await mountLibrary(libraryRoute({ tab: 'skills', entry: libraryEntry('prd-gone', 4) }), {
      [S('&q=prd-gone&offset=0&limit=12')]: libraryPage('skill', [], 0, 0, 12),
    })
    await screen.findByText('No skills match “prd-gone”. Try a shorter word, or clear the search.')
    expect(await screen.findByText('The library does not list “prd-gone v4”. A skill is listed only when an agent wrote it.')).toBeInTheDocument()
    expect(selected()).toHaveLength(0)
  })

  it('a version the list does not hold, next to others of that name, says so too', async () => {
    await mountLibrary(libraryRoute({ tab: 'skills', entry: libraryEntry('prd-problem', 9) }), {
      [S('&q=prd-problem&offset=0&limit=12')]: libraryPage('skill', MATCHES, 3, 0, 12),
    })
    await screen.findByText('prd-problem-extra')
    expect(await screen.findByText(/^The library does not list “prd-problem v9”/)).toBeInTheDocument()
    expect(selected()).toHaveLength(0)
  })

  it('an entry that may be on another page says that, never "not listed"', async () => {
    await mountLibrary(libraryRoute({ tab: 'skills', entry: libraryEntry('Skill', 9) }), {
      [S('&q=Skill&offset=0&limit=12')]: libraryPage('skill', skillRows(1, 12), 60, 0, 12),
    })
    await screen.findByText('Skill 1')
    expect(await screen.findByText('“Skill v9” is not on this page of the list. Go to the next page to look for it.')).toBeInTheDocument()
  })

  it('a search of the person\'s own leaves the entry: the address drops it and the list is theirs', async () => {
    const { net } = await mountLibrary(libraryRoute({ tab: 'skills', entry: libraryEntry('prd-problem', 2) }), {
      [S('&q=prd-problem&offset=0&limit=12')]: libraryPage('skill', MATCHES, 3, 0, 12),
      [S('&q=users&offset=0&limit=12')]: libraryPage('skill', [wireSkill(5, 1, { title: 'prd-users' })], 1, 0, 12),
    })
    await screen.findByText('prd-problem-extra')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search skills' }), { target: { value: 'users' } })
    await screen.findByText('prd-users')
    expect(where()).toBe('/library?tab=skills&q=users')
    expect(selected()).toHaveLength(0)
    expect(net.calls().at(-1)?.url).toBe('/api/vault/library?kind=skill&q=users&offset=0&limit=12')
    expect(trail()).toEqual(['POP /library?entry=prd-problem%402&tab=skills', 'REPLACE /library?tab=skills&q=users'])
  })

  it('clearing the search of an opened entry shows the whole list again, with nothing left of the entry', async () => {
    await mountLibrary(libraryRoute({ tab: 'skills', entry: libraryEntry('prd-problem', 2) }), {
      [S('&q=prd-problem&offset=0&limit=12')]: libraryPage('skill', MATCHES, 3, 0, 12),
      [S('&offset=0&limit=12')]: libraryPage('skill', skillRows(1, 5), 5, 0, 12),
    })
    await screen.findByText('prd-problem-extra')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search skills' }), { target: { value: '' } })
    await screen.findByText('Skill 1')
    expect(where()).toBe('/library?tab=skills')
    expect(selected()).toHaveLength(0)
  })

  it('another tab drops the entry', async () => {
    await mountLibrary(libraryRoute({ tab: 'skills', entry: libraryEntry('prd-problem', 2) }), {
      [S('&q=prd-problem&offset=0&limit=12')]: libraryPage('skill', MATCHES, 3, 0, 12),
      'GET /api/departments': [],
      'GET /api/needs-you': [],
    })
    await screen.findByText('prd-problem-extra')
    await waitFor(() => expect(selected()).toHaveLength(1))
    fireEvent.click(screen.getByRole('tab', { name: 'Rules' }))
    await waitFor(() => expect(where()).toBe('/library?tab=rules'))
  })

  it('an address with no entry selects nothing and asks the plain first page', async () => {
    const { net } = await mountLibrary('/library', { [S('&offset=0&limit=12')]: libraryPage('skill', skillRows(1, 3), 3, 0, 12) })
    await screen.findByText('Skill 1')
    expect(net.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=skill&offset=0&limit=12' }])
    expect(selected()).toHaveLength(0)
    expect(screen.queryByText(/does not list|is not on this page/)).toBeNull()
  })
})
