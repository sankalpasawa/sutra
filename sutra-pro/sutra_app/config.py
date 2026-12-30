"""The app's settings: closed, read from `SUTRA_*` variables, with the secrets kept out of every dump (orchestrator 3.1, 6.4).

    from sutra_app.config import Settings
    settings = Settings.load()                       # environment, then the .env file for the override key
    settings = Settings.load(port=9000, offline=True)  # keyword arguments (the CLI flags) win over the environment

The token (`SUTRA_TOKEN`, else random) has at least 16 visible characters and travels in the header `X-Sutra-Token`
only. The owner-override key (`J2_OVERRIDE_KEY`, in the environment or in the file named by `SUTRA_ENV_FILE`) never
leaves the server: both fields are excluded from `model_dump`, `repr` and JSON, and `public()` (what `/api/config`
shows) lists neither. The server binds loopback only: a non-loopback `SUTRA_HOST` is refused at load.
"""
import os
import re
import secrets
from collections.abc import Mapping
from pathlib import Path
from types import MappingProxyType
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, SecretStr, StringConstraints, ValidationError, field_validator, model_validator

__all__ = [
    "Settings", "SettingsError", "ENV_NAMES", "LOOPBACK_HOSTS", "OVERRIDE_KEY_NAME", "MIN_TOKEN_LENGTH", "DB_FILENAME", "project_root",
    "default_data_dir", "default_env_file", "silent_after_s", "SILENT_AFTER_S_ENV", "DEFAULT_SILENT_AFTER_S", "heartbeat_s", "HEARTBEAT_S_ENV", "DEFAULT_HEARTBEAT_S", "read_env_file", "env_value", "new_token", "NODE_DEFAULT_CAPS",
    "REACT_SWITCHES", "WEBUI_DIST_ENV", "packaged_webui_dist", "webui_dist", "webui_default_on",
]

MIN_TOKEN_LENGTH = 16
DB_FILENAME = "db.sqlite3"                      # the database file inside the data folder (the Sutra tools open the same name, G04)
OVERRIDE_KEY_NAME = "J2_OVERRIDE_KEY"          # the name J2 uses in the environment and in `.env`
LOOPBACK_HOSTS = ("127.0.0.1", "localhost")    # what TrustedHostMiddleware allows too (D11, D81)
# field -> environment variable (design 6.4); `override_key` is read from OVERRIDE_KEY_NAME
ENV_NAMES = {
    "data_dir": "SUTRA_DATA_DIR", "host": "SUTRA_HOST", "port": "SUTRA_PORT", "token": "SUTRA_TOKEN",
    "connector": "SUTRA_CONNECTOR", "engine": "SUTRA_ENGINE", "offline": "SUTRA_OFFLINE", "chat_timeout": "SUTRA_CHAT_TIMEOUT",
    "chat_attempts": "SUTRA_CHAT_ATTEMPTS", "max_runs": "SUTRA_MAX_RUNS", "max_live": "SUTRA_MAX_LIVE",
    "watch_ms": "SUTRA_WATCH_MS", "live": "SUTRA_LIVE", "env_file": "SUTRA_ENV_FILE",
    "live_v1": "SUTRA_LIVE_V1", "live_heartbeat_s": "SUTRA_LIVE_HEARTBEAT_S", "live_coalesce_ms": "SUTRA_LIVE_COALESCE_MS",
    "live_checkpoint_s": "SUTRA_LIVE_CHECKPOINT_S", "ask_v1": "SUTRA_ASK_V1",
    "nodes_v1": "SUTRA_NODES_V1", "nodes_lanes": "SUTRA_NODES_LANES", "nodes_reviewer": "SUTRA_NODES_REVIEWER", "nodes_slots": "SUTRA_NODES_SLOTS",
    "work_v1": "SUTRA_WORK_V1", "recipes_v1": "SUTRA_RECIPES_V1", "webui": "SUTRA_WEBUI", "vault_v1": "SUTRA_VAULT_V1",
    "worker_sandbox": "SUTRA_WORKER_SANDBOX",
}
# The default caps of a project and its nodes (multi-agent nodes, D273): data, not code paths. A project row copies them into `caps_json` at plan time, so a later
# change here never moves a project that is already running. Nothing reads them while SUTRA_NODES_V1 is off.
NODE_DEFAULT_CAPS: Mapping[str, int | None] = MappingProxyType({
    "max_parallel": 3,           # nodes of one project running together
    "max_nodes": 12,             # workers in one project (the plan limit); reviewers come on top
    "node_calls": 400,           # model calls one node may make: since D564 a one-step plan holds a whole team run, which makes hundreds of calls
    "node_usd": None,            # dollars one node may spend (none unless the owner sets it)
    "node_wall_s": None,         # D693: no wall-time limit for one node unless the owner sets one; the dollar budget, the call cap and the 90 s lease guard a run
    "retries": 1,                # extra attempts of a failed or silent node
    "review_loops": 2,           # times a reviewer may send work back
    "project_wall_s": None,      # D693: no wall-time limit for the whole project unless the owner sets one
    "lease_s": 90,               # a node silent this long loses its lease
    "approval_expiry_s": 86400,  # an unanswered gate counts as refused after 24 hours
    "depth": 1,                  # a node can never start a node
    "project_credits": 1000,     # the project's ceiling in work credits when the owner gave no budget: Decide for me allows a plan estimate up to it and no further (D294; MAN-9)
    "confirm_credits": 400,      # the plan gate asks when the plan is estimated above this many work credits (D300); a project the owner gave a budget does not ask
})
# How often a running engine writes its heartbeat line (the engine's `Heartbeat`): the one number a run's silence is measured against.
HEARTBEAT_S_ENV = "SUTRA_HEARTBEAT_S"
DEFAULT_HEARTBEAT_S = 5.0


def heartbeat_s(environ: Mapping[str, str] | None = None) -> float:
    """`SUTRA_HEARTBEAT_S` in seconds; a missing, bad, infinite or non-positive value is the default of 5."""
    env = os.environ if environ is None else environ
    try:
        seconds = float((env.get(HEARTBEAT_S_ENV) or "").strip())
    except ValueError:
        return DEFAULT_HEARTBEAT_S
    return seconds if 0 < seconds < float("inf") else DEFAULT_HEARTBEAT_S


# How long the state a run publishes may stand still before the run is called silent (the app flags "no signal", an app that was closed treats a live run as lost: at app start
# a live engine that has been silent this long is stopped and its run marked crashed) and before the owner is told nobody is working (D611). One declared setting for the
# orchestrator and the engine, `SUTRA_SILENT_AFTER_S` to change it: never a number held in each module (D611). Never less than the heartbeat interval: a run that has not yet
# missed a beat is not silent, so a small setting cannot make a healthy engine look dead (and be stopped at the next start).
SILENT_AFTER_S_ENV = "SUTRA_SILENT_AFTER_S"
DEFAULT_SILENT_AFTER_S = 30.0


def silent_after_s(environ: Mapping[str, str] | None = None) -> float:
    """`SUTRA_SILENT_AFTER_S` in seconds; a missing, bad, infinite or non-positive value is the default of 30; a value below the heartbeat interval is that interval."""
    env = os.environ if environ is None else environ
    try:
        seconds = float((env.get(SILENT_AFTER_S_ENV) or "").strip())
    except ValueError:
        seconds = DEFAULT_SILENT_AFTER_S
    if not 0 < seconds < float("inf"):
        seconds = DEFAULT_SILENT_AFTER_S
    return max(seconds, heartbeat_s(env))


_TRUE = ("1", "true", "yes", "on")
_FALSE = ("", "0", "false", "no", "off")

# The React app is the UI (D566). These are the switches its screens read: the desktop app turns the same ones on when it bundles the app (desktop/src/main.js).
# `Settings.load` defaults them ON where the built app is installed, each still turned off by its own variable and all of them by SUTRA_WEBUI=0.
REACT_SWITCHES = ("webui", "vault_v1", "nodes_v1", "work_v1", "recipes_v1", "ask_v1")
WEBUI_DIST_ENV = "SUTRA_WEBUI_DIST"             # a folder holding a built React app (index.html and assets/): it is read from there
WEBUI_BUNDLE = "webui_dist"                     # the built app inside the package: scripts/stage_webui.py copies webui/dist here before `uv build`, so a wheel holds it


class SettingsError(ValueError):
    """A setting is missing, malformed or refused. The message names the variable or field, never a secret value."""


def project_root() -> Path:
    """The folder that holds the `sutra_app` package: the checkout in development."""
    return Path(__file__).resolve().parents[1]


def default_data_dir(environ: Mapping[str, str] | None = None) -> Path:
    """`SUTRA_DATA_DIR`; else `<project>/data` when the package sits in a checkout (a `pyproject.toml` beside it); else
    `~/.sutra-pro` (an installed app, D88: it never reads the repo's data folder)."""
    env = os.environ if environ is None else environ
    named = (env.get(ENV_NAMES["data_dir"]) or "").strip()
    if named:
        return Path(named).expanduser()
    root = project_root()
    if (root / "pyproject.toml").is_file():
        return root / "data"
    return Path.home() / ".sutra-pro"


def packaged_webui_dist() -> Path:
    """The built React app inside the installed package (`sutra_app/webui_dist`): present in a wheel, absent from a checkout until it is staged."""
    return Path(__file__).resolve().parent / WEBUI_BUNDLE


def webui_dist(environ: Mapping[str, str] | None = None) -> Path:
    """Where the built React app is read from: `SUTRA_WEBUI_DIST` when it is set; else the checkout's own `webui/dist` when it holds a build (a build somebody just made
    beats a copy staged for a wheel); else the copy inside the package, which is all an installed wheel has. When none holds an `index.html` the checkout's path is
    returned, so a warning can tell where the build would go."""
    env = os.environ if environ is None else environ
    named = (env.get(WEBUI_DIST_ENV) or "").strip()
    if named:
        return Path(named)
    checkout = project_root() / "webui" / "dist"
    if (checkout / "index.html").is_file():
        return checkout
    packaged = packaged_webui_dist()
    return packaged if (packaged / "index.html").is_file() else checkout


def webui_default_on(environ: Mapping[str, str] | None = None) -> bool:
    """Whether the React app is the default UI here (D566): `SUTRA_WEBUI_DIST` names a folder with an `index.html`, or the install holds a built copy (a wheel does).
    A checkout's own `webui/dist` does not count, so a developer who built it keeps the old pages until `SUTRA_WEBUI=1` (and a test run on that machine is the same run)."""
    env = os.environ if environ is None else environ
    named = (env.get(WEBUI_DIST_ENV) or "").strip()
    return (Path(named) if named else packaged_webui_dist()).joinpath("index.html").is_file()


def default_env_file(environ: Mapping[str, str] | None = None) -> Path:
    """The file named by `SUTRA_ENV_FILE`, else `<project>/.env` in a checkout (a `pyproject.toml` beside the package), else
    `<data dir>/.env` (an installed app: the package sits in site-packages, where nobody keeps a `.env`, G03)."""
    env = os.environ if environ is None else environ
    named = (env.get(ENV_NAMES["env_file"]) or "").strip()
    if named:
        return Path(named).expanduser()
    root = project_root()
    return root / ".env" if (root / "pyproject.toml").is_file() else default_data_dir(env) / ".env"


_INLINE_COMMENT = re.compile(r"\s+#")


def env_value(text: str) -> str:
    """The value of a `.env` line from the text after its `=`, as dotenv tools read it. A value in double quotes ends at the closing quote
    (`\\"` and `\\\\` inside it are a quote and a backslash), one in single quotes at the next single quote, and what follows the closing
    quote (a comment) is not part of it. An unquoted value ends at a ` #` (space, then a hash: a comment), a `#` inside it stays, and its
    quote marks are kept. A quote that never closes is dropped from the ends, as before."""
    text = text.strip()
    if text[:1] in ('"', "'"):
        quote, chars, i = text[0], [], 1
        while i < len(text):
            char = text[i]
            if char == quote:
                return "".join(chars)
            if quote == '"' and char == "\\" and text[i + 1:i + 2] in ('"', "\\"):
                char, i = text[i + 1], i + 1
            chars.append(char)
            i += 1
        return text.strip('"').strip("'")                       # no closing quote: the old reading
    return _INLINE_COMMENT.split(text, maxsplit=1)[0].strip()


def read_env_file(path: str | os.PathLike[str] | None, *, whole_line: bool = False) -> dict[str, str]:
    """Every `KEY=value` pair of a `.env` file as text (`env_value` reads each value). Blank lines and `#` comments are skipped, a leading
    `export ` is understood, a later line wins. A missing or unreadable file is an empty file. This is only a reader: nothing is put into
    `os.environ`. `whole_line=True` keeps everything after the `=` (a comment too, the quote marks of the ends dropped): another tool may read
    a line that way (Docker's `--env-file` does), so the redactor hides that reading as well."""
    if path is None:
        return {}
    try:
        lines = Path(path).read_text(encoding="utf-8-sig").splitlines()       # a byte-order mark is not part of the first name
    except (OSError, UnicodeDecodeError):
        return {}
    pairs: dict[str, str] = {}
    for line in lines:
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if key.startswith("export "):
            key = key[len("export "):].strip()
        if key:
            pairs[key] = value.strip().strip('"').strip("'") if whole_line else env_value(value)
    return pairs


def new_token() -> str:
    """A fresh per-launch token: 32 URL-safe characters, never written to disk."""
    return secrets.token_urlsafe(24)


Token = Annotated[str, StringConstraints(pattern=r"^[\x21-\x7e]{16,200}$")]      # visible ASCII only: it travels in a header


class Settings(BaseModel):
    """Closed (`extra="forbid"`) and frozen. `token` and `override_key` are secrets: excluded from dumps and `repr`."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    data_dir: Path
    host: str = "127.0.0.1"
    port: int = Field(8780, ge=0, le=65535)
    token: Token = Field(default_factory=new_token, exclude=True, repr=False)
    connector: Literal["auto", "claude", "codex", "stub"] = "auto"
    engine: Literal["process", "fake"] = "process"
    offline: bool = False
    chat_timeout: float = Field(120.0, gt=0, le=3600, allow_inf_nan=False)
    chat_attempts: int = Field(3, ge=1, le=5)
    max_runs: int = Field(3, ge=1, le=64)
    max_live: int = Field(12, ge=1, le=256)
    watch_ms: int = Field(400, ge=20, le=10_000)
    live: bool = False
    # the streaming chat (design D214, D204, D211, D235): `live_v1` runs the direct chat as a live turn (SUTRA_LIVE_V1=0: the legacy `chat.partial` path, unchanged);
    # the others are the heartbeat after silence, the longest a text piece waits before it is sent, and how often an in-flight turn is checkpointed
    live_v1: bool = True
    live_heartbeat_s: float = Field(5.0, ge=0.2, le=60, allow_inf_nan=False)
    live_coalesce_ms: int = Field(33, ge=0, le=1000)
    live_checkpoint_s: float = Field(1.5, ge=0.05, le=60, allow_inf_nan=False)
    # multi-agent nodes (design docs/design/multi-agent-nodes, D254): `nodes_v1` is the master switch and is off in a Settings built by hand (`Settings.load` turns it on beside the
    # React app, D566); with it off no new table is read, no new column is used and `task.json` is byte-identical to before. The three others only count when the master is on: read them through `lanes_on`, `reviewer_on` and `slots_on`
    nodes_v1: bool = False
    nodes_lanes: bool = False
    nodes_reviewer: bool = False
    nodes_slots: bool = False
    # Devin parity (docs/design/devin-parity.md): each package has its own switch, off in a Settings built by hand (`Settings.load` turns both on beside the React app, D566). With one off, its tables are not read, its routes and page do not exist (404 before any token
    # check), no navigation item shows and nothing else changes. `work_v1`: the Work page and its tags (DV-2); `recipes_v1`: Recipes (DV-3).
    work_v1: bool = False
    recipes_v1: bool = False
    # The React UI (D566): on, /webui serves the built React app, the old page addresses redirect into it and the Electron shell loads it (SUTRA_WEBUI; see sutra_app/webhost/webui.py).
    # `Settings.load` decides the default for a real start: ON, with the switches the screens read (REACT_SWITCHES), wherever a built app is installed (`webui_default_on`);
    # SUTRA_WEBUI=0 is the old pages exactly as before. A Settings built by hand has it off, so a test never depends on what the machine holds.
    webui: bool = False
    # The Vault (D512): a read-only, Obsidian-style view of the agents' documents, templates, skills and transcripts, with [[wikilinks]], backlinks and a graph. Off (the default), its
    # routes (`/api/vault/*`) do not exist and nothing of it is imported; on, it reads and writes nothing: no table, no column, no file.
    vault_v1: bool = False
    # Ask (DV-1, D350 to D358): `ask_v1` lets the direct chat answer in `mode` "ask", a read-only answer whose every source Sutra checks by code: "Ask only, change nothing" in the
    # menu of a chat (D896), so it is one of the REACT_SWITCHES. Off, nothing of it exists: no field in any answer of the API, no changed route, no switch on the page
    ask_v1: bool = False
    # The OS-sandbox hardening of a tool-enabled claude worker (D587): off (the default) a tool-enabled worker keeps today's `--restricted`-only posture and the
    # spawn is byte-identical; on, the connector writes a locked `--settings` file so the worker's commands and file tools cannot read the data dir, the `.env`
    # or known credential stores and cannot reach the network (macOS/Linux; native Windows has no OS sandbox and keeps the `--restricted`-only posture). Carried
    # to the connector on `ConnectorConfig.worker_sandbox` by `discover.connector_config`, which reads the variable itself (the engine process has no `Settings`); never in `public()`.
    worker_sandbox: bool = False
    override_key: SecretStr | None = Field(None, exclude=True, repr=False)
    env_file: Path

    @field_validator("host")
    @classmethod
    def _loopback_only(cls, value: str) -> str:
        if value not in LOOPBACK_HOSTS:
            raise ValueError(f"the server binds loopback only (D11): host must be one of {', '.join(LOOPBACK_HOSTS)}, not {value[:60]!r}")
        return value

    @field_validator("override_key")
    @classmethod
    def _key_not_blank(cls, value: SecretStr | None) -> SecretStr | None:
        if value is not None and not value.get_secret_value().strip():
            return None          # an empty J2_OVERRIDE_KEY= line means no key, not a key that every message starts with
        return value

    @model_validator(mode="after")
    def _live_covers_running(self) -> "Settings":
        if self.max_live < self.max_runs:
            raise ValueError(f"max_live ({self.max_live}) must be at least max_runs ({self.max_runs}): it bounds every live process")
        return self

    # ---- loading --------------------------------------------------------------------------------------------

    @classmethod
    def load(cls, environ: Mapping[str, str] | None = None, **overrides: Any) -> "Settings":
        """Defaults, then the environment (`ENV_NAMES`), then `overrides` (field names; None means 'not given').
        The override key comes from `J2_OVERRIDE_KEY` in the environment, else from the `.env` file. Raises
        `SettingsError` with the variable or field named; a rejected token or key value is never quoted."""
        env = os.environ if environ is None else environ
        unknown = sorted(set(overrides) - set(cls.model_fields))
        if unknown:
            raise SettingsError(f"unknown setting: {', '.join(unknown)}")
        values: dict[str, Any] = {}
        for field, name in ENV_NAMES.items():
            raw = env.get(name)
            if raw is not None and field not in ("data_dir", "env_file"):
                values[field] = cls._parse_env(field, name, raw)
        values["data_dir"] = default_data_dir(env)
        values["env_file"] = default_env_file(env)
        # D566: SUTRA_WEBUI unset, no `webui` given and a built app installed: the React app is the UI, with the switches its screens read. Each can still be turned
        # off by its own variable (SUTRA_VAULT_V1=0 ...) or by a keyword argument; SUTRA_WEBUI=0 leaves them all at their own defaults, which is the old pages as before.
        if "webui" not in values and overrides.get("webui") is None and webui_default_on(env):
            for field in REACT_SWITCHES:
                values.setdefault(field, True)
        for field, value in overrides.items():
            if value is not None:
                values[field] = value
        # absolute: a team's engine runs in another working directory and is handed paths under this folder (`--data-dir ./x` crashed every run)
        values["data_dir"] = Path(os.path.abspath(Path(values["data_dir"]).expanduser()))
        if "override_key" not in values:
            key = env.get(OVERRIDE_KEY_NAME)
            if key is None:
                key = read_env_file(values["env_file"]).get(OVERRIDE_KEY_NAME)
            if key:
                values["override_key"] = key
        if isinstance(values.get("override_key"), str):
            values["override_key"] = SecretStr(values["override_key"])
        try:
            return cls(**values)
        except ValidationError as exc:
            raise SettingsError(cls._explain(exc)) from None

    @staticmethod
    def _parse_env(field: str, name: str, raw: str) -> Any:
        """One environment value as the field's type; a malformed one is a SettingsError that names the variable."""
        annotation = Settings.model_fields[field].annotation
        text = raw.strip()
        try:
            if annotation is bool:
                if text.lower() in _TRUE:
                    return True
                if text.lower() in _FALSE:
                    return False
                raise ValueError("expected 1 or 0")
            if annotation is int:
                return int(text)
            if annotation is float:
                return float(text)
        except ValueError:
            raise SettingsError(f"{name} is not valid: expected {'a whole number' if annotation is int else 'a number' if annotation is float else '1 or 0'}") from None
        return text

    @staticmethod
    def _explain(exc: ValidationError) -> str:
        """pydantic's errors as one line each, with the field named and the offending input left out (it may be a secret)."""
        lines = []
        for err in exc.errors(include_url=False, include_input=False):
            where = ".".join(str(part) for part in err["loc"]) or "settings"
            name = ENV_NAMES.get(where, OVERRIDE_KEY_NAME if where == "override_key" else where)
            msg = str(err["msg"]).removeprefix("Value error, ")
            if where == "token":
                msg = f"the token must be {MIN_TOKEN_LENGTH} to 200 visible characters with no spaces"
            lines.append(f"{name}: {msg}")
        return "; ".join(lines)

    # ---- what other code may show and where files live ---------------------------------------------------------

    def public(self) -> dict[str, Any]:
        """The non-secret settings, as `GET /api/config` shows them. Never the token or the override key. A flag that is off is not listed at all
        (`ask_v1`, D352): the shape of the answer is what it was before the flag existed."""
        out = {
            "data_dir": str(self.data_dir), "host": self.host, "port": self.port, "connector": self.connector,
            "engine": self.engine, "offline": self.offline, "chat_timeout": self.chat_timeout,
            "chat_attempts": self.chat_attempts, "max_runs": self.max_runs, "max_live": self.max_live,
            "watch_ms": self.watch_ms, "live": self.live, "live_v1": self.live_v1,
        }
        if self.ask_v1:
            out["ask_v1"] = True
        return out

    @property
    def lanes_on(self) -> bool:
        """Same-team parallel lanes: `SUTRA_NODES_LANES`, and only with `SUTRA_NODES_V1`."""
        return self.nodes_v1 and self.nodes_lanes

    @property
    def reviewer_on(self) -> bool:
        """The read-only reviewer node: `SUTRA_NODES_REVIEWER`, and only with `SUTRA_NODES_V1`."""
        return self.nodes_v1 and self.nodes_reviewer

    @property
    def slots_on(self) -> bool:
        """Machine-wide provider slots: `SUTRA_NODES_SLOTS`, and only with `SUTRA_NODES_V1`."""
        return self.nodes_v1 and self.nodes_slots

    @property
    def nodes_dir(self) -> Path:
        """`<data>/nodes`: the folder of the owner's kill switch files (`KILL`, `PAUSE`). It is not created until something needs it."""
        return self.data_dir / "nodes"

    @property
    def db_path(self) -> Path:
        return self.data_dir / DB_FILENAME

    @property
    def logs_dir(self) -> Path:
        return self.data_dir / "logs"

    @property
    def log_path(self) -> Path:
        return self.logs_dir / "server.log"

    @property
    def departments_dir(self) -> Path:
        return self.data_dir / "departments"

    @property
    def connectors_dir(self) -> Path:
        return self.data_dir / "connectors"

    def department_dir(self, dept_id: str) -> Path:
        """`<data>/departments/<dept id>`: the id must be a plain folder name (no separator, no dot parts)."""
        if not dept_id or dept_id in (".", "..") or "/" in dept_id or "\\" in dept_id or "\x00" in dept_id:
            raise SettingsError(f"not a department id: {dept_id[:60]!r}")
        return self.departments_dir / dept_id

    def ensure_dirs(self) -> None:
        """Create the data folder, `logs/` and `departments/` (mode 0700: the app holds the owner's work). Idempotent."""
        for path in (self.data_dir, self.logs_dir, self.departments_dir):
            path.mkdir(mode=0o700, parents=True, exist_ok=True)
