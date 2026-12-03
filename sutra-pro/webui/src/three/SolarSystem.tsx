import { useRef } from 'react'
import type { ReactElement } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Html, OrbitControls } from '@react-three/drei'
import { DoubleSide, type Group } from 'three'
import { useReducedMotion } from 'framer-motion'
import { mapPlanets } from '../data/mock'
import type { ProjectStatus } from '../api/types'

const STATUS_COLOR: Record<ProjectStatus, string> = {
  running: '#3e8e5e',
  attention: '#d9822b',
  idle: '#b8b3a9',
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

/** The Map / solar-system: projects orbiting Sutra. Under reduced motion the
 *  orbits hold still (static layout). Default export for React.lazy splitting. */
export default function SolarSystem(): ReactElement {
  const still = useReducedMotion() ?? false
  return (
    <Canvas camera={{ position: [0, 9, 15], fov: 50 }} dpr={[1, 2]} gl={{ alpha: true, antialias: true }}>
      <ambientLight intensity={0.55} />
      <pointLight position={[0, 0, 0]} intensity={140} color="#ffd9a0" />
      <mesh>
        <sphereGeometry args={[1.2, 36, 36]} />
        <meshStandardMaterial color="#e8a45f" emissive="#e8a45f" emissiveIntensity={0.85} />
      </mesh>
      <Html center position={[0, 1.9, 0]} distanceFactor={13} style={{ pointerEvents: 'none' }} zIndexRange={[10, 0]}>
        <span className="g3d-label sel">Sutra</span>
      </Html>
      {mapPlanets.map((p) => (
        <OrbitRing key={`r-${p.id}`} radius={p.radius} />
      ))}
      {mapPlanets.map((p, i) => (
        <Planet
          key={p.id}
          radius={p.radius}
          size={p.size}
          speed={p.speed}
          color={STATUS_COLOR[p.status]}
          label={p.label}
          still={still}
          seed={(i * 2.1) % (Math.PI * 2)}
        />
      ))}
      <OrbitControls enablePan={false} enableDamping minDistance={6} maxDistance={44} />
    </Canvas>
  )
}
