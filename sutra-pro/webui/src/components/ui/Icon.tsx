import type { CSSProperties, ReactElement, SVGProps } from 'react'

/** Line icons ported from the concept deck (screens 10/11). stroke=currentColor
 *  so active/hover states recolor them from CSS. */
export type IconName =
  | 'plus'
  | 'bell'
  | 'org'
  | 'library'
  | 'vault'
  | 'settings'
  | 'search'
  | 'collapse'
  | 'file'
  | 'send'
  | 'attach'
  | 'sun'
  | 'moon'
  | 'folder'
  | 'chevron'
  | 'tune'
  | 'close'
  | 'more'

const GLYPHS: Record<IconName, { vb: number; node: ReactElement }> = {
  plus: {
    vb: 16,
    node: <path d="M8 3v10M3 8h10" strokeLinecap="round" strokeWidth={1.7} />,
  },
  bell: {
    vb: 18,
    node: (
      <path
        d="M4.5 12.5V8a4.5 4.5 0 0 1 9 0v4.5l1 1.5h-11l1-1.5zM7.5 15.5a1.6 1.6 0 0 0 3 0"
        strokeLinejoin="round"
      />
    ),
  },
  org: {
    vb: 18,
    node: (
      <>
        <rect x="7" y="2.5" width="4" height="4" rx="1" />
        <rect x="2.5" y="11.5" width="4" height="4" rx="1" />
        <rect x="11.5" y="11.5" width="4" height="4" rx="1" />
        <path d="M9 6.5v2.5M4.5 11.5V9h9v2.5" />
      </>
    ),
  },
  library: {
    vb: 18,
    node: (
      <path
        d="M3.5 4.2c0-.66.54-1.2 1.2-1.2H8v12H4.7c-.66 0-1.2.54-1.2 1.2V4.2zM14.5 4.2c0-.66-.54-1.2-1.2-1.2H10v12h3.3c.66 0 1.2.54 1.2 1.2V4.2z"
        strokeLinejoin="round"
      />
    ),
  },
  vault: {
    vb: 18,
    node: (
      <>
        <circle cx="9" cy="4.3" r="2" />
        <circle cx="4" cy="13" r="2" />
        <circle cx="14" cy="13" r="2" />
        <path d="M8 6l-3 5M10 6l3 5M6 13h6" />
      </>
    ),
  },
  settings: {
    vb: 18,
    node: (
      <>
        <circle cx="9" cy="9" r="2.3" />
        <path
          d="M9 2.5v2M9 13.5v2M2.5 9h2M13.5 9h2M4.4 4.4l1.4 1.4M12.2 12.2l1.4 1.4M13.6 4.4l-1.4 1.4M5.8 12.2l-1.4 1.4"
          strokeLinecap="round"
        />
      </>
    ),
  },
  search: {
    vb: 16,
    node: (
      <>
        <circle cx="7" cy="7" r="4.5" strokeWidth={1.5} />
        <path d="M10.5 10.5l3 3" strokeLinecap="round" strokeWidth={1.5} />
      </>
    ),
  },
  collapse: {
    vb: 18,
    node: (
      <>
        <rect x="2.5" y="3" width="13" height="12" rx="2.5" />
        <path d="M7 3v12" />
      </>
    ),
  },
  file: {
    vb: 16,
    node: <path d="M4 2h6l3 3v9H4z" strokeWidth={1.3} strokeLinejoin="round" />,
  },
  send: {
    vb: 16,
    node: <path d="M8 13V4M4.5 7.5 8 4l3.5 3.5" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.6} />,
  },
  attach: {
    vb: 16,
    node: (
      <path
        d="M12.3 7.6 7.7 12.2a2.4 2.4 0 0 1-3.4-3.4l4.9-4.9a1.5 1.5 0 0 1 2.1 2.1l-4.9 4.9a.6.6 0 0 1-.85-.85l4.4-4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
  sun: {
    vb: 18,
    node: (
      <>
        <circle cx="9" cy="9" r="3.2" />
        <path
          d="M9 1.5v2M9 14.5v2M1.5 9h2M14.5 9h2M3.8 3.8l1.4 1.4M12.8 12.8l1.4 1.4M14.2 3.8l-1.4 1.4M5.2 12.8l-1.4 1.4"
          strokeLinecap="round"
        />
      </>
    ),
  },
  moon: {
    vb: 18,
    node: <path d="M14.8 10.6A6 6 0 1 1 7.4 3.2a4.8 4.8 0 0 0 7.4 7.4z" strokeLinejoin="round" />,
  },
  folder: {
    vb: 16,
    node: <path d="M2 4.5h4l1.2 1.3H14V13H2z" strokeWidth={1.3} strokeLinejoin="round" />,
  },
  chevron: {
    vb: 16,
    node: <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />,
  },
  tune: {
    vb: 16,
    node: (
      <>
        <path d="M2.5 5.5h11M2.5 10.5h11" strokeLinecap="round" />
        <circle cx="6" cy="5.5" r="1.9" fill="var(--surface)" />
        <circle cx="10.5" cy="10.5" r="1.9" fill="var(--surface)" />
      </>
    ),
  },
  close: {
    vb: 16,
    node: <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />,
  },
  more: {
    vb: 18,
    node: (
      <>
        <circle cx="4" cy="9" r="1.4" fill="currentColor" stroke="none" />
        <circle cx="9" cy="9" r="1.4" fill="currentColor" stroke="none" />
        <circle cx="14" cy="9" r="1.4" fill="currentColor" stroke="none" />
      </>
    ),
  },
}

/** The icon scale (px). Mirrors --icon-xs/sm/icon/md/lg in styles/tokens.css. */
const ICON_SIZES = [12, 14, 16, 18, 20] as const

/** Snap any requested size to the scale: the nearest step, a tie going up
 *  (10 -> 12, 13 -> 14, 15 -> 16, 22 -> 20). */
function snapIconSize(size: number): number {
  let best: number = ICON_SIZES[0]
  for (const step of ICON_SIZES) {
    if (Math.abs(step - size) <= Math.abs(best - size)) best = step
  }
  return best
}

export function Icon({
  name,
  size = 18,
  style,
  ...rest
}: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, 'name'>): ReactElement {
  const { vb, node } = GLYPHS[name]
  const px = snapIconSize(size)
  // --ic lets `.ic-lines` centre the glyph on the first line of wrapped text.
  const inline = { '--ic': `${px}px`, ...style } as CSSProperties
  return (
    <svg
      className="icon"
      width={px}
      height={px}
      viewBox={`0 0 ${vb} ${vb}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      aria-hidden="true"
      style={inline}
      {...rest}
    >
      {node}
    </svg>
  )
}
