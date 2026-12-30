"""Settings: env parsing, defaults, the loopback rule, the token length, the override key and its secrecy (design 6.4, S3-web-02,
S1-contracts-14, S1-contracts-19)."""
import json
import os
import re
from pathlib import Path

import pytest
from pydantic import ValidationError

from sutra_app import config
from sutra_app.config import ENV_NAMES, Settings, SettingsError, read_env_file

TOKEN = "0123456789abcdef"          # exactly 16 characters
KEY = "owner-override-key-777"


def load(env=None, **kw):
    base = {"SUTRA_DATA_DIR": "/tmp/sutra-config-test", "SUTRA_ENV_FILE": "/nonexistent/.env"}
    return Settings.load({**base, **(env or {})}, **kw)


def test_defaults():
    s = load()
    assert (s.host, s.port, s.connector, s.engine, s.offline, s.live) == ("127.0.0.1", 8780, "auto", "process", False, False)
    assert (s.max_runs, s.max_live, s.watch_ms, s.chat_timeout, s.chat_attempts) == (3, 12, 400, 120.0, 3)
    assert s.override_key is None and len(s.token) == 32


def test_every_variable_is_read():
    s = load({"SUTRA_PORT": "9001", "SUTRA_HOST": "localhost", "SUTRA_TOKEN": TOKEN, "SUTRA_CONNECTOR": "stub",
              "SUTRA_ENGINE": "fake", "SUTRA_OFFLINE": "1", "SUTRA_CHAT_TIMEOUT": "30.5", "SUTRA_CHAT_ATTEMPTS": "2",
              "SUTRA_MAX_RUNS": "2", "SUTRA_MAX_LIVE": "5", "SUTRA_WATCH_MS": "100", "SUTRA_LIVE": "true"})
    assert (s.port, s.host, s.token, s.connector, s.engine, s.offline) == (9001, "localhost", TOKEN, "stub", "fake", True)
    assert (s.chat_timeout, s.chat_attempts, s.max_runs, s.max_live, s.watch_ms, s.live) == (30.5, 2, 2, 5, 100, True)
    assert s.data_dir == Path(os.path.abspath("/tmp/sutra-config-test")) and s.env_file == Path("/nonexistent/.env")


def test_every_env_name_is_a_field():
    assert set(ENV_NAMES) <= set(Settings.model_fields)


@pytest.mark.parametrize("text,expected", [("1", True), ("true", True), ("YES", True), ("on", True), ("0", False), ("off", False), ("", False)])
def test_booleans(text, expected):
    assert load({"SUTRA_OFFLINE": text}).offline is expected


@pytest.mark.parametrize("name,value", [("SUTRA_OFFLINE", "maybe"), ("SUTRA_PORT", "80a"), ("SUTRA_CHAT_TIMEOUT", "soon")])
def test_malformed_variable_names_itself(name, value):
    with pytest.raises(SettingsError, match=name):
        load({name: value})


@pytest.mark.parametrize("name,value", [("SUTRA_PORT", "70000"), ("SUTRA_CHAT_ATTEMPTS", "0"), ("SUTRA_MAX_RUNS", "0"), ("SUTRA_CONNECTOR", "gpt")])
def test_out_of_range_value_is_refused(name, value):
    with pytest.raises(SettingsError, match=name):
        load({name: value})


@pytest.mark.parametrize("host", ["0.0.0.0", "192.168.1.5", "example.com", "::1", ""])
def test_non_loopback_host_is_refused(host):
    with pytest.raises(SettingsError, match="loopback"):
        load({"SUTRA_HOST": host})


def test_a_15_character_token_is_refused_from_the_environment_and_from_code():
    short = TOKEN[:15]
    with pytest.raises(SettingsError, match="SUTRA_TOKEN") as env_err:
        load({"SUTRA_TOKEN": short})
    with pytest.raises(SettingsError, match="token"):
        load(token=short)
    assert short not in str(env_err.value)                     # a rejected secret is never echoed
    assert load(token=TOKEN).token == TOKEN


@pytest.mark.parametrize("token", ["has a space in it!!", "ünicode-token-0123456789", "tab\ttoken-0123456789abc"])
def test_a_token_must_be_visible_ascii(token):
    with pytest.raises(SettingsError):
        load(token=token)


def test_random_tokens_differ_per_load():
    assert load().token != load().token


def test_max_live_cannot_be_below_max_runs():
    with pytest.raises(SettingsError, match="max_live"):
        load({"SUTRA_MAX_RUNS": "5", "SUTRA_MAX_LIVE": "4"})


def test_max_live_may_equal_max_runs():
    assert load({"SUTRA_MAX_RUNS": "4", "SUTRA_MAX_LIVE": "4"}).max_live == 4


def test_keyword_overrides_win_and_none_means_not_given():
    s = load({"SUTRA_PORT": "9001"}, port=9100, offline=True, host=None)
    assert (s.port, s.offline, s.host) == (9100, True, "127.0.0.1")
    with pytest.raises(SettingsError, match="unknown setting"):
        load(prot=1)


def test_data_dir_variable_wins_then_checkout_then_home(monkeypatch, tmp_path):
    assert config.default_data_dir({"SUTRA_DATA_DIR": "~/elsewhere"}) == Path("~/elsewhere").expanduser()
    assert config.default_data_dir({}) == config.project_root() / "data"          # this test runs in a checkout
    monkeypatch.setattr(config, "project_root", lambda: tmp_path)                 # an installed app has no pyproject.toml beside it
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    assert config.default_data_dir({}) == tmp_path / "home" / ".sutra-pro"


def test_a_relative_data_dir_becomes_absolute(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)                                                   # a team's engine runs elsewhere: `--data-dir ./x` crashed every run
    assert load(data_dir=Path("./demo-data")).data_dir == tmp_path.resolve() / "demo-data"


def test_env_file_defaults_to_the_project_dot_env_and_honours_the_variable():
    assert config.default_env_file({}) == config.project_root() / ".env"
    assert config.default_env_file({"SUTRA_ENV_FILE": "/x/y.env"}) == Path("/x/y.env")


def test_read_env_file(tmp_path):
    path = tmp_path / ".env"
    path.write_text('﻿# comment\n\nPLAIN=one\nexport EXPORTED = "two words"\nQUOTED=\'three\'\nEMPTY=\nNOEQUALS\nPLAIN=later\n', encoding="utf-8")
    assert read_env_file(path) == {"PLAIN": "later", "EXPORTED": "two words", "QUOTED": "three", "EMPTY": ""}
    assert read_env_file(tmp_path / "missing") == {} and read_env_file(None) == {}


@pytest.mark.parametrize("after_equals, value", [
    ("qacomment-VALUE-5544332211 # my key from the vault", "qacomment-VALUE-5544332211"),          # a comment after a space is not the value
    ('"qa\\"escaped\\"-VALUE-7766554433"', 'qa"escaped"-VALUE-7766554433'),                       # an escaped quote inside double quotes
    ('"two # words" # and a comment', "two # words"),                                                  # a hash inside quotes stays
    ("'single # kept' # gone", "single # kept"),
    ('"back\\\\slash"', "back\\slash"),
    ("pass#word", "pass#word"),                                                                        # a hash with no space before it is the value's
    ('say "hi"', 'say "hi"'),                                                                          # the quote marks of an unquoted value stay
    ("trailing-quote\"", 'trailing-quote"'),
    ('"never closed', "never closed"),                                                                  # as before
    ("  spaced  ", "spaced"), ("", ""), ('""', ""),
])
def test_env_value_reads_a_line_the_way_dotenv_tools_do(after_equals, value):
    assert config.env_value(after_equals) == value


def test_the_env_file_values_the_redactor_holds_occur_in_the_text(tmp_path):
    """QA: the parser kept ' # my key from the vault' inside a value and left the escapes in, so the redactor held strings that never
    occur in text and the real secret was stored in clear. Both readings of a line are hidden now."""
    from sutra_app.orchestrator.redact import Redactor
    path = tmp_path / ".env"
    path.write_text('QA_COMMENT=qacomment-VALUE-5544332211 # my key from the vault\nQA_ESC="qa\\"escaped\\"-VALUE-7766554433"\n', encoding="utf-8")
    assert read_env_file(path) == {"QA_COMMENT": "qacomment-VALUE-5544332211", "QA_ESC": 'qa"escaped"-VALUE-7766554433'}
    redactor = Redactor(path, environ={})
    assert redactor("use qacomment-VALUE-5544332211 ok") == "use [redacted] ok"
    assert redactor('use qa"escaped"-VALUE-7766554433 ok') == "use [redacted] ok"
    assert redactor('use qa\\"escaped\\"-VALUE-7766554433 ok') == "use [redacted] ok"                      # as written in the file


def test_override_key_from_environment_then_file_and_env_wins(tmp_path):
    env_file = tmp_path / ".env"
    env_file.write_text(f"J2_OVERRIDE_KEY={KEY}\n", encoding="utf-8")
    from_file = load({"SUTRA_ENV_FILE": str(env_file)})
    assert from_file.override_key.get_secret_value() == KEY
    from_env = load({"SUTRA_ENV_FILE": str(env_file), "J2_OVERRIDE_KEY": "env-wins-key"})
    assert from_env.override_key.get_secret_value() == "env-wins-key"
    assert load({"J2_OVERRIDE_KEY": ""}).override_key is None            # a blank key is no key
    assert load(override_key="kw-key-value").override_key.get_secret_value() == "kw-key-value"


def test_the_secrets_are_in_no_dump_repr_or_public_view(tmp_path):
    s = load({"SUTRA_TOKEN": TOKEN, "J2_OVERRIDE_KEY": KEY})
    shown = [repr(s), str(s), json.dumps(s.model_dump(mode="json")), s.model_dump_json(), json.dumps(s.public()), json.dumps(s.model_dump(mode="python"), default=str)]
    for text in shown:
        assert TOKEN not in text and KEY not in text
    assert "token" not in s.public() and "override_key" not in s.public()
    assert s.token == TOKEN and s.override_key.get_secret_value() == KEY      # still usable by the server


def test_settings_are_closed_and_frozen():
    s = load()
    with pytest.raises(ValidationError):
        Settings(data_dir="/x", env_file="/y", surprise=1)
    with pytest.raises(ValidationError):
        s.port = 1


def test_layout_helpers_and_ensure_dirs(tmp_path):
    s = load({"SUTRA_DATA_DIR": str(tmp_path / "d")})
    assert s.db_path == tmp_path / "d" / "db.sqlite3" and s.log_path == tmp_path / "d" / "logs" / "server.log"
    assert s.department_dir("web") == tmp_path / "d" / "departments" / "web"
    for bad in ("", "..", "a/b", "a\\b"):
        with pytest.raises(SettingsError):
            s.department_dir(bad)
    s.ensure_dirs()
    s.ensure_dirs()                                                     # idempotent
    assert (tmp_path / "d" / "logs").is_dir() and (tmp_path / "d" / "departments").is_dir()
    assert oct((tmp_path / "d").stat().st_mode & 0o777) == "0o700"


# ---- multi-agent nodes (MAN-1, D254, D273) ---------------------------------------------------------------------------------------

NODE_FLAGS = ("nodes_v1", "nodes_lanes", "nodes_reviewer", "nodes_slots")


def test_the_node_flags_default_to_off_and_every_one_has_a_variable():
    s = load()
    assert [getattr(s, flag) for flag in NODE_FLAGS] == [False] * 4
    assert (s.lanes_on, s.reviewer_on, s.slots_on) == (False, False, False)
    assert [ENV_NAMES[flag] for flag in NODE_FLAGS] == ["SUTRA_NODES_V1", "SUTRA_NODES_LANES", "SUTRA_NODES_REVIEWER", "SUTRA_NODES_SLOTS"]


def test_the_sub_flags_are_ignored_without_the_master():
    every_sub_flag = {"SUTRA_NODES_LANES": "1", "SUTRA_NODES_REVIEWER": "1", "SUTRA_NODES_SLOTS": "1"}
    s = load(every_sub_flag)
    assert (s.nodes_lanes, s.nodes_reviewer, s.nodes_slots) == (True, True, True)         # they are read ...
    assert (s.lanes_on, s.reviewer_on, s.slots_on) == (False, False, False)               # ... and do nothing without SUTRA_NODES_V1
    on = load({"SUTRA_NODES_V1": "1", **every_sub_flag})
    assert on.nodes_v1 and (on.lanes_on, on.reviewer_on, on.slots_on) == (True, True, True)
    only_master = load({"SUTRA_NODES_V1": "1"})
    assert only_master.nodes_v1 and (only_master.lanes_on, only_master.reviewer_on, only_master.slots_on) == (False, False, False)


@pytest.mark.parametrize("name", ["SUTRA_NODES_V1", "SUTRA_NODES_LANES", "SUTRA_NODES_REVIEWER", "SUTRA_NODES_SLOTS"])
def test_a_malformed_node_flag_names_itself(name):
    with pytest.raises(SettingsError, match=name):
        load({name: "maybe"})


def test_the_node_flags_do_not_change_what_the_public_view_shows():
    assert set(load({"SUTRA_NODES_V1": "1"}).public()) == set(load().public())


def test_the_default_caps_are_the_documented_ones_and_cannot_be_changed_in_place():
    caps = config.NODE_DEFAULT_CAPS
    assert dict(caps) == {"max_parallel": 3, "max_nodes": 12, "node_calls": 400, "node_usd": None, "node_wall_s": None, "retries": 1, "review_loops": 2,
                          "project_wall_s": None, "lease_s": 90, "approval_expiry_s": 86400, "depth": 1, "confirm_credits": 400, "project_credits": 1000}
    with pytest.raises(TypeError):
        caps["depth"] = 2


def test_the_kill_switch_folder_is_under_the_data_folder_and_is_not_made_by_ensure_dirs(tmp_path):
    s = load({"SUTRA_DATA_DIR": str(tmp_path / "d")})
    assert s.nodes_dir == tmp_path / "d" / "nodes"
    s.ensure_dirs()
    assert not s.nodes_dir.exists()                                      # nothing is created for a feature that is off


# ---- SUTRA_ASK_V1 (DV-1, D352): off by default, and an off flag is not in any answer ---------------------------------------------------------

OLD_PUBLIC_KEYS = {"data_dir", "host", "port", "connector", "engine", "offline", "chat_timeout", "chat_attempts", "max_runs", "max_live", "watch_ms", "live", "live_v1"}


def test_ask_is_off_by_default_and_the_public_view_is_what_it_was_without_it():
    s = load()
    assert s.ask_v1 is False
    assert set(s.public()) == OLD_PUBLIC_KEYS and "ask_v1" not in json.dumps(s.public())


@pytest.mark.parametrize("value, expected", [("1", True), ("true", True), ("on", True), ("0", False), ("off", False), ("", False)])
def test_ask_reads_its_variable(value, expected):
    assert load({"SUTRA_ASK_V1": value}).ask_v1 is expected


def test_ask_on_is_listed_in_the_public_view_and_a_bad_value_names_the_variable():
    assert load({"SUTRA_ASK_V1": "1"}).public()["ask_v1"] is True
    with pytest.raises(SettingsError, match="SUTRA_ASK_V1"):
        load({"SUTRA_ASK_V1": "maybe"})
    assert load(ask_v1=True).ask_v1 is True                                   # the keyword of the flag beats the environment, like every setting


# ---- the React app is the default UI where a built app is installed (D566) ---------------------------------------------------------------------

SWITCHES = ("webui", "vault_v1", "nodes_v1", "work_v1", "recipes_v1", "ask_v1")


def built(folder):
    """A folder that holds a built React app as far as the settings can tell: an index.html."""
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "index.html").write_text("<!doctype html>", encoding="utf-8")
    return folder


@pytest.fixture
def nothing_installed(tmp_path, monkeypatch):
    """No built app inside the package and none in a checkout: what a source checkout without `npm run build` looks like, whatever this machine holds."""
    monkeypatch.setattr(config, "packaged_webui_dist", lambda: tmp_path / "no-package-copy")
    monkeypatch.setattr(config, "project_root", lambda: tmp_path / "no-checkout")


def switches(s):
    return {name: getattr(s, name) for name in SWITCHES}


def test_the_switches_are_the_ones_the_desktop_app_sets_for_its_react_screens():
    main = (Path(__file__).resolve().parents[2] / "desktop" / "src" / "main.js").read_text(encoding="utf-8")
    assert {name for name in re.findall(r"serverEnv\.(SUTRA_\w+) = '1'", main)} == {ENV_NAMES[name] for name in config.REACT_SWITCHES}
    assert config.REACT_SWITCHES == SWITCHES


def test_without_a_built_app_every_switch_keeps_its_old_default(nothing_installed):
    assert switches(load()) == dict.fromkeys(SWITCHES, False)
    assert switches(load({"SUTRA_WEBUI": "1"})) == {**dict.fromkeys(SWITCHES, False), "webui": True}


def test_a_built_app_named_by_the_environment_turns_the_react_app_and_its_switches_on(tmp_path, nothing_installed):
    s = load({"SUTRA_WEBUI_DIST": str(built(tmp_path / "app"))})
    assert switches(s) == dict.fromkeys(SWITCHES, True)


def test_a_built_app_inside_the_package_turns_them_on_too(tmp_path, monkeypatch, nothing_installed):
    monkeypatch.setattr(config, "packaged_webui_dist", lambda: built(tmp_path / "package-copy"))
    assert switches(load()) == dict.fromkeys(SWITCHES, True)


def test_a_folder_without_an_index_is_not_a_built_app(tmp_path, nothing_installed):
    (tmp_path / "empty").mkdir()
    assert switches(load({"SUTRA_WEBUI_DIST": str(tmp_path / "empty")})) == dict.fromkeys(SWITCHES, False)
    assert switches(load({"SUTRA_WEBUI_DIST": str(tmp_path / "never-made")})) == dict.fromkeys(SWITCHES, False)


@pytest.mark.parametrize("off", ["0", "off", "false", ""])
def test_an_explicit_webui_off_is_the_old_pages_with_every_switch_at_its_own_default(off, tmp_path, nothing_installed):
    assert switches(load({"SUTRA_WEBUI_DIST": str(built(tmp_path / "app")), "SUTRA_WEBUI": off})) == dict.fromkeys(SWITCHES, False)


def test_an_explicit_webui_on_asks_for_that_switch_alone(tmp_path, nothing_installed):
    s = load({"SUTRA_WEBUI_DIST": str(built(tmp_path / "app")), "SUTRA_WEBUI": "1"})
    assert switches(s) == {**dict.fromkeys(SWITCHES, False), "webui": True}, "the desktop app and the e2e job name the others themselves"


@pytest.mark.parametrize("name", SWITCHES[1:])
def test_each_one_has_its_own_kill_switch(name, tmp_path, nothing_installed):
    s = load({"SUTRA_WEBUI_DIST": str(built(tmp_path / "app")), ENV_NAMES[name]: "0"})
    assert switches(s) == {**dict.fromkeys(SWITCHES, True), name: False}


def test_a_keyword_beats_the_default_like_every_setting(tmp_path, nothing_installed):
    env = {"SUTRA_WEBUI_DIST": str(built(tmp_path / "app"))}
    assert switches(load(env, webui=False)) == dict.fromkeys(SWITCHES, False), "webui=False asks for the old pages: no other switch moves"
    assert switches(load(env, nodes_v1=False)) == {**dict.fromkeys(SWITCHES, True), "nodes_v1": False}


def test_a_checkouts_own_build_does_not_turn_the_default_on_but_is_what_is_served(tmp_path, monkeypatch, nothing_installed):
    """A developer who ran `npm run build` keeps the old pages until SUTRA_WEBUI=1, and every test run on that machine is the same run."""
    monkeypatch.setattr(config, "project_root", lambda: tmp_path / "checkout")
    checkout = built(tmp_path / "checkout" / "webui" / "dist")
    assert switches(load()) == dict.fromkeys(SWITCHES, False)
    assert config.webui_dist({}) == checkout


def test_where_the_built_app_is_read_from(tmp_path, monkeypatch, nothing_installed):
    checkout_root, package_copy, named = tmp_path / "checkout", tmp_path / "package-copy", tmp_path / "named"
    monkeypatch.setattr(config, "project_root", lambda: checkout_root)
    monkeypatch.setattr(config, "packaged_webui_dist", lambda: package_copy)
    assert config.webui_dist({}) == checkout_root / "webui" / "dist", "nothing built: the checkout's path, where the build would go"
    built(package_copy)
    assert config.webui_dist({}) == package_copy, "an installed wheel has only its own copy"
    built(checkout_root / "webui" / "dist")
    assert config.webui_dist({}) == checkout_root / "webui" / "dist", "a build somebody just made beats a copy staged for a wheel"
    assert config.webui_dist({"SUTRA_WEBUI_DIST": str(named)}) == named, "the environment beats both, built or not"
    assert config.webui_dist({"SUTRA_WEBUI_DIST": "  "}) == checkout_root / "webui" / "dist"


def test_the_real_package_holds_no_built_app_in_a_source_checkout():
    """What the other tests rely on: nothing is staged into this checkout (scripts/stage_webui.py exists only between itself and `uv build`)."""
    assert not (Path(config.__file__).resolve().parent / "webui_dist").exists(), "a staged copy is left in the tree: run scripts/stage_webui.py --clean"
