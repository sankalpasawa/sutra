import { screen } from '@testing-library/react'
import { libraryRoute } from '../lib/routes'
import { entryOf, entryWords, isEntry, libraryEntry } from '../screens/library/libraryParams'
import { libraryPage, templateRows, wireSkill } from '../test/fixtures/library'
import { mountLibrary, teardownLibrary, where } from '../test/libraryKit'

/** A step's story links each library entry it used to `/library?entry=<name>@<version>&tab=templates` (the routes.ts builder). On the Templates tab
 *  that opens the template's own page (D805, library-template-detail.test.tsx); on the Skills tab the list is narrowed to the name, its card selected. */

afterEach(teardownLibrary)

const T = (qs: string) => `GET /api/vault/library?kind=template${qs}`
const S = (qs: string) => `GET /api/vault/library?kind=skill${qs}`
const cards = () => Array.from(document.querySelectorAll<HTMLElement>('.grid > .card'))
const selected = () => cards().filter((c) => c.getAttribute('aria-current') === 'true')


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
  it('D805: a template entry opens that template\'s page (library-template-detail.test.tsx), not a list narrowed to its name', async () => {
    const { net } = await mountLibrary(libraryRoute({ tab: 'templates', entry: libraryEntry('prd-problem', '2') }), {
      'GET /api/vault/template?entry=prd-problem%402': { name: 'prd-problem', version: 2, latest: 2, versions: [{ version: 2, origin: 'starter' }] },
    })
    expect(await screen.findByRole('heading', { level: 2, name: 'prd-problem' })).toBeInTheDocument()
    expect(net.calls()).toEqual([{ method: 'GET', url: '/api/vault/template?entry=prd-problem%402' }])
    expect(cards()).toHaveLength(0)
    expect(where()).toBe('/library?entry=prd-problem%402&tab=templates')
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
