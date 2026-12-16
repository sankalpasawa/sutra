"""D704 (P211, improvement 3): when a real run is planned, the builders' rules say that a program that reads the Requester's accounts counts
what it will read first, writes the counts in its run record and sizes its reading from them (run e3d7's akash@ held 2,259 threads and the
run went past its time). General: no source, service or product is named."""
from sutra_app.engine import j2


def test_the_real_run_rule_asks_the_program_to_count_first_and_size_its_reading():
    rule = j2.REAL_RUN_TIME_RULE
    assert "\nSIZE: when a real run reads the Requester's accounts or services, its program first counts what it will read" in rule
    assert "writes those counts in its run record" in rule and "keeping what it read when a source is too large to finish" in rule
    assert not any(name in rule for name in ("Gmail", "Slack", "Pulse", "akash"))
