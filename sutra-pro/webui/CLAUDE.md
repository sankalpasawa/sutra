@../AGENTS.md

# webui: React + TypeScript. Three.js for graph views. Never native HTML.

You are in the Sutra Pro interface. Everything here is a React component. Re-read "The UI is React + Three.js: never native HTML" in `../AGENTS.md` before you build.

- A new screen or panel is a component in `src/screens` or `src/components`, a route in `src/App.tsx`, and tokens from `src/styles/tokens.css`. Never an `.html` page, an inline-HTML string, `innerHTML` or `dangerouslySetInnerHTML`.
- Graph and spatial views (Agent Org workflow graph and org chart, Map, Vault graphs, plan and step flow graphs) are Three.js scenes in `src/three/` (react-three-fiber / drei), lazy-loaded, inside `WebGLBoundary` with a 2D or List fallback. Everything else is plain React.
- Links stay inside the app: `<Link to>` / `navigate`. Never `/d/<team>/`, `/console`, `location.assign` or `window.open` to a server page.
- No mock or sample data in production source. Fixtures live in tests. Show an honest empty or error state.
- Tests assert exact URLs, and every new test is proven by breaking the code and watching it fail.

Checks before you push: `npx tsc --noEmit && npx vitest run && npm run build`. Against a running server: `E2E_BASE=http://127.0.0.1:<port> npm run test:e2e`.
The stack gate is `src/__tests__/ui-stack-rules.test.ts`; its `KNOWN` list can only shrink.
