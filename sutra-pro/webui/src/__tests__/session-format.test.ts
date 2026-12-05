import { describe, expect, it } from 'vitest'
import { TIME_UNKNOWN, clockLabel, fmtClock, fmtStarted, resumeCommand, startedLabel } from '../components/session/format'

describe('resumeCommand: one `cd` and one `claude`, whatever the folder is called', () => {
  it('leaves a plain path and id as they are', () => {
    expect(resumeCommand('/work/x', 'u-0001')).toBe('cd /work/x && claude --resume u-0001')
    expect(resumeCommand('~/dev/my-app_2', '3f2a9c1d-7b5e-4f60-a1b2-c3d4e5f6a7b8')).toBe('cd ~/dev/my-app_2 && claude --resume 3f2a9c1d-7b5e-4f60-a1b2-c3d4e5f6a7b8')
  })

  it.each([
    ['a space', '/work/my dir', "cd '/work/my dir' && claude --resume u-1"],
    ['a semicolon', '/work/a; rm -rf ~', "cd '/work/a; rm -rf ~' && claude --resume u-1"],
    ['a command substitution', '/work/$(whoami)', "cd '/work/$(whoami)' && claude --resume u-1"],
    ['backticks', '/work/`id`', "cd '/work/`id`' && claude --resume u-1"],
    ['a double quote', '/work/"x"', "cd '/work/\"x\"' && claude --resume u-1"],
    ['a single quote', "/work/it's", "cd '/work/it'\\''s' && claude --resume u-1"],
    ['an ampersand and a pipe', '/work/a && b | c', "cd '/work/a && b | c' && claude --resume u-1"],
    ['a newline', '/work/a\nrm x', "cd '/work/a\nrm x' && claude --resume u-1"],
    ['a glob', '/work/*', "cd '/work/*' && claude --resume u-1"],
  ])('quotes a folder with %s', (_name, cwd, expected) => {
    expect(resumeCommand(cwd, 'u-1')).toBe(expected)
  })

  it('quotes a session id that is not a plain id, so it cannot add a command', () => {
    expect(resumeCommand('/work/x', 'u-1; rm -rf ~')).toBe("cd /work/x && claude --resume 'u-1; rm -rf ~'")
  })
})

describe('the words for a time the server could not give', () => {
  it('an ISO stamp is a clock and a start; anything else is "unknown", never a blank', () => {
    const iso = '2026-12-01T10:00:01.000Z'
    expect(clockLabel(iso)).toBe(fmtClock(iso))
    expect(clockLabel(iso)).toMatch(/^\d\d:\d\d:\d\d$/)
    expect(startedLabel(iso)).toBe(`Started ${fmtStarted(iso)}`)
    for (const bad of [null, undefined, '', '10:00:01', 'soon']) {
      expect(clockLabel(bad)).toBe(TIME_UNKNOWN)
      expect(startedLabel(bad)).toBe('Start time unknown')
    }
    expect(TIME_UNKNOWN).toBe('time unknown')
  })

  it('a bare HH:MM:SS (the engine\'s own clock, no date) is not a date', () => {
    expect(Number.isNaN(Date.parse('10:00:01'))).toBe(true)
    expect(fmtClock('10:00:01')).toBe('')
    expect(fmtStarted('10:00:01')).toBe('')
  })
})
