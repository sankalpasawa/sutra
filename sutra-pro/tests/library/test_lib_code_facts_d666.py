"""D666 (R-17): the facts code adds to a charter (host, path, deliverable) are part of its schema, so goal.json no longer warns
"site.facts.N: Input should be a valid string" on every run (run j2-20261214-143319-2585: facts 25 to 28)."""
from sutra_app.library.goal import SiteGoalDraft

FACTS = ["Pulse reads five mailboxes", {"fact": "/Users/x/keys", "kind": "path"},
         {"fact": "This computer runs macOS 26.5.1 (arm64)", "kind": "host", "system": "macOS"},
         {"fact": "Schedulers on this computer: launchd, cron", "kind": "host", "system": "macOS", "schedulers": ["launchd", "cron"]},
         {"fact": "The run delivers the agent (agent): the Requester chose it", "kind": "deliverable"}]


def test_code_facts_are_part_of_the_charter():
    d = SiteGoalDraft.model_validate({"statement": "s", "site_name": "n", "done_when": ["x"], "facts": FACTS})
    assert d.facts[0] == "Pulse reads five mailboxes" and d.facts[3].schedulers == ["launchd", "cron"]
