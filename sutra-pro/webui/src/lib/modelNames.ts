const FAMILIES: Record<string, string> = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', fable: 'Fable' }

/** Pure: a model id in short: "claude-opus-5-6" is "Opus 5.6". An id of another shape is shown as it is. */
export function modelName(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{6,})?$/.exec(id)
  return m && FAMILIES[m[1]] ? `${FAMILIES[m[1]]} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : (FAMILIES[id] ?? (id || 'not said'))
}
/** Pure: a model among others: one that is only known by its family ("opus") says so, for it stands beside "Opus 5.6". */
export const versionName = (id: string): string => (FAMILIES[id] ? `${FAMILIES[id]}, version not known` : id ? modelName(id) : 'Model not known')
