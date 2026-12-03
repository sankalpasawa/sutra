import type { ReactElement } from 'react'
import { useMemo, useState } from 'react'
import { Icon } from '../components/ui/Icon'
import { mockSkills, mockTemplates } from '../data/mock'
import type { LibraryAction, Template, Skill } from '../api/types'

const ACTION_LABEL: Record<LibraryAction, string> = {
  reused: 'Reused',
  extended: 'Extended',
  created: 'Created',
}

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
      <div className="foot-row">
        <span className="by">by {t.by}</span>
        <ActionBadge action={t.action} />
      </div>
    </div>
  )
}

function SkillCard({ s }: { s: Skill }): ReactElement {
  return (
    <div className="lib-card">
      <div className="crow">
        <span className="pill pill-blue">{s.fn}</span>
        <span className="ver">{s.version}</span>
      </div>
      <div className="cname">{s.name}</div>
      <div className="rules">
        {s.rules.map((r, i) => (
          <div className="rule" key={i}>
            <span className={`rule-tag ${r.tag}`}>{r.tag}</span>
            <span>{r.text}</span>
          </div>
        ))}
      </div>
      <div className="foot-row">
        <span className="by">by {s.by}</span>
        <ActionBadge action={s.action} />
      </div>
    </div>
  )
}

function matchesTemplate(t: Template, q: string): boolean {
  return `${t.name} ${t.type} ${t.meta} ${t.by}`.toLowerCase().includes(q)
}
function matchesSkill(s: Skill, q: string): boolean {
  return `${s.name} ${s.fn} ${s.by} ${s.rules.map((r) => r.text).join(' ')}`.toLowerCase().includes(q)
}

/** Library — templates (the shape an artifact takes) + skills (the rules a
 *  function follows). Deck screen 10. The search filters both lists live.
 *  User-facing name is "Library", never "Obsidian". */
export function LibraryScreen(): ReactElement {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const templates = useMemo(() => (q ? mockTemplates.filter((t) => matchesTemplate(t, q)) : mockTemplates), [q])
  const skills = useMemo(() => (q ? mockSkills.filter((s) => matchesSkill(s, q)) : mockSkills), [q])
  const nothing = q.length > 0 && templates.length === 0 && skills.length === 0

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

        {nothing ? (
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
        )}
      </div>
    </div>
  )
}
