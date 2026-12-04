import type { ReactElement } from 'react'
import { useMemo, useState } from 'react'
import { Icon } from '../components/ui/Icon'
import { useLibrary } from '../hooks/useLibrary'
import type { LibraryAction, Template, Skill } from '../api/types'

const ACTION_LABEL: Record<LibraryAction, string> = {
  reused: 'Reused',
  extended: 'Extended',
  created: 'Created',
}

/** Rules shown on a skill card; the rest stay searchable and are counted. */
const RULES_SHOWN = 4

function ActionBadge({ action }: { action: LibraryAction }): ReactElement {
  return (
    <span className={`act ${action}`}>
      <span className="d" />
      {ACTION_LABEL[action]}
    </span>
  )
}

function TemplateCard({ t }: { t: Template }): ReactElement {
  return (
    <div className="lib-card">
      <div className="crow">
        <span className="pill pill-blue">{t.type}</span>
        <span className="ver">{t.version}</span>
      </div>
      <div className="cname">{t.name}</div>
      <div className="cmeta">{t.meta}</div>
      {(t.by || t.action) && (
        <div className="foot-row">
          {t.by && <span className="by">by {t.by}</span>}
          {t.action && <ActionBadge action={t.action} />}
        </div>
      )}
    </div>
  )
}

function SkillCard({ s }: { s: Skill }): ReactElement {
  const shown = s.rules.slice(0, RULES_SHOWN)
  const more = s.rules.length - shown.length
  return (
    <div className="lib-card">
      <div className="crow">
        <span className="pill pill-blue">{s.fn}</span>
        {s.version && <span className="ver">{s.version}</span>}
      </div>
      <div className="cname">{s.name}</div>
      <div className="rules">
        {shown.map((r, i) => (
          <div className="rule" key={i}>
            <span className={`rule-tag ${r.tag}`}>{r.tag}</span>
            <span>{r.text}</span>
          </div>
        ))}
        {more > 0 && (
          <div className="rule-more">
            +{more} more rule{more === 1 ? '' : 's'}
          </div>
        )}
      </div>
      {(s.by || s.action) && (
        <div className="foot-row">
          {s.by && <span className="by">by {s.by}</span>}
          {s.action && <ActionBadge action={s.action} />}
        </div>
      )}
    </div>
  )
}

function matchesTemplate(t: Template, q: string): boolean {
  return `${t.name} ${t.type} ${t.meta} ${t.by ?? ''}`.toLowerCase().includes(q)
}
function matchesSkill(s: Skill, q: string): boolean {
  return `${s.name} ${s.fn} ${s.by ?? ''} ${s.rules.map((r) => r.text).join(' ')}`.toLowerCase().includes(q)
}

/** Library — templates (the shape an artifact takes) + skills (the rules a function
 *  follows). Deck screen 10. In the served app it shows the real library (the vault's
 *  templates and skills); the search filters both lists live. User-facing name is
 *  "Library", never "Obsidian". */
export function LibraryScreen(): ReactElement {
  const [query, setQuery] = useState('')
  const lib = useLibrary()
  const q = query.trim().toLowerCase()
  const templates = useMemo(() => (q ? lib.templates.filter((t) => matchesTemplate(t, q)) : lib.templates), [q, lib.templates])
  const skills = useMemo(() => (q ? lib.skills.filter((s) => matchesSkill(s, q)) : lib.skills), [q, lib.skills])
  const ready = lib.status === 'ready'
  const nothing = ready && q.length > 0 && templates.length === 0 && skills.length === 0
  const empty = ready && !q && lib.templates.length === 0 && lib.skills.length === 0

  return (
    <div className="lib">
      <div className="topbar lib-top">
        <div>
          <h1 className="bric">Library</h1>
          <div className="sub">
            The work your agents keep. The shapes they fill in — <strong>templates</strong> — and the rules they follow
            — <strong>skills</strong>. Both are made on the fly, versioned, and reused the next time a job looks the same.
          </div>
        </div>
        <div className="lib-search">
          <Icon name="search" size={16} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search templates &amp; skills"
            aria-label="Search templates and skills"
          />
        </div>
      </div>

      <div className="lib-scroll">
        {!q && (
          <div className="how">
            <div className="how-step">
              <div className="k" style={{ color: 'var(--green)' }}>
                <span className="num" style={{ background: 'var(--green)' }}>
                  1
                </span>
                Reuse
              </div>
              <p>A job needs a shape or a rule. If one in the library already fits, the agent takes it as-is.</p>
            </div>
            <div className="how-step">
              <div className="k" style={{ color: 'var(--blue-ink)' }}>
                <span className="num" style={{ background: 'var(--blue)' }}>
                  2
                </span>
                Extend
              </div>
              <p>Close but not exact? It copies the nearest one and adds only what's missing — the original stays intact.</p>
            </div>
            <div className="how-step">
              <div className="k" style={{ color: 'var(--amber)' }}>
                <span className="num" style={{ background: 'var(--badge)' }}>
                  3
                </span>
                Create
              </div>
              <p>Nothing fits? It writes a new one from the generic base, checks it, and saves it as v1.</p>
            </div>
          </div>
        )}

        {lib.status === 'loading' && (
          <div className="lib-state" role="status">
            Loading the library…
          </div>
        )}
        {lib.status === 'error' && (
          <div className="lib-state" role="alert">
            The library could not load right now.
          </div>
        )}
        {empty && (
          <div className="lib-state">The library is empty — templates and skills appear here as your agents make them.</div>
        )}

        {ready &&
          (nothing ? (
            <div className="lib-noresults">
              No templates or skills match “{query.trim()}”. Try a shorter word, or clear the search.
            </div>
          ) : (
            <>
              {templates.length > 0 && (
                <>
                  <div className="grouphd">
                    <h2 className="bric">Templates</h2>
                    <span className="desc">the shape an artifact takes — fields, sections, rules</span>
                    <span className="n">{templates.length} shown</span>
                  </div>
                  <div className="grid grid-tpl">
                    {templates.map((t) => (
                      <TemplateCard key={t.id} t={t} />
                    ))}
                  </div>
                </>
              )}

              {templates.length > 0 && skills.length > 0 && <div className="lib-divider" />}

              {skills.length > 0 && (
                <>
                  <div className="grouphd">
                    <h2 className="bric">Skills</h2>
                    <span className="desc">the rules a function follows — always / ask / never</span>
                    <span className="n">{skills.length} shown</span>
                  </div>
                  <div className="grid grid-skl">
                    {skills.map((s) => (
                      <SkillCard key={s.id} s={s} />
                    ))}
                  </div>
                </>
              )}
            </>
          ))}
      </div>
    </div>
  )
}
