"""D735 (P232), hard-coding audit H5 rows 26, 27 and 32: the Map called every building team "Web Developer"; the Studio guessed a part's
role from web words (hero, nav, carousel) and called anything else a Writer, so "Build game core logic" was a Writer's; and the reference
rules read a folder type's data as a document's. Now the persona is the type's own (website keeps "Web Developer" as data), a part no
keyword names takes its role from its verb, and the rules read document types only."""
from test_engine_patches import fresh_j2


def test_the_studio_reads_the_planners_role_never_the_name(tmp_path):      # D738 (P235) replaced P232's verb list
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        k, st = j2.j2_studio.kind_of, j2.j2_studio
        assert k({"name": "Write HANDOFF guide", "role": "developer"}) == "developer"      # the planner's role, whatever the name says
        assert k({"name": "Build hero section", "role": "designer"}) == "designer"
        assert k({"name": "Build game core logic"}) == "writer"      # no role: no guess from the name
        assert k({"name": "x"}) == "writer" and k({"name": "x", "role": "nonsense"}) == "writer"      # D841: no HLD part is a designer's by its document
        assert not any(hasattr(st, n) for n in ("DEVELOPER", "DESIGNER", "VERB_KIND", "DOC_KIND"))
        assert '"role": "writer"|"designer"|"developer"' in j2.J2Run.WF_FMT


# D840: test_a_building_teams_persona_is_its_types retired: a model-written type with its own persona and rubric is gone (D840)


# D841: test_the_reference_rules_read_document_types_only retired: the reference rules (_artifact_docs) went with the artifact schema (S2)
