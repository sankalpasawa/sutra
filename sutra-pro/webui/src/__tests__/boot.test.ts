import { readBoot } from '../boot'

describe('readBoot', () => {
  it('falls back to a dev boot when the block is absent', () => {
    document.body.innerHTML = ''
    const b = readBoot()
    expect(b.token).toBe('dev-token-0000000000')
    expect(b.version).toBe('0.0.0-dev')
  })

  it('parses the injected sutra-boot JSON', () => {
    document.body.innerHTML =
      '<script type="application/json" id="sutra-boot">{"page":"webui","token":"live-token-aaaaaaaaaa","version":"1.2.3"}</script>'
    const b = readBoot()
    expect(b.token).toBe('live-token-aaaaaaaaaa')
    expect(b.version).toBe('1.2.3')
  })

  it('falls back on malformed JSON instead of throwing', () => {
    document.body.innerHTML = '<script type="application/json" id="sutra-boot">not json</script>'
    expect(readBoot()).toMatchObject({ token: 'dev-token-0000000000', version: '0.0.0-dev' })
  })
})
