"""What a run took over, when it went on from an earlier one (D896).

`rehydrate` copies the records of the earlier run into the folder of the new one, and the engine then writes on in them. A page that says what THIS run
did leaves the copied part out. The line that the engine writes first (`rehydrate.continuing_line`, `resuming_line`) stands in the chat behind what was
copied, and names the run that it came from.

A workflow that was at work when its run was stopped stands in the record as failed, with the words of the closed call as the reason. The run that goes on
plans its work anew, under one other id or under several. `cut_off`, `taken_on` and `done_by_others` say so, in place of a failure that nobody had: the Map, the
Library and the run report ask them, so that they count the same work.

Sutra's own module. It only finds the place: whoever reads a record takes away what the earlier run's record has as well.
"""
import os
import re

__all__ = ["GOES_ON", "took_over", "cut_off", "taken_on", "done_by_others"]

GOES_ON = re.compile(r"\bContinuing (?:from )?run ([\w-]+)")
# how the engine writes a build whose last call ended with the run (`_run_tools` in j2.py), with the whole sentence of the connector: a call that ran out of time
# "was stopped" too, and that one did fail
CUT_OFF = re.compile(r"- your last call was stopped before it finished: (?:stopped|the model (?:port|router) was closed|the turn was stopped(?: before (?:it|its process) started)?"
                     r"|the call was abandoned before it finished)")


def took_over(folder, chat):
    """How many of the first lines of `chat` came with the earlier run, and the folder of that run ("" when it is gone). (0, None) for a run that began anew."""
    for n in range(len(chat) - 1, -1, -1):
        found = GOES_ON.match(str(chat[n].get("text") or "")) if chat[n].get("who") == "system" else None
        if found:
            earlier = os.path.join(os.path.dirname(os.path.abspath(folder)), found[1])
            return n, earlier if os.path.isdir(earlier) and not os.path.islink(earlier) else ""
    return 0, None


def cut_off(w):
    """The stop of the run ended the work on this workflow. No check of it failed."""
    why = w.get("failure")
    return w.get("status") == "failed" and isinstance(why, list) and len(why) == 2 and why[0] == "no_build" and bool(CUT_OFF.fullmatch(str(why[1]).strip()))


def taken_on(rows, w):
    """The id of the workflow that does the work of one that was cut off: the first of a later round that covers all that it covers. None when no single one does."""
    mine = set(w.get("covers") or [])
    later = (x for x in rows if (x.get("cycle") or 0) > (w.get("cycle") or 0) and mine <= set(x.get("covers") or []))
    return next((x.get("id") for x in later), None) if mine and cut_off(w) else None


def done_by_others(rows, w, nothing_open=False):
    """Nothing is left to do of a workflow that was cut off: one of a later round took it on, several that are built cover all that it covers, or the run ended with
    `nothing_open` (its status is "done"), so all that you asked for is there without it."""
    if not cut_off(w):
        return False
    built = {x for r in rows if (r.get("cycle") or 0) > (w.get("cycle") or 0) and r.get("status") == "done" for x in r.get("covers") or []}
    return nothing_open or taken_on(rows, w) is not None or bool(w.get("covers")) and set(w["covers"]) <= built
