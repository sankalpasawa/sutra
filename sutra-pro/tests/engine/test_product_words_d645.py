"""D645 (P166): what the Requester reads at a limit names the run's own product, never "the site" for an app. Run
j2-20261214-061735-8948 asked about the Pulse application: "Leave out ...: you get the site without them" and "Finish as it is:
you get the site as it is now". Made-up run; no network, no model."""
import inspect

from test_engine_patches import inbox_run, j2ft, mock_mode  # noqa: F401

LIMIT_TEXT = ("you get the site", "finish the site as it is now", "finishing the site as it is now", "core to your site",
              "and the site isn't workable yet", "the site can't be finished as asked")


def test_p166_no_limit_message_calls_a_product_the_site(j2ft):
    source = inspect.getsource(j2ft.J2Run)
    for text in LIMIT_TEXT:
        assert text not in source, text


def test_p166_an_app_run_has_its_own_noun_and_a_website_keeps_site(inbox_run, j2ft):
    assert inbox_run.out["noun"] != "site"
    assert j2ft.j2_types.info("website")["noun"] == "Website"      # D810: "website" is a name like any other; its noun is its label
