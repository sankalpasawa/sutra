"""Path and name guards of the Vault (V4, V5): what may be a note, which names are credentials, and containment by real path.

The old module's rule is kept: a guard failure is the same plain "no such document" as a missing file, so an escape attempt learns nothing. A client path
is never joined onto a folder: `corpus.notes` is a dict, the path is a key, and the file opened is the one the server listed (`open_text` still checks its
real path against the folder it was listed from, because a link can be swapped between the listing and the read).
"""
import os
import re

__all__ = ["MAX_NOTE_BYTES", "valid_note_id", "is_secret_name", "is_secret_path", "inside", "safe_child", "read_head", "open_text", "stem_of"]

MAX_NOTE_BYTES = 2_000_000            # the engine's own cap for a served file (`j2_artifacts.MAX_BYTES`): a longer file reads as its first 2 MB
_BAD_SEGMENT = ("", ".", "..")

# Names that are credentials or secret stores. Matched on ONE path segment, lower case. Exact names and suffixes, never words: `password-reset.md` is a
# design document, `secrets.md` and `.env.local` are not.
_SECRET_EXACT = frozenset({
    ".netrc", ".npmrc", ".pypirc", ".git-credentials", ".htpasswd", ".pgpass", ".my.cnf", "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519",
    "credentials", "credentials.json", "credentials.yml", "credentials.yaml", "secrets.json", "secrets.yml", "secrets.yaml", "secrets.toml",
    "service-account.json", "serviceaccount.json", "token.json", "tokens.json", "auth.json", "keychain",
})
_SECRET_SUFFIX = (".pem", ".key", ".p12", ".pfx", ".jks", ".keystore", ".kdbx", ".gpg", ".ppk")
_SECRET_STEMS = frozenset({"secret", "secrets", "credential", "credentials", "password", "passwords", "passwd", "api-key", "api-keys", "api_key", "api_keys",
                           "apikey", "apikeys", "private-key", "private-keys", "private_key", "private_keys"})
_SECRET_DIRS = frozenset({".ssh", ".aws", ".gnupg", ".kube", ".docker", ".azure", ".gcloud"})
_ENV_FILE = re.compile(r"^\.env(\..+)?$|\.env$")


def is_secret_name(name: str) -> bool:
    """True when one file or folder name is a credential or a secret store (a name starting with a dot that is not a plain dotfile of the app's own is
    handled by the callers, which never list dot-names at all)."""
    low = (name or "").lower()
    if not low:
        return False
    if low in _SECRET_EXACT or low in _SECRET_DIRS or _ENV_FILE.search(low):
        return True
    if low.endswith(_SECRET_SUFFIX):
        return True
    stem = low[:-3] if low.endswith(".md") else low
    return stem in _SECRET_STEMS


def is_secret_path(rel: str) -> bool:
    """True when any segment of a slash path is a secret name."""
    return any(is_secret_name(seg) for seg in str(rel or "").replace("\\", "/").split("/"))


def valid_note_id(rel: object) -> bool:
    """The shipped `sbPageFromPath` rules, re-checked on the server (client validation is a courtesy, never the guard): a string; no ':' or backslash;
    no control character; not starting '/' or '~'; ends `.md`; no empty, '.' or '..' segment; no secret name."""
    if not isinstance(rel, str) or not rel or len(rel) > 1000:
        return False
    if ":" in rel or "\\" in rel:
        return False
    if any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in rel):
        return False
    if rel.startswith(("/", "~")) or not rel.lower().endswith(".md"):
        return False
    if any(seg in _BAD_SEGMENT for seg in rel.split("/")):
        return False
    return not is_secret_path(rel)


def inside(real: str, root_real: str) -> bool:
    """True when the real path `real` is `root_real` or lies below it."""
    return real == root_real or real.startswith(root_real.rstrip(os.sep) + os.sep)


def safe_child(root_real: str, *parts: str) -> str | None:
    """The real path of `root_real/<parts>` when it exists inside `root_real` (symbolic links resolved FIRST), else None. Never raises."""
    try:
        target = os.path.realpath(os.path.join(root_real, *parts))
    except (OSError, ValueError):
        return None
    return target if inside(target, root_real) else None


def stem_of(rel: str) -> str:
    """The file name without its folders and without a trailing `.md`."""
    base = rel.rsplit("/", 1)[-1]
    return base[:-3] if base.lower().endswith(".md") else base


def read_head(path: str, limit: int = MAX_NOTE_BYTES) -> bytes | None:
    """The first `limit` bytes of a file, or None when it cannot be read. A file with a NUL byte is binary: not a document, read as None."""
    try:
        with open(path, "rb") as fh:
            raw = fh.read(limit)
    except OSError:
        return None
    return None if b"\x00" in raw else raw


def open_text(path: str, root_real: str, limit: int = MAX_NOTE_BYTES) -> tuple[str, bool] | None:
    """(text, truncated) of a listed file, or None. The real path is re-checked against `root_real` first (V4): a link swapped in after the listing
    cannot lead out. Text is decoded for display (invalid bytes replaced), as the old module's display lane did."""
    try:
        real = os.path.realpath(path)
        if not inside(real, root_real):
            return None
        size = os.stat(real).st_size
    except (OSError, ValueError):
        return None
    raw = read_head(real, limit)
    if raw is None:
        return None
    return raw.decode("utf-8", errors="replace"), size > limit
