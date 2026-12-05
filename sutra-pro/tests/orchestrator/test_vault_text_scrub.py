"""`vault.text.scrub_secrets` and `is_secret_key`: the deny-list of credential shapes (F11, design 7: what the session feed removes that the app does not already know).

One test per shape, and a test that ordinary text is left alone. Credentials are built at run time (`"gh" + "p_" + ...`), so no file of the repository holds a string that
looks like a real one. Every assertion names the line of `vault/text.py` that, broken, turns it red.
"""
import re
import time

import pytest

from sutra_app.orchestrator.vault import text
from sutra_app.orchestrator.vault.text import REDACTED, is_secret_key, scrub_secrets

PW = "Zq7vK2mPx9Rt"


@pytest.mark.parametrize("source, expected", [
    # NAME_SECRET=value: an underscore is a separator, not a word character (the old rule needed a word boundary before the name)
    (f"DATABASE_PASSWORD={PW}", f"DATABASE_PASSWORD={REDACTED}"),
    ("AWS_SECRET_ACCESS_KEY=" + "wJalr" + "XUtnFEMI/K7MDENG", f"AWS_SECRET_ACCESS_KEY={REDACTED}"),
    ("GITHUB_TOKEN=abcdefgh12345678", f"GITHUB_TOKEN={REDACTED}"),
    ("export STRIPE_SECRET_KEY=live_51Habcdefgh", f"export STRIPE_SECRET_KEY={REDACTED}"),
    ("my-api-key = 'abcdefgh12345678'", f"my-api-key = '{REDACTED}'"),
    ("clientSecret: abcdefgh1234", f"clientSecret: {REDACTED}"),
    ("DB_PASSWORD_HASH=abcdefgh12345678", f"DB_PASSWORD_HASH={REDACTED}"),
    # a JSON-quoted key, escaped or not
    ('{"client_secret": "' + PW + 'LmN4"}', '{"client_secret": "' + REDACTED + '"}'),
    ('{"password": "hunter2hunter2", "access_token": "abcdefgh12345678"}', '{"password": "' + REDACTED + '", "access_token": "' + REDACTED + '"}'),
    (r'{\"password\": \"hunter2hunter2\"}', r'{\"password\": \"' + REDACTED + r'\"}'),
    # the npm registry token
    ("//registry.npmjs.org/:_authToken=abcdefgh12345678", f"//registry.npmjs.org/:_authToken={REDACTED}"),
    # URL userinfo keeps the scheme and the host
    ("postgres://admin:s3cr3tpassw0rd@db.internal:5432/app", f"postgres://{REDACTED}@db.internal:5432/app"),
    ("see https://user:pw12345@example.com/x and more", f"see https://{REDACTED}@example.com/x and more"),
    # curl -u
    ("curl -u admin:s3cr3tpassw0rd https://example.com/api", f"curl -u {REDACTED} https://example.com/api"),
    ("curl --user=admin:s3cr3tpassw0rd https://example.com", f"curl --user={REDACTED} https://example.com"),
    ('curl -u "admin:s3cr3t passw0rd-x" https://example.com'.replace(" passw0rd-x", "-passw0rd-x"), f'curl -u {REDACTED} https://example.com'),
    # Authorization headers
    ("Authorization: Basic dXNlcjpwYXNz", f"Authorization: Basic {REDACTED}"),
    ("Authorization: Bearer abc1234", f"Authorization: Bearer {REDACTED}"),
    ('-H "Authorization: Bearer abc1234xyz"', f'-H "Authorization: Bearer {REDACTED}"'),
    ("Bearer " + "d" * 30, REDACTED),
    # provider keys
    ("sk_" + "live_" + "a1b2c3d4e5f6g7h8", REDACTED),
    ("rk_" + "test_" + "a1b2c3d4e5f6g7h8", REDACTED),
    ("sk-" + "ant-" + "a1" * 15, REDACTED),
    ("gh" + "p_" + "b" * 36, REDACTED),
    ("gh" + "o_" + "b" * 36, REDACTED),
    ("github_" + "pat_" + "c" * 45, REDACTED),
    ("npm_" + "d" * 36, REDACTED),
    ("AK" + "IA" + "C" * 16, REDACTED),
    ("xo" + "xb-" + "1234567890-abcdefghij", REDACTED),
    ("xo" + "xa-" + "1234567890-abcdefghij", REDACTED),
    ("AIza" + "e" * 35, REDACTED),
    ("-----BEGIN " + "PRIVATE KEY-----\nxyz\n-----END " + "PRIVATE KEY-----", REDACTED),
    # a JWT: three base64url parts
    ("token is " + "eyJhbGciOiJIUzI1NiJ9" + "." + "eyJzdWIiOiIxMjM0NTY3ODkwIn0" + "." + "dozjgNryP4J3jVmNHl0w5N", f"token is {REDACTED}"),
    # webhooks
    ("post to https://hooks." + "slack.com/services/T0000/B0000/" + "X" * 24 + " now", f"post to {REDACTED} now"),
    ("https://discord" + ".com/api/webhooks/123456789/" + "aB-_" * 8, REDACTED),
], ids=lambda value: value[:34] if isinstance(value, str) else None)
def test_each_shape_of_credential_is_removed(source, expected):
    assert scrub_secrets(source) == expected
    assert scrub_secrets(scrub_secrets(source)) == expected                  # applying it twice changes nothing


def test_a_secret_never_survives_inside_a_larger_text():
    body = f"line one\nDATABASE_PASSWORD={PW}\nAWS_SECRET_ACCESS_KEY=" + "wJalr" + "XUtnFEMI/K7MDENG\nline four\n"
    shown = scrub_secrets(body)
    assert PW not in shown and "wJalr" not in shown and shown.count(REDACTED) == 2 and shown.startswith("line one\n") and shown.endswith("line four\n")


@pytest.mark.parametrize("ordinary", [
    "the token was refreshed and the secret garden is open",
    "The refresh token: expired. Please sign in again.",
    "tokens are cheap, max_tokens=100000, tokenizer=bert-base-uncased, passwordless=true",
    "author=jane_doe_x secretary=Alexandra",
    "def refresh(token):\n    return token.strip()\n",
    "token = get_token()\nsecret = os.environ['X']\n",
    "export API_KEY=${API_KEY} TOKEN=$(cat file) PASSWORD=<your password> KEY={{ secret }}",
    "commit 3f2a9c1d7b5e4f60a1b2c3d4e5f6a7b8c9d0e1f2 fixes it",
    "id 123e4567-e89b-12d3-a456-426614174000 of the run",
    "https://example.com/oauth/token and user@example.com and git@github.com:org/repo.git",
    "ssh -u is not a flag we know; curl -u admin https://example.com",
    "import { useToken } from './auth'\nconst password = ''\n",
    "# Secrets\n\nSee docs/secrets.md for how credentials are rotated.",
])
def test_ordinary_text_is_not_mangled(ordinary):
    assert scrub_secrets(ordinary) == ordinary


def test_the_name_of_a_credential_is_known_by_its_word_not_by_a_boundary():
    for name in ("password", "DATABASE_PASSWORD", "AWS_SECRET_ACCESS_KEY", "api_key", "apiKey", "x-api-key", "clientSecret", "client_secret", "access_token", "authToken",
                 "_authToken", "private_key", "privateKey", "credentials", "Authorization", "secrets", "passwords"):
        assert is_secret_key(name), name
    for name in ("max_tokens", "input_tokens", "tokens", "tokenizer", "secretary", "passwordless", "author", "type", "key", "name", "cwd", "tool_use_id", ""):
        assert not is_secret_key(name), name


def test_a_long_run_of_name_characters_costs_linear_time():
    started = time.perf_counter()
    for chunk in ("a" * 300_000, "a.b-" * 80_000, "password" * 30_000, "ab+/" * 80_000, "A=b " * 80_000, "x://" * 60_000, "token_" * 30_000):
        scrub_secrets(chunk)
    assert time.perf_counter() - started < 4.0


def test_the_other_caller_of_the_scrub_keeps_its_behaviour():
    assert text.scrub_secrets(None) == "" and re.fullmatch(r"api_key=\[redacted\]", scrub_secrets("api_key=" + "e" * 12))
