/** The two ways the old team pages can draw a teammate. Nothing chooses one any more, so it is always the first. */
export type AvatarStyle = 'classic' | 'illustrated'
export function asAvatarStyle(value: unknown): AvatarStyle {
  return value === 'illustrated' ? 'illustrated' : 'classic'
}
