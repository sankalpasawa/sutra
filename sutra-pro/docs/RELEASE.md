# Releasing sutra-pro

sutra-pro lives in the `sutra-pro/` folder of the Sutra repository (D98); its workflows are the four `.github/workflows/sutra-pro-*.yml` files,
modelled on the old product's (`test-native.yml`, `plugin-release-gate.yml`, `release-dmg.yml`, `release-windows.yml`, D89). The old product has
workflows of its own in the same folder; none of them starts on a change to this folder or on a tag of this product, and none of this
product's starts on a change to the old one (`tests/release/` checks both directions against the old files).

One tag releases everything: the wheel, the two Mac DMGs, the Windows installer and zip land on one GitHub Release. The Mac and Windows downloads are
the **desktop app** (D116): an Electron window (`desktop/`) around the local server, which runs on a Python that ships inside the app. Releases up to
0.1.x were a launcher that opened the browser; the app ids, names and asset names are the same, so a new download replaces the old app in place.

| Part | Workflow | Doc |
|---|---|---|
| the wheel | `sutra-pro-release-wheel` | this file |
| the Mac desktop app and its DMGs (work package REL-2, D116) | `sutra-pro-release-macos` | `docs/RELEASE-macos.md` |
| the Windows desktop app: installer and zip | `sutra-pro-release-windows` | `docs/RELEASE-windows.md` |

## The tag, and why it is not `v*` (D100)

The tag is `sutra-pro-vX.Y.Z` (or `sutra-pro-vX.Y.Z-beta.N`). The old product triggers its release workflows on `v*` and its website and its
installed apps read `/releases/latest`. So a tag of this product never starts with a `v`, and **a release of this product is never marked
"Latest"**: every upload step sets `make_latest: "false"`, and `tests/release/` fails when one does not. The cost is that download links carry the tag:

    https://github.com/sankalpasawa/sutra/releases/download/sutra-pro-vX.Y.Z/<asset>

## One Mac, two apps: the beta and the release (D242)

A change is **tried** in a beta app that is built from the working tree and lives on one Mac only; a **release** is published on GitHub and the published artifacts are
what get installed. Both apps are installed at once:

| | Sutra Pro | Sutra Pro Beta |
|---|---|---|
| from | a release on GitHub | the working tree of a checkout, never published |
| app, bundle id | `/Applications/Sutra Pro.app`, `os.sutra.pro` | `/Applications/Sutra Pro Beta.app`, `os.sutra.pro.beta` |
| data | `~/.sutra-pro` | `~/.sutra-pro-beta` |
| updates itself | yes, from signed releases (Updates below) | never |
| icon | the logo | the logo with an orange BETA band (`scripts/make_beta_icon.py`) |

    scripts/py scripts/install_app.py beta              # build the beta from this tree, prove it starts, install it, open it (a few minutes)
    scripts/py scripts/install_app.py status            # what is installed, what runs, on which port, where the data is
    scripts/py scripts/release.py                       # publish the next patch release on GitHub, then install it as Sutra Pro
    scripts/py scripts/install_app.py release [TAG]     # install a release somebody else published (default: the newest stable tag)

The two share no name a second copy could collide on (`desktop/src/channels.json` is the one place: the app, the packager and the builder read it), so they open
side by side, each with its own server on the first free port from 8780 and its own single-instance lock. A build's channel is written into the `package.json` inside
the app when it is packaged (`node scripts/package.mjs ... --channel beta`) and is read from nowhere else; there is no setting and no environment variable that
makes a stable app use the beta's data folder. A beta never checks for updates (Check for Updates says so); its Settings page still shows the automatic-check
switch, which does nothing there. Linux has no beta.

**On Windows (D432)** the beta is the folder `Sutra Pro Beta` (holding `Sutra Pro Beta.exe`) in `%LOCALAPPDATA%\Programs`, or in `--install-dir`, beside
the installed Sutra Pro, with a Start-menu entry and its own icon (`assets/icon/sutra-pro-beta-windows.ico`). It is not signed and has no installer. It is
closed the way a person closes it (the window's own close, `taskkill /PID` without `/F`, which stops its server), and only when it is idle. To follow `main`
without waiting for releases, keep a checkout that does nothing else, on a branch whose upstream is `origin/main`, and update the beta from it:

    scripts/py scripts/install_app.py beta --pull --install-dir "D:\Programs"   # fetch, fast-forward to origin/main, build, prove, install, open

`--pull` refuses a checkout with changes or without an upstream before anything is built. `release` installs on a Mac only; on Windows the stable app comes
from the release's Setup .exe.

The beta's data folder starts empty (a fresh first run, which is what a change to the first run needs). To try a change against a copy of the real data, which only the
owner decides: quit both apps, remove `~/.sutra-pro-beta`, run `cp -R ~/.sutra-pro ~/.sutra-pro-beta`, and open the beta. The stable folder is only read; the beta works on
its copy, and deleting `~/.sutra-pro-beta` at any time starts it over.

`install_app.py` never quits an app that is working: with an engine run or a reply in progress it stops with exit status 3 and names what runs (`--force` quits it
anyway; nothing is ever killed with SIGKILL). `beta` replaces only the beta; `release` replaces only Sutra Pro and the `sutra-pro` command and checks the DMG's
SHA-256, bundle id, version and seal first. Nothing here touches `~/.sutra-pro`.

`scripts/release.py` is the list below as one command (`--dry-run` says what it would do). It needs `docs/release-notes/X.Y.Z.md` (a few plain lines starting
`### What is new in X.Y.Z`), a clean tree with `origin/main` merged in, and it stops at the first thing wrong: the version already tagged (it names the
`install_app.py release` command instead), the release workflows changed since the last release (a beta tag first, see below), a red or missing `sutra-pro-ci` run on
the commit it would tag, a `main` that moved, a failed release run, a missing asset, a release marked Latest. The tag is never moved or deleted.

## Cut a release

`scripts/release.py` does 1 to 4 and 6 of this list and checks the result. By hand:

1. Tag only a commit whose `sutra-pro-ci` run is green. The release workflows build and verify the artifacts; they do not run the test gate again.
2. Set the version to `X.Y.Z` (plain integers) in `pyproject.toml`, `sutra_app/__init__.py` and `desktop/package.json` (`npm version X.Y.Z --no-git-tag-version` in
   `desktop/` also updates the lock file); `tests/release/` fails when the three differ. Commit it and merge it.
3. Tag that commit and push the tag:

       git tag sutra-pro-vX.Y.Z
       git push origin sutra-pro-vX.Y.Z

   A beta of the same target version is `sutra-pro-vX.Y.Z-beta.1`, `sutra-pro-vX.Y.Z-beta.2`, ... `pyproject.toml` stays at `X.Y.Z` for the betas
   and for the stable tag that promotes them. Betas are published as pre-releases.
4. Watch the three runs. When every job is green the release page carries all the assets.
5. Put the release notes in front of the release text (the workflows write the download table; `gh release edit <tag> --notes-file <file> --latest=false`, with the notes
   followed by the existing text) and install the published release here: `scripts/py scripts/install_app.py release <tag>`.

Run one again for a tag that exists (a failed leg, a bad asset): dispatch from the tag's own ref, so the tree is the tag's tree. A re-run
replaces the assets of that release.

    gh workflow run sutra-pro-release-wheel -f tag=sutra-pro-vX.Y.Z --ref sutra-pro-vX.Y.Z

(`sutra-pro-release-macos` and `sutra-pro-release-windows` take the same two arguments.) A workflow can only be dispatched once it is on the
default branch; a tag push runs the workflow files of the tagged commit.

## What runs

| Workflow | Runs on | Jobs |
|---|---|---|
| `sutra-pro-ci` | a push to any branch or a pull request that changes `sutra-pro/**` (or the workflow), manual | `backend-smoke`, `webui`, `package` (ubuntu-latest) and `desktop` (three systems) |
| `sutra-pro-release-wheel` | push of a tag `sutra-pro-v*`, manual (input `tag`) | `guard`, `build`, `verify` (ubuntu-latest, macos-15 and windows-latest) |
| `sutra-pro-release-macos` | the same tag, manual | `guard`, `dmg` (arm64 and x86_64), `verify` |
| `sutra-pro-release-windows` | the same tag, manual | `guard`, `exe`, `verify` |
| `sutra-pro-release-gate` | manual (input `tag`) | `guard`, `promote` (ubuntu-latest) |

**The two-level release (D514), as it stands.** Level A is `sutra-pro-ci`: it runs on every branch push and pull request. The design had it seal one
**signed, commit- and checksum-pinned** document (the `evidence` job, from a sharded `test` job) for Level B, `sutra-pro-release-gate`, which verifies that
evidence and the prebuilt wheel's checksum in seconds (a hard ten-second budget) and **promotes the prevalidated wheel** without rebuilding or re-testing. Both
Level A jobs were removed on 2026-12-04 (see `backend-smoke` below), so today no evidence is sealed and the gate refuses every commit for want of it: a release is
blocked, never faked. Signing would use the repository secret `SUTRA_EVIDENCE_KEY`.

**Not yet the release path.** `scripts/release.py` still waits for a green `sutra-pro-ci` and lets the tag push rebuild the wheel
(`sutra-pro-release-wheel`); the gate is a tool and a manual workflow beside it. Making it the way a release ships is release work
with three open decisions (D514): which workflow owns the wheel assets, how the version commit is validated before it is tagged
(land the version bump on `main` first), and where the evidence key lives. Until then, do not dispatch `sutra-pro-release-gate`
for a tag that `sutra-pro-release-wheel` has built: the gate refuses to overwrite a wheel already on the release. A change to it,
as to every `sutra-pro-*` workflow, needs a beta tag first; `release.py` checks all of them.

**sutra-pro-ci / backend-smoke.** The reduced backend gate (owner decision, 2026-12-05), one unsharded job on ubuntu-latest: Python 3.11 in `.venv` (`uv venv`, then
`uv pip install -e ".[dev]"`, uv's cache kept between runs), Node 22, then `scripts/backend_smoke.sh` (about 5,800 tests, 8 to 11 minutes). It runs `tests/test_*.py`,
`tests/contracts`, `tests/library` (minus three red files), `tests/orchestrator`, `tests/ui/test_legacy_ui_frozen.py`, `tests/ui/test_legacy_redirect.py`, `tests/ui/test_webui.py`
(the React host and its CSP) and `tests/connectors/test_claude_argv_persist.py` (the D549 pin); a new test file in those folders joins the
gate by itself, and a failing test fails the job. `tests/engine` is not in it: that suite is slow (about 18 minutes and one hang) rather than red, and is tracked
separately; `scripts/gate.sh` still runs everything locally. The list of what is left out and why is at the top of `scripts/backend_smoke.sh` and of the workflow.
A failed test is retried twice, visibly (`--reruns 2`), and a hung test fails after three minutes. The sharded `test` job and the `evidence` job were removed on 2026-12-04;
`sutra-pro-release-gate` still reads evidence that nothing seals now, so it refuses until the full gate and the evidence job are restored.

**sutra-pro-ci / webui.** The web app, one job on ubuntu-latest (20 minutes at most): Node 22, `npm ci` in `webui/`, then `npx tsc --noEmit`, `npx vitest run` (it includes the
UI stack gates and the no-sample-data guard), `npm run build` (the build also scans the bundle for sample strings), the layout audit's selftest (`npm run test:layout:selftest`:
every rule must still fire on a deliberately broken page) and the layout audit itself (`npm run test:layout`). The audit starts headless Chrome and measures every route at 1280, 1024
and 768 px in both themes, in a full-data and an empty state, against the built app served with recorded fixtures (GET only: no server, no model, no quota). Overflow, wrapped labels,
misaligned icons, uneven control heights and text under 11 px fail the job; `webui/scripts/layout/baseline.json` is empty, so any finding, and any warning, fails.
`LAYOUT_REQUIRE=1` makes a missing Chrome a failure rather than a skip. When the audit fails, its report is kept as the `layout-report` artifact for seven days.

**sutra-pro-ci / desktop.** Node 22 (the packager needs 22.12 or newer), `npm ci --ignore-scripts` in `desktop/` (Electron's own 100 MB download is skipped: nothing
here starts it), then `npm test`: the supervisor against a fake server (attach, start, crash, slow start, the stop ladder), the navigation guard, the
pages, the menu, the log, the self-test's verdict and the packager's options. The same tests run on three systems; those that need POSIX signals say so
and skip on Windows. That the packaged app really runs is proved by the release workflows (D120).

**sutra-pro-ci / package.** `uv build` (the sdist, then the wheel from that sdist), `scripts/check_wheel.py` on the wheel, an install of the
wheel into a clean environment outside the checkout, `sutra-pro --help`, and the built `dist/` kept as a workflow artifact.

**sutra-pro-release-wheel / guard** (first, seconds, no costly runner). `scripts/check_release_tag.py` compares the tag with
`[project].version` and writes the release name and the pre-release flag the other jobs use. For a manual run it also requires that the tag already exists.

**sutra-pro-release-wheel / build** (the only job allowed to write). `uv build`, `scripts/check_wheel.py`, then the assets are named, a
checksum is written for each by this same job, and `softprops/action-gh-release@v2` attaches them to the release of the tag, which owns the
release text. A beta tag makes a pre-release.

**sutra-pro-release-wheel / verify.** Downloads what was *published* (not what the build job had on disk), checks both checksums, checks that
the stable-name file is byte-for-byte the versioned wheel, installs the wheel in a fresh environment and runs `sutra-pro --help`,
on ubuntu-latest, macos-15 and windows-latest.

**sutra-pro-release-macos / guard.** The same tag check. **sutra-pro-release-macos / dmg.** Two legs, one per architecture, each built natively: the Electron app is
built with the Python inside it, signed (ad hoc, or Developer ID and notarized when all five secrets exist; `scripts/sign_desktop_app.sh` audits every Mach-O
file before the round trip to Apple), proved by running the signed app with the network cut (`scripts/prove_desktop_app.py`: the window starts its server,
draws the page and stops it; a team runs its first turn), put into a DMG, and attached with its checksum; the proof's picture and logs are kept as an
artifact. **sutra-pro-release-macos / verify.** Both architectures are on the release and the published bytes match their checksums. Details in
`docs/RELEASE-macos.md`.

**sutra-pro-release-windows / guard.** The same tag check. **sutra-pro-release-windows / exe.** Builds the app folder (the Electron app with the Python in
`resources\python`), proves it runs, compiles the installer, proves the installer installs, runs and uninstalls, zips the folder, attaches the four files.
**sutra-pro-release-windows / verify.** Installs the *published* installer and proves the installed copy, and proves the published zip. Details in
`docs/RELEASE-windows.md`.

**sutra-pro-release-gate / guard.** The same `scripts/check_release_tag.py` tag check (the tag must match `[project].version` and already exist), writing
the release name the promote job uses.

**sutra-pro-release-gate / promote** (the only job allowed to write; manual, input `tag`). It resolves the tag's commit, finds the green `sutra-pro-ci` **push** run of
that commit (a `pull_request` run seals its evidence for GitHub's merge commit, not the tag's, so it is skipped) and downloads its `evidence` and `dist`
artifacts, then `scripts/release_gate.py` verifies the signed evidence and the wheel's checksum under a hard **ten-second** budget and **promotes the
prevalidated wheel** — no `uv build`, no tests, no reinstall. On any check the gate itself fails, or on the deadline, it attaches nothing (the current release is
preserved) and keeps a `gate-report` artifact with the failing stage and the real per-stage timings; a failure *before* the gate runs (no green run, no evidence
artifact) stops the job earlier and writes no gate report. On success it writes the
two wheel names and their checksums, exactly as `sutra-pro-release-wheel / build` does, checks that the release carries no wheel yet (it never overwrites
one), and `softprops/action-gh-release@v2` attaches them. (The DMGs and the
Windows installer are still built and signed by `sutra-pro-release-macos` / `-windows`, whose signing secrets live on those runners.)

## Assets

| Asset | What it is |
|---|---|
| `sutra_pro-X.Y.Z-py3-none-any.whl` | The wheel. A beta tag publishes the wheel named for its `X.Y.Z`, on the beta's own release. |
| `sutra_pro-X.Y.Z-py3-none-any.whl.sha256` | Its SHA-256, in `shasum` format. |
| `sutra_pro-py3-none-any.whl` | The same bytes under a stable, version-free name, for scripts that know only the tag. |
| `sutra_pro-py3-none-any.whl.sha256` | Its SHA-256. |
| `Sutra-Pro-arm64.dmg`, `Sutra-Pro-x86_64.dmg` and their `.sha256` | The Mac app (`docs/RELEASE-macos.md`). |
| `Sutra-Pro-Setup-x64.exe`, `Sutra-Pro-win-x64.zip` and their `.sha256` | The Windows app (`docs/RELEASE-windows.md`). |

Checksums are written per asset by the job that built it, as in the old pipeline: a shared aggregate file goes stale when a re-run
replaces an asset, and `shasum -c` then reports a corrupt download that is only bookkeeping.

## The checks

| Where | Check | Failure |
|---|---|---|
| guard | The tag is exactly `sutra-pro-vX.Y.Z` or `sutra-pro-vX.Y.Z-beta.N` (integers, no leading zeros; no `v` tag, no other prefix or suffix) and `X.Y.Z` equals `[project].version`. The beta suffix is ignored in the comparison. | exit 1, one `::error::` line |
| guard | A manual run's tag exists (`git ls-remote`). | `::error::` |
| `check_wheel.py` | Every glob of `[tool.setuptools.package-data]` has at least one wheel member whose source file exists in the tree. A glob with no file in the tree fails too. | one `::error::` per problem |
| `check_wheel.py` | `entry_points.txt` declares `sutra-pro = sutra_app.__main__:main` under `console_scripts`. | same |
| `check_wheel.py` | `METADATA` has `Name: sutra-pro`. | same |
| build | `dist/` holds exactly one wheel, and its name is `sutra_pro-<tag's X.Y.Z>-py3-none-any.whl`. | `::error::` |
| every upload | `make_latest: "false"`, the release name from the guard, `fail_on_unmatched_files`. | `tests/release/` |
| verify | Checksums match, the stable name is the same file, the wheel installs and `sutra-pro --help` exits 0. | job fails |

The same checks run locally: `uv build`, `scripts/py scripts/check_wheel.py dist/*.whl`, `scripts/py scripts/check_release_tag.py sutra-pro-vX.Y.Z`.

## Install a release

Needs [uv](https://docs.astral.sh/uv/) (it fetches Python 3.11 when the machine has none). Use the versioned asset's URL:

    uv tool install https://github.com/sankalpasawa/sutra/releases/download/sutra-pro-vX.Y.Z/sutra_pro-X.Y.Z-py3-none-any.whl
    sutra-pro --help

- Update: `uv tool install --reinstall <the newer wheel's url>`. Remove: `uv tool uninstall sutra-pro`.
- Check a download: in the folder holding both files, `shasum -a 256 -c sutra_pro-X.Y.Z-py3-none-any.whl.sha256`.
- The stable-name file cannot be installed under that name: a wheel name must carry the version, and `uv` and `pip` refuse a name
  without one. It is for scripts that fetch a file knowing only the tag.
- The apps are the easier way for a person: the DMG on a Mac, the installer on Windows.

## Updates

What a person who downloaded the desktop app gets (how it is built and what it will not do: [docs/notes/GAP3-autoupdate.md](notes/GAP3-autoupdate.md)):

- **It checks by itself.** The desktop app asks GitHub for the list of releases a minute after it opens and every 6 hours while it runs: one request, nothing about the
  owner or the data. Settings, About has the switch "Check for updates automatically" (on by default in the desktop app) and shows the last check. The command line and a
  browser-only start never check by themselves, and nothing is asked in offline mode, with the stub connector or during the release self-test. Help (Windows) or the app
  menu (Mac) has "Check for Updates..." for a check on demand.
- **It verifies before anything is replaced.** A newer version of the platform's asset (`Sutra-Pro-arm64.dmg`, `Sutra-Pro-x86_64.dmg` or `Sutra-Pro-Setup-x64.exe`) is
  downloaded in the background into `<data>/updates/<version>/`, its SHA-256 is compared with the published `.sha256`, and then its signature: on a Mac the app inside the
  DMG must have the same Team Identifier and bundle id as the running app, a newer version, an intact seal and Gatekeeper's approval; on Windows the installer must carry a
  valid Authenticode signature from the same publisher. Anything that fails is deleted and nothing is installed.
- **It installs on the owner's word.** One dialog: "Sutra Pro X.Y.Z is ready": Restart Now, Install on Quit, or Later (asked again at the next launch). The app stops its
  own server first; a Mac swaps the bundle with a small helper and puts the old app back if the new one does not answer, Windows runs the verified installer for the
  current user (no prompt). The data folder is never touched.
- **A copy that cannot tell who signed an update only tells.** That is any app signed ad hoc or not signed (a build made without the release secrets, a checkout), and
  today every Windows build: the installer is unsigned until a certificate exists (D102), so on Windows the app tells and the owner runs the new installer. Settings, About says which.
- **The channel rule.** A stable install is offered newer stable releases only; a beta install is offered newer betas and stables. The feed is the `sutra-pro-v*` releases of
  this repository (D100), never the older product's `v*-desktop` releases and never "Latest". One thing a release manager must know: `pyproject.toml` stays at `X.Y.Z` for
  every beta of that version and the packager takes `X.Y.Z` only, so a beta build carries no beta marker and reports itself as the stable `X.Y.Z`; until a build can say it is a beta,
  every installed app is on the stable channel.
- **What a release must publish** for the updater: the three assets above, each with its `<asset>.sha256` (`<hex>  <name>`), under the tag's own download address. The
  release workflows already do; an asset that is missing, renamed or larger than 1 GiB makes that platform tell instead of download.

## Not built

- No upload to PyPI, no signing of the wheel (the checksums are integrity, not authorship), and no sdist among the release assets
  (`sutra-pro-ci` keeps the sdist as a workflow artifact).
- No signing of the Windows files until a certificate exists (D102); the Mac app is ad hoc signed, or Developer ID signed and notarized when all five
  secrets exist. The desktop app updates itself only when it can verify a signature (see Updates above): the updater reads the Sutra Pro release list, never "Latest" (D100).
