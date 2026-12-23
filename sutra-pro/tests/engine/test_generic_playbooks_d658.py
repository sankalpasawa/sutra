"""D658 (P177, R-25): a playbook is reused when it shares words with the brief (17 playbooks in the beta's teams were saved as
"business" and never read again). D810: playbooks and lessons are keyed on the brief alone, never on a business type or the
deliverable's name (each run declares its own); one saved with a type before D810 still loads and matches by its words."""
from sutra_app.engine import j2
from sutra_app.engine.j2 import relevant_lessons, relevant_playbooks

PBS = [{"business_type": "business", "brief": "Pulse reads Gmail threads and sends a Slack digest"},
       {"business_type": "business", "brief": "Inventory spreadsheet for a warehouse"},
       {"business_type": "bakery", "brief": "Pulse bakery website"},
       {"brief": "Rename photos by date with a script and its test", "deliverable": "photo_renamer"}]


def test_a_playbook_matches_by_the_briefs_words_whatever_its_type():
    got = relevant_playbooks(PBS, "Build Pulse: Gmail and Slack digest for the lead")
    assert got[0] is PBS[0] and PBS[2] in got and PBS[1] not in got      # the bakery's (an old typed one) shares "Pulse"
    assert relevant_playbooks(PBS, "A script that renames photos by their date") == [PBS[3]]
    assert relevant_playbooks(PBS, "anything at all") == []


def test_a_lesson_reaches_any_run_whose_gap_shares_its_words(monkeypatch):
    monkeypatch.setattr(j2.llm, "MOCK", False)
    lessons = [{"id": "L-1", "problem": "The renaming test missed photos without a date", "fix": "Fall back to the file time"},
               {"id": "L-2", "output": "website", "problem": "Opening hours missing", "fix": "List them"},
               {"id": "L-3", "output": "photo_renamer", "problem": "photos renamed twice", "fix": "Skip renamed photos"}]
    got = relevant_lessons(lessons, "item 2: the test renames photos without a date")
    assert [x["id"] for x in got] == ["L-1", "L-3"], "no filter by the deliverable's name, saved or missing"
    assert [x["id"] for x in relevant_lessons(lessons, "opening hours")] == ["L-2"]
