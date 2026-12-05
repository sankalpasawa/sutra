import { readBoot, isDevBoot } from '../boot'

describe('readBoot', () => {
  it('falls back to a dev boot when the block is absent', () => {
    document.body.innerHTML = ''
    const b = readBoot()
    expect(isDevBoot(b)).toBe(true)
    expect(b.version).toBe('0.0.0-dev')
  })

  it('parses the injected sutra-boot JSON', () => {
    document.body.innerHTML =
      '<script type="application/json" id="sutra-boot">{"page":"webui","token":"live-token-aaaaaaaaaa","version":"1.2.3"}</script>'
    const b = readBoot()
    expect(b.token).toBe('live-token-aaaaaaaaaa')
    expect(b.version).toBe('1.2.3')
    expect(isDevBoot(b)).toBe(false)
  })

  it('falls back on malformed JSON instead of throwing', () => {
    document.body.innerHTML = '<script type="application/json" id="sutra-boot">not json</script>'
    expect(isDevBoot(readBoot())).toBe(true)
  })
})
