"""srt's Windows egress-fence check finds a loopback port outside the WFP permit range even when Windows' ephemeral ports run through the range (D462, S3).

The 0.17.4 CI run on a windows-11-arm runner failed a launch with no program run: "Error: verifyWindowsWfpEgress: could not bind a loopback
listener outside the WFP permit range [60080,60089] in 5 attempts". Upstream binds a port, closes it when it is inside the range and binds again,
five times; Windows gives out ephemeral ports one after the other (measured on that image: twelve binds that each closed their port got 50875 to 50886), so
a run of binds that starts at the range gets five ports inside it. The check here runs srt's own function (node, the vendored file) against a fake `net.Server`
with two allocators: `counter` (the next port, a closed one is not given out again: what the runner was measured to do) and `lowest` (the lowest port that is
not held, so a closed one comes back at once: the worst case). The same fakes are run against the upstream text (S3 undone in a copy), which must fail the
way CI did.
"""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts"))
import vendor_srt  # noqa: E402
from vendor_j2 import Edit, apply_edits  # noqa: E402

BUNDLE = REPO / vendor_srt.DEST
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")

# The fake allocators: `listen(0)` gives the next port from FIRST (`counter`), or the lowest port from FIRST that no open server holds (`lowest`); `close` frees a
# held port. The third argument, `only-in-range LAST`, makes ports wrap inside [FIRST, LAST]: an allocator that never leaves the range. The driver then calls the real
# function with an srt-win that does not exist, so a run that gets past the bind stops at the spawn (a different error from the bind's), after the chosen server is closed.
DRIVER = r'''
import * as net from 'node:net';
const held = new Set(); const log = [];
const first = Number(process.argv[3]); const mode = process.argv[4];
const only = process.argv[5] === 'only-in-range' ? Number(process.argv[6]) : null;
let next = first;
net.Server.prototype.listen = function (port, host) {
  let p = mode === 'counter' ? next++ : first;
  while (held.has(p)) p++;
  if (only !== null && p > only) p = first + ((p - first) % (only - first + 1));
  held.add(p); this._p = p; log.push(p);
  this.address = () => ({ port: p });
  process.nextTick(() => this.emit('listening'));
  return this;
};
net.Server.prototype.close = function () { held.delete(this._p); return this; };
const m = await import(process.argv[2]);
let out;
try { await m.verifyWindowsWfpEgress({ srtWin: '/nonexistent/srt-win', proxyPortRange: [60080, 60089] }); out = { passed_the_bind: true }; }
catch (e) { out = { code: e.code, message: String(e.message) }; }
console.log(JSON.stringify({ out, given: log, held: [...held] }));
'''


def run(utils: Path, mode: str, *extra: str) -> dict:
    done = subprocess.run([NODE, "--input-type=module", "-e", DRIVER, "x", utils.as_uri(), "60080", mode, *extra], capture_output=True, text=True, timeout=60)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout.strip().splitlines()[-1])


def without_s3(tmp_path: Path) -> Path:
    """A copy of the vendored dist (maps left out) with S3 undone: upstream's own text."""
    s3 = next(e for e in vendor_srt.EDITS if e.patch == "S3")
    modules = tmp_path / "copy" / "node_modules"
    package = modules / vendor_srt.SRT
    package.parent.mkdir(parents=True)
    shutil.copytree(BUNDLE / "node_modules" / vendor_srt.SRT, package, ignore=shutil.ignore_patterns("*.map"))
    for dep in (BUNDLE / "node_modules").iterdir():        # the package's own bare imports (zod, node-forge, ...) resolve to the vendored ones
        if not (modules / dep.name).exists():
            os.symlink(dep, modules / dep.name)
        elif dep.name.startswith("@"):
            for sub in dep.iterdir():
                if not (modules / dep.name / sub.name).exists():
                    os.symlink(sub, modules / dep.name / sub.name)
    target = tmp_path / "copy" / vendor_srt.WFP_UTILS
    text, _ = apply_edits(target.read_text(encoding="utf-8"), [Edit("S3", s3.file, s3.new, s3.old)], name=s3.file)
    target.write_text(text, encoding="utf-8")
    return target


@pytest.mark.parametrize("mode", ["counter", "lowest"])
def test_the_check_leaves_the_range_when_the_allocator_runs_through_it(mode):
    got = run(BUNDLE / vendor_srt.WFP_UTILS, mode)
    assert got["out"].get("code") != "wfp_verify_bind_failed", got
    assert got["given"] == list(range(60080, 60091)), "ten ports inside the range, then the eleventh, outside it, is the one used"
    assert got["held"] == [], "every port the check bound is closed again, the chosen one too"


@pytest.mark.parametrize("mode,given", [("counter", [60080, 60081, 60082, 60083, 60084]), ("lowest", [60080] * 5)])
def test_upstream_s_five_binds_fail_the_way_the_ci_run_did(tmp_path, mode, given):
    """The mutation: S3 undone. Five binds from the range's first port are five ports inside it, and the check gives up."""
    got = run(without_s3(tmp_path), mode)
    assert got["out"]["code"] == "wfp_verify_bind_failed", got
    assert "in 5 attempts" in got["out"]["message"] and got["given"] == given


def test_an_allocator_that_never_leaves_the_range_gets_one_bind_more_than_the_range_has_ports_and_the_failure_names_the_ports():
    got = run(BUNDLE / vendor_srt.WFP_UTILS, "lowest", "only-in-range", "60089")
    assert got["out"]["code"] == "wfp_verify_bind_failed", got
    message = got["out"]["message"]
    assert "in 11 attempts" in message and "(given ports 60080,60081," in message, message
    assert len(got["given"]) == 11 and got["held"] == [], "the ports are closed again when it gives up"
