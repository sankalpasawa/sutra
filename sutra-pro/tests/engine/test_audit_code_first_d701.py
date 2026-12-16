"""D701 (P208, R-58): Audit's first view of a folder over its limit takes the files its checks name, then the program's own files, then
tests, samples and fixtures. In run 5fef `pulse/tracker.py` was cut to 360 of 21,276 characters while test files took the room."""
from sutra_app.engine import j2


def block(name, n):
    return (name, f"--- {name} ---\n" + "x" * n, True)


def test_the_programs_code_goes_before_its_tests_and_samples():
    files = [block("tests/test_tracker.py", 400), block("samples/sample_email.json", 300), block("pulse/tracker.py", 500),
             block("README.md", 100), block("pulse.py", 200)]
    text, cut, missing = j2.J2Run.pack_files(files, 900)
    assert "--- pulse/tracker.py ---" in text and "--- pulse.py ---" in text and "--- README.md ---" in text
    assert {m["file"] for m in missing} | {c["file"] for c in cut} == {"tests/test_tracker.py", "samples/sample_email.json"}


def test_a_file_a_check_names_still_goes_first_even_a_test():
    files = [block("pulse.py", 500), block("tests/test_end_to_end.py", 400)]
    text, cut, missing = j2.J2Run.pack_files(files, 500, first={"tests/test_end_to_end.py"})
    assert text.startswith("--- tests/test_end_to_end.py ---") and [m["file"] for m in cut + missing] == ["pulse.py"]


def test_what_counts_as_a_supporting_file():
    yes = ["tests/a.py", "src/__tests__/x.tsx", "test_x.py", "x_test.go", "x.test.ts", "x.spec.js", "fixtures/a.json", "examples/demo.py"]
    no = ["pulse.py", "pulse/tracker.py", "README.md", "contest/rules.py", "latest.py"]
    assert all(j2.support_file(x) for x in yes) and not any(j2.support_file(x) for x in no)
