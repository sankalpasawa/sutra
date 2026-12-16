"""D707 (first numbered D685; P197, R-46): run j2-20261215-052902-f788's planner wrote a behavior step "open samples/review.html" and then a
behavior item without the page: the agent rules now give the step grammar and that "file" names the page; an expected
item keeps its file. D686 (P198): run j2-20261214-154559-ad04's planner named the real run's program where the output
folder is copied after the run; code now moves such a path into the output folder itself, for any program."""
from sutra_app.engine import j2


def test_an_expected_behavior_item_keeps_its_file():
    c = j2.expected_check({"text": "filter shows rows", "kind": "behavior", "file": "samples/review.html",
                           "steps": ["click #f-email", "expect-visible .row"]}, 1)
    assert c["type"] == "behavior-steps" and c["file"] == "samples/review.html" and c["target"][0] == "click #f-email"
    assert "file" not in j2.expected_check({"text": "x", "kind": "file", "target": "a.py"}, 2)


def test_a_path_where_the_output_is_copied_moves_into_the_output_folder():
    dest, out = "/Users/x/Documents/Team/app", "/runs/r1/app"
    assert j2.work_copy_arg("/Users/x/Documents/Team/app/pulse.py", dest, out) == "pulse.py"
    assert j2.work_copy_arg("--home=/Users/x/Documents/Team/app", dest, out) == "--home=" + out
    assert j2.work_copy_arg("/Users/x/Documents/Team/app", dest, out) == out
    assert j2.work_copy_arg("/Users/x/Documents/Team/data.csv", dest, out) is None      # the working folder itself is fine
    assert j2.work_copy_arg("/Users/x/Documents/Team/appendix.py", dest, out) is None      # a name that only starts the same
    assert j2.work_copy_arg("run", dest, out) is None and j2.work_copy_arg("x", None, out) is None
