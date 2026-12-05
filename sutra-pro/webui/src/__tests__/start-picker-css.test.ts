import home from '../styles/start-home.css?raw'

/** "or pick a project" sits BESIDE the heading (a sibling), not inside it. It was sized `0.5em`, which resolved against the page
 *  text (14px) to 7px: a speck next to a 48px heading. Fixed pixel size, and a column so it sits centred under the heading. */
const squash = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')
const rule = (css: string, selector: string): string => {
  const re = /([^{}]+)\{([^{}]*)\}/g
  const text = squash(css)
  let body = ''
  for (let m = re.exec(text); m; m = re.exec(text)) if (m[1].trim() === selector) body = m[2]
  return body
}

describe('the Start heading and its project link', () => {
  it('.pp-into is a readable fixed pixel size (12px or more), never em or %', () => {
    const size = /font-size:\s*([\d.]+)(px|em|rem|%)/.exec(rule(home, '.pp-into'))
    expect(size).not.toBeNull()
    expect(size![2]).toBe('px')
    expect(Number(size![1])).toBeGreaterThanOrEqual(12)
  })

  it('.start-headwrap stacks the heading and the link in a centred column', () => {
    const body = rule(home, '.start-headwrap')
    expect(body).toMatch(/flex-direction:\s*column/)
    expect(body).toMatch(/align-items:\s*center/)
  })
})
