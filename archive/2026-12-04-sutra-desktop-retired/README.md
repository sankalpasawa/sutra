# Sutra desktop app (2.x), retired 2026-12-04

The 2.x desktop app "Sutra" / "Sutra Beta" and everything that built, tested and shipped it, kept byte for byte. Sutra Pro ([`sutra-pro/`](../../sutra-pro/README.md)) replaces it.

- **title**: Sutra desktop app archive
- **status**: archived; no workflow, hook or test gate runs anything here
- **scope**: the app `sutra-ui`, its release workflows and scripts, its tests in the plugin suite, its docs
- **owner**: Sutra CEO
- **updated**: 2026-12-04
- **direction**: owner, 2026-12-04, "decommission the old sutra app from everywhere, pipeline test gates, it should be present in the repository as part of archived logic"
- **replaced-by**: Sutra Pro, `sutra-pro/`, released by `.github/workflows/sutra-pro-*.yml`
- **source inputs**: `git log`, the archived workflows' own headers, `sutra-pro/tests/release/test_icons.py`
- **restore**: [archive/README.md](../README.md#restore-the-sutra-desktop-app)

## Layout <a id="layout"></a>

Remove the `archive/2026-12-04-sutra-desktop-retired/` prefix from a path and you have where the file lived. Every move was a `git mv`, so `git log --follow <file>` reaches back past the move.

| Archived path | What it did |
|---|---|
| `marketplace/plugin/sutra-ui/` (2148 files) | the app: FastAPI backend, panel UI, Electron shell, installers, its own suites, `scripts/sutra-release.sh` |
| `.github/workflows/release-dmg.yml` | macOS DMGs and delta packs on any `v*` tag, published as the Latest release |
| `.github/workflows/release-windows.yml` | Windows installer and portable exe on the same tags |
| `scripts/release-desktop.sh`, `scripts/_release_edit.py`, `scripts/test-release-desktop.sh` | one-command beta-then-stable release, its CHANGELOG and CURRENT-VERSION edits, their tests |
| `scripts/beta-smoke.sh` | installed, launched and walked a built Sutra Beta on the releasing Mac |
| `marketplace/plugin/tests/unit/test-balance-endpoint.sh` | booted the app's server inside the plugin's test suite |
| `CONTRIBUTING.md` | the desktop beta-then-promote development flow |
| `docs/shadow/` | design record of the app's Shadow feature |

## Left outside on purpose <a id="kept"></a>

| Path | Why |
|---|---|
| `marketplace/plugin/sutra-ui/electron/build/Sutra.icns` | Sutra Pro's logo is this file (its D117): `sutra-pro/tests/release/test_icons.py` and `sutra-pro/scripts/make_icons.py` read it at that path |
| `.gitignore` rules that name `marketplace/plugin/sutra-ui/...` | keep untracked leftovers in existing checkouts ignored; one of them is probed by a paused Shadow mission |
| `marketplace/plugin/lib/` and `marketplace/plugin/lib/tests/` | the plugin's placement engine and importer; the app shipped them but does not own them |
| `marketplace/plugin/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `CURRENT-VERSION.md`, `marketplace/plugin/CHANGELOG.md` | the core plugin's version; desktop tags reused it |

---
provenance: {author: claude (decommission-old-sutra session), date: 2026-12-04, inputs: [owner direction 2026-12-04, git log, archived workflow headers, sutra-pro D117 test], review: none, supersedes: none, confidence: high, gaps: [the release history (GitHub releases, tags, the Latest pointer) is unchanged and lives on GitHub, not here]}
