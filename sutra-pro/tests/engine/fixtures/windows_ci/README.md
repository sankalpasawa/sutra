# What the real Windows runners printed (D573)

Recorded from the `windows-sandbox` job of `sutra-pro-ci`, GitHub-hosted runners. Nothing here is made up; the only edit is that the sandbox proxy's per-run
user name and password in `HTTPS_PROXY` and `HTTP_PROXY` are replaced by `***`. Tests read them in `tests/engine/test_windows_sandbox_ci.py`.

| file | what it is | run |
|---|---|---|
| `user_status_before_setup.json`, `user_status_after_setup.json` | `srt-win.exe user status`, before and after `windows-install`, Windows Server 2025 x64 | [47865074314](https://github.com/sankalpasawa/sutra/actions/runs/47865074314) (the probe of the runners, since deleted) |
| `srt_acl_grant_refused.stderr.txt` | the end of stderr when a standard user's launch had `denyRead: ["~"]`: `srt-win: deny_fdc '\\?\C:\Users' ... WIN32_ERROR=0x00000005`, "5 of 8 path(s) could not be granted; batch rolled back", exit 1 | [47870831524](https://github.com/sankalpasawa/sutra/actions/runs/47870831524), job 146809517139 |
| `srt_egress_fence_unverified.stderr.txt` | the same user's launch without the home deny: "WFP egress fence could not be verified ... broker lacks WRITE_DAC on the session BNO", exit 1 | the same run |
| `check_report_elevated.json`, `check_report_unelevated.json`, `check_report_standard_user.json` | the report of `scripts/windows_sandbox_check.py --assert` (the elevated administrator in a folder with a space, the administrator without the administrator's token, the standard user), Windows Server 2025 x64, every field as expected | [47876476377](https://github.com/sankalpasawa/sutra/actions/runs/47876476377) |
| `check_report_elevated_arm64.json`, `check_report_unelevated_arm64.json`, `check_report_standard_user_arm64.json` | the same three on Windows 11 Enterprise ARM64 | [47878814707](https://github.com/sankalpasawa/sutra/actions/runs/47878814707) |
| `srt_egress_bind_failed.stderr.txt` | the whole stderr of a launch srt refused with no program run: "verifyWindowsWfpEgress: could not bind a loopback listener outside the WFP permit range [60080,60089] in 5 attempts", exit 1 (the third launch of step 4c, 1.28 seconds) | [48447688860](https://github.com/sankalpasawa/sutra/actions/runs/48447688860) (job 148815547108, `windows-11-arm`; D462 S3) |
| `check_report_unelevated_arm64_fence_bind_failed.json` | the report of that same step 4c: the first two launches fine, the third as above (so `launch_without_home_deny` has no `program`) | the same run |
