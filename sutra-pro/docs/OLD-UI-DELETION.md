# Deleting the old UI (D532): the corrected list

Written by D584, 2026-12-08. **Nothing in `sutra_app/ui` is deleted by D584**: D532 wants a stable release that ships the React app on by default, one beta and stable cycle with no
redirect hits, and the owner's word. This document is what that day's pull request does, so it is one reviewable step and not a search for what breaks.

The old master plan said: remove `sutra_app/ui/{pages,static}`, the page routers (keep `install_error_pages`), `tests/ui/*`, `scripts/port_j2_ui.py`, `legacy_ui_files.txt`, the backend
`team_href/node_href/link` fields, and the redirect one release later. It was missing the React host (moved by D584, so the step below no longer touches it) and everything in
sections 2.1, 2.4, 2.5 and 4. The list was rehearsed on a scratch copy of the tree (section 7); where a step was only found by a failing test and not carried out, section 7 says so.

## 1. When: the conditions, and where each stands

| Condition (D532, D566) | State at D584 | How to check it again |
|---|---|---|
| C1. A stable release ships the React app with `webui` on by default | met: 0.16.0 (D566: the wheel holds the app, `Settings.load` turns it on, `prove_wheel_serves_react.py` runs the installed command); 0.16.2 is the current stable line | `docs/release-notes/0.16.0.md`; `scripts/py -m pytest tests/release/test_prove_wheel_serves_react.py tests/orchestrator/test_config.py` |
| C2. The feature audit shows the team page, the Library and the Raw chat implemented | the closeout audit of 2026-12-08 reads them SHIPPED (`final-audit-2026-12-08/results/`, outside the repo); the owner confirms | the audit files; `webui/src/screens/team`, `library`, `RawChatScreen.tsx` |
| C3. Nothing in the React app or the desktop app links to the old pages, and the five avatars live in `webui/src/assets/avatars/` | met: the grep under this table finds two comments and no code; `asha dev kabir mira nora` `.webp` are in `webui/src/assets/avatars/`; `ui-stack-rules.test.ts` and `no-hardcoded-routes.test.ts` have empty `KNOWN` lists | the grep; `cd webui && npx vitest run src/__tests__/ui-stack-rules.test.ts` |
| C4. One beta and one stable cycle show no redirect hit | the owner's wait; there is no counter (D566 rejected counting) | the owner |
| The owner's go (D532-3) | not given | the owner |

The C3 grep, production files only (the tests of `webui/src` assert that no such link exists, and its fixtures carry the server's `link` fields, which React never reads):
`grep -rnE "[\"'\`]/(ui|d)/|[?]pane=|[\"'\`]/console" webui/src desktop/src | grep -vE "/(__tests__|test)/|[.]test[.]"`. Its two hits today are comments, in `webui/src/hooks/useRawChat.ts` and `webui/src/lib/routes.ts`.

## 2. The step

One pull request from the then-current `main`, commits in this order. Run the checks of section 6 after each group.

### 2.0 Tag, then branch

`git tag legacy-ui-final <the last commit that has the old UI>` and push the tag (D532: git history and a tag are the archive; never move or delete a tag). Never `archive/`.

### 2.1 Move first what outlives `tests/ui`

| What | Where it goes | Why |
|---|---|---|
| `tests/ui/cdp.py` (the headless-Chrome driver) | `tests/e2e/cdp.py` | five end-to-end files import it: `test_browser_chat_composer.py`, `test_browser_live_chat.py`, `test_browser_real_app.py`, `test_browser_resync.py`, `test_real_provider_live_chat.py`. Each has `sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ui"))`; it becomes `.parent` |
| the tests of the driver: the section of `tests/ui/test_fake_backend.py` that starts at `test_chrome_candidates_come_in_the_documented_order` (about line 3423) and ends before `# ---- the command line` (about line 4285), and their stand-in `tests/ui/fixtures/tools/fake_devtools.py` | `tests/e2e/test_cdp.py` and `tests/e2e/fixtures/fake_devtools.py` | they are the only tests of `cdp.py`; the rest of `test_fake_backend.py` tests the old UI's fake server and goes |
| `tests/conftest.py`: the skip entries whose id starts `tests/ui/` (lines 15, 68 to 101, 244 to 250, 257, 260) | delete them all; the ones about Chrome and process groups (`test_a_browser_starts_chrome_with_its_own_profile_...`, `test_chrome_..._is_given_up_on_...`, the `test_a_server_...` ones that drive `cdp.py`) are renamed to `tests/e2e/test_cdp.py` with their reasons | those tests need a Chrome that opens its port within seconds; CI is too slow for them. A stale id fails nothing, so it would stay forever |

### 2.2 Delete

| Path | What it is |
|---|---|
| `sutra_app/ui/` | the whole package: 104 files, 2.9 MB (`__init__.py`, `routes.py`, 8 pages, 68 scripts, 13 style sheets, vendored d3, fonts, the avatar portraits) |
| `tests/ui/` | 243 files, 5.1 MB: 31 pytest files, 87 node tests under `js/`, the fake backend, `legacy_ui_files.txt`, `test_legacy_ui_frozen.py`, fixtures, `perf/`, `screens/` |
| `scripts/port_j2_ui.py` | writes the old team page from J2 (570 lines) |
| `scripts/capture_j2_fixtures.py` | writes `tests/ui/fixtures/j2` (657 lines) |

### 2.3 Wire

| File | Edit |
|---|---|
| `sutra_app/main.py` | drop `"sutra_app.ui"` from `PLUGINS`; delete the three blocks that call `mount_project_page`, `mount_work_page` and `mount_recipes_page`; rewrite the docstring and the `PLUGINS` comment. Nothing else: the host is a plug-in of its own and does not name the old UI |
| `MANIFEST.in` | the two `recursive-include sutra_app/ui/...` lines |
| `pyproject.toml` | the two globs `"ui/pages/*"` and `"ui/static/**/*"` of `[tool.setuptools.package-data]` and the words "UI pages and static assets" in the comment above it |
| `scripts/backend_smoke.sh`, `tests/test_backend_smoke_list.py` | remove `tests/ui/test_legacy_ui_frozen.py` from `ARGS`, from the header and from `NAMED`; add the replacement of section 2.4 instead |
| `sutra_app/engine/api/__init__.py` (docstring line 9), `sutra_app/engine/j2_server.py` (line 13) | the comments say `sutra_app.ui` serves the pages and that the adapter never imports it: reword |

### 2.4 Re-point the tests that read or mount the old UI

What the rehearsal (section 7) found once 2.2 and 2.3 were applied. Column "copy": **green** = the fix was applied to the scratch copy and the file passed; **red** = the test failed and the fix is described, not applied.

| Test | Why it breaks | Fix | copy |
|---|---|---|---|
| `tests/contracts/test_contract_world.py` (and, by import, nine other contract files and `tests/orchestrator/test_appearance.py`: ten modules that cannot be imported) | line 32 imports `sutra_app.ui.routes` and line 99 puts the old page router in the "world" | delete both lines | green |
| `tests/contracts/test_contract_route_table.py` | `UI`, `PAGE_FILES`, `STATIC_JS` read `sutra_app/ui/static/js/*.js`, `pages/*` and `sutra_ctx.js` | delete five tests that compare the old page's own route lists (`test_the_engine_serves_exactly_the_j2_routes_the_page_lists_...`, `test_the_ui_alone_serves_the_pages`, `test_every_path_the_j2_page_calls_is_in_the_engine_table_and_in_the_ui_list`, `test_every_path_the_view_scripts_call_is_served_by_some_router`, `test_the_orchestrators_own_paths_never_look_like_a_j2_path_so_the_page_never_adds_dept_to_them`), the helpers `not_in_engine_yet` and `j2_paths` if nothing else uses them, and the constants; `test_every_engine_route_is_called_by_a_page_or_a_view_script` reads `WEBUI_API` only and needs the allow-list of section 4 | green |
| `tests/orchestrator/test_appearance.py` | `from sutra_app import oslayer, ui` and two tests of the old pages' boot `avatars` | delete the two tests, `page_client`, `boot_of`, `_Row` and the import | green |
| `tests/orchestrator/test_team_admin.py` | `test_a_deleted_projects_page_says_so` calls `dept_boot` of the old team page | delete the test | green |
| `tests/orchestrator/test_startup.py` line 334 | `app.state.plugins["sutra_app.ui"] is True` | drop that half of the assertion | green |
| `tests/orchestrator/test_startup.py::test_the_engine_routes_and_the_pages_are_served_from_the_one_app` | `GET /` answers 200 (the old home) | keep the engine routes; drop the page half, or assert the 307 into `/webui/` with a stand-in app | red |
| `tests/orchestrator/test_api_security.py::test_a_page_with_the_boot_block_is_the_one_place_the_token_is_given` | fetches the old home | fetch `/webui/` of a stand-in dist: the boot block is the host's | red |
| `tests/orchestrator/test_project_page_route.py` (2 tests), `test_recipes.py::test_the_recipes_page_exists_only_with_the_switch_on_and_every_file_it_names_is_served`, `test_work.py` (the work page exists only with its switch; home gets a row for a page) | test the old `/p/<id>`, `/recipes` and `/work` pages and Home's rail rows | delete; the 307 of each address stays tested by `tests/webhost/test_legacy_redirect.py` | red |
| `tests/orchestrator/test_recurring.py::test_the_page_names_the_same_cap_as_the_schedule_counts_to` and `test_reviewer_text.py::test_the_page_and_the_reviewer_use_the_same_list_of_the_engines_files` | read `recurring_view.js` (`MANY_FOLDED`) and `project_view.js` (`PLUMBING`) | the React app holds the same two numbers and lists: read the React file that names them, or delete if the React app has no copy | red |
| `tests/library/test_no_type_names.py` lines 17 and 18 | its file list names `ui/static/js/output_pick.js` and `settings_view.js` (and line 41 asserts they are in it) | drop the two files from the list and from the assertion | red |
| `tests/e2e/test_cli_boot.py::test_the_cli_serves_health_the_home_page_and_one_message_...` | `GET /` answers 200 | assert `/api/health` and the message; the page half moves to a stand-in `/webui/` | red |
| `tests/test_packaging.py` | `MUST_SHIP` and the folder loop name `ui/pages` and `ui/static`; `test_a_running_app_opens_nothing_under_docs` fetches `/` and expects 200 | remove the four `ui/pages/...` entries and the two folders; drop `/` from the paths it fetches | globs green, `/` red |
| `tests/release/test_check_wheel.py::test_main_checks_against_this_checkouts_tree_by_default` | expects the checker's message about the real tree to name the glob `'ui/pages/*'` | name another glob of the same message | red |
| `tests/release/test_installed_app.py` | the `INSPECT` script imports `PAGES_DIR` and `STATIC_DIR` from `sutra_app.ui.routes` and reports them | drop the two imports, the `pages` and `static` keys and the assertions that read them | not run |
| `tests/release/test_prove_wheel_serves_react.py` (3 tests) and `scripts/prove_wheel_serves_react.py` | the second leg runs the installed command with `SUTRA_WEBUI=0` and expects the old home (200) | see section 4: expect 404 at `/` and `/webui/`, and the four switches at their old defaults | red |
| `tests/test_traceability.py` (3 tests) and `scripts/build_traceability.py` | the generator reads `sutra_app/ui/static/js/sutra_ctx.js` (`J2_EXACT`), names `sutra_app/ui/routes.py` as the adapter of the `index` and `vendor` views, and the curated rows of `OWNER_RULE_MAP` and the chips name `sutra_app/ui/...` modules, `tests/ui/...` tests and `scripts/port_j2_ui.py` (lines 243 to 254 and 309 to 329) | drop `in_ui_list` and the column "In the page's list"; adapter `-` for the two views the old UI served; point those rows at the `webui/src` files and tests that replaced the scripts (the header comment of each React file says which old script it migrates); regenerate with `scripts/py scripts/build_traceability.py` (it reads `git log`, so in the repository, not in a copy) and commit `docs/TRACEABILITY.md` and `docs/design/traceability.json` | red |
| `tests/engine/test_j2_scope.py::test_the_page_table_names_what_port_j2_ui_reads_and_writes` and the `PAGE_FILES`, `PORT_SCRIPT` machinery of `scripts/j2_diff_of_record.py` | the J2 sync tool classifies J2's page files as "generated by `port_j2_ui.py`" and runs its `--check` | remove the page table, the port check and their tests; add J2's `j2_ui.html`, `j2_ui_render.js`, `j2_graph_layout.js` and `vendor/*` to the exclusions with the reason "replaced by the React app (D530, D532)"; the header of `sutra_app/engine/VENDORED.md` (lines 22 and 32) describes the kinds and the two checks: reword. `tests/engine` is not in the backend smoke today; the engine-tests task puts it in CI, so do this in the same PR | red |
| `tests/webhost/test_webui.py` (3), `test_legacy_redirect.py` (3), `test_error_pages.py` (1), `test_host_surface.py` (2), `test_old_ui_independence.py` (1) | they assert the old pages answer beside the host: `GET /` is 200 with the flag off or no build, `/favicon.ico` is 204, `POST /console` is 405, the old route names exist, `PLUGINS[-2:]` ends `"sutra_app.ui", "sutra_app.webhost"`, `plugins["sutra_app.ui"]` exists (`test_the_old_ui_is_skipped_and_the_host_is_mounted`: delete it, the folder is gone) | each becomes the new truth (404 where the old page was; another 405 route; `PLUGINS[-1]` is the host); `test_the_old_pages_register_none_of_the_hosts_routes_and_the_host_none_of_theirs` is deleted; every other test of the host passes unchanged, which is what `test_old_ui_independence.py` is for | red |
| `tests/engine/test_engine_views.py::test_the_views_and_the_adapter_do_not_import_the_ui_package` | still green, but vacuous | keep: it is the guard that the adapter never grows a UI import | green |
| replace `tests/ui/test_legacy_ui_frozen.py` | the owner's rule "no server-rendered page" would have no gate | add to `tests/webhost/test_old_ui_independence.py`: `assert not (REPO / "sutra_app" / "ui").exists()`, and say why in its message | not run |

### 2.5 Tooling and documents

| File | Edit |
|---|---|
| `scripts/prove_wheel_serves_react.py`, `tests/release/test_prove_wheel_serves_react.py`, `docs/RELEASE.md` (lines 164, 165, 217) | the second leg runs the installed command with `SUTRA_WEBUI=0` and expects the old home (200): after the deletion it expects 404 at `/`, 404 at `/webui/` and the four switches at their old defaults (see section 4) |
| `docs/GETTING-STARTED.md` (lines 34, 35, 53), `docs/ENVIRONMENT.md` (line 47, and the four rows that say "on where the React app is the default UI"), `sutra_app/config.py` (comments at lines 64, 221 to 223, 272 to 273), `sutra_app/legacy_redirect.py` (docstring line 3 to 6) | "a checkout serves the old pages until ..." and "`SUTRA_WEBUI=0` brings the old pages back" are no longer true |
| `AGENTS.md` (lines 70, 72, 77 to 80), `webui/README.md` (lines 8 to 20), `webui/CLAUDE.md` | "frozen legacy ... two gates" becomes one gate (`ui-stack-rules.test.ts`) and the replacement of section 2.4 |
| `docs/DESIGN.md` (lines 23, 38), `docs/design/ui.md` | one line at the top of `docs/design/ui.md`: "Superseded: the server-rendered UI was deleted (D532, D584)"; the rest of `docs/design`, `docs/notes`, `docs/build-plan.json` and `docs/DECISIONS.md` are records and stay as they are |
| `.github/workflows/sutra-pro-ci.yml` (comment lines 5 and 89 name `tests/ui/test_legacy_ui_frozen.py`) | a workflow edit, even of a comment, needs a `-beta.N` tag first: leave the comments, or edit them in a release that has a beta anyway |
| `desktop/src/main.js` (lines 30 to 32, 179) | optional, same PR or the next: `WEBUI` is `SUTRA_WEBUI === '1' \|\| BUNDLED_WEBUI` and the window loads `/` when it is false; with no old UI, `/` is only a redirect, so load `webui/` always and drop the flag; `desktop/test` has the cases |

## 3. What stays, and why

| Path | Why |
|---|---|
| `sutra_app/webhost/` (`boot.py`, `errors.py`, `webui.py`, `__init__.py`) | the React host (D584): the launch token and the policy of `/webui/`, the app itself, the HTML 404 and 500 pages. `tests/webhost/test_old_ui_independence.py` proves it does not name the old UI |
| `sutra_app/legacy_redirect.py` and its test `tests/webhost/test_legacy_redirect.py` | D532: the old addresses (`/`, `/d/<team>/...`, `/console`, `/work`, `/recipes`, `/p/<id>`) answer 307 into the app, so a bookmark or `sutra-pro open` does not land on a 404. D532 says the redirect itself goes one release after the old pages: that is a second, smaller change (the `legacy_redirect` block of `main.py`, the module, its test, the `_webui_built` gate if nothing else uses it) |
| `sutra_app/webui_dist/` staging, `scripts/stage_webui.py`, `scripts/check_wheel.py`, `scripts/prove_wheel_serves_react.py` | the wheel ships the React app (D566); only the second leg of the proof changes (2.5) |
| `webui/` | the app; it reads no file of `sutra_app/ui`. about twenty comments name old scripts as provenance ("migration of `sutra_app/ui/static/js/chat_draft.js`"): they point at the tag `legacy-ui-final` and may stay |
| `tests/webhost/` | the host's tests: `test_boot.py`, `test_error_pages.py`, `test_host_surface.py`, `test_legacy_redirect.py`, `test_old_ui_independence.py`, `test_webui.py` |

## 4. What behaves differently afterwards

| What | Today | After | Decision |
|---|---|---|---|
| `GET /favicon.ico` | 204 from the old router | 404 (an HTML page for a browser navigation) | the React `index.html` names no icon; if the browser tab matters add a 204 route to `webhost` in the same PR |
| `GET /ui/...` | the old static files | 404 | nothing links to it (C3) |
| `SUTRA_WEBUI=0` | the old pages, and the four feature switches at their old defaults | no UI at all: the API only, the four switches at their old defaults. `Settings.webui` keeps its meaning "serve the app" and its default | keep the switch as an API-only mode; the owner may prefer to remove it, which touches `config.py`, `docs/ENVIRONMENT.md` and `prove_wheel_serves_react.py` |
| a checkout that has not run `npm run build` | serves the old pages | serves no UI (`GET /` is a 404) and logs the warning `SUTRA_WEBUI is on but the built app is missing`; a developer builds the app, as `docs/GETTING-STARTED.md` already says for `SUTRA_WEBUI=1` | the docs of 2.5 |
| 28 engine routes the contract test counts as called only by the old UI | `test_every_engine_route_is_called_by_a_page_or_a_view_script` finds each one in the old page scripts | the same test, reading the React clients, finds no quoted route literal for them in any production file of `webui/src` (331 files read): `GET /api/runs`, `/api/audits`, `/api/refs`, `/api/changes`, `/api/timing`, `/api/preview`, `/api/docs`, `/api/map`, `/api/plan`, `/api/plan-map`, `/api/agent`, `/api/story`, `/api/board`, `/api/library` (and its four-part form), `/api/run-template`, `/api/code`, `/api/artifacts/tree`, `/shot/{n}`, `/doc/{name}`, `/site/{key}`; `POST /api/ask`, `/api/playbooks/clear`, `/api/lessons/clear`, `/api/run-output/open`, `/api/run-output/folder`, `/api/artifact/open`, `/api/artifact/folder`. Some of the eight that React code mentions (`/api/run-output/open` and `/folder`, `/api/artifact/open` and `/folder`, `/site/`, `/api/run-template`) are built from a template string the test's rule cannot see, so they stay live; the rest have no caller. All are the J2 engine's own HTTP adapter (vendored; removing one is a numbered patch) | keep them all: `test_every_engine_route_is_called_by_a_page_or_a_view_script` gets an `ENGINE_ONLY` allow-list of those 28 `METHOD /path` strings with that reason, and a second test that every entry of it is still a served route; retiring the ones with no caller is its own change |

## 5. Dead afterwards, and not removed by this step

- `ArchivedBanner`, `useArchivedBanner` and the boot fields `dept`, `dept_label`, `archived`, `note`: the React host always boots `page: "home"`, so they are already unreachable; `BootContext` and `webui/src/boot.ts` can shrink in a change of their own (the boot block is pinned by `tests/webhost/test_host_surface.py`, so the shrink shows there).
- The `page` values `dept`, `console`, `project`, `work`, `recipes` of `BootContext` (only the old pages used them) and the `URL_ID_*` pieces the redirect still needs.
- The backend `team_href`, `node_href` and `link` fields the old pages followed (master plan section 9): find them with `grep -rn "team_href\|node_href" sutra_app webui/src`, delete when nothing reads them.

## 6. How to check

Run from `sutra-pro/`. The venv's editable install answers for a module a checkout lacks (it points at the main checkout), which would hide a missing file: run pytest with `-p nofinder`, a plug-in of one line that removes that finder from `sys.meta_path` (the rehearsal used it; section 7).

```
scripts/py -m pytest tests/webhost tests/contracts tests/release tests/test_diagram_decisions.py tests/test_ownership.py tests/test_traceability.py tests/test_packaging.py -q
scripts/backend_smoke.sh
scripts/py -m pytest tests/engine/test_j2_scope.py tests/engine/test_engine_vendor.py tests/engine/test_engine_patches.py tests/engine/test_engine_views.py -q
scripts/py -m pytest tests --collect-only -q          # nothing may fail to import
( cd webui && npx tsc --noEmit && npx vitest run && npm run build )
E2E_BASE=http://127.0.0.1:<port> npm run test:e2e     # against a throwaway server, as in the closeout brief
grep -rn "sutra_app.ui\|sutra_app/ui" sutra_app tests scripts webui/src desktop/src   # only the provenance comments of section 3
```

## 7. The rehearsal

A script applied sections 2.1 to 2.4 (the rows marked green) to a scratch copy of the tree at the commit of D584, outside the repository (`git archive`, no `.git`, no `node_modules`), and the suites of section 6 ran on it with `-p nofinder`:
the backend smoke set, `tests/release`, `tests/e2e`, `tests/ops`, and the five engine files that name the old UI. A second copy with nothing deleted ran the same failing tests to tell the deletion from the copy: nine tests fail
there too (no git, no virtualenv beside the copy: `test_agent_protocol`, two server-spawning `test_startup` tests, `test_release_script`, four in `tests/ops`, and `test_scenario_followup`, which is the engine-tests task's) and are not counted.
Result: with only 2.2 and 2.3 applied, 15 modules could not be imported (ten contract and orchestrator modules, five end-to-end modules that `import cdp`); after 2.1 and the rows marked green, **31 tests in 19 files** still failed because of the deletion, and they are the rows marked red.
That count is the list: a PR that follows this document and fixes those rows leaves nothing for a reviewer to discover. What was NOT carried out in the copy: the fixes of the red rows (so the suites were not shown green after them), the regeneration of the traceability documents, the edits of sections 2.5 and 4,
and everything outside Python (`desktop/`, the CI workflows, the opt-in browser tests).
