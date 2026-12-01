# Ticket note: the same question is asked again after "keep going" (not this branch)

Wanted, in the owner's words: after the Requester answers "keep going" once, a repeat of the same failure must not ask the same question again.

What happens now, on this branch and on main (b255deb1): after "keep going" the next identical audit does not ask, the second one does, and then every second one. When nothing was built in between, the question comes back without "keep going". This branch only makes a failed receipt (exit 1) ask one audit earlier, because its row now says NEEDS_REVISION like an audit's own finding. Measured with scripted audits and scripted Identity replies; no test pins either behaviour on the audit path.

- Where (at 39bf5fed): `sutra_app/engine/j2.py`, `recent`/`same` in `_identity_audit` (8027-8028), `fail_floor` set on every answer (7521), the stale rule that needs nothing changed (7802-7803), the fresh cycle allowance of "keep going" (7617).
- Proposed: store `failure_signature` of the last audit when the answer is "keep going"; when that same failure comes back twice, do not ask, end "Done with open items" and name it, without marking it accepted by the Requester. Clear it on a new stage and on a message of the Requester's own.
- To decide there: a failing document inside a chain (proposed: go on to the next stage with its open items recorded), and nothing built at all (proposed: ask once, P29).
- Left alone: D431 (P28) build failures, which ask again after "keep going" on purpose.
