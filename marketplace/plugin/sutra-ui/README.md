# sutra-ui (archived)

The desktop app that lived here was retired on 2026-12-04. Its code is at `archive/2026-12-04-sutra-desktop-retired/marketplace/plugin/sutra-ui/`; Sutra Pro (`sutra-pro/`) replaces it.

- **title**: sutra-ui placeholder
- **status**: archived; one file left here on purpose
- **scope**: this folder
- **owner**: Sutra CEO
- **updated**: 2026-12-04
- **source inputs**: `archive/README.md`, `sutra-pro/tests/release/test_icons.py`, `sutra-pro/scripts/make_icons.py`

Only `electron/build/Sutra.icns` stays. Sutra Pro's logo is that file (its D117): `sutra-pro/tests/release/test_icons.py` compares Sutra Pro's icon to it byte for byte and `sutra-pro/scripts/make_icons.py` derives every icon from it, both at this exact path. Move or delete it only after changing those two. To bring the app back, see [archive/README.md](../../../archive/README.md#restore-the-sutra-desktop-app).

---
provenance: {author: claude (decommission-old-sutra session), date: 2026-12-04, inputs: [archive/README.md, sutra-pro D117 test and script], review: none, supersedes: the app's own README, now archived, confidence: high, gaps: []}
