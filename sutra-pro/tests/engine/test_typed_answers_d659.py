"""D659 (P178, R-22): a typed answer that is an option's own text, or the card's own raise words, is read by code (slack-4, e7b9:
"Raise the budget by $50 and keep going" and "Stop here" were asked again)."""
from sutra_app.engine.j2 import only_pick, stated_usd

Q = {"options": ["Raise budget by $20.00 and keep going. Or type your own amount", "Stop here"]}


def test_an_options_own_text_is_a_pick():
    for a in ("Stop here", "stop here.", "  Stop  here ", "2", "option 1"):
        assert only_pick(Q, a), a


def test_more_than_an_option_is_not_a_pick():
    for a in ("Stop here and email me", "maybe stop here", "", "no"):
        assert not only_pick(Q, a), a


def test_the_cards_raise_words_are_an_amount():
    assert stated_usd("Raise the budget by $50 and keep going") == 50
    assert stated_usd("raise budget by $12.50") == 12.5
    assert stated_usd("Add $10 and keep going.") == 10
    assert stated_usd("no, don't add $3") is None
