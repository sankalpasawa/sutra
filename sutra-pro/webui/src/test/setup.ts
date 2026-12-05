import '@testing-library/jest-dom/vitest'
import { configure } from '@testing-library/react'

// findBy* and waitFor give up after 1s by default. A lazy chunk (a Three.js scene, a screen) imported while 200+ test files run in parallel
// takes longer than that without anything being wrong, so the default turned green tests red under load. A real failure still fails at 5s.
configure({ asyncUtilTimeout: 5000 })
