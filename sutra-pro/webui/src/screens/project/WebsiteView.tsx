import { useState } from 'react'
import type { ReactElement } from 'react'
import type { ProjectDetail } from '../../api/types'

interface Plan {
  name: string
  price: string
  cta: string
  featured?: boolean
  features: string[]
}
const PLANS: Plan[] = [
  { name: 'Starter', price: '$0', cta: 'Start free', features: ['1 project', 'Community support', 'Basic analytics'] },
  {
    name: 'Pro',
    price: '$29',
    cta: 'Start Pro',
    featured: true,
    features: ['Unlimited projects', 'Priority support', 'Advanced analytics', 'Custom domains'],
  },
  { name: 'Team', price: '$79', cta: 'Contact us', features: ['Everything in Pro', 'SSO & roles', 'Audit log', 'SLA'] },
]

/** A mock of the built site filling in — a pricing landing (the deck's café in
 *  screen 04, themed here as a pricing page). */
function SitePreview(): ReactElement {
  return (
    <div className="site">
      <div className="site-nav">
        <span className="site-logo bric">Northwind</span>
        <span className="site-links">
          <span>Product</span>
          <span>Pricing</span>
          <span>Docs</span>
        </span>
      </div>
      <div className="site-hero">
        <h1 className="bric">Simple pricing that scales with you</h1>
        <p>Start free. Upgrade when your team grows. No surprises.</p>
      </div>
      <div className="site-plans">
        {PLANS.map((p) => (
          <div key={p.name} className={`plan${p.featured ? ' featured' : ''}`}>
            {p.featured && <div className="plan-tag">Most popular</div>}
            <div className="plan-name">{p.name}</div>
            <div className="plan-price bric">
              {p.price}
              <span>/mo</span>
            </div>
            <ul>
              {p.features.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
            <div className="plan-cta">{p.cta}</div>
          </div>
        ))}
      </div>
      <div className="site-build">Comparison table — a teammate is building this</div>
    </div>
  )
}

/** Website — the live preview of the built site, with a Laptop/Phone toggle
 *  (deck screen 04). */
export function WebsiteView({ detail }: { detail: ProjectDetail }): ReactElement {
  const [device, setDevice] = useState<'laptop' | 'phone'>('laptop')
  return (
    <div className="website">
      <div className="wv-bar">
        <div className="wv-tabs">
          <button type="button" className="wv-tab active">
            Page
          </button>
          <button type="button" className="wv-tab">
            Team at work
          </button>
        </div>
        <span className="spacer" />
        <span className="wv-live">live preview</span>
        <div className="seg" role="group" aria-label="Preview size">
          <button
            type="button"
            className={device === 'laptop' ? 'on' : ''}
            onClick={() => setDevice('laptop')}
            aria-pressed={device === 'laptop'}
          >
            Laptop
          </button>
          <button
            type="button"
            className={device === 'phone' ? 'on' : ''}
            onClick={() => setDevice('phone')}
            aria-pressed={device === 'phone'}
          >
            Phone
          </button>
        </div>
      </div>
      <div className="wv-stage">
        <div className={`wv-frame ${device}`}>
          <div className="wv-chrome">
            <span className="wv-dots" />
            <span className="wv-url">{detail.name.toLowerCase().replace(/\s+/g, '-')}.sutra.site</span>
          </div>
          <div className="wv-page">
            <SitePreview />
          </div>
        </div>
      </div>
    </div>
  )
}
