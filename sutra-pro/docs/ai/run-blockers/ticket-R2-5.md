# Ticket note: R2-5 (not this branch)

An earlier stage's done-when item that is "not built" (not blocked) leaves no line in the chain's outcome, so the run can end "Done:". It is in the code before this branch too and is not about real runs. Found in review round 2 (review.md, R2-5) on a made-up state only; not reproduced in a whole run.

- Where: `sutra_app/engine/j2.py`, the lines `_next_stage` archives for a finished stage and the end check in `_goal_done` (at bdc108ae: 5862-5863 and 7580).
- Wanted: an earlier stage's item that is not built is named in the outcome, like a blocked one (P30) and an open real run (P55), and the run ends "Done with open items".
- First step: a made-up chain (PRD, app, website) whose app stage leaves one item not built, to show the wrong "Done:".
