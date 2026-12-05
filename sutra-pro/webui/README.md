# Sutra Pro — Web UI (React + TypeScript + Vite)

The desktop UI of Sutra Pro, rebuilt from the approved 12-screen concept deck as a
React single-page app. **Three.js is reserved for the graph/spatial views only**
(Vault local/global graph + backlinks, the Agent Org node graph, the Map view);
every flat screen is plain React.

Two standing rules from the founder, baked in at the scaffold so every screen
inherits them:
1. **Pure React** — every screen is a component (JSX); no static HTML content
   pages and no DOM-string injection. The deck's screens 00–09 are reference
   styling, re-implemented as components.
2. **Fluid animation on every navigation** — route, tab, panel and drawer
   transitions glide via **Framer Motion**, never instant-swap, and respect
   `prefers-reduced-motion`.

This replaces the old FastAPI-served static HTML UI (`sutra_app/ui/pages/*.html` +
`static/js/*`). It talks to the **existing** backend — the `/api/*` routes and the
SSE stream — and never rewrites the Python.

## Status — built in reviewable chunks

| Chunk | Scope | State |
|-------|-------|-------|
| 1 | Scaffold + app shell: sidebar + compact ribbon, routing, Framer Motion layer (route/tab transitions), boot/token API client, mock data, Start first pass, design tokens | PR #260 |
| 2 | Flat screens: Start (full), New-project flow, Project (General/The work/Website), Library | PR #261 |
| 3 | Three.js views: Vault (reader + graph + backlinks), Agent Org / Map (solar-system) | PR #262 |
| **4** | Backend wiring: live `/api/*` + SSE behind a flag with mock fallback; status dots live | **this PR** |

## Retiring ADR-023 (the "render-only kit")

The previous UI canon (ADR-023: a render-only kit with truth-classed fields and three
fixed v1 components) is **superseded** by this React app built from the new deck. This
chunk does not touch `DECISIONS.md` on purpose — parallel sessions are allocating
D-numbers concurrently, so the formal decision entry (retire ADR-023 → React/Vite +
Three.js) should be assigned its D-number at integration time to avoid a collision.
The rationale lives here and in the PR description until then.

## Run it (dev)

```
cd sutra-pro/webui
npm install
npm run dev
```

Opens Vite on `http://localhost:5273`. The shell renders on **mock data**
(`src/data/mock.ts`, `USE_MOCK = true`) so it runs with no backend. To point the dev
proxy at a running Sutra Pro server (it binds the first free port from 8780), set
`SUTRA_API_TARGET`, e.g. `SUTRA_API_TARGET=http://127.0.0.1:8781 npm run dev`.

### Scripts

| | |
|--|--|
| `npm run dev` | Vite dev server (proxies `/api` + `/ui` to the backend) |
| `npm run build` | typecheck (`tsc --noEmit`) then `vite build` → `dist/` |
| `npm run typecheck` | types only |
| `npm test` | Vitest (jsdom) |

## Layout

```
webui/
  index.html            # carries <!--SUTRA-BOOT--> for the server to inject the token
  vite.config.ts        # dev proxy, strict-CSP-friendly build, vitest config
  src/
    boot.ts             # reads the injected token/version (dev fallback)
    api/                # typed client (X-Sutra-Token), SSE stub, shared types
    data/mock.ts        # mock projects/sections until /api exposes them
    lib/theme.ts        # light/dark (data-theme + localStorage)
    components/
      ui/Icon.tsx        # deck line icons
      shell/             # Sidebar (264px), Ribbon (56px), layouts, StatusDot, nav
      common/            # Placeholder
    screens/            # Start, Project, Vault, and later-chunk stubs
    styles/             # tokens (light+dark) + base + shell + screens
```

## Design system

Warm-paper palette and type from the deck (screens 10/11) and the architecture doc:
**Bricolage Grotesque** for display, **Figtree** for body; surfaces `#F3F1EC`/`#FFFFFF`,
ink `#1F2421`, accent families blue/green/amber/red, terracotta accent `#9A4A2F`. All
values are CSS custom properties in `src/styles/tokens.css` with a light default, a
`prefers-color-scheme: dark` block, and a `data-theme` manual override. The deck is
drawn at 1440×900; this implementation is fluid, not pixel-frozen.

## Routing & motion (architectural — every screen inherits these)

- **Router** — `react-router-dom` v6 with **HashRouter** (routes live in the URL
  fragment, so the server serves one page and needs no catch-all). Nested layout
  routes (`StandardLayout`, `VaultLayout`) keep the shell mounted while only the
  main pane changes.
- **Animation** — **Framer Motion**. `<MotionConfig reducedMotion="user">` wraps
  the app, so every animation respects `prefers-reduced-motion` (transforms
  dropped, opacity kept) with no per-component branching. `src/motion/transitions.ts`
  holds the shared tokens (durations, ease-out).
  - **Route transitions** — `src/motion/AnimatedOutlet.tsx` wraps the routed
    screen in `AnimatePresence` (`mode="wait"`, keyed on pathname): the old screen
    leaves, the new one enters, while the sidebar/ribbon stay put.
  - **Tabs** — the active indicator is a `motion.span` with a shared `layoutId`
    (slides between tabs); tab bodies cross-fade.
  - **Later chunks inherit this layer** — modals/drawers (`AnimatePresence`
    open/close), list reorders (`layout` prop), and the Three.js views compose on
    top of it.
- **Pure React** — components/JSX only; no `dangerouslySetInnerHTML` / DOM-string
  injection. The only `.html` is the Vite entry (`index.html`), the mount point
  every React app needs.

## Live data (the mock ↔ live switch)

The UI runs on **mock data by default** and lights up with the real backend behind a
single flag — `src/api/config.ts` `LIVE`, which is on when the real server injected a
non-dev boot token (the app is served by FastAPI) or forced in dev with
`VITE_SUTRA_LIVE=1` (see `.env.example`).

- `src/data/source.ts` is the one place mock-vs-live is decided: each getter tries the
  live endpoint in live mode and **falls back to mock on any error** (endpoint missing,
  backend down, 404), so the UI always runs.
- `src/api/live.ts` — typed fetchers for the existing routes. Reads need no token;
  writes (`POST /api/projects`) send `X-Sutra-Token`. `GET /api/projects` (`ProjectOut[]`)
  maps to the sidebar's status dots; the Start/New composer calls `POST /api/projects`.
- `src/api/events.ts` — the **SSE invalidation stream** (`GET /api/events`, loopback, no
  token). EventSource listens for the orchestrator's named events (`project.updated`,
  `node.updated`, …) and the hooks refetch on them.
- **Vault / Library** read through the source too, so they auto-upgrade to `/api/vault/*`
  the moment the `sutra-vault-be` session's endpoints land — just a `TODO(chunk-4)` flip,
  no UI change (they 404 and fall back to mock today).

Still pending integration (own follow-up): the FastAPI route that serves the built SPA
through the boot mechanism, the Electron shell pointing at it, and self-hosting the fonts
(the CSP notes below). Those touch Python/Electron that the backend session owns.

## Serving (chunk 4 notes — read before wiring into the app)

The build is shaped for the existing server now, so the wire-up is mechanical later:

- **Boot token.** `index.html` keeps the `<!--SUTRA-BOOT-->` marker so `render_page`
  (`sutra_app/ui/boot.py`) injects `{token, version}`. `boot.ts` reads `#sutra-boot`
  and the client sends `X-Sutra-Token` — no cookies (D81).
- **CSP.** The server sets `default-src 'self'; script-src 'self' <hashes>` (D82). The
  build disables Vite's modulepreload polyfill so the built `index.html` has **no inline
  scripts** (all module scripts are same-origin `src`, allowed by `'self'`). `connect-src
  'self'` already permits `/api/*` + SSE.
- **Fonts.** `default-src 'self'` blocks font CDNs and Electron can be offline, so the
  Google Fonts `<link>` in `index.html` is **dev-only**; production must self-host the
  woff2 under `/ui`. The CSS falls back to `system-ui` regardless.
- **Routing.** HashRouter keeps client routes in the fragment, so the server serves one
  page and needs no catch-all; deep links work inside Electron.
- **Base path.** `base: './'` so the bundle works wherever FastAPI mounts it (e.g.
  `/ui/webui/`). `dist/` is gitignored (never committed).

## Backend contracts preserved

Session ids are opaque strings over HTTP and are never parsed or constructed in the UI.
Where an endpoint does not exist yet (e.g. `/api/vault/*`), the data is mocked
client-side with a `TODO(chunk-4)` marker; the Python backend lands separately.
