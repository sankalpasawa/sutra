# Sutra Pro — Web UI (React + TypeScript + Vite, Three.js for graph views)

The whole interface of Sutra Pro. It is a React single-page app served by the FastAPI backend at `/webui/` and bundled into the desktop app (stable and beta).
It talks to the **existing** backend — the `/api/*` routes and the SSE stream — and never rewrites the Python.

## Stack rules (non-negotiable, the owner's)

1. **Everything is React + TypeScript.** Every screen, panel, drawer, dialog, list, form and chat is a component. No static HTML content pages, no
   server-rendered HTML, no `innerHTML` / `dangerouslySetInnerHTML`, no hand-written DOM code. The only `.html` is Vite's entry `index.html`.
2. **Three.js draws the graph and spatial views** (Agent Org workflow graph and org chart, the Map, the Vault local and global graph, plan and step flow graphs),
   through react-three-fiber and drei, in `src/three/`. Each is lazy-loaded, sits inside `WebGLBoundary` with a 2D or List fallback, and honours
   `prefers-reduced-motion`. Every flat screen is plain React: Three.js is not for forms, tables, chat or settings.
3. **Links stay inside the app.** Use React Router (`<Link to>` / `navigate`, HashRouter). Never link to the old server pages (`/d/<team>/`, `/console`).
4. **No mock or sample data in production source.** The network is the only runtime path; fixtures live in tests; a failed read shows an honest empty or error state.
   Enforced by `src/__tests__/no-sample-data.guard.test.ts` and by `npm run build` (`scripts/check-bundle.mjs` fails the build when a sample string is found in `dist/`).
5. **One shell, one theme source.** Tokens come from `src/styles/tokens.css`; light and dark; no per-screen colours.
6. **Fluid motion** on every navigation (route, tab, panel, drawer) via Framer Motion, never an instant swap.

Enforced by `src/__tests__/ui-stack-rules.test.ts` (no DOM-string injection, no `.html`/`.js` in `src/`, no link out of the app; its `KNOWN` list is the remaining
debt and can only shrink) and `../tests/ui/test_legacy_ui_frozen.py` (no new file under `sutra_app/ui`). The old server-rendered UI
(`sutra_app/ui/pages`, `sutra_app/ui/static`) is frozen legacy that stays only until this app has replaced it; see `../AGENTS.md`.

## State

Shipped: the stable Sutra Pro app is this UI (since 0.11.0). It has one runtime path, the network: no mock or sample module exists in `src/`, and the build
scans the bundle for sample strings. The ADR-023 "render-only kit" does not govern this UI.

## Run it (dev)

```
cd sutra-pro/webui
npm install
npm run dev
```

Opens Vite on `http://localhost:5273` and proxies `/api` and `/ui` to a running Sutra Pro server (the first free port from 8780). Point it elsewhere with
`SUTRA_API_TARGET`, e.g. `SUTRA_API_TARGET=http://127.0.0.1:8781 npm run dev`.

`npm run dev` needs a running backend; writes need the served token, so use the beta `/webui/` on 8781.

### Scripts

| | |
|--|--|
| `npm run dev` | Vite dev server (proxies `/api` + `/ui` to the backend) |
| `npm run build` | typecheck (`tsc --noEmit`, tests included), `vite build` → `dist/`, then the bundle scan (`scripts/check-bundle.mjs`: fails when a string from `scripts/sample-sentinels.json` is in `dist/`) |
| `npm run typecheck` | types only |
| `npm test` | Vitest (jsdom): unit and component tests, the stack gate |
| `E2E_BASE=http://127.0.0.1:8781 npm run test:e2e` | the end-to-end gate: the app's own api modules and screens against a REAL running server, reads only (skips without `E2E_BASE`) |

## Layout

```
webui/
  index.html            # carries <!--SUTRA-BOOT--> for the server to inject the token
  vite.config.ts        # dev proxy, strict-CSP-friendly build, vitest config
  vitest.e2e.config.ts  # the e2e gate
  src/
    boot.ts             # reads the injected token/version
    api/                # typed client (X-Sutra-Token, error envelope, tab-heal), one module per backend area, SSE (events.ts), boot block (config.ts)
    hooks/              # data hooks (live reads + SSE refetch)
    screens/            # one component per route (Start, Project, Attention, Agent Org, Vault, Library, Work, Recipes, Logs, Settings, Raw chat, ...)
    components/         # chat/ (the live chat engine), node/ (node drawer), org/, shell/ (sidebar, layouts), ui/ (Icon, Pill, ...), common/
    three/              # Three.js graph and spatial views + their fallbacks (WebGLBoundary)
    motion/             # Framer Motion tokens and AnimatedOutlet
    styles/             # tokens (light + dark), base, shell, per-screen css
    lib/theme.ts        # light/dark (data-theme + localStorage)
    e2e/                # the e2e gate
    test/               # test setup
    __tests__/          # unit and component tests
```

## Design system

Warm-paper palette and type from the deck: **Bricolage Grotesque** for display, **Figtree** for body; surfaces `#F3F1EC`/`#FFFFFF`, ink `#1F2421`, accent
families blue/green/amber/red, terracotta accent `#9A4A2F`. All values are CSS custom properties in `src/styles/tokens.css` with a light default, a
`prefers-color-scheme: dark` block, and a `data-theme` manual override. Fluid, not pixel-frozen.

## Routing and motion (every screen inherits these)

- **Router** — `react-router-dom` v6 with **HashRouter** (routes live in the URL fragment, so the server serves one page and needs no catch-all). Nested layout
  routes keep the shell mounted while only the main pane changes.
- **Animation** — **Framer Motion**. `<MotionConfig reducedMotion="user">` wraps the app, so every animation respects `prefers-reduced-motion`.
  `src/motion/transitions.ts` holds the shared tokens; `AnimatedOutlet` animates route changes; the active tab indicator slides via a shared `layoutId`;
  modals and drawers use `AnimatePresence`.

## Live data

Every screen reads its real endpoint: while loading it shows a loading state, on failure an honest error or empty state, never sample data. There is no
mock mode and no switch: `src/api/config.ts` only holds the boot block (`BOOT`) and the SSE event names.

- `src/api/client.ts` — typed fetch client: the `X-Sutra-Token` header, the server's `{error: {code, message, details}}` envelope as `ApiError`, and tab-heal
  (after a server restart the launch token dies; the client re-reads the boot block and replays the write once).
- `src/api/events.ts` — the SSE invalidation stream (`GET /api/events`, loopback, no token); hooks refetch on the named events.
- One `src/api/<area>.ts` per backend area, one hook per screen concern. Session ids are opaque strings, never parsed or built in the UI.

## Serving

- **Boot token.** `index.html` keeps the `<!--SUTRA-BOOT-->` marker so the server (`sutra_app/webhost/boot.py`) injects `{token, version}`; `boot.ts` reads `#sutra-boot`
  and the client sends `X-Sutra-Token`. No cookies (D81).
- **CSP.** The server sets `default-src 'self'; script-src 'self' <hashes>` (D82). The build disables Vite's modulepreload polyfill so the built `index.html`
  has no inline scripts. `connect-src 'self'` permits `/api/*` and the SSE stream.
- **Fonts** are self-hosted (`src/fonts`); a font CDN would be blocked by the CSP and Electron can be offline.
- **Base path.** `base: './'`, so the bundle works wherever FastAPI mounts it. `dist/` is gitignored; the desktop build runs `npm ci && npm run build`
  and bundles it (`scripts/build_desktop_app.py`), and the shell turns the UI and its backend flags on when the bundle is present.
