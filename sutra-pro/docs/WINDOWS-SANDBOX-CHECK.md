# Windows sandbox: the 10-minute check (D571)

Everything about the sandbox on Windows that a Mac can prove has been proved (see D571 and the PR). This list is for a person on a **real Windows PC**
who proves the rest and pastes the results back. It never installs anything by itself, never elevates silently and never calls a model. Use a normal
(non-administrator) account: that is how the owner's colleagues run Sutra Pro.

What a Mac cannot show, and so what each step settles:

| # | Step | Settles |
|---|---|---|
| 1 | read the state | the app tells the truth about this PC |
| 2 | ask srt-win directly | the format of `user status`, and which form of the command answers |
| 3 | the one-time setup (the click) | the install completes; how long it takes; what a managed PC says |
| 4 | the script `scripts/windows_sandbox_check.py` | a launch from a folder with a space; the environment arrives; the program runs as `srt-sandbox`; the bundled Python is readable; a file outside the folder is not; a write outside is refused; a host that is not allowed is blocked; what the home-folder deny costs |
| 5 | a refused real run (optional) | the card in the project chat |
| 6 | undo (optional) | `windows-uninstall` |

## 1. Read the state (30 seconds)
Open Sutra Pro, Settings, Engine, the **Sandbox** section. Paste what it says. With the server's port from the title bar or `app.log`:
`curl.exe http://127.0.0.1:<port>/api/engine/sandbox` (a read; no token). Expect `"platform": "win32"` and, on a PC that was never set up,
`"state": "needs_setup"`, `"setup_possible": true`. Paste the JSON. Also paste the line that starts `Builder tools:` from `<data folder>\logs\app.log`;
it must end "Builder commands on this PC are not fenced."

## 2. Ask srt-win directly (1 minute)
In PowerShell, in the folder that holds `sutra_app` (a checkout, or the installed app's resources folder):
```
$exe = ".\sutra_app\vendor\srt\node_modules\@anthropic-ai\sandbox-runtime\vendor\srt-win\x64\srt-win.exe"   # arm64 on an ARM PC
& $exe user status
& $exe --srt-win user status
```
Paste both outputs and the exit codes (`$LASTEXITCODE`). Expect JSON with `user.exists`, `cred_present`, `seclogon` and `setup_version`. Sutra tries
the plain form first and then the second; tell me which one answered, and if the field names differ from these, paste the whole JSON.

## 3. The setup (2 to 30 minutes, one Windows prompt)
Press **Yes, set it up** in the dialog "Set up the sandbox on this PC?" (or **Set up the sandbox** in Settings, Engine). Note:
- how many Windows prompts you saw (expect one) and on which screen;
- the sentence the dialog or card ended with (expect "The sandbox is set up. Windows asked for permission once and will not ask again.");
- how long it took (the first run reads your whole profile folder);
- on a PC that blocks it: the sentence ("This PC does not allow it: ...") and whether Settings, Engine still shows no button;
- press **Check again**: expect "The sandbox is ready on this PC."
Then in PowerShell: `Get-LocalUser srt-sandbox`, `Get-LocalGroup sandbox-runtime-users`, and `reg query HKLM\SOFTWARE\sandbox-runtime` (paste what exists).
If the prompt is cancelled, nothing changes; check that Settings, Engine still offers the button and that the dialog does not come back after a reload
(the answer is kept by the server).

## 4. The launch check (3 minutes)
From the folder that holds `scripts` (use the Python of the checkout, `.venv\Scripts\python.exe`, or the app's own Python):
```
python scripts\windows_sandbox_check.py
```
It launches a harmless program of its own through the bundled srt exactly as a real run does, twice (with and without the home-folder deny), and prints
one block of JSON. Paste all of it. What each field must show:

| field | expected | if not |
|---|---|---|
| `state` | `ready` | stop; do step 3 |
| `launch_with_home_denied.exit` | `0` | the launch itself failed: paste `stderr_end` and `could_not_start` (this is the cmd.exe line, the quoting, or the policy) |
| `program.argv` | exactly `["a b", "100%", "x&y", "it's"]` | arguments travel in the sidecar; a change here means the wrapper is not starting the program with exact argv |
| `program.cwd` | ends with `plan folder` (a space) | |
| `program.env.CHECK_VALUE` | `from the plan` | the sidecar's environment did not arrive |
| `program.env.HOME`, `USERPROFILE`, `TEMP` | the **sandbox account's** (not yours) | |
| `program.user` | `srt-sandbox` | |
| `write_inside` | ok | the plan's folder is not writable |
| `write_outside`, `read_canary` | not ok (refused) | the policy does not hold: stop and report |
| `outside_file_written` | `false` | same |
| `read_python_home` | ok | the sandbox account cannot read the bundled Python: the profile grant did not run or `--skip-profile-grant` was used |
| `reach_not_allowed_host` | not ok (blocked) | the network fence does not hold |
| `reach_allowed_host` | ok (200) | the proxy settings did not arrive, or the host is blocked |
| `launch_with_home_denied.seconds` vs `launch_without_home_deny.seconds` | note both | the cost of `denyRead: ["~"]` on this profile: if the first is more than a few seconds slower, say how large your profile folder is |

Also run it once from a folder whose path holds an accented letter (for example `C:\Users\Zoë\...`) if your user name has one, and note the result.

## 5. A refused real run (optional, 1 minute, no model call)
Before the setup (or on a second PC), `J2_SANDBOX` unset: a real run that a project plans ends "Done with open items" with "this PC has no sandbox
ready (it needs one-time setup), so the real run was not started." and the project chat shows the **Sandbox** card with the button. Skip this step if it
would call a model: the unit tests already prove the refusal; this only checks the card on screen.

## 5a. The switch "Run without the sandbox" (optional, 2 minutes, no model call, only while the sandbox is not set up; D574)
On the Sandbox card (Settings, Engine), with the sandbox **not** ready: press **Run without the sandbox**. Expect a question, "Run without the sandbox on this PC?",
with **Yes, run without the sandbox** and **Cancel**; Cancel changes nothing. Press Yes: the card says **Not fenced** and shows **Turn it off**, and
`GET /api/engine/sandbox` (the page's Network tab) has `"bypass": {"available": true, "on": true}`. Press **Turn it off** (no question): back to the switch.
Then turn it on again and run the setup (step 1): when the card says the sandbox is ready the switch must be **gone** and `bypass` must read
`{"available": false, "on": false}`. Not checked on a real PC yet, and needing a real run: that a run started while the switch is on really runs its program
without the fence, and that its own feed says "This run was not fenced (you chose this on this PC)." exactly once.

## 6. Undo (optional)
`node <the folder that holds srt.mjs>\srt.mjs windows-uninstall` (one prompt; with the app's own executable and `$env:ELECTRON_RUN_AS_NODE=1` when no
node is installed). Then Settings, Engine, **Check again**: expect "needs one-time setup" again.

## What to paste back
Steps 1 to 4 as text (JSON as it is), the timings of step 3 and step 4, and anything that looked different from "expected". A screenshot of the
dialog and of the Settings card helps. Do not paste anything from your profile folder.
