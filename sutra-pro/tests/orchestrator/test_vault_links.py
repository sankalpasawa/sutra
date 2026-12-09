"""Links, backlinks and the resolver (links.py): `[[name]]` and `[[name|alias]]` parse (and a link in code is not one); a path resolves exactly and a bare name over
titles and file names, the newest note winning with the losers listed; the typed relations are links too; and the backlinks are the EXACT inverse of the outgoing
links, each with the words around the reference as a plain-text quote centred on the link."""
import time

import pytest
from orchestrator.vault_rig import NOW, add_task, make_library_version, make_run, seed_org, set_team_pack

from sutra_app.orchestrator.vault import links as L
from sutra_app.orchestrator.vault import sources
from sutra_app.orchestrator.vault.service import VaultService
from sutra_app.orchestrator.vault.text import quote_around

RUN = "j2-20261201-100000-1"
RUN2 = "j2-20261202-100000-2"


def links_of(text):
    return [(w.raw, w.heading, w.alias, w.embed) for w in L.parse_wikilinks(text)]


# ---- parsing ---------------------------------------------------------------------------------------------------------------------------------
def test_the_shapes_of_a_wikilink_parse_to_a_target_a_heading_and_an_alias():
    text = "a [[plain]] b [[with alias|The Alias]] c [[page#Some heading]] d [[both#H|and alias]] e ![[embedded]] f [[ spaced out ]] g [[a/b/c.md]]"
    assert links_of(text) == [("plain", "", "", False), ("with alias", "", "The Alias", False), ("page", "Some heading", "", False), ("both", "H", "and alias", False),
                              ("embedded", "", "", True), ("spaced out", "", "", False), ("a/b/c.md", "", "", False)]


def test_a_link_in_a_code_fence_or_a_code_span_is_not_a_link_and_the_offsets_stay_true():
    text = "```\n[[in fence]]\n```\nreal [[one]]\n~~~md\n[[also fence]]\n~~~\n`[[in span]]` and ``[[double span]]`` and [[two]]\n    [[indented four spaces is a code block in markdown but not here]]\n"
    assert [w.raw for w in L.parse_wikilinks(text)] == ["one", "two", "indented four spaces is a code block in markdown but not here"]
    for w in L.parse_wikilinks(text):
        assert text[w.start:w.end].startswith("[[") and text[w.start:w.end].endswith("]]")
    assert [w.raw for w in L.parse_wikilinks("````\n```\n[[still fenced]]\n```\n````\n[[out]]")] == ["out"], "a longer fence is not closed by a shorter one"


def test_what_is_not_a_link_is_not_read_as_one():
    assert links_of("[[]] [[   ]] [ [x] ] [[unclosed and [[ok]] [[a\nb]] [[" + "x" * 300 + "]]") == [("ok", "", "", False)]
    assert len(L.parse_wikilinks("[[a]] " * 600)) == L.WIKILINKS_PER_NOTE, "bounded"
    assert L.bare_ref("[[Name#Head|alias]]") == "Name" and L.bare_ref("![[Name]]") == "Name" and L.bare_ref(" a/b.md ") == "a/b.md" and L.bare_ref("x|y") == "x"


# ---- a world to resolve in -------------------------------------------------------------------------------------------------------------------
@pytest.fixture
def world(db, settings):
    seed_org(db, [("web", "Web"), ("sales", "Sales")])
    add_task(db, "t-1", "web", RUN, "Build it", created_at=NOW)
    add_task(db, "t-2", "sales", RUN2, "Quote it", created_at=NOW + 10)
    base = int(time.time())
    # The web run is one an engine wrote while it still had the PRD/HLD/LLD chain (D591 deleted it). The engine's types.json lists no chain now, so the `refs` edge of the HLD to the
    # PRD exists only because the run's own artifacts.json recorded the HLD's `depends_on`, as the old engine recorded it (a file name no longer types a document either).
    chain = [{"file": "prd.md", "type": "prd", "kind": "type", "depends_on": []}, {"file": "hld.md", "type": "hld", "kind": "type", "depends_on": ["prd"]}]
    make_run(settings.data_dir, "web", RUN, {"prd.md": "# Product requirements\n\nSee [[hld]] and [[Quote]].\n", "hld.md": "# High level design\n\nBack to [[prd]] and [[Product requirements|the PRD]].\n",
                                              "artifacts/plan.md": "# Plan\n"}, mtime=base - 500, artifacts=chain)
    make_run(settings.data_dir, "sales", RUN2, {"prd.md": "# Product requirements\n\nSales copy.\n", "quote.md": "# Quote\n\nLinks [[web/runs/x]] [[departments/web/runs/" + RUN + "/prd.md]]. Self: [[quote]].\n"}, mtime=base - 100)
    return db, settings


def service(world, **kw):
    db, settings = world
    return VaultService(db, settings.data_dir, cache_ttl=0.0, **kw)


def resolver(world):
    return L.Resolver(service(world).corpus())


WEB = f"departments/web/runs/{RUN}"
SALES = f"departments/sales/runs/{RUN2}"


def test_a_path_resolves_exactly_with_or_without_the_extension_relative_to_the_note_and_by_its_trailing_folders(world):
    r = resolver(world)
    corpus = service(world).corpus()
    assert r.resolve(f"{WEB}/prd.md").target.id == f"{WEB}/prd.md" and r.resolve(f"{WEB}/prd").target.id == f"{WEB}/prd.md"
    assert r.resolve(f"{WEB.upper()}/PRD.MD").target.id == f"{WEB}/prd.md", "a join key is lower-cased"
    assert r.resolve("artifacts/plan", corpus.note(f"{WEB}/hld.md")).target.id == f"{WEB}/artifacts/plan.md", "relative to the folder of the note that links"
    assert r.resolve("runs/" + RUN + "/prd.md").target.id == f"{WEB}/prd.md", "by trailing folders"
    assert r.resolve("../prd.md", corpus.note(f"{WEB}/artifacts/plan.md")).target.id == f"{WEB}/prd.md"
    assert r.resolve("../../../../../../etc/passwd").target is None and r.resolve("/etc/passwd").target is None and r.resolve("").target is None
    assert r.resolve("x" * 500).target is None


def test_a_bare_name_resolves_over_titles_and_file_names_the_newest_wins_and_the_losers_are_listed(world):
    r = resolver(world)
    got = r.resolve("Product requirements")
    assert got.target.id == f"{SALES}/prd.md" and [n.id for n in got.also] == [f"{WEB}/prd.md"], "two notes with that title: the newest first, the other listed"
    assert r.resolve("prd").target.id == f"{SALES}/prd.md" and r.resolve("PRD").target.id == f"{SALES}/prd.md", "a file name resolves as a title does, and case does not matter"
    assert r.resolve("Quote").target.id == f"{SALES}/quote.md" and r.resolve("quote").also == []
    assert r.resolve("no such note").target is None
    corpus = service(world).corpus()
    assert r.resolve("prd", corpus.note(f"{WEB}/hld.md")).target.id == f"{WEB}/prd.md", "from a note, the one in its own run comes before a newer one elsewhere"
    assert [n.id for n in r.resolve("prd", corpus.note(f"{WEB}/hld.md")).also] == [f"{SALES}/prd.md"]


def test_a_link_written_from_the_label_the_reader_sees_resolves_to_that_document(world):
    db, settings = world
    make_run(settings.data_dir, "web", "j2-same-7", {"a.md": "# Same\n", "b.md": "# Same\n", "c.md": "# Other\n\nSee [[Same · b|the B]] and [[Same]] and [[Other]].\n"})
    svc = VaultService(db, settings.data_dir, cache_ttl=0.0)
    out = {o["label"]: o for o in svc.links("departments/web/runs/j2-same-7/c.md")["outgoing"] if o["kind"] == "wikilink"}
    assert out["the B"]["target"].endswith("j2-same-7/b.md") and out["the B"]["resolved"] is True and "also" not in out["the B"]
    assert out["Same"]["target"].endswith(("j2-same-7/a.md", "j2-same-7/b.md")) and len(out["Same"]["also"]) == 1, "the bare title is shared by two, so one is listed as the other"
    assert "Other" not in out, "a note's link to its own title is no edge"


def test_the_also_list_is_capped_and_a_note_that_is_gone_or_a_transcript_is_not_a_bare_name(world):
    db, settings = world
    make_run(settings.data_dir, "web", "j2-many-9", {f"d{i}.md": "# Same title\n" for i in range(9)}, artifacts=[{"file": "gone.md", "kind": "type", "type": "prd"}])
    r = L.Resolver(VaultService(db, settings.data_dir, cache_ttl=0.0).corpus())
    got = r.resolve("Same title")
    assert len(got.also) == L.RESOLVE_ALSO_CAP == 5 and got.target is not None
    assert r.resolve("gone").target is None, "a struck row is not a target"


# ---- the index -------------------------------------------------------------------------------------------------------------------------------
def edges(index, path, kind=None):
    return sorted((e.relation, e.target, e.resolved) for e in index.out_of(path) if kind is None or e.kind == kind)


def test_outgoing_links_are_the_wikilinks_and_the_typed_relations_with_unresolved_ones_kept_and_self_links_dropped(world):
    index = service(world).index()
    prd = {(e.relation, e.target, e.resolved) for e in index.out_of(f"{WEB}/prd.md") if e.kind == "wikilink"}
    assert prd == {("wikilink", f"{WEB}/hld.md", True), ("wikilink", f"{SALES}/quote.md", True)}
    quote = index.out_of(f"{SALES}/quote.md")
    wiki = [(e.target, e.resolved) for e in quote if e.kind == "wikilink"]
    assert (f"{WEB}/prd.md", True) in wiki and ("web/runs/x", False) in wiki and all(t != f"{SALES}/quote.md" for t, _ in wiki), "an unresolved link is kept; a link to itself is not"
    typed = {(e.relation, e.target_type) for e in index.out_of(f"{WEB}/hld.md") if e.kind == "typed"}
    assert ("produced_by", "run") in typed and ("refs", "note") in typed


def test_a_link_to_a_run_a_builder_or_a_transcript_is_typed_and_a_note_that_vanished_has_no_edge(world):
    db, settings = world
    set_team_pack(db, "web", "product-build")
    make_library_version(settings.data_dir, "prd", "problem", "x", 1, name="X template", section="Problem")
    rows = [{"file": "prd.md", "type": "prd", "kind": "type", "workflows": ["W-4"], "workflow": "W-4"}, {"file": "ghost.md", "type": "hld", "kind": "type"}]
    make_run(settings.data_dir, "web", RUN, {"prd.md": "# Product requirements\n"}, artifacts=rows, templates=[{"artifact": "prd", "section": "Problem", "kind": "specialised", "template": "X template", "version": 1}])
    index = VaultService(db, settings.data_dir, cache_ttl=0.0).index()
    got = {(e.relation, e.target, e.target_type) for e in index.out_of(f"{WEB}/prd.md")}
    assert ("produced_by", f"run:web/{RUN}", "run") in got and ("made_by", f"agent:web/{RUN}/W-4", "agent") in got
    assert ("extends", "library/prd/problem/x/v1.md", "note") in got and ("followed", "library/skills/product-build.md", "note") in got
    assert index.out_of(f"{WEB}/ghost.md") == [], "a struck row has no links of its own"
    followers = {e.source for e in index.into("library/skills/product-build.md")}
    assert f"{WEB}/prd.md" in followers and followers == {n.id for n in index.corpus.notes.values() if n.run == RUN and not n.missing}, "every document of the team that follows the pack"
    assert f"{WEB}/prd.md" in {e.source for e in index.into_ref[f"run:web/{RUN}"]}


def test_backlinks_are_the_exact_inverse_of_outgoing_links(world):
    db, settings = world
    set_team_pack(db, "web", "product-build")
    index = VaultService(db, settings.data_dir, cache_ttl=0.0).index()
    forward = {(e.source.lower(), e.target.lower(), e.relation, e.kind) for edges_ in index.outgoing.values() for e in edges_ if e.resolved and e.target_type == "note"}
    backward = {(e.source.lower(), key, e.relation, e.kind) for key, edges_ in index.incoming.items() for e in edges_}
    assert forward == backward and forward, "every resolved outgoing link to a note is exactly one backlink, and nothing else is"
    assert all(e.resolved for edges_ in index.incoming.values() for e in edges_), "an unresolved link is in no backlink list"
    for key, edges_ in index.incoming.items():
        assert all(e.target.lower() == key for e in edges_)


def test_a_backlink_quote_is_the_plain_text_around_the_link_and_marks_the_link_not_the_first_time_its_words_appear(world):
    db, settings = world
    text = ("# Notes\n\n" + "The word target appears early, long before the real reference. " * 3 + "\n\n"
            + "Here is **bold** <b>html</b> and the link [[Product requirements|the PRD]] in a sentence with `code`.\n")
    make_run(settings.data_dir, "web", "j2-quote-5", {"notes.md": text}, mtime=int(time.time()))
    svc = VaultService(db, settings.data_dir, cache_ttl=0.0)
    back = next(b for b in svc.links(f"{WEB}/prd.md")["backlinks"] if b["source"].endswith("j2-quote-5/notes.md"))      # from a web note, the web PRD is the one it names
    quote = back["quote"]
    assert back["kind"] == "wikilink" and back["relation"] == "wikilink"
    assert "the PRD" in quote["text"] and "<" not in quote["text"] and "*" not in quote["text"] and "`" not in quote["text"] and "[" not in quote["text"]
    assert quote["ranges"] and all(quote["text"][a:b] == "the PRD" for a, b in quote["ranges"]) and len(quote["text"]) <= 140
    assert quote_around("abc [[x]] def", 4, 9, "x") == {"text": "abc x def", "ranges": [[4, 5]]}
    typed = next(b for b in svc.links(f"{WEB}/prd.md")["backlinks"] if b["relation"] == "refs")
    assert typed["source"] == f"{WEB}/hld.md" and typed["quote"] is None and typed["kind"] == "typed", "a relation nobody wrote in a body has no quote"


def test_links_returns_outgoing_with_titles_unresolved_marked_and_the_run_with_its_builders(world):
    db, settings = world
    svc = VaultService(db, settings.data_dir, cache_ttl=0.0)
    out = svc.links(f"{SALES}/quote.md")
    by_target = {o["target"]: o for o in out["outgoing"]}
    assert by_target[f"{WEB}/prd.md"]["title"] == "Product requirements" and by_target[f"{WEB}/prd.md"]["resolved"] is True and by_target[f"{WEB}/prd.md"]["kind"] == "wikilink"
    unresolved = by_target["web/runs/x"]
    assert unresolved["resolved"] is False and unresolved["title"] == "web/runs/x" and unresolved["label"] == "web/runs/x"
    assert by_target[f"run:sales/{RUN2}"]["type"] == "run" and by_target[f"run:sales/{RUN2}"]["title"] == "Quote it" and by_target[f"run:sales/{RUN2}"]["relation"] == "produced_by"
    assert out["run"]["id"] == RUN2 and out["run"]["title"] == "Quote it" and out["run"]["transcripts"] == [] and out["counts"]["outgoing"] == len(out["outgoing"])
    alias = next(o for o in svc.links(f"{WEB}/hld.md")["outgoing"] if o.get("label") == "the PRD")
    assert alias["target"] == f"{WEB}/prd.md" and alias["heading"] == "" and alias["embed"] is False


def test_a_collision_in_a_link_is_listed_on_the_edge_and_the_links_are_capped(world):
    db, settings = world
    svc = VaultService(db, settings.data_dir, cache_ttl=0.0)
    to_title = next(o for o in svc.links(f"{WEB}/hld.md")["outgoing"] if o.get("label") == "the PRD")
    assert to_title["target"] == f"{WEB}/prd.md" and to_title["also"] == [{"type": "doc", "path": f"{SALES}/prd.md"}], "the one in the note's own run wins and the newer one elsewhere is listed"
    many = "# Many\n\n" + " ".join(f"[[Product requirements|a{i}]]" for i in range(L.LINKS_CAP + 40))
    make_run(settings.data_dir, "web", "j2-many-9", {"many.md": many[:60000]})
    got = VaultService(db, settings.data_dir, cache_ttl=0.0).links(f"departments/web/runs/j2-many-9/many.md")
    assert len(got["outgoing"]) == L.LINKS_CAP and got["truncated"] is True


def test_an_unchanged_file_is_not_parsed_again_and_a_changed_one_is(world, monkeypatch):
    db, settings = world
    calls = []
    real = L.parse_wikilinks
    monkeypatch.setattr(L, "parse_wikilinks", lambda text: (calls.append(1), real(text))[1])
    svc = VaultService(db, settings.data_dir, cache_ttl=0.0)
    svc.index()
    first = len(calls)
    svc.index()
    assert first > 0 and len(calls) == first + sum(1 for n in svc.corpus().notes.values() if n.source != "file" and n.kind in sources.LINKABLE_KINDS), "only the generated notes are parsed again"
    path = settings.data_dir / "departments" / "web" / "runs" / RUN / "hld.md"
    path.write_text("# High level design\n\nNow [[Quote]] only, a longer text so its size moves.\n", encoding="utf-8")
    before = len(calls)
    index = svc.index()
    assert len(calls) == before + 1 + sum(1 for n in svc.corpus().notes.values() if n.source != "file" and n.kind in sources.LINKABLE_KINDS)
    assert [e.target for e in index.out_of(f"{WEB}/hld.md") if e.kind == "wikilink"] == [f"{SALES}/quote.md"]


def test_a_title_with_a_slash_or_a_hash_resolves_by_name(world):
    db, settings = world
    make_run(settings.data_dir, "web", "j2-odd-8", {"a.md": "# Q3/Q4 plan\n", "b.md": "# C# guide\n", "c.md": "# Index\n\nSee [[Q3/Q4 plan]] and [[C# guide]] and [[C# guide|the guide]].\n"})
    svc = VaultService(db, settings.data_dir, cache_ttl=0.0)
    got = {o["label"]: o for o in svc.links("departments/web/runs/j2-odd-8/c.md")["outgoing"] if o["kind"] == "wikilink"}
    assert got["Q3/Q4 plan"]["resolved"] and got["Q3/Q4 plan"]["target"].endswith("j2-odd-8/a.md")
    assert got["the guide"]["resolved"] and got["the guide"]["target"].endswith("j2-odd-8/b.md")
    assert svc.resolve("C# guide")["target"]["path"].endswith("b.md") and svc.resolve("Q3/Q4 plan")["target"]["path"].endswith("a.md")


def test_resolve_reads_no_note_body(world, monkeypatch):
    db, settings = world
    svc = VaultService(db, settings.data_dir, cache_ttl=0.0)
    svc.corpus()
    def no_reads(*a, **k):
        raise AssertionError("a note body was read")
    monkeypatch.setattr(sources, "read_note", no_reads)
    monkeypatch.setattr(L, "parse_wikilinks", no_reads)
    assert svc.resolve("prd")["target"]["path"].endswith("prd.md") and svc.resolve("web")["target"]["type"] == "department"
