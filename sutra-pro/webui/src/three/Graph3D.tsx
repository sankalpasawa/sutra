import { useMemo, useState } from 'react'
import type { ReactElement } from 'react'
import { Canvas } from '@react-three/fiber'
import { Html, Line, OrbitControls } from '@react-three/drei'
import type { GraphData, GraphNode } from '../api/types'
import { layout3D } from './layout'
import type { Vec3 } from './layout'

interface NodeProps {
  node: GraphNode
  position: Vec3
  selected: boolean
  onSelect?: (id: string) => void
}

function NodeMesh({ node, position, selected, onSelect }: NodeProps): ReactElement {
  const [hover, setHover] = useState(false)
  const r = (node.size ?? 1) * (selected ? 0.42 : 0.3)
  return (
    <group position={position}>
      <mesh
        scale={hover ? 1.3 : 1}
        onPointerOver={(e) => {
          e.stopPropagation()
          setHover(true)
          document.body.style.cursor = onSelect ? 'pointer' : 'default'
        }}
        onPointerOut={() => {
          setHover(false)
          document.body.style.cursor = 'default'
        }}
        onClick={(e) => {
          e.stopPropagation()
          onSelect?.(node.id)
        }}
      >
        <sphereGeometry args={[r, 24, 24]} />
        <meshStandardMaterial
          color={node.color}
          emissive={node.color}
          emissiveIntensity={selected ? 0.55 : 0.18}
          roughness={0.45}
          metalness={0.1}
        />
      </mesh>
      <Html center distanceFactor={11} style={{ pointerEvents: 'none' }} zIndexRange={[10, 0]}>
        <span className={`g3d-label${selected ? ' sel' : ''}`}>{node.label}</span>
      </Html>
    </group>
  )
}

/** The 3D force-graph. Rendered only when motion is allowed (GraphView picks the
 *  2D fallback otherwise). Gentle auto-rotate via OrbitControls; drag to orbit,
 *  scroll to zoom. Default export so it can be React.lazy-split from the main
 *  bundle (keeps Three.js out of the flat screens). */
export default function Graph3D({
  data,
  selectedId,
  onSelect,
}: {
  data: GraphData
  selectedId?: string
  onSelect?: (id: string) => void
}): ReactElement {
  const pos = useMemo(() => layout3D(data), [data])
  return (
    <Canvas camera={{ position: [0, 0, 13], fov: 50 }} dpr={[1, 2]} gl={{ alpha: true, antialias: true }}>
      <ambientLight intensity={0.85} />
      <pointLight position={[6, 8, 10]} intensity={60} />
      <pointLight position={[-8, -6, -6]} intensity={20} />
      <group>
        {data.edges.map((e, i) => {
          const a = pos[e.source]
          const b = pos[e.target]
          if (!a || !b) return null
          return <Line key={i} points={[a, b]} color="#8a8d86" lineWidth={1} transparent opacity={0.45} />
        })}
        {data.nodes.map((node) => {
          const p = pos[node.id]
          if (!p) return null
          return (
            <NodeMesh key={node.id} node={node} position={p} selected={node.id === selectedId} onSelect={onSelect} />
          )
        })}
      </group>
      <OrbitControls enablePan={false} autoRotate autoRotateSpeed={0.55} enableDamping minDistance={5} maxDistance={30} />
    </Canvas>
  )
}
