import { useRef } from 'react'
import type { ReactElement } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Html, OrbitControls } from '@react-three/drei'
import { DoubleSide, type Group } from 'three'
import { useReducedMotion } from 'framer-motion'
import type { TeamRow, TeamTone } from '../api/orgTeams'

/** One colour per team tone (the same five tones as the sidebar dot and the Agent Org cards). */
const TONE_COLOR: Record<TeamTone, string> = {
  needs: '#d9822b',
  making: '#5b86b8', // the blue of the status dot's spinning ring, a mid-tone that shows in both themes
  problem: '#c4553f',
  done: '#3e8e5e',
  idle: '#b8b3a9',
}

/** Orbits for the teams, innermost first, spaced to stay within the camera's reach. */
function orbitsFor(teams: TeamRow[]): Array<TeamRow & { radius: number; size: number; speed: number }> {
  const step = teams.length > 8 ? 26 / teams.length : 2.2
  return teams.map((p, i) => ({ ...p, radius: 3.4 + i * step, size: 0.5, speed: Math.max(0.04, 0.26 - i * 0.035) }))
}

function OrbitRing({ radius }: { radius: number }): ReactElement {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[radius - 0.02, radius + 0.02, 72]} />
      <meshBasicMaterial color="#8a8d86" transparent opacity={0.22} side={DoubleSide} />
    </mesh>
  )
}

function Planet({
  radius,
  size,
  speed,
  color,
  label,
  still,
  seed,
}: {
  radius: number
  size: number
  speed: number
  color: string
  label: string
  still: boolean
  seed: number
}): ReactElement {
  const ref = useRef<Group>(null)
  useFrame((_, dt) => {
    if (ref.current && !still) ref.current.rotation.y += dt * speed
  })
  return (
    <group ref={ref} rotation={[0, seed, 0]}>
      <group position={[radius, 0, 0]}>
        <mesh>
          <sphereGeometry args={[size, 28, 28]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.3} roughness={0.5} />
        </mesh>
        <Html center distanceFactor={13} style={{ pointerEvents: 'none' }} zIndexRange={[10, 0]}>
          <span className="g3d-label">{label}</span>
        </Html>
      </group>
    </group>
  )
}

/** The Map / solar-system: the teams (the owner's projects) orbiting Sutra Pro, colour = the team's tone. Under
 *  reduced motion the orbits hold still. Default export for React.lazy splitting. */
export default function SolarSystem({ teams }: { teams: TeamRow[] }): ReactElement {
  const still = useReducedMotion() ?? false
  const planets = orbitsFor(teams)
  return (
    <Canvas camera={{ position: [0, 9, 15], fov: 50 }} dpr={[1, 2]} gl={{ alpha: true, antialias: true }}>
      <ambientLight intensity={0.55} />
      <pointLight position={[0, 0, 0]} intensity={140} color="#ffd9a0" />
      <mesh>
        <sphereGeometry args={[1.2, 36, 36]} />
        <meshStandardMaterial color="#e8a45f" emissive="#e8a45f" emissiveIntensity={0.85} />
      </mesh>
      <Html center position={[0, 1.9, 0]} distanceFactor={13} style={{ pointerEvents: 'none' }} zIndexRange={[10, 0]}>
        <span className="g3d-label sel">Sutra Pro</span>
      </Html>
      {planets.map((p) => (
        <OrbitRing key={`r-${p.id}`} radius={p.radius} />
      ))}
      {planets.map((p, i) => (
        <Planet
          key={p.id}
          radius={p.radius}
          size={p.size}
          speed={p.speed}
          color={TONE_COLOR[p.tone]}
          label={p.name}
          still={still}
          seed={(i * 2.1) % (Math.PI * 2)}
        />
      ))}
      <OrbitControls enablePan={false} enableDamping minDistance={6} maxDistance={44} />
    </Canvas>
  )
}
