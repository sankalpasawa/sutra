"""What a run took over, when it went on from an earlier one (D896).

`rehydrate` copies the records of the earlier run into the folder of the new one, and the engine then writes on in them. A page that says what THIS run
did leaves the copied part out. The line that the engine writes first (`rehydrate.continuing_line`, `resuming_line`) stands in the chat behind what was
copied, and names the run that it came from.

Sutra's own module. It only finds the place: whoever reads a record takes away what the earlier run's record has as well.
"""
import os
import re

__all__ = ["GOES_ON", "took_over"]

GOES_ON = re.compile(r"\bContinuing (?:from )?run ([\w-]+)")


def took_over(folder, chat):
    """How many of the first lines of `chat` came with the earlier run, and the folder of that run ("" when it is gone). (0, None) for a run that began anew."""
    for n in range(len(chat) - 1, -1, -1):
        found = GOES_ON.match(str(chat[n].get("text") or "")) if chat[n].get("who") == "system" else None
        if found:
            earlier = os.path.join(os.path.dirname(os.path.abspath(folder)), found[1])
            return n, earlier if os.path.isdir(earlier) and not os.path.islink(earlier) else ""
    return 0, None
