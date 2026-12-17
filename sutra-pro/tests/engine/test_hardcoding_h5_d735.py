"""D735 (P232), hard-coding audit H5 rows 26, 27 and 32: the Map called every building team "Web Developer"; the Studio guessed a part's
role from web words (hero, nav, carousel) and called anything else a Writer, so "Build game core logic" was a Writer's; and the reference
rules read a folder type's data as a document's. Now the persona is the type's own (website keeps "Web Developer" as data), a part no
keyword names takes its role from its verb, and the rules read document types only."""
from test_engine_patches import fresh_j2


def test_the_studio_reads_the_planners_verb(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        k = j2.j2_studio.kind_of
        assert k("Build game core logic", "site") == "developer"
        assert k("Design screens and controls spec", "site") == "designer"
        assert k("Write HANDOFF guide", "site") == "writer"
        assert k("Build hero section", "site") == "designer"      # a keyword still wins: website's parts are as before


def test_a_building_teams_persona_is_its_types(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        assert j2.j2_types.entries() and next(e for e in j2.j2_types.entries() if e["name"] == "website")["persona"] == "Web Developer"
        assert j2.j2_map.PERSONA["building"] is None      # no fixed web role in code
        src = open(j2.j2_map.__file__, encoding="utf-8").read()
        assert 'f"{wn[\'label\']} builder"' in src


def test_the_reference_rules_read_document_types_only(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261216-140000-7f3a")
        run.art_data = {"documents": {"s1": {"users": ["x"]}}}      # a folder type's data (agent form)
        assert "documents" not in run._artifact_docs("website")
