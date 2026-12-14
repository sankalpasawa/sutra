"""D636: the install sandbox may read the links on the way to the environment's python (run j2-20261211-093718-c583: every
install exited 126, "Operation not permitted"), and P159: a test that needs none of the uninstalled packages is rerun."""
import hashlib
import json
import os
import sys

from sutra_app.engine import j2, runenv


def _chain(root):
    """root/real/bin/python3.11 (a file), root/minor -> real (uv's cpython-3.11-... link), and a venv whose bin/python
    -> python3.11 -> root/minor/bin/python3.11, as `python -m venv` makes it."""
    os.makedirs(os.path.join(root, "real", "bin"))
    with open(os.path.join(root, "real", "bin", "python3.11"), "w") as f:
        f.write("")
    os.symlink(os.path.join(root, "real"), os.path.join(root, "minor"))
    env_bin = os.path.join(root, "env", "bin")
    os.makedirs(env_bin)
    os.symlink(os.path.join(root, "minor", "bin", "python3.11"), os.path.join(env_bin, "python3.11"))
    os.symlink("python3.11", os.path.join(env_bin, "python"))
    return env_bin


def test_link_chain_names_every_link_to_the_interpreter(tmp_path):
    root = os.path.realpath(tmp_path)
    env_bin = _chain(root)
    assert runenv.link_chain(os.path.join(env_bin, "python")) == [
        os.path.join(env_bin, "python"), os.path.join(env_bin, "python3.11"), os.path.join(root, "minor")]
    assert runenv.link_chain(os.path.join(root, "real", "bin", "python3.11")) == []


def test_a_ready_environment_lets_the_sandbox_read_its_links(tmp_path, monkeypatch):
    root = os.path.realpath(tmp_path)
    monkeypatch.setenv("J2_DATA_DIR", os.path.join(root, "data"))
    folder = os.path.join(root, "app")
    os.makedirs(folder)
    raw = b"six==1.16.0\n"
    with open(os.path.join(folder, "requirements.txt"), "wb") as f:
        f.write(raw)
    digest = hashlib.sha256(raw).hexdigest()
    env_dir = os.path.join(root, "data", "envs", digest[:24])
    os.makedirs(os.path.dirname(env_dir))
    _chain(os.path.join(root, "u"))
    os.rename(os.path.join(root, "u", "env"), env_dir)      # the venv, where plan() looks for it
    with open(os.path.join(env_dir, runenv.RECORD), "w") as f:
        json.dump({"requirements_sha256": digest, "base": os.path.join(root, "u", "real")}, f)
    p = runenv.plan(folder)
    assert p["ready"]
    assert os.path.join(root, "u", "minor") in p["reads"]      # the link the sandbox refused before D636
    assert os.path.join(env_dir, "bin", "python3.11") in p["reads"]


def _uninstalled(root, monkeypatch, test_source):
    monkeypatch.setenv("J2_DATA_DIR", os.path.join(root, "data"))
    monkeypatch.setattr(j2, "sandbox_on", lambda: False)      # what is tested is which python runs, not the sandbox
    folder = os.path.join(root, "app")
    os.makedirs(folder)
    with open(os.path.join(folder, "requirements.txt"), "w") as f:
        f.write("cryptography==46.0.5\n")      # never installed here
    with open(os.path.join(folder, "test_it.py"), "w") as f:
        f.write(test_source)
    assert j2.env_missing(runenv.plan(folder))
    return j2.sandbox_rerun(folder, [sys.executable, "{target}"], "test_it.py", 60)


def test_p159_a_test_that_needs_no_package_is_rerun_while_the_install_failed(tmp_path, monkeypatch):
    res = _uninstalled(os.path.realpath(tmp_path), monkeypatch, "import json\nassert json.loads('1') == 1\n")
    assert res["pass"] is True and "not_run" not in res


def test_p159_a_test_that_imports_a_missing_package_is_still_not_rerun(tmp_path, monkeypatch):
    res = _uninstalled(os.path.realpath(tmp_path), monkeypatch, "import no_such_package_d636\n")
    assert res["pass"] is None and res["not_run"] == "env_not_installed"
