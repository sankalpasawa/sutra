import { COUNT_CAP, countFiles, desktopPathReader, dragKind, folderBasename, folderSeed, folderSummary, newFolderRoute } from '../screens/start/folderDrop'

/** The pure parts of dropping a folder on Start (screens/start/folderDrop.ts): the address that carries a folder to New project and the
 *  way back from it, the bridge check, what a drag will be, and the file count. */

describe('folderBasename', () => {
  it.each([
    ['/Users/me/cafe-site', 'cafe-site'],
    ['/Users/me/cafe-site/', 'cafe-site'],
    ['C:\\Users\\me\\cafe-site', 'cafe-site'],
    ['C:\\Users\\me\\cafe-site\\', 'cafe-site'],
    ['cafe-site', 'cafe-site'],
    ['/', ''],
    ['', ''],
  ])('%s -> %s', (path, name) => {
    expect(folderBasename(path)).toBe(name)
  })
})

describe("newFolderRoute and folderSeed are each other's way back", () => {
  it('builds the exact address, with the count only when there is one', () => {
    expect(newFolderRoute('/Users/me/cafe-site', 24)).toBe('/new?folder=%2FUsers%2Fme%2Fcafe-site&name=cafe-site&files=24')
    expect(newFolderRoute('/Users/me/cafe-site', 0)).toBe('/new?folder=%2FUsers%2Fme%2Fcafe-site&name=cafe-site&files=0')
    expect(newFolderRoute('/Users/me/cafe-site', null)).toBe('/new?folder=%2FUsers%2Fme%2Fcafe-site&name=cafe-site')
  })

  it.each(['/Users/me/cafe-site', '/Users/me/My Café & Co', 'C:\\Users\\me\\a=b#c?d'])('reads back what it wrote: %s', (path) => {
    const search = newFolderRoute(path, 7).split('?')[1]!
    expect(folderSeed(`?${search}`)).toEqual({ folder: path, name: folderBasename(path), files: 7 })
  })

  it('has no seed without a folder, with a blank or over-long one', () => {
    expect(folderSeed('')).toBeNull()
    expect(folderSeed('?name=cafe-site')).toBeNull()
    expect(folderSeed('?folder=%20%20')).toBeNull()
    expect(folderSeed(`?folder=${'a'.repeat(1025)}`)).toBeNull()
  })

  it('names the project for the folder when the name is missing, and cuts it to what a name may be', () => {
    expect(folderSeed('?folder=%2Fa%2Fcafe-site')).toEqual({ folder: '/a/cafe-site', name: 'cafe-site', files: null })
    expect(folderSeed(`?folder=%2Fa%2Fb&name=${'n'.repeat(120)}`)?.name).toBe('n'.repeat(80))
  })

  it.each(['-1', '1.5', 'many', '', '1e3', '1234567890'])('takes %j as no count', (raw) => {
    expect(folderSeed(`?folder=%2Fa%2Fb&files=${raw}`)?.files).toBeNull()
  })
})

describe('folderSummary', () => {
  const seed = { folder: '/a/cafe-site', name: 'cafe-site' }
  it('is the name and the count', () => {
    expect(folderSummary({ ...seed, files: 24 })).toBe('cafe-site · 24 files')
    expect(folderSummary({ ...seed, files: 1 })).toBe('cafe-site · 1 file')
    expect(folderSummary({ ...seed, files: 0 })).toBe('cafe-site · 0 files')
  })
  it('is only the name when the drop could not count', () => {
    expect(folderSummary({ ...seed, files: null })).toBe('cafe-site')
  })
})

describe('desktopPathReader', () => {
  it("is the bridge's pathForFile, called on the bridge, trimmed, and an empty string for anything but a string", () => {
    const file = new File([], 'cafe-site')
    const calls: unknown[] = []
    const bridge = {
      pathForFile(this: unknown, f: File): unknown {
        calls.push([this === bridge, f])
        return '  /Users/me/cafe-site  '
      },
    }
    const read = desktopPathReader({ sutraDesktop: bridge })!
    expect(read(file)).toBe('/Users/me/cafe-site')
    expect(calls).toEqual([[true, file]])
    expect(desktopPathReader({ sutraDesktop: { pathForFile: () => 42 } })!(file)).toBe('')
    expect(
      desktopPathReader({
        sutraDesktop: {
          pathForFile: () => {
            throw new Error('x')
          },
        },
      })!(file),
    ).toBe('')
  })

  it.each([undefined, null, {}, { sutraDesktop: null }, { sutraDesktop: {} }, { sutraDesktop: { chooseFolder: () => null } }, { sutraDesktop: { pathForFile: 'no' } }])(
    'is null without a bridge that has pathForFile: %j',
    (host) => {
      expect(desktopPathReader(host)).toBeNull()
    },
  )
})

describe('dragKind', () => {
  const item = (type: string, kind = 'file'): object => ({ kind, type })
  it('is null for a drag that is not files', () => {
    expect(dragKind({ types: ['text/plain'], items: [item('text/plain', 'string')] })).toBeNull()
    expect(dragKind(null)).toBeNull()
  })
  it('is folder for a file item with no type, files for typed ones', () => {
    expect(dragKind({ types: ['Files'], items: [item('')] })).toBe('folder')
    expect(dragKind({ types: ['Files'], items: [item('image/png'), item('')] })).toBe('folder')
    expect(dragKind({ types: ['Files'], items: [item('image/png'), item('application/pdf')] })).toBe('files')
  })
  it('is files when the drag lists no items', () => {
    expect(dragKind({ types: ['Files'] })).toBe('files')
  })
})

describe('countFiles', () => {
  interface Node {
    isDirectory: boolean
    createReader?: () => unknown
  }
  const file = (): Node => ({ isDirectory: false })
  const dir = (...children: Node[]): Node => ({
    isDirectory: true,
    createReader: () => {
      // two entries per batch, then the empty batch that ends a listing
      const batches: Node[][] = []
      for (let i = 0; i < children.length; i += 2) batches.push(children.slice(i, i + 2))
      batches.push([])
      return { readEntries: (ok: (b: Node[]) => void) => ok(batches.shift() ?? []) }
    },
  })
  const count = (n: Node): Promise<number | null> => countFiles(n as unknown as FileSystemDirectoryEntry)

  it('counts files in every folder below, over more than one batch, and not the folders themselves', async () => {
    expect(await count(dir(file(), file(), file(), dir(file(), dir(file(), file())), dir()))).toBe(6)
    expect(await count(dir())).toBe(0)
  })

  it('gives up with null when the listing fails', async () => {
    const broken = { isDirectory: true, createReader: () => ({ readEntries: (_ok: unknown, fail: (e: Error) => void) => fail(new Error('denied')) }) }
    expect(await count(broken)).toBeNull()
  })

  it('gives up with null past the cap rather than a wrong number, and counts exactly the cap', async () => {
    const files = (n: number): Node[] => Array.from({ length: n }, file)
    const listing = (n: number): Node => ({
      isDirectory: true,
      createReader: () => {
        let sent = false
        return {
          readEntries: (ok: (b: Node[]) => void) => {
            const batch = sent ? [] : files(n)
            sent = true
            ok(batch)
          },
        }
      },
    })
    expect(await count(listing(COUNT_CAP + 1))).toBeNull()
    expect(await count(listing(COUNT_CAP))).toBe(COUNT_CAP)
  })
})
