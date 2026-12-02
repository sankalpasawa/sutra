"""The output of a run, decided by the host once before J2 starts (engine design 2.4, D129), with no model call and no reading of the brief
(D473: every brief goes to J2's planner, which chooses what to build through its certainty and realization lenses):

    1 owner     the owner chose an output (the start page, the team's engine.json, data/engine.json): that one
    2 followup  `seed_output`: the brief continues a finished run, so the run keeps that run's output
    3 planner   otherwise: no output (None); J2's planner chooses the type from the brief (D165)

D473 removed the project word rules (repository, git, codebase, the folder, refactor, and the weak words source and bug) and their data file
`data/project.words.json`: a word in a brief no longer sends a run down the project-work route before the planner has seen it. Project work
is chosen by the owner, or kept by a follow-up of a project run.

`choose_output(brief, has_folder, seed_output, choice)` returns a `Selection(output, rule, reason)`. `reason` is a clause of plain words:
it goes into `<run>/output.json` and, for project work, into the run's chat. `brief` and `has_folder` are kept in the signature for the
callers; neither chooses anything (a working folder says where a team works, D425).
"""
from typing import Optional

from .base import Selection
from .project import TYPE

__all__ = ["choose_output", "RULES", "chat_line"]

RULES = ("owner", "followup", "planner")


def choose_output(brief: str, has_folder: bool, seed_output: Optional[str] = None, choice: str = "auto") -> Selection:
    """The output for this run. `choice` is what the settings say (`auto` leaves the decision to J2's planner); `seed_output` is the
    output of the finished run this one continues, when there is one. The brief's words are never read (D473)."""
    if choice and choice != "auto":
        return Selection(choice, "owner", "you chose it")
    if seed_output:
        return Selection(seed_output, "followup", f"this continues an earlier {seed_output} run")
    return Selection(None, "planner", "the team's planner chooses")


def chat_line(selection: Selection, has_folder: bool) -> Optional[str]:
    """The one `system` line for the run's chat, only when the result is project work (any other selection posts nothing, so every
    existing run keeps its events)."""
    if selection.output != TYPE:
        return None
    if selection.rule == "owner":
        return "Working on this as project work (you chose it in the start page or the settings)."
    if not has_folder:
        return (f"Treating this as project work ({selection.reason}), but no working folder is set yet. Choose one in Settings, under "
                "Connectors, in Working folder, or pick another kind of result in the start page.")
    return (f"Working on this as project work in your folder ({selection.reason}; choose another kind of result in the start page "
            "if that is wrong).")
