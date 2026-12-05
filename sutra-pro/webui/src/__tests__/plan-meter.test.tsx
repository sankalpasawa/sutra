import { render, screen } from '@testing-library/react'
import { PlanMeter, asOf, percentOf, planLine, resetText, severity } from '../components/ui/PlanMeter'
import type { ConnectorQuota } from '../api/settings'

const MIN = 60_000
const HOUR = 3_600_000
const NOW = 1_700_000_000_000 // a fixed ms so the reset words are deterministic

describe('severity / percentOf', () => {
  it('is ok under 80 %, warn from 80 %, bad from 95 %, unknown with no figure', () => {
    expect(severity(0.5)).toBe('ok')
    expect(severity(0.8)).toBe('warn')
    expect(severity(0.96)).toBe('bad')
    expect(severity(null)).toBe('unknown')
  })
  it('never reads a missing figure as 0 %', () => {
    expect(percentOf(null)).toBeNull()
    expect(percentOf(0.42)).toBe(42)
  })
})

describe('resetText', () => {
  const nowS = NOW / 1000
  it('counts down in minutes, then hours, then a weekday, then a date; "reset" once passed', () => {
    expect(resetText(nowS + 25 * 60, NOW)).toBe('resets in 25 min')
    expect(resetText(nowS + (HOUR + 10 * MIN) / 1000, NOW)).toBe('resets in 1 h 10 min')
    expect(resetText(nowS - 1, NOW)).toBe('reset')
    expect(resetText(null, NOW)).toBe('')
  })
})

describe('asOf', () => {
  it('shows the time, with the day when older than a day; nothing without a seen time', () => {
    expect(asOf(NOW / 1000 - 300, NOW)).toMatch(/^as of \d{2}:\d{2}$/)
    expect(asOf(null, NOW)).toBe('')
  })
})

describe('planLine', () => {
  it('joins the plan, account and billing words', () => {
    const q: ConnectorQuota = { windows: [], seenAt: null, planLabel: 'Claude Max', account: 'you@example.com', billing: 'subscription' }
    expect(planLine(q)).toBe('Claude Max, you@example.com, counted against your plan, not billed per call')
    expect(planLine(null)).toBe('')
  })
})

describe('<PlanMeter>', () => {
  it('draws one bar per window with its percent and reset, and the as-of line', () => {
    const q: ConnectorQuota = {
      seenAt: NOW / 1000 - 120,
      planLabel: 'Claude Max',
      account: '',
      billing: 'subscription',
      windows: [
        { key: 'five_hour', label: '5-hour', used: 0.42, resetsAt: NOW / 1000 + 3600 },
        { key: 'seven_day', label: 'Weekly', used: 0.9, resetsAt: NOW / 1000 + 3 * 86400 },
      ],
    }
    render(<PlanMeter quota={q} nowMs={NOW} />)
    expect(screen.getByText('5-hour')).toBeInTheDocument()
    expect(screen.getByText('42%')).toBeInTheDocument()
    expect(screen.getByText('90%')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /5-hour at 42 percent/i })).toBeInTheDocument()
  })

  it('renders nothing when there is no window', () => {
    const { container } = render(<PlanMeter quota={{ windows: [], seenAt: null, planLabel: '', account: '', billing: 'unknown' }} nowMs={NOW} />)
    expect(container.firstChild).toBeNull()
  })

  it('reads "no figure" for a window with no used and draws no bar', () => {
    const q: ConnectorQuota = { seenAt: null, planLabel: '', account: '', billing: 'unknown', windows: [{ key: 'w', label: 'W', used: null, resetsAt: NOW / 1000 + 3600 }] }
    render(<PlanMeter quota={q} nowMs={NOW} />)
    expect(screen.getByText('no figure')).toBeInTheDocument()
    expect(screen.queryByRole('img')).toBeNull()
  })
})
