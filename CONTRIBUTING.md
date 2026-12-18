# Contributing to Sutra

Where each kind of change in this repository goes, and which gate checks it.

- **title**: Contributing guide
- **status**: active
- **scope**: the whole repository
- **owner**: Sutra CEO
- **updated**: 2026-12-04
- **source inputs**: `sutra-pro/AGENTS.md`, `marketplace/plugin/VERSIONING.md`, `.github/workflows/`, `archive/README.md`

| You are changing | Read first | Checked by |
|---|---|---|
| Sutra Pro, the desktop app (`sutra-pro/`) | [sutra-pro/AGENTS.md](sutra-pro/AGENTS.md): try it in a local beta, push, release only when the owner asks | `sutra-pro/scripts/gate.sh`, `.github/workflows/sutra-pro-ci.yml` |
| Sutra VSM, the VSM web app (`sutra-vsm/`) | [sutra-vsm/README.md](sutra-vsm/README.md); release by tagging `sutra-vsm-vX.Y.Z` | `.github/workflows/sutra-vsm-ci.yml`, `sutra-vsm-release.yml` |
| The core plugin (`marketplace/plugin/`) | [marketplace/plugin/README.md](marketplace/plugin/README.md), [VERSIONING.md](marketplace/plugin/VERSIONING.md) | `.github/workflows/plugin-release-gate.yml` |
| The Native plugin (`marketplace/native/`) | [marketplace/native/README.md](marketplace/native/README.md) | `.github/workflows/test-native.yml` |
| The website (`website/`) | the page you edit; a push to `main` publishes it | `.github/workflows/deploy-website.yml` |

The 2.x desktop app ("Sutra" / "Sutra Beta", `marketplace/plugin/sutra-ui/`) was retired on 2026-12-04. Its code, its release pipeline and the previous version of this guide, which described its beta-then-promote flow, are in [archive/2026-12-04-sutra-desktop-retired/](archive/2026-12-04-sutra-desktop-retired/README.md). Nothing builds, tests or releases it any more.

---
provenance: {author: claude (decommission-old-sutra session), date: 2026-12-04, inputs: [sutra-pro/AGENTS.md, .github/workflows/, archive/README.md], review: none, supersedes: archive/2026-12-04-sutra-desktop-retired/CONTRIBUTING.md, confidence: high, gaps: []}
