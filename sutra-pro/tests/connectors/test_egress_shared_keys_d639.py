"""D639: a step is stopped for a secret only when its prompt held a key the owner shared (a run's key file named in the brief, or a saved
secret), and then at once. A text that only has a credential's shape is logged, never counted. Run j2-20261214-061735-8948 was stopped
because W-17's plan quoted a fake Slack token three times; the real token appeared nowhere."""
from __future__ import annotations

import json
from types import SimpleNamespace

from sutra_app.connectors.egress import Egress, file_secrets
from sutra_app.engine.host.loop import shared_key_files
from sutra_app.orchestrator.budgets import SCRUB_LIMIT, egress_scrubs

PART = "".join(chr(ord("a") + (i * 7) % 26) for i in range(24))       # made up at run time: no token is written whole in this file
REAL = "xox" + "b-7395018264-5820417396-" + PART                    # (a secret scanner reads a whole token as a leak)
FAKES = ["xox" + "b-000000000000-FAKEFAKEFAKE", "AKI" + "A" + "Z3Q7RX5T2WMB9KPD", "gh" + "p_" + PART + "1234567890ab"]
PEM = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----\n"


def _keys(tmp_path):
    token = tmp_path / "slack_bot_token"
    token.write_text(REAL + "\n")
    account = tmp_path / "service.json"
    account.write_text(json.dumps({"type": "service_account", "client_email": "pulse@x.iam.gserviceaccount.com", "private_key": PEM}))
    return [str(token), str(account)]


def _send(egress, text, node="n1"):
    egress.check(text, session="s", provider="p", replace=False, node_id=node)


def test_fake_keys_of_any_kind_and_number_never_stop_the_step(tmp_path):
    path, egress = tmp_path / "egress.jsonl", Egress(tmp_path / "egress.jsonl")
    egress.known = lambda: file_secrets(_keys(tmp_path))
    for _ in range(5):
        for fake in FAKES:
            _send(egress, f"the test uses {fake}")
    assert egress_scrubs(path) == {}
    assert all(json.loads(line)["shapes"] for line in path.read_text().splitlines())          # still logged by shape


def test_a_shared_key_in_a_prompt_stops_the_step_at_once_and_is_never_logged(tmp_path):
    path, egress = tmp_path / "egress.jsonl", Egress(tmp_path / "egress.jsonl")
    egress.known = lambda: file_secrets(_keys(tmp_path))
    _send(egress, f"the token is {REAL}")
    assert egress_scrubs(path) == {"n1": 1} and SCRUB_LIMIT == 1
    assert REAL not in path.read_text()


def test_a_service_accounts_private_key_counts_raw_or_as_json_writes_it_but_its_email_does_not(tmp_path):
    path, egress = tmp_path / "egress.jsonl", Egress(tmp_path / "egress.jsonl")
    egress.known = lambda: file_secrets(_keys(tmp_path))
    _send(egress, "share the sheet with pulse@x.iam.gserviceaccount.com", node="email")
    _send(egress, "key: " + json.dumps(PEM), node="escaped")
    _send(egress, "key:\n" + PEM, node="raw")
    assert egress_scrubs(path) == {"escaped": 1, "raw": 1}


def test_the_key_files_are_the_real_runs_secret_files():
    run = SimpleNamespace(workflows=[{"real_run": {"secret_files": {"SLACK": "/k/slack", "GOOGLE": "/k/g.json"}}},
                                     {"real_run": {"secret_files": {"SLACK": "/k/slack"}}}, {"name": "no real run"}])
    assert shared_key_files(run) == ["/k/g.json", "/k/slack"]
    assert file_secrets(["/no/such/file"]) == []


def test_an_old_row_of_shapes_only_counts_nothing(tmp_path):
    path = tmp_path / "egress.jsonl"
    path.write_text("".join(json.dumps({"node": "n1", "shapes": {"slack-token": 1}}) + "\n" for _ in range(3)))
    assert egress_scrubs(path) == {}
