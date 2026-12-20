"""D768: `package_file`, how a builder without a shell puts a ready-made data file (a font, an icon, a stylesheet) into its folder.

On native Windows the Claude program has no sandbox, so a builder gets no shell (D571, D684), and its web tools give text back, never a file. A part
whose product must hold a font was blocked on it and took every part behind it along (runs j2-20261220-070242-3ba5 and j2-20261220-084954-22e5).
This tool takes named files out of one published npm package, at an exact version, and writes them into the call's own folder. It is deliberately
narrow: the builder gives a package name and a version, never an address; the one host is the npm registry; redirects are refused; the package must match the
checksum the registry states; only the kinds of file in `KINDS` are written (nothing that runs: no script, and no SVG, which may hold one), as plain files, inside the folder, up to a size. Nothing of a package is run.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import io
import json
import os
import re
import tarfile
import tempfile
import urllib.error
import urllib.request
import zlib
from typing import Any, Callable, Optional
from urllib.parse import quote

from .profiles import ToolError, ToolSpec

NAME = "package_file"
REGISTRY = "https://registry.npmjs.org"
PACKAGE = re.compile(r"(?:@[a-z0-9][a-z0-9._-]{0,100}/)?[a-z0-9][a-z0-9._-]{0,100}")
VERSION = re.compile(r"[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}(?:-[0-9A-Za-z.-]{1,40})?")
DEVICE = re.compile(r"con|prn|aux|nul|com[0-9]|lpt[0-9]", re.I)
KINDS = (".woff2", ".woff", ".ttf", ".otf", ".css", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".json", ".txt", ".md")
LICENCE = re.compile(r"(?:licen[cs]e|copying|notice|ofl)(?:[-.][a-z0-9.-]+)?", re.I)      # a licence file often has no ending
MAX_PACKAGE, MAX_UNPACKED, MAX_FILE, MAX_FILES, MAX_LISTED = 40 << 20, 200 << 20, 8 << 20, 20, 400
TIMEOUT = 60.0


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None


def _get(url: str, limit: int) -> bytes:
    from sutra_app.ops.update_check import tls_context
    opener = urllib.request.build_opener(_NoRedirect, urllib.request.HTTPSHandler(context=tls_context()))
    try:
        with opener.open(urllib.request.Request(url, headers={"Accept": "application/json, */*"}), timeout=TIMEOUT) as response:
            data = response.read(limit + 1)
    except urllib.error.HTTPError as exc:
        raise ToolError("not_found" if exc.code == 404 else "registry", f"the npm registry answered {exc.code}") from None
    except (OSError, ValueError) as exc:
        raise ToolError("registry", f"the npm registry could not be reached: {type(exc).__name__}") from None
    if len(data) > limit:
        raise ToolError("too_large", f"larger than {limit >> 20} MB")
    return data


def _matches(data: bytes, integrity: Any) -> bool:
    """Whether the package is the one the registry names: its sha512, as npm itself checks it. A package without one is refused."""
    for word in str(integrity or "").split():
        kind, _, value = word.partition("-")
        if kind == "sha512":
            try:
                return hashlib.sha512(data).digest() == base64.b64decode(value, validate=True)
            except binascii.Error:
                return False
    return False


def allowed(name: str) -> bool:
    base = name.replace("\\", "/").rsplit("/", 1)[-1]
    return base.lower().endswith(KINDS) or bool(LICENCE.fullmatch(base) and not re.search(r"\.(?!txt$|md$)[a-z0-9]+$", base, re.I))


def _target(root: str, name: str) -> str:
    """The absolute path of a file to write inside root; ToolError for anything that would land outside it (an absolute path, `..`, a link out of it) or on no plain file."""
    base = os.path.realpath(root)
    path = os.path.join(base, name.replace("\\", "/"))
    real = os.path.realpath(path)
    if not name.strip() or ":" in name or os.path.isabs(name) or not real.startswith(base + os.sep):
        raise ToolError("outside", f"{name!r} is not a file inside the folder this call works in")
    if any(part != part.rstrip(". ") or DEVICE.fullmatch(part.split(".")[0]) for part in name.replace("\\", "/").split("/") if part != "."):
        raise ToolError("outside", f"{name!r} is not a name Windows keeps as it is written")      # `x.bat.` becomes x.bat there, and NUL is no file
    if os.path.normcase(real) != os.path.normcase(os.path.normpath(path)) or os.path.isdir(real):
        raise ToolError("outside", f"{name!r} is a link or a folder")
    if not allowed(real):
        raise ToolError("kind", f"{name!r} is not a kind of file this tool writes ({', '.join(KINDS)}, or a licence)")
    return real


def _files(data: bytes) -> tuple[dict[str, int], Callable[[set[str]], dict[str, bytes]]]:
    """({name: size} of the plain files of a package, a function that gives the bytes of some)."""
    def walk(wanted: Optional[set[str]]) -> tuple[dict[str, int], dict[str, bytes]]:
        sizes, found, total = {}, {}, 0
        try:
            with tarfile.open(fileobj=io.BytesIO(data), mode="r|gz") as tar:
                for member in tar:
                    total += member.size
                    if total > MAX_UNPACKED or len(sizes) > 50_000:
                        raise ToolError("too_large", "the package is too large when unpacked")
                    if not member.isreg():
                        continue
                    sizes[member.name] = member.size
                    if wanted and member.name in wanted:
                        if member.size > MAX_FILE:
                            raise ToolError("too_large", f"{member.name} is larger than {MAX_FILE >> 20} MB")
                        handle = tar.extractfile(member)
                        found[member.name] = handle.read() if handle else b""
        except (tarfile.TarError, EOFError, OSError, zlib.error):
            raise ToolError("package", "the package could not be read") from None
        return sizes, found
    return walk(None)[0], lambda wanted: walk(wanted)[1]


def fetch(root: str, args: dict, get: Callable[[str, int], bytes] = _get) -> dict:
    package, version, files = str(args.get("package") or ""), str(args.get("version") or ""), args.get("files") or []
    if not PACKAGE.fullmatch(package) or not VERSION.fullmatch(version):
        raise ToolError("invalid_arguments", "package must be an npm package name and version an exact version such as 1.10.0")
    if not isinstance(files, list) or not all(isinstance(x, str) and x.count("->") == 1 for x in files) or len(files) > MAX_FILES:
        raise ToolError("invalid_arguments", f'files must be at most {MAX_FILES} strings, each "path in the package -> path in your folder"')
    pairs = [tuple(part.strip() for part in x.split("->")) for x in files]
    targets = [(source, _target(root, name), name) for source, name in pairs]      # every path is judged before anything is fetched
    try:
        stated = json.loads(_text(get(f"{REGISTRY}/{quote(package, safe='@')}/{version}", 4 << 20)))
        integrity = stated["dist"]["integrity"] if stated["version"] == version else ""
    except (ValueError, KeyError, TypeError):
        raise ToolError("registry", "the npm registry did not describe this package") from None
    data = get(f"{REGISTRY}/{package}/-/{package.rsplit('/', 1)[-1]}-{version}.tgz", MAX_PACKAGE)
    if not _matches(data, integrity):
        raise ToolError("checksum", "the package is not the one the registry describes: nothing was written")
    sizes, take = _files(data)
    usable = sorted(n for n in sizes if allowed(n))
    out: dict[str, Any] = {"package": package, "version": version, "licence": str(stated.get("license") or "not stated")[:80]}
    if not pairs:
        return {**out, "files_you_can_take": [{"file": n, "bytes": sizes[n]} for n in usable[:MAX_LISTED]], "more": max(0, len(usable) - MAX_LISTED)}
    if lost := [source for source, _, _ in targets if source not in sizes or not allowed(source)]:
        raise ToolError("not_found", f"not a file this tool can take from the package: {', '.join(lost)[:600]}. Call it without files to see the list")
    found = take({source for source, _, _ in targets})
    written = []
    for source, _, name in targets:
        path = _target(root, name)      # judged again now: the folder may have changed while the package came
        os.makedirs(os.path.dirname(path), exist_ok=True)
        fd, part = tempfile.mkstemp(prefix=".fetch-", dir=os.path.dirname(path))
        try:
            with os.fdopen(fd, "wb") as f:
                f.write(found[source])
            os.replace(part, path)
        except OSError as exc:
            if os.path.exists(part):
                os.unlink(part)
            raise ToolError("write", f"{name!r} could not be written: {exc.strerror}") from None
        written.append({"file": name, "bytes": len(found[source]), "sha256": hashlib.sha256(found[source]).hexdigest()})
    return {**out, "written": written}


def _text(data: bytes) -> str:
    return data.decode("utf-8", "replace")


def tool_specs(root: str) -> list[ToolSpec]:
    return [ToolSpec(
        NAME,
        "Put ready-made data files (fonts, icons, images, stylesheets, a licence) from a published npm package into your folder. You have no shell and the web tools return text only, so "
        "use this for any binary file your work must contain; never report such a file as impossible before trying it. Call it first with package and version only to see the files "
        "it holds (find the exact version on the web), then again with files. Copy the package's licence file too. It writes no scripts or programs, and nothing in the package is run. "
        'Example: {"package": "geist", "version": "1.10.0", "files": ["package/LICENSE.txt -> web/fonts/LICENSE.txt"]}.',
        {"type": "object", "properties": {
            "package": {"type": "string", "description": "the npm package's name, e.g. geist or @fontsource/inter"},
            "version": {"type": "string", "description": "its exact version, e.g. 1.10.0"},
            "files": {"type": "array", "items": {"type": "string"}, "description": f'at most {MAX_FILES}, each "path in the package -> path in your folder"; leave out to list the files'}},
         "required": ["package", "version"], "additionalProperties": False},
        lambda a: fetch(root, a), read_only=False)]
