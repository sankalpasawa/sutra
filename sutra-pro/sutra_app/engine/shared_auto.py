"""After a run: the templates it made go to the shared library as ONE pull request (D880). Sutra's own module, not a vendored file.

Off unless `<data>/shared-library.json` says `"share_after_run": true` beside the repository's address. With it on, the engine host
calls `after_run` once when a run ended well (`host/finish.py`, the last step): the section templates whose record says THIS run made
them and the run template made from it are packed, each is put through the cleaning check, and what passes is pushed as one branch
`share/run-<run id>` with one pull request (`shared_share.send_many`). Nothing is merged from here: a person reviews it on GitHub,
and every other computer gets it at its next pull. The cleaning check cannot see a business fact written in prose; the review can.

Never sent: a template this computer took FROM the shared library (`shared_library.origins`), a template another run made, anything
with a finding, anything already shared with the same content. A mock run shares nothing (the host skips the step).

    enabled(data_dir)                        is it on: an address is set and the setting is true
    run_refs(data_dir, library, run_id)      [(kind, ref)]: this run's section templates, then its run template
    after_run(data_dir, library, run_id, ...)   send them; -> the record it also writes. Never raises.
    by_hand(data_dir, got)                   writes a record of one item a person passed on (`got` is what `shared_share.send` answered)
    sent(data_dir)                           the last records, oldest first: [{"run", "at", "ok", "pr", "branch", "note", "refusal",
                                             "sent": [{"kind", "name", "version"}], "skipped": [{"kind", "name", "why"}]}]; one passed on by hand has "by_hand": true and no run

The record is `<data>/library-shared/sent.json` (the last KEEP records), which the library page reads through `GET /api/shared-library`
(`after_run`, `sent`). It holds names, numbers and this module's own plain words: no text of a template and no word an agent wrote.
"""
import os
import time

from . import j2_template_lib as L
from . import shared_library, shared_share

__all__ = ["SETTING", "KEEP", "enabled", "run_refs", "after_run", "by_hand", "sent"]

SETTING = "share_after_run"
KEEP = 20
NO_ITEMS = "This run made no template of its own."


def enabled(data_dir):
    got = shared_library._read(os.path.join(str(data_dir), shared_library.SETTINGS_FILE)) or {}
    return got.get(SETTING) is True and bool(shared_library.address(data_dir))


def _sent_path(data_dir):
    return os.path.join(shared_library.shared_dir(data_dir), "sent.json")


def sent(data_dir):
    got = shared_library._read(_sent_path(data_dir)) or {}
    return [r for r in got.get("runs") or [] if isinstance(r, dict)][-KEEP:]


def run_refs(data_dir, library, run_id):
    """What `run_id` made, by the library's own index: its section templates first, so its run template finds them in the same send."""
    run_id = str(run_id or "")
    if not run_id:
        return []
    with shared_library._library(library):
        idx = L.index()
    taken = shared_library.origins(data_dir)
    refs = []
    for e in idx.get("templates") or []:
        artifact, section, tslug = e.get("artifact"), e.get("section_slug") or L.slug(str(e.get("section") or "")), e.get("slug")
        for v in e.get("versions") or []:
            if str((v.get("made_by") or {}).get("run") or "") != run_id or f"{artifact}/{section}/{tslug}@{v.get('version')}" in taken:
                continue
            refs.append(("template", {"artifact": artifact, "section": section, "slug": tslug, "version": v.get("version")}))
    for r in idx.get("run_templates") or []:
        if str(r.get("made_from_run") or "") == run_id and "run-template/" + str(r.get("id")) not in taken:
            refs.append(("run-template", {"id": r.get("id")}))
    return refs


def _label(run_id):
    return "-".join(p for p in "".join(c if c.isalnum() else "-" for c in str(run_id).lower()).split("-") if p)


def _row(run_id):
    return {"run": str(run_id), "at": time.strftime("%Y-%m-%dT%H:%M:%S"), "ok": False, "pr": None, "branch": None, "note": "", "refusal": "",
            "sent": [], "skipped": []}


def _record(data_dir, row):
    try:
        shared_library._write(_sent_path(data_dir), {"schema": "shared-sent/1", "runs": [*sent(data_dir), row][-KEEP:]})
    except OSError:
        pass
    return row


def by_hand(data_dir, got):
    return _record(data_dir, {**_row(""), **{k: got.get(k) for k in ("ok", "pr", "branch", "note")}, "by_hand": True,
                              "sent": [{k: got.get(k) for k in ("kind", "name", "version")}]})


def after_run(data_dir, library, run_id, redact=None, made_with="", send=None, **kw):
    """Send what `run_id` made and write the record. `send` stands in for `shared_share.send_many` in a test; `kw` goes to it."""
    row = _row(run_id)
    try:
        refs = run_refs(data_dir, library, run_id)
        if not refs:
            row["refusal"] = NO_ITEMS
        else:
            got = (send or shared_share.send_many)(refs, _label(run_id), data_dir=str(data_dir), library=str(library), redact=redact,
                                                   made_with=made_with, **kw)
            row.update({k: got.get(k) for k in ("ok", "pr", "branch", "note", "refusal")})
            row["sent"] = [{k: i.get(k) for k in ("kind", "name", "version")} for i in got.get("sent") or []]
            row["skipped"] = [{k: i.get(k) for k in ("kind", "name", "why")} for i in got.get("skipped") or []]
    except Exception:  # noqa: BLE001  the end of a run must never fail on a share
        row["refusal"] = "The items of this run could not be shared."
    return _record(data_dir, row)
