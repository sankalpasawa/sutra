/** Can this browser draw WebGL at all? Asked once when a graph pane mounts, so a browser without it (and jsdom) goes straight to the 2D
 *  fallback instead of starting a Canvas that cannot run. A browser that has WebGL but fails later (a lost context, a blocked GPU)
 *  is caught by WebGLBoundary around the scene. The probe context is released at once. */
export function webglAvailable(): boolean {
  if (typeof window === 'undefined' || typeof WebGLRenderingContext === 'undefined') return false
  try {
    const canvas = document.createElement('canvas')
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null
    if (!gl) return false
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}
