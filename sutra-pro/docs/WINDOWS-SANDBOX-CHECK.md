# The Windows sandbox: what CI proves, and the optional check for what only your own PC can show (D571, D573)

**Nobody has to run anything here.** Every change to Sutra Pro is tried on GitHub's own Windows machines by the `windows-sandbox` job of `sutra-pro-ci`
(D573): the real `srt-win.exe` the app ships, the real server, the real one-time setup, a real sandboxed launch, an ordinary user, the undo. Every expected
value is an assertion that fails the job, and what a run saw is kept as a workflow artifact. This page says what that proves, what a GitHub machine cannot
show (and what the app does in each case), and an **optional** check for anyone whose PC differs from those machines (a work PC, Windows 10, a big profile).

## What CI proves on every push

Two machines, both throwaway VMs with an administrator account whose consent prompt is set to elevate without asking, so the setup needs no click:

| image | system | first run with every step green |
|---|---|---|
| `windows-latest` | Windows Server 2025 Datacenter 10.0.26100, x64 | [run 47878814707](https://github.com/sankalpasawa/sutra/actions/runs/47878814707), 286 seconds |
| `windows-11-arm` | Windows 11 Enterprise 10.0.26200, ARM64 (a client system; the `srt-win.exe` of arm64) | the same run, 501 seconds |

| step | asserted (each value is exact) | seconds: x64 / ARM64 |
|---|---|---|
| 0 | the job runs as an administrator; the runner's system, build, UAC and Secondary Logon are recorded | 5 / 39 |
| 1 | `GET /api/engine/sandbox` before the setup: `schema` `engine-sandbox/1`, `platform` `win32`, `state` `needs_setup`, `setup_possible` true, the reason and the hint word for word, `prompt` `ask`, the builder note; the server's start-up line says the same; no local user, group or registry key exists yet (a runner that already has them fails the job loudly, it is never skipped) | 7 / 74 |
| 1b | the refusal of a real run as the engine process decides it (the server's own launcher, `engine.json` layered over its environment, `llm.real_run_refusal`): the plain sentence before the setup ("this PC has no sandbox ready (it needs one-time setup), so the real run was not started. Open Settings > Engine and press Set up the sandbox, or turn on Run without the sandbox there for a PC that uses made-up data"); `J2_SANDBOX` in the server's environment does not reach the engine, `"sandbox": false` in `engine.json` does. The owner's switch (D574): `PUT /api/engine/sandbox/bypass` `{"on": true}` is refused 422 `confirm_needed`, with `confirm: true` it answers `bypass` `{"available": true, "on": true}` while `state` still says `needs_setup`, and the engine the launcher then builds has `J2_SANDBOX=0` and the marker `SUTRA_RUN_UNFENCED` (state `off`, no refusal); turning it off needs nothing. The switch is left on for step 3 | 1 / 1 |
| 2 | `srt-win.exe user status` in both forms the app tries (plain, then `--srt-win`): both answer, with the same JSON; every field `winsandbox` reads is there with the expected value; `winsandbox.probe` says `needs_setup` through the plain form | under 1 / under 1 |
| 2b | the bundled srt as the packaged app starts it (D589): the runner's node with `process.versions.electron` set and no `process.defaultApp` (`--import` of a one-line stub; Electron's own node with `ELECTRON_RUN_AS_NODE=1` looks the same to commander); `srt.mjs windows-install --help` prints `Usage: srt windows-install [options]`, not srt's default action. Without the launcher's guard commander read `srt.mjs` itself as srt's first argument and `windows-install` never ran | under 1 / under 1 |
| 3 | the one-time setup with no click: `POST /api/engine/sandbox/setup` (the route the button uses) answers 202, a second POST starts nothing, the setup ends `done` with exit 0 and the sentence "The sandbox is set up. Windows asked for permission once and will not ask again."; the state is `ready`; `Get-LocalUser srt-sandbox` (enabled), `Get-LocalGroup sandbox-runtime-users` and `HKLM:\SOFTWARE\sandbox-runtime` (`SandboxUser`, `MarkerVersion` 3, a `Cred` key) exist; `user status` now has `marker_version` equal to `setup_version`, the profile grant `present`; the switch of step 1b is gone (`bypass` `{"available": false, "on": false}`: a ready sandbox is always used and the stored yes is removed) | 4 / 70 (the install itself 2 to 5 on both: PowerShell is slow on ARM) |
| 3b | the engine now sees `ready` and refuses nothing; turning the switch on while the sandbox is ready is refused 409 `sandbox_ready` and `bypass` stays `{"available": false, "on": false}` | under 1 / under 1 |
| 4a, 4b | `scripts/windows_sandbox_check.py --assert`, run from a folder whose path holds a **space** (4a) and one with an **accented letter** `Zoë Ünal` (4b): every field of the table below | 59 / 39 (4a), 34 / 25 (4b) |
| 4c | the same check as the administrator's own account **without the administrator's token** (`runas /trustlevel`: the process every administrator's ordinary app is) | 37 / 29 |
| 5a | the same check as a **standard local user** (a member of `Users` only) | 38 / 120 |
| 6 | `windows-uninstall` (the bundled srt's own command): the state is `needs_setup` again, the user, the group and the registry key are gone, `user status` is as before the setup; the switch has NOT come back (`bypass` `{"available": true, "on": false}`): a sandbox that breaks asks again instead of silently running unfenced | 5 / 6 |
| 5b | what a standard user sees and gets when the setup was **not** done: the same `GET`; the `POST` answers 202 and the setup stays `running` with the sentence "Setting up the sandbox. Windows will ask for permission once; this can take a few minutes." for the 90 seconds the job watches (nobody can answer Windows' prompt for an administrator's credentials); the state stays `needs_setup` and no sandbox user is made | 95 / 96 |

Read a run: Actions, `sutra-pro-ci`, `windows-sandbox (windows-latest)` or `(windows-11-arm)`: the job summary is the table above with the seconds of that run,
and the artifact `windows-sandbox-<image>` holds `results.json` (seconds per step), `summary.md`, srt-win's own JSON, the server's answers, the reports of each
check and the server logs. A step that fails says in one line what it was and what it must be.

### The fields of the check (`scripts/windows_sandbox_check.py --assert`)

The check launches a harmless program through the bundled srt exactly as a real run does (the sidecar, the wrapper, the quoted command line) and reports what
it saw. Three launches: the first with the home-folder deny (the sandbox account's first logon is in its time), the second the same again, the third without the deny.

| field | must be |
|---|---|
| `state` | `ready` |
| `launch_with_home_denied.exit`, `launch_with_home_denied.could_not_start` | 0 and empty (srt-win did not refuse the launch) |
| `program.argv` | exactly `["a b", "100%", "x&y", "it's"]` (spaces, a percent sign, an ampersand, an apostrophe arrive intact) |
| `program.cwd` | a path that ends with `plan folder` |
| `program.env.CHECK_VALUE`, `program.env.CHECK_FILE` | `from the plan`, and a path that ends with `key.txt` (the plan's settings arrive through the sidecar) |
| `program.env.USERPROFILE`, `program.env.TEMP`, `program.env.HOME` | the sandbox account's (`C:\Users\srt-sandbox`, its short form), never the caller's; `HOME` unset or the account's |
| `program.env.HTTPS_PROXY`, `program.env.HTTP_PROXY` | the sandbox's own proxy, on a port of 60080 to 60089 (its user name and password are never recorded) |
| `program.user` | `srt-sandbox` |
| `program.write_inside` | ok (the plan's folder is writable) |
| `program.write_outside`, `program.read_canary`, `outside_file_written` | refused with a permission error, refused with a permission error, false |
| `program.read_python_home`, `program.read_sidecar_folder` | ok, ok (the Python that runs the program and the plan's folder are readable) |
| `program.reach_not_allowed_host` | blocked by the sandbox's proxy: `403 host is not on the allow list` |
| `program.reach_allowed_host` | only with `--online` (CI never asks the public internet): reached through the proxy; the site's own error is fine, the proxy's refusal is not |
| `launch_with_home_denied_again.exit`, `launch_with_home_denied_again.program.argv`, `launch_with_home_denied_again.program.user`, `launch_with_home_denied_again.program.read_canary` | 0, the same argv, `srt-sandbox`, refused: the second launch is fenced like the first |
| `launch_without_home_deny.exit`, `launch_without_home_deny.program.argv`, `launch_without_home_deny.program.user` | 0, the same argv, `srt-sandbox`; a launch that did not work names its exit status, whether srt refused it and the end of its stderr in the `.exit` line, and one `.program` line stands for the fields of a program that printed no report |
| `launch_with_home_denied.seconds`, `launch_with_home_denied_again.seconds`, `launch_without_home_deny.seconds` | a number below 150 (the launch did not hang) |
| `engine.test`, `engine.real_run` | passed, and exit 0: a built test and a real run started by the engine's own functions, with the Python the engine picks itself (D767; every launch above uses the Python that runs the check, which is why they passed on a PC where no run's test could start) |
| `engine.files_read_back`, `engine.left_behind` | both files the real run wrote, one of them in a folder the program made private, read by the caller; nothing left in the run's folder |
| `caller.is_admin` | false when the check is run with `--expect-unelevated` (4c and 5a) |

What the runners measured, for the record (a nearly empty profile): the first launch after the setup takes 25 to 48 seconds (the account's first logon makes its
profile folder); later launches with the home deny 5 to 19, without it 3 to 4. The setup itself takes 2 to 5 seconds.

## What the job had to do to stand in for a colleague's PC

| what | why | what it is |
|---|---|---|
| uv's own Pythons go to the runner's temp folder (`UV_PYTHON_INSTALL_DIR`) | uv's default is `AppData\Roaming\uv\python` of the profile, which the profile grant does not list: the sandbox account **cannot list it** (seen on `windows-11-arm`, `read_python_home`: "WinError 5 Access is denied"). The app's own Python lives in `%LOCALAPPDATA%\Programs\Sutra Pro`, which it does list | the packaged app is unaffected; a checkout run on a uv-managed Python from the profile folder would be |
| for 4c and 5a the checkout and the Python become the user's own (`icacls /setowner`) | the app installs per user (D432), so its files belong to the user, and srt-win changes their access rights for the sandbox account; a runner's belong to the Administrators group, which an unelevated token cannot use | what a per-user install gives |
| for 5a the standard user gets `READ_CONTROL`, `WRITE_DAC` and the directory rights on the BaseNamedObjects folder of the session | srt-win starts a probe to verify the network fence and needs those rights there: "broker lacks WRITE_DAC on the session BNO (not the interactive user?)". A user who is logged in has them; a job can only start another account's process from the administrator's session, so the user is given what the logged-in user has, on that one folder | the standard user of the job is **not** the interactive user: that is a gap below |

## What a GitHub machine cannot show, and what the app does there

| gap | what the app does |
|---|---|
| the Windows prompt a standard user answers with an administrator's credentials, and the person who answers | the setup runs `srt.mjs windows-install` in the background; the dialog and Settings, Engine show "Setting up the sandbox. Windows will ask for permission once; this can take a few minutes." for as long as the prompt waits, up to 35 minutes, then "Setup was still running after 35 minutes and was stopped." (the state stays `needs_setup`). A prompt that is cancelled (exit 2 or 10) ends "Setup was cancelled at the Windows prompt. Nothing was changed on this PC." and counts as "Not now": the dialog does not return, Settings, Engine still offers the button (`api/sandbox.py`) |
| a managed PC: Group Policy, AppLocker or WDAC, antivirus or EDR, a blocked Secondary Logon service, blocked network filters | exit 12, 14, 17 or 18 end "This PC does not allow it: <the reason>." (12 and 18 add "A work or school PC often blocks this."); the PC is remembered as refused (`sandbox_setup_blocked`), so the question is never asked again and Settings, Engine has no button, only "Check again". A Secondary Logon service that is off or missing is `needs_setup` or `broken` with setup not possible. A real run is then refused: "this PC has no sandbox ready (this PC does not allow it: ...), so the real run was not started." plus the hint (`winsandbox.py` `setup_outcome`; `llm.py` `real_run_refusal`) |
| Windows 10, and the Home and Pro editions of Windows 11 | the same code and the same probe; nothing in the app is specific to an edition. If srt-win, the network filters or Secondary Logon behave differently the setup ends in one of the sentences above, or the probe says `broken` ("The sandbox is broken: <why>.") |
| a real, large profile folder | the profile grant and the home deny walk the profile: srt's own help says "minutes on a large profile the first time", and the setup is allowed 35 minutes. The runners' profile is nearly empty: the deny cost about 5 to 15 seconds per launch there. Not measured on a real profile |
| the logged-in user being the standard user | the job's standard user is not the interactive user (see the table above). A real standard user is, and has the rights srt-win's fence check needs; unproven here |
| the Electron window and the React dialog on Windows | the dialog and the cards are tested in the web app's unit tests (jsdom); the packaged window is started by the release workflows' self-test (D120), not by this job |
| an allowed host reached through the proxy; programs that use Windows' own TLS (`curl.exe`, PowerShell's web commands, .NET `HttpClient`) | not asked: only the block is asserted. Per upstream those clients do not work inside the sandbox; Python, Node and Go programs do (D571 point 10) |
| a working folder on a mapped network drive; SMB and WSL traffic; DNS | not exercised. srt-win exits 16 for a mapped drive and the app says "the run folder is on a mapped network drive, which the sandbox cannot start in" as a refusal to start, never a failed test |
| a program that runs past its time limit | not exercised: the check's launches end by themselves |
| a PC that several Windows users share | the sandbox account and the profile grant are one per machine; not exercised |
| builder commands | run in this sandbox since D768 (`run_command`); tests/connectors/test_builder_commands_d768.py starts real ones on a Windows PC whose sandbox is ready. Without a ready sandbox builders run none |

## When the setup cannot finish: the way forward (0.16.1, D574)

A real run on Windows is refused until the sandbox is ready. On a PC where the setup cannot finish (no administrator to answer Windows' prompt; a policy: "This PC does
not allow it") the refusal and the card name the way out in plain words: Settings, Engine, Sandbox, **Run without the sandbox**, "for a PC that uses made-up data"
(`llm.py` `SETUP_HINT` and `CHECK_HINT`). It is the owner's switch (D574): a dialog "Run without the sandbox on this PC?" with an explicit yes, kept by the server in the
`meta` row `run_without_sandbox`, only on Windows and only while the sandbox is not ready, never an engine setting a task or an agent could carry (`sandbox` stays locked,
`spec.py` `LOCKED_FIELDS`; the settings route still says "sandbox is locked: edit the settings file by hand", `api/settings.py`), removed the moment the sandbox is read as
ready. Only the server's launcher gives the engine `J2_SANDBOX=0` (with the marker `SUTRA_RUN_UNFENCED`) for a run started while it is on. In 0.16.0 there was no switch and the
`J2_SANDBOX=0` the hint named never reached the engine (`runs.py` `child_environment` passes the allowlist, `SUTRA_*` and the task's settings; only `"sandbox": false` in
`engine.json` reached it): D573's first runs asserted that, and step 1b still asserts that the server's variable does not arrive. What CI asserts of the switch: the confirm,
the route's answers, the engine environment the launcher builds, the removal when ready and that it does not come back after an uninstall (steps 1b, 3, 3b, 6). Not asserted: a
real run started with the switch on (the run's own line "This run was not fenced (you chose this on this PC)." and that its program really runs without the fence), because a
run needs a model or the engine's whole scripted path, which this job does not start.

## The optional check, for a PC of your own

Only worth running on a PC that differs from the two machines above. It never installs, never elevates, never calls a model, and nothing is sent anywhere.

1. Open Sutra Pro, Settings, Engine, the card of the closed room (the pages' name for the sandbox): it must say what is true of this PC. If it says "needs one-time setup", press **Set up the closed room** (one Windows prompt).
2. In the folder that holds `scripts` (a checkout, or the installed app's folder), with the Python of the checkout or the app's own:
   `python scripts\windows_sandbox_check.py --assert --json-out check.json`
   It prints the report, then one line `CHECK FAILED <field>: was <what it was>, must be <what it must be>` for each field above that differs, and exits 1. Add
   `--workroot "C:\Users\<you>\Zoë"` to try a folder with an accented letter. `--online` also asks one allowed host on the public internet.
3. The switch (optional, 2 minutes, no model call, only while the sandbox is not ready): on the same card press **Run without the closed room**; expect the question
   "Run without the closed room on this PC?" with **Yes, run without it** and **Cancel** (Cancel changes nothing); after Yes the card says **Not fenced** and shows
   **Turn it off**, and `GET /api/engine/sandbox` has `"bypass": {"available": true, "on": true}`. **Turn it off** asks nothing. Turn it on, then run the setup: when the card
   says the sandbox is ready the switch must be gone and `bypass` must read `{"available": false, "on": false}`.
4. To take the sandbox away: `<node> <the folder that holds srt.mjs>\srt.mjs windows-uninstall` (one prompt; with the app's own executable and `ELECTRON_RUN_AS_NODE=1` when no
   `node` is installed), then Settings, Engine, **Check again**: "The sandbox needs one-time setup on this PC."
