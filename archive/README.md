# Archive

Retired code and docs, kept verbatim so their history and a restore stay possible. No workflow, hook or test gate runs anything under `archive/`.

- **title**: Archive index
- **status**: active index
- **scope**: every entry under `archive/`
- **owner**: Sutra CEO
- **updated**: 2026-12-04
- **source inputs**: the README of each entry below; owner direction 2026-12-04, "decommission the old sutra app from everywhere, pipeline test gates, it should be present in the repository as part of archived logic"

## What is here <a id="index"></a>

| Entry | What | Retired | Why |
|---|---|---|---|
| [`2026-12-04-sutra-desktop-retired/`](2026-12-04-sutra-desktop-retired/README.md) | the 2.x desktop app "Sutra" / "Sutra Beta" (`sutra-ui`), its release workflows and scripts, its tests in the plugin suite, its docs | 2026-12-04 | replaced by Sutra Pro, [`sutra-pro/`](../sutra-pro/README.md) |
| [`2026-09-08-writing-style-consolidation/`](2026-09-08-writing-style-consolidation/) | five writing skills and `READABILITY-STANDARD.md` | 2026-09-08 | folded into `core:writing-style` (D72) |
| [`2026-09-02-vercel-retired/`](2026-09-02-vercel-retired/README.md) | the Vercel deploy workflow and its config | 2026-09-02 | the site publishes to GitHub Pages only (D65) |
| [`sutra-ui-sidecar/`](sutra-ui-sidecar/README.md) | the desktop app's SilverBullet sidecar | 2026-08-26 | replaced inside the app by a vendored editor |
| [`2026-05-01-py3-removed-from-bootstrap/`](2026-05-01-py3-removed-from-bootstrap/README.md) | `_sutra_project_lib.py` | 2026-05-01 | `/core:start` bootstrap moved to bash and jq (plugin v2.13.0) |
| `native-plugin-json-v1.0.2-superseded-by-canonical.json` | the Native plugin's v1.0.2 manifest | 2026-05-01 | superseded by the canonical manifest |
| [`package-v1.2.1-retired/`](package-v1.2.1-retired/ARCHIVED.md) | the npm package `sutra-os@1.2.1` | 2026-04-23 | distribution moved to the Claude Code plugin |

## Restore the Sutra desktop app <a id="restore-the-sutra-desktop-app"></a>

Every file in `2026-12-04-sutra-desktop-retired/` sits at its original repository path with that prefix added; its README lists them. Restoring the workflows turns desktop releases back on: the next `v*` tag builds and publishes a release again.

Whole restore, the exact state before the archive: revert the commits whose subject starts with `decommission(desktop):`, newest first, except `plugin gate's replay-scope step survives a large diff`. Keep that one: it is a standalone fix to `.github/workflows/plugin-release-gate.yml`, and a restore lists as many changed paths as the archive did. If the pull request was merged as one commit, revert that commit and then re-apply the one-line fix (`git revert -m 1 <sha>` for a merge commit, plain `git revert <sha>` for a squash).

```console
git log --format='%h %s' --grep='^decommission(desktop):'
git revert --no-edit <newest-sha> ... <oldest-sha>
```

Partial restore, for example only the app or only the workflows, from the repository root:

```bash
A=archive/2026-12-04-sutra-desktop-retired
git rm -q marketplace/plugin/sutra-ui/README.md    # the placeholder that stands in for the app
git rm -q CONTRIBUTING.md                          # only when restoring the old CONTRIBUTING.md
git ls-files -- "$A" | grep -v "^$A/README.md$" | while IFS= read -r f; do
  dest="${f#"$A"/}"; mkdir -p "$(dirname "$dest")"; git mv "$f" "$dest"
done
```

Narrow the `git ls-files` path to restore one part, for example `"$A/.github/workflows"`. After a partial restore of the app, point the `updates.py` line in `.ownership-allowlist` back at `marketplace/plugin/sutra-ui/updates.py`. Check 3 of `marketplace/plugin/tests/temp-root-guard-test.sh` re-arms by itself once `marketplace/plugin/sutra-ui/test_*.py` exist again.

---
provenance: {author: claude (decommission-old-sutra session), date: 2026-12-04, inputs: [owner direction 2026-12-04, the READMEs of each entry, git log], review: none, supersedes: none, confidence: high, gaps: [the restore loop was exercised on a scratch copy only, not on main]}
