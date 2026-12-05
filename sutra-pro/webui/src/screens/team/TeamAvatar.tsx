import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import type { PersonKey } from '../../api/teamRun'
import { asAvatarStyle } from '../../api/appearance'
import type { AvatarStyle } from '../../api/appearance'
import ashaImg from '../../assets/avatars/asha.webp'
import miraImg from '../../assets/avatars/mira.webp'
import kabirImg from '../../assets/avatars/kabir.webp'
import devImg from '../../assets/avatars/dev.webp'
import noraImg from '../../assets/avatars/nora.webp'

const PICTURE: Record<PersonKey, string> = { asha: ashaImg, mira: miraImg, kabir: kabirImg, dev: devImg, nora: noraImg }

type Hair = 'bun' | 'long' | 'short' | 'curly' | 'bob'
type Prop = 'chat' | 'pen' | 'palette' | 'wrench' | 'glass'

/** The classic face of each person (j2_ui.html PEOPLE :1036-1041): skin, hair, shirt (tokens --av-* in team.css), hair style and prop. */
const FACE: Record<PersonKey, { n: 1 | 2 | 3 | 4 | 5; hair: Hair; prop: Prop }> = {
  asha: { n: 1, hair: 'bun', prop: 'chat' },
  mira: { n: 2, hair: 'long', prop: 'pen' },
  kabir: { n: 3, hair: 'short', prop: 'palette' },
  dev: { n: 4, hair: 'curly', prop: 'wrench' },
  nora: { n: 5, hair: 'bob', prop: 'glass' },
}
const CURLS: Array<[number, number]> = [[22, 17], [28, 13], [35, 13], [41, 17], [20, 23], [44, 23]]

function hairShape(style: Hair, fill: string): ReactElement {
  switch (style) {
    case 'bun':
      return (
        <>
          <circle cx="32" cy="9" r="6" fill={fill} />
          <path d="M18 26c0-10 6-15 14-15s14 5 14 15c-3-5-8-7-14-7s-11 2-14 7z" fill={fill} />
        </>
      )
    case 'long':
      return <path d="M17 28c0-11 6-17 15-17s15 6 15 17v14c-3 2-5 2-6 0V27c-3-4-6-5-9-5s-6 1-9 5v15c-1 2-3 2-6 0z" fill={fill} />
    case 'short':
      return <path d="M19 25c-1-9 5-14 13-14s14 4 13 14c-2-4-6-6-13-6s-11 2-13 6z" fill={fill} />
    case 'curly':
      return (
        <>
          {CURLS.map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="5.5" fill={fill} />
          ))}
        </>
      )
    case 'bob':
      return <path d="M18 30c-1-12 5-19 14-19s15 7 14 19h-5c0-5-1-9-3-11-3 2-8 3-15 3-1 2-1 5-1 8z" fill={fill} />
  }
}

function propShape(prop: Prop): ReactElement {
  switch (prop) {
    case 'pen':
      return <rect x="46" y="44" width="4" height="15" rx="1.5" transform="rotate(30 48 51)" fill="var(--av-pen)" stroke="var(--av-line)" strokeWidth="1" />
    case 'palette':
      return (
        <>
          <ellipse cx="50" cy="52" rx="8" ry="6" fill="var(--av-pal)" stroke="var(--av-line)" strokeWidth="1" />
          <circle cx="47" cy="50" r="1.6" fill="var(--av-red)" />
          <circle cx="51" cy="49" r="1.6" fill="var(--av-t3)" />
          <circle cx="54" cy="52" r="1.6" fill="var(--av-t1)" />
        </>
      )
    case 'wrench':
      return <path d="M44 58l9-9m0 0a4 4 0 1 0 3-3" stroke="var(--av-steel)" strokeWidth="3.2" strokeLinecap="round" fill="none" />
    case 'glass':
      return (
        <>
          <circle cx="50" cy="50" r="5.5" fill="var(--av-glass)" stroke="var(--av-line)" strokeWidth="1.6" />
          <path d="M54 54l5 5" stroke="var(--av-line)" strokeWidth="2.4" strokeLinecap="round" />
        </>
      )
    case 'chat':
      return (
        <>
          <path
            d="M43 44h14a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-8l-4 3v-3h-2a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3z"
            fill="var(--s-white)"
            stroke="var(--av-line)"
            strokeWidth="1.1"
          />
          <circle cx="46" cy="50" r="1" fill="var(--av-line)" />
          <circle cx="50" cy="50" r="1" fill="var(--av-line)" />
          <circle cx="54" cy="50" r="1" fill="var(--av-line)" />
        </>
      )
  }
}

function ClassicFace({ who, size, prop }: { who: PersonKey; size: number; prop: boolean }): ReactElement {
  const f = FACE[who]
  const skin = `var(--av-s${f.n})`
  const hair = `var(--av-h${f.n})`
  const back = f.hair === 'long' || f.hair === 'bob'
  return (
    <svg className="tav-face" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle cx="32" cy="32" r="31" fill="var(--s-av)" />
      {back && hairShape(f.hair, hair)}
      <path d="M12 64c1-11 9-17 20-17s19 6 20 17z" fill={`var(--av-t${f.n})`} />
      <rect x="28" y="38" width="8" height="9" rx="3" fill={skin} />
      <circle cx="32" cy="27" r="13" fill={skin} />
      {!back && hairShape(f.hair, hair)}
      {back && <path d="M20 24c3-4 7-5 12-5s9 1 12 5c-1-7-6-11-12-11s-11 4-12 11z" fill={hair} />}
      <circle cx="27.5" cy="28" r="1.6" fill="var(--av-line)" />
      <circle cx="36.5" cy="28" r="1.6" fill="var(--av-line)" />
      <path d="M28 33c2 2 6 2 8 0" stroke="var(--av-line)" strokeWidth="1.5" fill="none" strokeLinecap="round" />
      <circle cx="24.5" cy="32" r="2.2" fill="var(--av-blush)" opacity=".35" />
      <circle cx="39.5" cy="32" r="2.2" fill="var(--av-blush)" opacity=".35" />
      {prop && propShape(f.prop)}
    </svg>
  )
}

/** The avatar style the owner chose, from `<html data-avatars>` (api/appearance.ts applies it; Settings changes it live). */
export function useAvatarStyle(): AvatarStyle {
  const read = (): AvatarStyle => asAvatarStyle(typeof document === 'undefined' ? undefined : document.documentElement.dataset.avatars)
  const [style, setStyle] = useState<AvatarStyle>(read)
  useEffect(() => {
    setStyle(read())
    if (typeof MutationObserver === 'undefined') return
    const watch = new MutationObserver(() => setStyle(read()))
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-avatars'] })
    return () => watch.disconnect()
  }, [])
  return style
}

/** One person's face: the illustrated picture or the classic drawn face, by the owner's choice. Decorative (the name is beside it). */
export function TeamAvatar({ who, size = 40, prop = false }: { who: PersonKey; size?: number; prop?: boolean }): ReactElement {
  const style = useAvatarStyle()
  return (
    <span className="tav" data-who={who} data-style={style} style={{ width: size, height: size }}>
      {style === 'illustrated' ? (
        <img className="tav-pic" src={PICTURE[who]} width={size} height={size} alt="" aria-hidden="true" draggable={false} />
      ) : (
        <ClassicFace who={who} size={size} prop={prop} />
      )}
    </span>
  )
}
