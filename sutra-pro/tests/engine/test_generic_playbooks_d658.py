"""D658 (P177, R-25): a playbook saved under a generic business type is reused in its team when it shares words with the brief
(17 playbooks in the beta's teams were saved as "business" and never read again)."""
from sutra_app.engine.j2 import relevant_playbooks

PBS = [{"business_type": "business", "brief": "Pulse reads Gmail threads and sends a Slack digest"},
       {"business_type": "business", "brief": "Inventory spreadsheet for a warehouse"},
       {"business_type": "bakery", "brief": "Pulse bakery website"}]


def test_a_generic_type_gets_its_generic_playbooks_that_share_words():
    got = relevant_playbooks(PBS, "business", "Build Pulse: Gmail and Slack digest for the lead")
    assert got == [PBS[0]]


def test_a_named_type_still_matches_only_its_own_type():
    assert relevant_playbooks(PBS, "bakery", "anything at all") == [PBS[2]]
