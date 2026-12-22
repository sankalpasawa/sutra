import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { libraryRoute } from '../lib/routes'
import { entryOf, entryWords, isEntry, libraryEntry } from '../screens/library/libraryParams'
import { libraryPage, templateRows, wireSkill, wireTemplate } from '../test/fixtures/library'
import { mountLibrary, teardownLibrary, trail, where } from '../test/libraryKit'

/** A step's story links each library entry it used to `/library?entry=<name>@<version>&tab=templates` (the routes.ts builder). The Library opens on
 *  that tab with the list narrowed to that name, the entry's card selected (and focused), and says so plainly when the entry is not there. */

afterEach(teardownLibrary)

const T = (qs: string) => `GET /api/vault/library?kind=template${qs}`
const S = (qs: string) => `GET /api/vault/library?kind=skill${qs}`
const cards = () => Array.from(document.querySelectorAll<HTMLElement>('.grid > .card'))
const selected = () => cards().filter((c) => c.getAttribute('aria-current') === 'true')

/** Two versions of one template and a neighbour whose name only starts alike: what a search for "prd-problem" answers. */
const MATCHES = [
  wireTemplate(1, { title: 'prd-problem', version: 1 }),
  wireTemplate(2, { title: 'prd-problem', version: 2 }),
  wireTemplate(3, { title: 'prd-problem-extra', version: 2 }),
]

describe('the address is what the step\'s link builds', () => {
  it('libraryRoute: every tab, with and without an entry, keys in alphabetical order, values encoded', () => {
    expect(libraryRoute()).toBe('/library')
    expect(libraryRoute({ tab: 'templates' })).toBe('/library?tab=templates')
    expect(libraryRoute({ tab: 'skills' })).toBe('/library?tab=skills')
    expect(libraryRoute({ tab: 'catalog' })).toBe('/library?tab=catalog')
    expect(libraryRoute({ tab: 'rules' })).toBe('/library?tab=rules')
    expect(libraryRoute({ tab: 'templates', entry: 'prd-problem@2' })).toBe('/library?entry=prd-problem%402&tab=templates')
    expect(libraryRoute({ tab: 'skills', entry: 'Payments rules' })).toBe('/library?entry=Payments%20rules&tab=skills')
    expect(libraryRoute({ entry: 'a/b&c' })).toBe('/library?entry=a%2Fb%26c')
    expect(libraryRoute({ tab: 'templates', entry: '' })).toBe('/library?tab=templates')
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
    expect(read('tab=templates')).toBeNull()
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
  it('opens on the Templates tab, asks for the entry\'s name, shows it in the search box and selects exactly that version', async () => {
    const { net } = await mountLibrary(libraryRoute({ tab: 'templates', entry: libraryEntry('prd-problem', '2') }), {
      [T('&q=prd-problem&offset=0&limit=24')]: libraryPage('template', MATCHES, 3, 0, 24),
    })
    await screen.findByText('prd-problem-extra')
    expect(net.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=template&q=prd-problem&offset=0&limit=24' }])
    expect(screen.getByRole('tab', { name: 'Templates' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('searchbox', { name: 'Search templates' })).toHaveValue('prd-problem')
    expect(cards()).toHaveLength(3)
    const [only] = selected()
    expect(selected()).toHaveLength(1)
    expect(only).toHaveTextContent('prd-problem')
    expect(within(only).getByText('v2')).toBeInTheDocument()
    expect(cards()[0]).not.toHaveAttribute('aria-current') // the same name at v1 is not the entry
    expect(cards()[2]).not.toHaveAttribute('aria-current') // a name that only starts alike is not either
    await waitFor(() => expect(only).toHaveFocus())
    expect(where()).toBe('/library?entry=prd-problem%402&tab=templates')
    expect(screen.queryByText(/does not list|is not on this page/)).toBeNull()
  })

  it('an entry with no version selects every version of that name', async () => {
    await mountLibrary(libraryRoute({ tab: 'templates', entry: 'prd-problem' }), {
      [T('&q=prd-problem&offset=0&limit=24')]: libraryPage('template', MATCHES, 3, 0, 24),
    })
    await screen.findByText('prd-problem-extra')
    expect(selected().map((c) => c.querySelector('.ver')?.textContent)).toEqual(['v1', 'v2'])
  })

  it('an entry the library does not list says so, in its own words, and selects nothing', async () => {
    await mountLibrary(libraryRoute({ tab: 'templates', entry: libraryEntry('prd-gone', 4) }), {
      [T('&q=prd-gone&offset=0&limit=24')]: libraryPage('template', [], 0, 0, 24),
    })
    await screen.findByText('No templates match “prd-gone”. Try a shorter word, or clear the search.')
    expect(await screen.findByText('The library does not list “prd-gone v4”. A template made by a test run, or with no recorded maker, is never listed.')).toBeInTheDocument()
    expect(selected()).toHaveLength(0)
  })

  it('a version the list does not hold, next to others of that name, says so too', async () => {
    await mountLibrary(libraryRoute({ tab: 'templates', entry: libraryEntry('prd-problem', 9) }), {
      [T('&q=prd-problem&offset=0&limit=24')]: libraryPage('template', MATCHES, 3, 0, 24),
    })
    await screen.findByText('prd-problem-extra')
    expect(await screen.findByText(/^The library does not list “prd-problem v9”/)).toBeInTheDocument()
    expect(selected()).toHaveLength(0)
  })

  it('an entry that may be on another page says that, never "not listed"', async () => {
    await mountLibrary(libraryRoute({ tab: 'templates', entry: libraryEntry('Template', 9) }), {
      [T('&q=Template&offset=0&limit=24')]: libraryPage('template', templateRows(1, 24), 60, 0, 24),
    })
    await screen.findByText('Template 1')
    expect(await screen.findByText('“Template v9” is not on this page of the list. Go to the next page to look for it.')).toBeInTheDocument()
  })

  it('a search of the person\'s own leaves the entry: the address drops it and the list is theirs', async () => {
    const { net } = await mountLibrary(libraryRoute({ tab: 'templates', entry: libraryEntry('prd-problem', 2) }), {
      [T('&q=prd-problem&offset=0&limit=24')]: libraryPage('template', MATCHES, 3, 0, 24),
      [T('&q=users&offset=0&limit=24')]: libraryPage('template', [wireTemplate(5, { title: 'prd-users' })], 1, 0, 24),
    })
    await screen.findByText('prd-problem-extra')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search templates' }), { target: { value: 'users' } })
    await screen.findByText('prd-users')
    expect(where()).toBe('/library?tab=templates&q=users')
    expect(selected()).toHaveLength(0)
    expect(net.calls().at(-1)?.url).toBe('/api/vault/library?kind=template&q=users&offset=0&limit=24')
    expect(trail()).toEqual(['POP /library?entry=prd-problem%402&tab=templates', 'REPLACE /library?tab=templates&q=users'])
  })

  it('clearing the search of an opened entry shows the whole list again, with nothing left of the entry', async () => {
    await mountLibrary(libraryRoute({ tab: 'templates', entry: libraryEntry('prd-problem', 2) }), {
      [T('&q=prd-problem&offset=0&limit=24')]: libraryPage('template', MATCHES, 3, 0, 24),
      [T('&offset=0&limit=24')]: libraryPage('template', templateRows(1, 5), 5, 0, 24),
    })
    await screen.findByText('prd-problem-extra')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search templates' }), { target: { value: '' } })
    await screen.findByText('Template 1')
    expect(where()).toBe('/library?tab=templates')
    expect(selected()).toHaveLength(0)
  })

  it('another tab drops the entry; the origin choice keeps it', async () => {
    await mountLibrary(libraryRoute({ tab: 'templates', entry: libraryEntry('prd-problem', 2) }), {
      [T('&q=prd-problem&offset=0&limit=24')]: libraryPage('template', MATCHES, 3, 0, 24),
      [T('&origin=base%2Cstarter&q=prd-problem&offset=0&limit=24')]: libraryPage('template', MATCHES, 3, 0, 24),
      [S('&offset=0&limit=12')]: libraryPage('skill', [], 0, 0, 12),
    })
    await screen.findByText('prd-problem-extra')
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Which templates' })).getByRole('radio', { name: /^Built-in/ }))
    await waitFor(() => expect(where()).toBe('/library?tab=templates&origin=builtin&entry=prd-problem%402'))
    await waitFor(() => expect(selected()).toHaveLength(1))
    fireEvent.click(screen.getByRole('tab', { name: 'Skills' }))
    await screen.findByText('No skills yet.')
    expect(where()).toBe('/library?tab=skills')
  })

  it('opens on the Skills tab with the skill selected', async () => {
    const { net } = await mountLibrary(libraryRoute({ tab: 'skills', entry: 'skill-2' }), {
      [S('&q=skill-2&offset=0&limit=12')]: libraryPage('skill', [wireSkill(2, 3, { title: 'skill-2' }), wireSkill(22, 3, { title: 'skill-22' })], 2, 0, 12),
    })
    await screen.findByText('skill-22')
    expect(net.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=skill&q=skill-2&offset=0&limit=12' }])
    expect(screen.getByRole('tab', { name: 'Skills' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('searchbox', { name: 'Search skills' })).toHaveValue('skill-2')
    expect(selected()).toHaveLength(1)
    expect(selected()[0]).toHaveTextContent('skill-2')
    expect(selected()[0]).not.toHaveTextContent('skill-22')
  })

  it('an address with no entry selects nothing and asks the plain first page', async () => {
    const { net } = await mountLibrary('/library', { [T('&offset=0&limit=24')]: libraryPage('template', templateRows(1, 3), 3, 0, 24) })
    await screen.findByText('Template 1')
    expect(net.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=template&offset=0&limit=24' }])
    expect(selected()).toHaveLength(0)
    expect(screen.queryByText(/does not list|is not on this page/)).toBeNull()
  })
})
