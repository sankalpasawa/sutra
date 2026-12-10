"""srt's Windows egress-fence check finds a loopback port outside the WFP permit range even when Windows' ephemeral counter stands at the range (D462, S3).

The 0.17.4 CI run on a windows-11-arm runner failed a launch with no program run: "Error: verifyWindowsWfpEgress: could not bind a loopback
listener outside the WFP permit range [60080,60089] in 5 attempts". Upstream binds a port, closes it when it is inside the range and binds again,
five times; Windows gives out ephemeral ports one after the other, so with its counter at the range every bind got a port inside it. The
check here runs srt's own function (node, the vendored file) against a fake `net.Server` that models that allocator: the lowest port from 60080 that
is not held, a closed port free again at once. The same fake is run against the upstream text (S3 undone in a copy), which must fail the way CI did.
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

# The fake allocator: `listen(0)` gives the lowest port at or above FIRST that no open server holds; `close` frees it. It then calls the real function with an
# srt-win that does not exist, so a run that gets past the bind stops at the spawn (a different error from the bind's), after the chosen server is closed again.
DRIVER = r'''
import * as net from 'node:net';
const held = new Set(); const log = [];
const first = Number(process.argv[3]); const only = process.argv[4] === 'only-in-range' ? Number(process.argv[5]) : null;
net.Server.prototype.listen = function (port, host) {
  let p = first; while (held.has(p)) p++;
  if (only !== null && p > only) p = first + ((p - first) % (only - first + 1));      // an allocator that never leaves the range: ports repeat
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


def run(utils: Path, *extra: str) -> dict:
    done = subprocess.run([NODE, "--input-type=module", "-e", DRIVER, "x", utils.as_uri(), "60080", *extra], capture_output=True, text=True, timeout=60)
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


def test_the_check_leaves_the_range_when_the_allocator_stands_at_it():
    got = run(BUNDLE / vendor_srt.WFP_UTILS)
    assert got["out"].get("code") != "wfp_verify_bind_failed", got
    assert got["given"] == list(range(60080, 60091)), "ten ports inside the range are held, the eleventh is outside it and is the one used"
    assert got["held"] == [], "every port the check bound is closed again, the chosen one too"


def test_upstream_s_five_binds_fail_the_way_the_ci_run_did(tmp_path):
    """The mutation: S3 undone. The same allocator gives ports 60080 five times (a closed port is free again) and the check gives up."""
    got = run(without_s3(tmp_path))
    assert got["out"]["code"] == "wfp_verify_bind_failed", got
    assert "in 5 attempts" in got["out"]["message"] and got["given"] == [60080] * 5


def test_a_wider_range_gets_more_binds_and_a_failure_names_the_ports_it_was_given():
    """An allocator that never leaves the range: the check tries once more than the range has ports, and says which ports it got."""
    got = run(BUNDLE / vendor_srt.WFP_UTILS, "only-in-range", "60089")
    assert got["out"]["code"] == "wfp_verify_bind_failed", got
    message = got["out"]["message"]
    assert "in 11 attempts" in message and "(given ports 60080,60081," in message, message
    assert len(got["given"]) == 11 and got["held"] == [], "the ports are closed again when it gives up"
