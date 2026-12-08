# Releasing sutra-pro

sutra-pro lives in the `sutra-pro/` folder of the Sutra repository (D98); its workflows are the `.github/workflows/sutra-pro-*.yml` files,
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
| `sutra-pro-ci` | a push to any branch or a pull request that changes `sutra-pro/**` (or the workflow), manual | `backend-smoke`, `webui`, `e2e`, `package` (ubuntu-latest), `engine` (four shards, ubuntu-latest), `layout` (four cells, ubuntu-latest), `desktop` (three systems) and `windows-sandbox` (two Windows images) |
| `sutra-pro-release-wheel` | push of a tag `sutra-pro-v*`, manual (input `tag`) | `guard`, `build`, `verify` (ubuntu-latest, macos-15 and windows-latest) |
| `sutra-pro-release-macos` | the same tag, manual | `guard`, `dmg` (arm64 and x86_64), `verify` |
| `sutra-pro-release-windows` | the same tag, manual | `guard`, `exe`, `verify` |
| `sutra-pro-vendor-check` | a push to any branch or a pull request that changes `sutra-pro/**` (or the workflow), manual | `vendor-check` (ubuntu-latest) |

**There is no separate release gate (D567).** A second, dispatch-only workflow once promoted a prebuilt wheel after verifying signed test evidence (D514). Nothing
sealed that evidence after the sharded test jobs were removed, so it refused every commit; the workflow, its scripts and their tests are deleted. The gates are the
`sutra-pro-ci` jobs below, and `scripts/release.py` tags a commit only when `sutra-pro-ci` is green on exactly that commit. A change to any `sutra-pro-*` workflow
needs a beta tag first; `release.py` checks all of them.

**sutra-pro-ci / backend-smoke.** The reduced backend gate (owner decision, 2026-12-05), one unsharded job on ubuntu-latest: Python 3.11 in `.venv` (`uv venv`, then
`uv pip install -e ".[dev]"`, uv's cache kept between runs), Node 22, then `scripts/backend_smoke.sh` (about 5,800 tests, 8 to 11 minutes). It runs `tests/test_*.py`,
`tests/contracts`, `tests/library` (minus three red files), `tests/orchestrator`, `tests/ui/test_legacy_ui_frozen.py`, `tests/webhost`
(the React host: its served index and CSP, the HTML error pages, the boot injector, the redirects of the old addresses; D584), `tests/connectors/test_claude_argv_persist.py` (the D549 pin), `tests/connectors/test_claude_windows_cmd.py` (the D585 pin: the Windows command line) and `tests/connectors/test_worker_sandbox.py` (the D587 pin: with the worker-sandbox flag off, and on Windows with it on, the command of every Claude call is what it was); a new test file in those folders joins the
gate by itself, and a failing test fails the job. `tests/engine` is not in it: it has its own sharded job, `engine` (below, D582); `scripts/gate.sh` still runs
everything locally. The list of what is left out and why is at the top of `scripts/backend_smoke.sh` and of the workflow.
A failed test is retried twice, visibly (`--reruns 2`), and a hung test fails after three minutes. The sharded `test` job and the `evidence` job were removed on 2026-12-04.

**sutra-pro-ci / engine.** The engine suite (`tests/engine`, about 4,800 tests, 20 minutes on one machine) as four shards at once, each its own ubuntu-latest runner named `engine (shard N of 4)`
with a 20-minute limit (D582; a shard takes 3 to 6 minutes of tests on the runners, a job under 8 with the install). Each shard sets up Python 3.11 in `.venv`, Node 22 (the bundled srt is started by the sandbox tests) and `uv pip install -e ".[dev]"`, then runs
`scripts/backend_smoke.sh --engine` with `SUTRA_SHARD_TOTAL=4` and `SUTRA_SHARD_INDEX=1..4`: `tests/conftest.py` keeps one shard of the collection, a test FILE is the unit of the split (packed by test
count, largest first), so a new file in `tests/engine` joins a shard by itself and `tests/release/` pins that the four shards cover every file exactly once. The pytest options are the smoke gate's
(`--timeout=180`, `--reruns 2`, `--durations=15`: the slowest tests of each shard are printed, which is how a shard that grows towards its limit is seen before it fails), `fail-fast` is off, and a failing
test in any shard fails the job and so the workflow. The suite was not slow but red (29 stale tests and the environment-sensitive ones), which the earlier text here and in the workflow got wrong;
D581 fixed or re-pointed what the document chain and the environment had left stale and D582 gates the folder. `scripts/backend_smoke.sh --engine` runs the same suite on one machine.

**sutra-pro-ci / webui.** The web app's unit gate, one job on ubuntu-latest (15 minutes at most; the whole job took about 15 of its old 20 minutes with the layout audit in it, the audit alone about 9.3): Node 22, `npm ci` in `webui/`, then `npx tsc --noEmit`,
`npx vitest run` (it includes the UI stack gates and the no-sample-data guard) and `npm run build` (the build also scans the bundle for sample strings). The layout audit and the
real-server end-to-end gate are their own jobs below (D568): they took most of this job's old 20 minutes.

**sutra-pro-ci / layout (state/theme).** The layout audit, a matrix job of four cells, `full/dark`, `full/light`, `empty/dark` and `empty/light`, each on its own ubuntu-latest runner with
its own name and a 15-minute limit; any cell that finds anything fails the job and so the workflow, and `fail-fast` is off so every cell reports. The four are exactly the shards
`npm run test:layout` plans (`webui/scripts/layout/shards.mjs`: one per state and theme; together they are every page), so `tests/release/` asks the planner itself and fails when
the matrix and the plan differ. A cell installs the packages, builds the app (the audit serves `webui/dist`), runs the audit's selftest (`npm run test:layout:selftest`: every rule
must still fire on a deliberately broken page), then audits its cell: headless Chrome measures every route at 1280, 1024 and 768 px in that theme and state (a full-data state and an
empty one), against the built app served with recorded fixtures (GET only: no server, no model, no quota). Overflow, wrapped labels, misaligned icons, uneven control heights and
text under 11 px fail the cell; `webui/scripts/layout/baseline.json` is empty, so any finding, and any warning, fails. The split is valid only while that file is empty (with entries the
runner audits as one process so a baseline entry is not called stale in a cell that never visits its page); a test pins that too. `LAYOUT_REQUIRE=1` makes a missing Chrome a
failure rather than a skip. When a cell fails, its report is kept as the `layout-report-<state>-<theme>` artifact for seven days.

**sutra-pro-ci / e2e.** The web app against a real server, one job on ubuntu-latest (20 minutes at most): Python 3.11 in `.venv`, `uv pip install -e .`, Node 22, `npm ci` and `npm run build`
in `webui/`, then it starts `scripts/run.sh` on a free port with a throwaway `SUTRA_DATA_DIR`, `SUTRA_TOKEN`, `SUTRA_WEBUI=1`, `SUTRA_VAULT_V1=1`, `SUTRA_NODES_V1=1`, `SUTRA_WORK_V1=1`,
`SUTRA_RECIPES_V1=1` and `SUTRA_OFFLINE=1` (the flags the desktop app sets for the React screens, and no model), waits for `GET /api/health`, seeds one team through `POST /api/chart/changes`
(a chart change: no run, no chat turn, no model call) and runs `E2E_BASE=http://127.0.0.1:<port> npm run test:e2e` (`webui/src/e2e`: the app's own api modules, hooks and every screen
against the live server, 52 tests today, reads only). The server's log is shown when a step failed and the server is stopped in a last step that always runs. To run the same locally:
build `webui/`, start `scripts/run.sh` with those variables on a free port, seed with the same POST, then `E2E_BASE=... npm run test:e2e` in `webui/`, and stop the server.

**sutra-pro-ci / desktop.** Node 22 (the packager needs 22.12 or newer), `npm ci --ignore-scripts` in `desktop/` (Electron's own 100 MB download is skipped: nothing
here starts it), then `npm test`: the supervisor against a fake server (attach, start, crash, slow start, the stop ladder), the navigation guard, the
pages, the menu, the log, the self-test's verdict and the packager's options. The same tests run on three systems; those that need POSIX signals say so
and skip on Windows. That the packaged app really runs is proved by the release workflows (D120).

**sutra-pro-ci / windows-sandbox.** The Windows sandbox of D571 proved on GitHub's real Windows machines (D573): a matrix job of two images, `windows-latest` (Windows Server 2025, x64) and
`windows-11-arm` (Windows 11 Enterprise, ARM64), 20 minutes at most each, both GitHub-hosted (a rule over every workflow refuses a self-hosted label). Each is a throwaway VM with an
administrator account whose consent prompt elevates without asking, so the one-time setup needs no click. Steps: Python 3.11 in `.venv` (`uv venv`, uv's own Pythons kept in the runner's temp
folder, which every user can read), `uv pip install -e .`, Node 22, then `.venv/Scripts/python.exe scripts/windows_sandbox_ci.py --out "$RUNNER_TEMP/windows-sandbox"`. That script starts the
app's own server on a free port with a throwaway data folder, `SUTRA_OFFLINE=1` (no model call, and it asks only `/api/health` and the sandbox routes), `J2_SANDBOX=1` and the e2e job's flags,
and asserts, step by step, each as one exact value: the state before the setup, the engine's refusal of a real run and the owner's switch "run without the sandbox" (D574), the real `srt-win.exe user status` JSON, the one-time setup through
`POST /api/engine/sandbox/setup` (the route the button uses) and the local user, group and registry key it makes, `scripts/windows_sandbox_check.py --assert` (a real sandboxed launch: argv with
spaces, the environment, the account, a refused read and write, a blocked host) from a folder with a space and one with an accented letter, as an administrator without the administrator's token
and as a standard user, then `windows-uninstall` and the state again, and what a standard user gets when the setup was not done. A red step fails the job; the next steps that do not depend on it
still run. The job then stops what it started, writes the table to the job summary and uploads `windows-sandbox-<image>` (`results.json` with the seconds of every step, `summary.md`, the raw
answers and the server logs), whether it passed or not. What a GitHub machine cannot show, and what the app does there, is in [WINDOWS-SANDBOX-CHECK.md](WINDOWS-SANDBOX-CHECK.md). Because it is a
change to a `sutra-pro-*` workflow, a beta tag must show this job green on both images (and the Windows legs of the three release workflows) before a release.

**sutra-pro-ci / package.** The wheel carries the React app and serves it by default (D566), so the app comes first: Node 22, `npm ci` and `npm run build` in `webui/`, then
`scripts/stage_webui.py` copies `webui/dist` (without source maps) into `sutra_app/webui_dist`, which `pyproject.toml` lists as package data and `MANIFEST.in` puts in the
sdist. Then `uv build` (the sdist, then the wheel from that sdist), `scripts/check_wheel.py` on the wheel, an install of the wheel into a clean environment outside the checkout,
`sutra-pro --help`, `scripts/prove_wheel_serves_react.py` on the installed command (it starts it offline on a throw-away folder with no setting at all and asks it: `GET /` must
be a 307 into `/webui/`, the page must carry its launch token and name a script the server serves, the Vault, Work and Recipes routes must exist; and with `SUTRA_WEBUI=0` the
old home must be back and `/webui/` a 404), and the built `dist/` kept as a workflow artifact. Locally: `scripts/py scripts/stage_webui.py --build`, `uv build`, then the same two
scripts on the wheel.

**sutra-pro-vendor-check / vendor-check.** The vendoring gate (D588), its own workflow with one job on ubuntu-latest (10 minutes at most, about a minute and a half in practice):
a full checkout (`fetch-depth: 0`, because the pinned J2 is read from the history), `uv venv .venv --python 3.11` (`scripts/py` needs it; nothing is installed), then
`scripts/py scripts/vendor_j2.py --from-git --check`. The script unpacks `git archive <BASELINE> prototypes/j2` into a temporary folder, rebuilds the whole engine tree in memory
(J2 plus every numbered patch, `VENDORED.md`) and compares it with the checkout. It prints one `differs:` entry per file with one line per differing region ("line 5240 (inside P89):
expected ..., found ...", or "outside every patch": an edit nobody wrote down), then `missing:` and `not in the J2 snapshot:` lines, a hint and a last line `vendor_j2 --check: N files, ok`
or `N problem(s)`; Sutra's own data files are held to the sha256 the script pins. Any problem fails the job: the job summary shows the whole report. It runs on the same pushes and pull requests as
`sutra-pro-ci` (a change under `sutra-pro/**`) and by hand; it does not wait for the other jobs and `release.py` does not wait for it (a follow-up). Locally, from a clone with history:
`scripts/py scripts/vendor_j2.py --from-git --check`, and `tests/engine/test_vendor_check.py` runs the same check. A change to the engine is an Edit in `scripts/vendor_j2.py` and the same
change to the vendored file in one commit; a new workflow file needs a beta tag, and this one rides in the one beta of the closeout (0.17.0-beta.1), which must show it green on that commit.

**sutra-pro-release-wheel / guard** (first, seconds, no costly runner). `scripts/check_release_tag.py` compares the tag with
`[project].version` and writes the release name and the pre-release flag the other jobs use. For a manual run it also requires that the tag already exists.

**sutra-pro-release-wheel / build** (the only job allowed to write). The same steps as `package` (build and stage the React app, `uv build`, `scripts/check_wheel.py`, install the
wheel in a clean environment and prove with `scripts/prove_wheel_serves_react.py` that it serves the React app by default), then the assets are named, a
checksum is written for each by this same job, and `softprops/action-gh-release@v2` attaches them to the release of the tag, which owns the
release text. A beta tag makes a pre-release.

**sutra-pro-release-wheel / verify.** Downloads what was *published* (not what the build job had on disk), checks both checksums, checks that
the stable-name file is byte-for-byte the versioned wheel, installs the wheel in a fresh environment and runs `sutra-pro --help`,
on ubuntu-latest, macos-15 and windows-latest.

**sutra-pro-release-macos / guard.** The same tag check. **sutra-pro-release-macos / dmg.** Two legs, one per architecture, each built natively (the React app is built and staged
into the wheel first, as above: `check_wheel.py` refuses a wheel without it; the same step is in the Windows build): the Electron app is
built with the Python inside it, signed (ad hoc, or Developer ID and notarized when all five secrets exist; `scripts/sign_desktop_app.sh` audits every Mach-O
file before the round trip to Apple), proved by running the signed app with the network cut (`scripts/prove_desktop_app.py`: the window starts its server,
draws the page and stops it; a team runs its first turn), put into a DMG, and attached with its checksum; the proof's picture and logs are kept as an
artifact. **sutra-pro-release-macos / verify.** Both architectures are on the release and the published bytes match their checksums. Details in
`docs/RELEASE-macos.md`.

**sutra-pro-release-windows / guard.** The same tag check. **sutra-pro-release-windows / exe.** Builds the app folder (the Electron app with the Python in
`resources\python`), proves it runs, compiles the installer, proves the installer installs, runs and uninstalls, zips the folder, attaches the four files.
**sutra-pro-release-windows / verify.** Installs the *published* installer and proves the installed copy, and proves the published zip. Details in
`docs/RELEASE-windows.md`.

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
| `check_wheel.py` | The wheel holds the React app (D566): `sutra_app/webui_dist/index.html` with the one `<!--SUTRA-BOOT-->` marker and at least one `assets/*.js`; its `config.py` names `REACT_SWITCHES` (the default is wired); neither `config.py`, `webhost/webui.py` nor `main.py` still says the React UI is off by default. | same |
| `prove_wheel_serves_react.py` | The installed command serves the React app with no setting at all, and `SUTRA_WEBUI=0` brings the old pages back. | one `::error::` per problem and the end of the server's log |
| build | `dist/` holds exactly one wheel, and its name is `sutra_pro-<tag's X.Y.Z>-py3-none-any.whl`. | `::error::` |
| every upload | `make_latest: "false"`, the release name from the guard, `fail_on_unmatched_files`. | `tests/release/` |
| verify | Checksums match, the stable name is the same file, the wheel installs and `sutra-pro --help` exits 0. | job fails |

The same checks run locally: `scripts/py scripts/stage_webui.py --build`, `uv build`, `scripts/py scripts/check_wheel.py dist/*.whl`, `scripts/py scripts/check_release_tag.py sutra-pro-vX.Y.Z`.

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
- **A Mac copy that runs from its disk image does not try.** An app opened from the mounted DMG (a volume under `/Volumes` whose folder cannot be written) or run by macOS from
  its temporary read-only copy (`AppTranslocation`) cannot swap itself, so it downloads nothing. It says so once at start (one dialog, and Settings, About) and, when a newer
  version is out, in the update dialog: "Drag Sutra Pro to the Applications folder, then open it from there." An app on an external drive the owner can write to is an
  install and updates in place as before. The dialog for an install folder the owner cannot write to never tells them to drag the app into a disk image (D580).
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
