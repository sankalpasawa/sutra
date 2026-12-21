"""The vendored J2 tree (work package E1, engine design 3.1, 3.4 and decision D13): package-relative imports (P1), every
module imports, the data files are there, and VENDORED.md tells the truth about every file (commit, hashes, patch ids).
Nothing here reads the J2 prototype except the one test that needs `SUTRA_J2_CHECKOUT`, an extraction of this repository's
`prototypes/j2` (it skips without it)."""
import ast
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
ENGINE = REPO / "sutra_app" / "engine"
MD = ENGINE / "VENDORED.md"
SEED_INDEX = ENGINE / "seed" / "library" / "index.json"
PIN = "ee659fb54aec75bf7f5139516791aee20a0474fa"          # sync 8 (D244): J2 main, a sutra commit that touched prototypes/j2 (not tagged)
PIN_TREE = "ddc9a7875b4e4d0d2d6af1d8f8764e1f0ddd2d37"     # `git rev-parse <PIN>:prototypes/j2`
FILES = 512                                               # what the script builds from that extraction, VENDORED.md and the 5 pinned own files included (D588: 550 with 23; D591 deleted 18 own files and 20 J2 files)
CODE = ("j2", "j2_agent", "j2_agent_models", "j2_agent_views", "j2_artifact_models", "j2_artifacts", "j2_board", "j2_change",
        "j2_check", "j2_map", "j2_realization", "j2_rules", "j2_schema", "j2_send", "j2_story", "j2_studio", "j2_template_lib",
        "j2_types")
SIBLINGS = set(CODE) | {"llm", "rehydrate"}
ROLE_FILES = {"team.md", "identity.md", "adaptation.md", "priority.md", "coordination.md", "audit.md", "builder.md",
              "confidence-judge.md", "rates.json", "stages.json"}
ROW = re.compile(r"^\| `([^`]+)` \| `([^`]+)` \| ([^|]+?) \| `([0-9a-f]{64})` \| `([0-9a-f]{64})` \|$")


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def rows() -> list:
    found = [m.groups() for line in MD.read_text(encoding="utf-8").splitlines() if (m := ROW.match(line))]
    assert found, "VENDORED.md has no file table"
    return found


OWN_ROW = re.compile(r"^\| `([^`]+)` \| (P\d+) \| `([0-9a-f]{64})` \|$")


def own_rows() -> list:
    """Sutra's own data files (P87), the table at the end of VENDORED.md: path, patch, sha256. J2 has none of them."""
    text = MD.read_text(encoding="utf-8").split("## Sutra's own data files")[1]
    return [m.groups() for line in text.splitlines() if (m := OWN_ROW.match(line))]


# ---- P1: package-relative imports ------------------------------------------------------------------------------------
def test_no_module_of_the_engine_imports_j2_or_llm_by_its_flat_name():
    flat = re.compile(r"^\s*(import|from) (j2|llm)\b", re.M)
    bad = [str(p.relative_to(REPO)) for p in (ENGINE).rglob("*.py") if flat.search(p.read_text(encoding="utf-8"))]
    assert bad == []


@pytest.mark.parametrize("name", CODE + ("rehydrate",))
def test_p1_no_sibling_is_imported_by_its_flat_name(name):
    """Walks the whole syntax tree, so the three lazy imports inside functions of j2_artifacts count too."""
    tree = ast.parse((ENGINE / f"{name}.py").read_text(encoding="utf-8"))
    flat = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            flat += [a.name for a in node.names if a.name.split(".")[0] in SIBLINGS]
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and (node.module or "").split(".")[0] in SIBLINGS:
            flat.append(node.module)
    assert flat == []


def test_p1_j2_artifacts_keeps_its_three_lazy_imports_relative():
    tree = ast.parse((ENGINE / "j2_artifacts.py").read_text(encoding="utf-8"))
    lazy = [n for f in ast.walk(tree) if isinstance(f, ast.FunctionDef) for n in ast.walk(f)
            if isinstance(n, (ast.Import, ast.ImportFrom))]
    relative = [n for n in lazy if isinstance(n, ast.ImportFrom) and n.level == 1]
    assert len(relative) >= 3


# ---- every module imports ----------------------------------------------------------------------------------------------
def test_every_vendored_module_imports_in_a_clean_process(tmp_path):
    code = ("import importlib, sys\n"
            "for n in sys.argv[1:]:\n    importlib.import_module('sutra_app.engine.' + n)\n"
            "print('imported', len(sys.argv) - 1)\n")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("J2_", "STUDIO_"))}
    env.update(J2_RUNS_DIR=str(tmp_path / "runs"), J2_LIBRARY_DIR=str(tmp_path / "lib"), STUDIO_MOCK="1",
               PYTHONPATH=os.pathsep.join([str(REPO), *sys.path]))
    done = subprocess.run([sys.executable, "-c", code, *CODE, "rehydrate"], capture_output=True, text=True, env=env,
                          cwd=tmp_path, timeout=60)
    assert done.returncode == 0, done.stderr
    assert done.stdout.strip() == f"imported {len(CODE) + 1}"
    assert not (tmp_path / "runs").exists() and not (tmp_path / "lib").exists(), "an import writes nothing"


# ---- the data files -----------------------------------------------------------------------------------------------------
def test_the_data_files_are_all_there():
    assert {p.name for p in (ENGINE / "agents" / "j2").iterdir()} == ROLE_FILES
    assert {p.name for p in (ENGINE / "conditions").iterdir()} == {"agent.json", "document.json", "website.json",      # agent.json: J2's folder form (sync 7)
                                                                    "notes.json"}      # D472, Sutra's own (P87); D591: the conditions of prd, hld, lld and the agent documents are gone
    for generic in (ENGINE / "templates").glob("*/generic.json"):
        json.loads(generic.read_text(encoding="utf-8"))
    assert sorted(p.parent.name for p in (ENGINE / "templates").glob("*/generic.json")) == ["design", "goal", "website"]      # D591: the document types are gone; D782 (P270): the goal generic, Sutra's own
    # D161: the whole tree is vendored (18 type text files in sync 5, plus library-settings.json in sync 6, plus the agent form's four
    # files and the two shared builder texts in sync 7), but for templates/README.md and the 16 files of prd, hld, lld and business_report (D591);
    # plus Sutra's own files (P87): the notes form (D472, 4 files), the page form's intake and charter (D729, 2 files) and the goal generic (D782, 1 file)
    assert sum(1 for p in (ENGINE / "templates").rglob("*") if p.is_file()) == 31 - 16 + 4 + 2 + 1 and not (ENGINE / "templates" / "README.md").exists()
    assert sorted(p.name for p in (ENGINE / "artifacts").iterdir()) == ["real_run.md", "types.json"]      # sync 7: the artifacts tree
    assert sorted(p.name for p in (ENGINE / "templates" / "document").iterdir()) == \
        ["atom_rules.md", "builder.md", "charter.txt", "intake.md"]
    types = json.loads((ENGINE / "artifacts" / "types.json").read_text(encoding="utf-8"))
    assert types, "artifacts/types.json is empty"
    seed = ENGINE / "seed" / "library"
    assert sum(1 for p in seed.rglob("*") if p.is_file()) == 437 and len(list(seed.rglob("meta.json"))) == 107


def test_the_reference_docs_are_copied():
    ref = REPO / "docs" / "reference" / "j2"
    for name in ("README.md", "SETUP.md", "docs/atom-schema.json", "docs/atom-schema.md", "docs/map-schema.md",
                 "docs/realization-schema.json", "docs/realization-axis.md", "docs/j2-handoff.md", "docs/j2-prompts.md",
                 "docs/j2-test-plan.md", "docs/agent-views-j2-proposal.md"):
        assert (ref / name).is_file(), name
    assert any((ref / "docs" / "superpowers").rglob("*.md"))


def test_the_manifest_carries_the_engine_data():
    text = (REPO / "MANIFEST.in").read_text(encoding="utf-8")
    for tree in ("agents", "conditions", "artifacts", "templates", "seed"):
        assert f"recursive-include sutra_app/engine/{tree} *" in text
    assert "include sutra_app/engine/VENDORED.md" in text


# ---- VENDORED.md ---------------------------------------------------------------------------------------------------------
def test_vendored_md_names_the_pinned_commit_the_tree_and_the_extraction_recipe():
    """D136: the one source is prototypes/j2 of this repository at a sutra commit and tree id, extracted with git archive."""
    head = MD.read_text(encoding="utf-8").split("## Patches")[0]
    assert f"at the sutra commit `{PIN}` (tree of `prototypes/j2`: `{PIN_TREE}`, J2's main, not tagged)" in head
    assert "(sync 8, D244)" in head
    assert f"`git archive {PIN} prototypes/j2 | tar -x --strip-components=2 -C <empty folder>`" in head
    assert "the only source of every file below" in head
    assert f"--source <the extraction> --commit {PIN} --check" in head


def test_the_older_commit_ids_in_the_header_are_history_and_never_a_source():
    head = MD.read_text(encoding="utf-8").split("## Patches")[0]
    history = head.split("History, not a source:")[1].split("Patches are located")[0]
    assert all(f"`{old}`" in history for old in ("9200cf6", "33aeeda", "025e265c", "1d537295", "ce2631f"))
    assert not any(old in head.split("History, not a source:")[0] for old in ("9200cf6", "33aeeda", "025e265c", "1d537295", "ce2631f"))


def test_the_vendoring_script_pins_the_same_commit_and_tree_as_the_header():
    spec = importlib.util.spec_from_file_location("vendor_j2_under_test", REPO / "scripts" / "vendor_j2.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert (module.BASELINE, module.BASELINE_TREE) == (PIN, PIN_TREE)
    assert len(module.CODE) == 18 and tuple(Path(n).stem for n in module.CODE) == CODE


def test_every_recorded_vendored_hash_matches_the_file():
    for vendored, _, _, _, vendored_sha in rows():
        assert sha(REPO / vendored) == vendored_sha, vendored
    for own, _, own_sha in own_rows():
        assert sha(REPO / own) == own_sha, own


def test_sutras_own_data_files_are_a_patch_and_never_a_row_of_the_j2_table():
    """P87: a file J2 does not have is in the second table, so `j2_diff_of_record.py` and test_j2_scope.py, which read the first one as
    J2's files, never look for it in J2."""
    own = own_rows()
    assert len(own) == 8 and {patch for _, patch, _ in own} == {"P87"}      # D591: the 18 files of the agent documents are gone; D782: templates/goal/generic.json
    assert not {v for v, *_ in rows()} & {o for o, *_ in own}


def test_a_file_without_patches_is_a_byte_copy_and_a_patched_file_differs():
    for vendored, _, patches, j2_sha, vendored_sha in rows():
        assert (j2_sha == vendored_sha) == (patches == "-"), vendored


def test_every_vendored_file_is_listed_and_every_listed_file_exists():
    listed = {v for v, *_ in rows()} | {o for o, *_ in own_rows()}
    on_disk = {p.relative_to(REPO).as_posix() for tree in ("sutra_app/engine/agents", "sutra_app/engine/conditions",
                                                          "sutra_app/engine/artifacts", "sutra_app/engine/templates",
                                                          "sutra_app/engine/seed", "docs/reference/j2")
               for p in (REPO / tree).rglob("*") if p.is_file()}
    on_disk |= {f"sutra_app/engine/{n}.py" for n in CODE}
    assert on_disk == listed


def test_the_patch_table_has_p1_to_p70_without_p6_p13_p20_p32_sut19s_p36_to_p40_p44_p45_and_p53():
    """P6 never existed; P13 (the run list and the change list) was retired into engine/runlist.py in sync 4 (D140); P17 and
    P18 are new in sync 5 (D162); P19 is new in sync 6 (D179); P20 is only reserved; P21 is new with builder tools live (D245); P22 with the real-run cover rule (D246); P23 makes ended_workable true only for a clean end (D247); P24 makes
    Priority's move a workflow's id and its envelope (D250); P25 takes the budget cap only from J2_BUDGET_CAP (D251); P26 is dollar mode (D421, D422); P27 lists only files for a type's pattern (main c9d4e662); P28 stops the cycle on the same build failure twice in a
    row, across workflows (D431); P29 never offers, applies or declares done what leaves nothing built (D431); P30 gives every done-when item a runnable check and a
    builder-set status, and ends Done only when all are built and pass (D433); P31 keeps a real-run folder written ~/x and names a path
    only whole (D434, D448; D452 removed its RUN <code> question); P32 (D435, the dry run only inside the sandbox runtime) is retired by D452, which has
    no dry run; P33 has Audit read a real run's output and what it did to its folder against the brief, so exit 0 alone never passes an item (D436); P34 removes the Claude CLI's .claude folder from a builder's output and never copies it (D437); P35 makes a real run state what it creates, changes and deletes, and code compares it after
    the real run (D438, D452); P36-P40 are SUT-19's, not on this base yet; P41 gives every script
    the engine runs a clean environment from an allowlist plus what its plan states, with secrets by file path (D446); P42 gives a build with a requirements.txt an
    environment of its own, installed with no question (D447, D452); P43 keeps an answer from confirming a real-run item and
    counts a picked option's text (D448); P44 (D449, hosts the Requester named, an offline dry run) is retired by D452, which
    keeps its `unparsed` diagnostic in P46; P45 is another developer's, not on this base yet; P46 runs a planned real run once,
    unasked, with no dry run, checks expect against its own diff, and lets the planner list its hosts, checked for their syntax
    only (D452); P47 launches the sandbox command `llm.sandbox_cmd()` gives, the bundled srt (D462); P48 runs a real run in its plan's folder with every built file
    it names made absolute, but for its expected outputs, and not at all when a name is a different file in both folders (D463, D466);
    P49 has every real run that started leave a record of what it printed and did to its folder, with the
    whole copy of its main result (D464); P50 tells the builder a script reaches the internet through its environment's proxy
    settings (D465); P51 holds the dollar budget before every model call (D467); P52 has a repeated hold or rejection change something
    instead of looping (D468); P53 is another ticket's, not on this base yet; P54 removes four run blockers: a check's target, a
    removed stage, a send the planner lists, a real run over a finished workflow's item (D470); P55 names an earlier stage's real
    run that did not pass in the run's outcome (D471); P56 has the judged plan run every brief, a document being a file of the
    product, and keeps every passed workflow output as an artifact (D472); P57 leaves one env_install row for a requirements.txt
    that names no package, which starts no install (D474); P58 says every cut of Audit's input in the prompt, the chat and
    input_cuts.json, and sends whole files, the item checks' files first (D476); P59 keeps a check that did not run apart from a
    failed one, by its cause in the audit (D477); P60 gives the planner and the judge the charter's facts word for word (D478);
    P61 gives Audit the plan's assumptions and keeps what it finds built differently (D479); P62 says the gaps the judge named in
    a workflow it passed and lets a late proposal read its stage's done work (D480); P63 brings the workflows that make a
    missing input before the one that lacked it (D481); P64 counts the judge's rejections toward the same failure twice (D482,
    amended by D483); P65 lets a real run use the folder directly holding a path the brief names (D484); P66 makes every path of
    the brief a charter fact (D485); P67 lets a facts-present check name a test or file the build has (D486); P68 finds paths with spaces and lets a real
    run use the team's working folder (D487); P69 has a real run that sends run dry and ask the Requester before it sends
    (D488); P70 holds a project step's dollars before every call while its credits stay its slice (D489); P71 to P79 are another
    developer's (the fix plan of 3 Dec 2026), not on this base yet; P80 runs a real-data dry run before a real run, approved once a
    run, guarded, and read by P69's send question (D502); P81 has Identity ask what is delivered when the brief does not say
    (D503); P82 records this computer as charter facts and refuses a plan that uses a scheduler it lacks (D504); P83 waits while the
    Requester's own work is still going (D507); P84 reminds an open question (D508); P85 asks at once about a grant over the budget
    (D509); P86 keeps several questions whole (D510); P87 is the data files edited or added by hand: the PRD's eleven sections, the
    agent PRD, HLD and LLD, the notes form (D457, D458, D472); P89 has every workflow
    with a certainty zone state how it runs, its model and effort, and its builder run on it (D558); P91 lets an item that needs
    the real data wait for the real run (D560); P92 says the built folder is read-only when a program runs (D561); P93 shows the
    product's files to the judge, Adaptation and Coordination (D562); P94 lets a failed dependency stop blocking (D563); P95 names the
    Claude session a one-shot call kept in its row of calls.jsonl (D565); P96 has the launch of a sandboxed program in llm and says "could not
    start" when the sandbox could not (D571); P97 refuses a real run on Windows without a ready sandbox (D571); P98 makes a type complete or not made at all, and mends a saved one that lacks parts (D572); P104 keeps the page's
    no-errors gate out of a folder or document charter (D583); P105 sends the test file the charter names first when Audit's input is
    over the limit (D583); P106 lets a real run start with any python the computer has (D593); P107 keeps a blocked builder's workflow from being done (D594); P108 sends a rejected proposal's uncovered items back to Adaptation at registration (D595); P113 and P114 make a real-run item code's, not a workflow's, for the plan judge (D596); P115 says a built workflow with a real run that has not passed is awaiting it, and the summary counts it apart (D597); P117 and P118 mark a build whose last checks failed, in the row, the chat line, the part and the map (D598); P119 cuts a done-when item to 600 characters where it enters the run (D599); P123 refuses a proposal that depends on one the same call refuses (D601); P124 holds a workflow whose dependency is refused,
    unfunded or skipped and sends the hold to the Requester's one question (D601); P125 gives Audit of a folder or a document the room its model has, not a flat SITE_LIMIT (D602); P126 keeps a workflow that needs the Requester's real data out of the build, and names what only that data can show open after the real runs (D603); P127 has a builder call's record name the rules the program was really started with (D604); P130 keeps a failed atom of a queued or held workflow of a live run open (D611); P135 holds the real run of a workflow whose own checks did not pass (D613); P136 makes settled one rule for the run summary and the part counters (D614); P144 runs the template router on the tools path and takes the template from the type registry only, P145 has the page form name its section template (D624); P146 builds a writing-only brief with builder tools off, each attempt one plain reply whose files code writes (D617); P147 has a brief that reads the Requester's own
    accounts land on a deliverable whose form runs, or asks the Requester about a start-page choice that runs nothing (D616); P148 plans nothing before the charter: Identity writes WHAT, Adaptation chooses the type and the item checks after it (D625)."""
    table = MD.read_text(encoding="utf-8").split("## Files")[0]
    ids = re.findall(r"^\| (P\d+) \|", table, re.M)
<<<<<<< HEAD
<<<<<<< HEAD
<<<<<<< HEAD
<<<<<<< HEAD
<<<<<<< HEAD
    assert ids == [f"P{n}" for n in range(1, 71) if n not in (6, 13, 20, 32, 36, 37, 38, 39, 40, 44, 45, 53)] + ["P80", "P81", "P82", "P83", "P84", "P85", "P86", "P87", "P89", "P91", "P92", "P93", "P94", "P95", "P96", "P97", "P98", "P104", "P105", "P106", "P107", "P108", "P113", "P114", "P115", "P117", "P118", "P119", "P123", "P124", "P125", "P126", "P127", "P130", "P135", "P136", "P137", "P138", "P144", "P145", "P146", "P147", "P148", "P149", "P150", "P151", "P152", "P153", "P154", "P155", "P156", "P157", "P158", "P159", "P160", "P161", "P162", "P163", "P164", "P165", "P166", "P167", "P168", "P169", "P170", "P171", "P172", "P173", "P174", "P175", "P176", "P177", "P178", "P179", "P180", "P181", "P182", "P183", "P184", "P185", "P186", "P187", "P188", "P189", "P190", "P191", "P192", "P193", "P194", "P195", "P196", "P197", "P198", "P199", "P200", "P201", "P202", "P203", "P204", "P205", "P206", "P207", "P208", "P209", "P210", "P211", "P212", "P213", "P214", "P215", "P216", "P217", "P218", "P219", "P220", "P221", "P222", "P223", "P224", "P225", "P226", "P227", "P228", "P229", "P230", "P231", "P232", "P233", "P234", "P235", "P236", "P237", "P238", "P239", "P240", "P241", "P242", "P243", "P244", "P245", "P246", "P247", "P248", "P249", "P250", "P251", "P252", "P253", "P254", "P255", "P256", "P257", "P258", "P259", "P260", "P261", "P262", "P263", "P264", "P265", "P266", "P267", "P268", "P269", "P270", "P271", "P272", "P273", "P274", "P275", "P276", "P277", "P278", "P279", "P280", "P281", "P282", "P283"]      # P273: D785; P272: D784; P271: D783; P270: D782; P244: D749; P243: D748; P242: D747; P241: D746; P240: D743; P239: D742; P238: D741; P237: D740; P236: D739; P235: D738; P234: D737; P233: D736; P232: D735; P231: D734; P230: D733; P229: D732; P228: D731; P227: D730; P226: D729; P225: D728; P224: D727; P223: D726; P222: D723; P221: D722; P220: D721; P219: D720; P218: D719; P217: D716; P216: D715; P215: D725; P214: D709; P213: D706; P212: D705; P211: D704; P210: D703; P209: D702; P208: D701; P207: D700; P206: D698; P205: D697; P204: D696; P203: D691; P196: D683; P197: D707; P198: D686; P199: D687; P200: D688; P201: D689; P202: D690; P188: D672; P189: D673; P190: D674; P191: D675; P192: D676; P193: D677; P194: D678; P182: D665; P183: D667; P184: D668; P185: D669; P186: D670; P187: D671;P168: D647; P169: D648; P170: D650; P171: D651; P172: D652; P173: D653; P174: D654; P175: D655; P176: D656; P177: D658; P178: D659; P179: D660; P180: D661; P181: D662; P56: D472; P80: D502; P81: D503; P82: D504; P83-P86: D507-D510; P87: D457, D458, D472; P89: D558; P91: D560; P92: D561; P93: D562; P94: D563; P95: D565; P96, P97: D571; P98: D572; P104, P105: D583; P106: D593; P107: D594; P108: D595; P113, P114: D596; P115: D597; P117, P118: D598; P119: D599; P123, P124: D601; P125: D602; P126: D603; P127: D604; P130: D611; P135: D613; P136: D614; P137, P138: D591; P144, P145: D624; P146: D617; P147: D616; P148: D625; P149, P150: D626; P151: D627; P152: D628; P153: D630; P154: D631, on P153; P155: D632; P156: D633; P157: D634; P158: D635; P161: D640; P162: D641; P163: D642; P164: D643; P165: D644; P166: D645; P167: D646
=======
    assert ids == [f"P{n}" for n in range(1, 71) if n not in (6, 13, 20, 32, 36, 37, 38, 39, 40, 44, 45, 53)] + ["P80", "P81", "P82", "P83", "P84", "P85", "P86", "P87", "P89", "P91", "P92", "P93", "P94", "P95", "P96", "P97", "P98", "P104", "P105", "P106", "P107", "P108", "P113", "P114", "P115", "P117", "P118", "P119", "P123", "P124", "P125", "P126", "P127", "P130", "P135", "P136", "P137", "P138", "P144", "P145", "P146", "P147", "P148", "P149", "P150", "P151", "P152", "P153", "P154", "P155", "P156", "P157", "P158", "P159", "P160", "P161", "P162", "P163", "P164", "P165", "P166", "P167", "P168", "P169", "P170", "P171", "P172", "P173", "P174", "P175", "P176", "P177", "P178", "P179", "P180", "P181", "P182", "P183", "P184", "P185", "P186", "P187", "P188", "P189", "P190", "P191", "P192", "P193", "P194", "P195", "P196", "P197", "P198", "P199", "P200", "P201", "P202", "P203", "P204", "P205", "P206", "P207", "P208", "P209", "P210", "P211", "P212", "P213", "P214", "P215", "P216", "P217", "P218", "P219", "P220", "P221", "P222", "P223", "P224", "P225", "P226", "P227", "P228", "P229", "P230", "P231", "P232", "P233", "P234", "P235", "P236", "P237", "P238", "P239", "P240", "P241", "P242", "P243", "P244", "P245", "P246", "P247", "P248", "P249", "P250", "P251", "P252", "P253", "P254", "P255", "P256", "P257", "P258", "P259", "P260", "P261", "P262", "P263", "P264", "P265", "P266", "P267", "P268", "P269", "P270", "P271", "P272", "P273", "P279"]      # P273: D785; P272: D784; P271: D783; P270: D782; P244: D749; P243: D748; P242: D747; P241: D746; P240: D743; P239: D742; P238: D741; P237: D740; P236: D739; P235: D738; P234: D737; P233: D736; P232: D735; P231: D734; P230: D733; P229: D732; P228: D731; P227: D730; P226: D729; P225: D728; P224: D727; P223: D726; P222: D723; P221: D722; P220: D721; P219: D720; P218: D719; P217: D716; P216: D715; P215: D725; P214: D709; P213: D706; P212: D705; P211: D704; P210: D703; P209: D702; P208: D701; P207: D700; P206: D698; P205: D697; P204: D696; P203: D691; P196: D683; P197: D707; P198: D686; P199: D687; P200: D688; P201: D689; P202: D690; P188: D672; P189: D673; P190: D674; P191: D675; P192: D676; P193: D677; P194: D678; P182: D665; P183: D667; P184: D668; P185: D669; P186: D670; P187: D671;P168: D647; P169: D648; P170: D650; P171: D651; P172: D652; P173: D653; P174: D654; P175: D655; P176: D656; P177: D658; P178: D659; P179: D660; P180: D661; P181: D662; P56: D472; P80: D502; P81: D503; P82: D504; P83-P86: D507-D510; P87: D457, D458, D472; P89: D558; P91: D560; P92: D561; P93: D562; P94: D563; P95: D565; P96, P97: D571; P98: D572; P104, P105: D583; P106: D593; P107: D594; P108: D595; P113, P114: D596; P115: D597; P117, P118: D598; P119: D599; P123, P124: D601; P125: D602; P126: D603; P127: D604; P130: D611; P135: D613; P136: D614; P137, P138: D591; P144, P145: D624; P146: D617; P147: D616; P148: D625; P149, P150: D626; P151: D627; P152: D628; P153: D630; P154: D631, on P153; P155: D632; P156: D633; P157: D634; P158: D635; P161: D640; P162: D641; P163: D642; P164: D643; P165: D644; P166: D645; P167: D646
>>>>>>> origin/fix/real-run-facts
=======
    assert ids == [f"P{n}" for n in range(1, 71) if n not in (6, 13, 20, 32, 36, 37, 38, 39, 40, 44, 45, 53)] + ["P80", "P81", "P82", "P83", "P84", "P85", "P86", "P87", "P89", "P91", "P92", "P93", "P94", "P95", "P96", "P97", "P98", "P104", "P105", "P106", "P107", "P108", "P113", "P114", "P115", "P117", "P118", "P119", "P123", "P124", "P125", "P126", "P127", "P130", "P135", "P136", "P137", "P138", "P144", "P145", "P146", "P147", "P148", "P149", "P150", "P151", "P152", "P153", "P154", "P155", "P156", "P157", "P158", "P159", "P160", "P161", "P162", "P163", "P164", "P165", "P166", "P167", "P168", "P169", "P170", "P171", "P172", "P173", "P174", "P175", "P176", "P177", "P178", "P179", "P180", "P181", "P182", "P183", "P184", "P185", "P186", "P187", "P188", "P189", "P190", "P191", "P192", "P193", "P194", "P195", "P196", "P197", "P198", "P199", "P200", "P201", "P202", "P203", "P204", "P205", "P206", "P207", "P208", "P209", "P210", "P211", "P212", "P213", "P214", "P215", "P216", "P217", "P218", "P219", "P220", "P221", "P222", "P223", "P224", "P225", "P226", "P227", "P228", "P229", "P230", "P231", "P232", "P233", "P234", "P235", "P236", "P237", "P238", "P239", "P240", "P241", "P242", "P243", "P244", "P245", "P246", "P247", "P248", "P249", "P250", "P251", "P252", "P253", "P254", "P255", "P256", "P257", "P258", "P259", "P260", "P261", "P262", "P263", "P264", "P265", "P266", "P267", "P268", "P269", "P270", "P271", "P272", "P273", "P280"]      # P273: D785; P272: D784; P271: D783; P270: D782; P244: D749; P243: D748; P242: D747; P241: D746; P240: D743; P239: D742; P238: D741; P237: D740; P236: D739; P235: D738; P234: D737; P233: D736; P232: D735; P231: D734; P230: D733; P229: D732; P228: D731; P227: D730; P226: D729; P225: D728; P224: D727; P223: D726; P222: D723; P221: D722; P220: D721; P219: D720; P218: D719; P217: D716; P216: D715; P215: D725; P214: D709; P213: D706; P212: D705; P211: D704; P210: D703; P209: D702; P208: D701; P207: D700; P206: D698; P205: D697; P204: D696; P203: D691; P196: D683; P197: D707; P198: D686; P199: D687; P200: D688; P201: D689; P202: D690; P188: D672; P189: D673; P190: D674; P191: D675; P192: D676; P193: D677; P194: D678; P182: D665; P183: D667; P184: D668; P185: D669; P186: D670; P187: D671;P168: D647; P169: D648; P170: D650; P171: D651; P172: D652; P173: D653; P174: D654; P175: D655; P176: D656; P177: D658; P178: D659; P179: D660; P180: D661; P181: D662; P56: D472; P80: D502; P81: D503; P82: D504; P83-P86: D507-D510; P87: D457, D458, D472; P89: D558; P91: D560; P92: D561; P93: D562; P94: D563; P95: D565; P96, P97: D571; P98: D572; P104, P105: D583; P106: D593; P107: D594; P108: D595; P113, P114: D596; P115: D597; P117, P118: D598; P119: D599; P123, P124: D601; P125: D602; P126: D603; P127: D604; P130: D611; P135: D613; P136: D614; P137, P138: D591; P144, P145: D624; P146: D617; P147: D616; P148: D625; P149, P150: D626; P151: D627; P152: D628; P153: D630; P154: D631, on P153; P155: D632; P156: D633; P157: D634; P158: D635; P161: D640; P162: D641; P163: D642; P164: D643; P165: D644; P166: D645; P167: D646
>>>>>>> origin/feat/try-real-run
=======
    assert ids == [f"P{n}" for n in range(1, 71) if n not in (6, 13, 20, 32, 36, 37, 38, 39, 40, 44, 45, 53)] + ["P80", "P81", "P82", "P83", "P84", "P85", "P86", "P87", "P89", "P91", "P92", "P93", "P94", "P95", "P96", "P97", "P98", "P104", "P105", "P106", "P107", "P108", "P113", "P114", "P115", "P117", "P118", "P119", "P123", "P124", "P125", "P126", "P127", "P130", "P135", "P136", "P137", "P138", "P144", "P145", "P146", "P147", "P148", "P149", "P150", "P151", "P152", "P153", "P154", "P155", "P156", "P157", "P158", "P159", "P160", "P161", "P162", "P163", "P164", "P165", "P166", "P167", "P168", "P169", "P170", "P171", "P172", "P173", "P174", "P175", "P176", "P177", "P178", "P179", "P180", "P181", "P182", "P183", "P184", "P185", "P186", "P187", "P188", "P189", "P190", "P191", "P192", "P193", "P194", "P195", "P196", "P197", "P198", "P199", "P200", "P201", "P202", "P203", "P204", "P205", "P206", "P207", "P208", "P209", "P210", "P211", "P212", "P213", "P214", "P215", "P216", "P217", "P218", "P219", "P220", "P221", "P222", "P223", "P224", "P225", "P226", "P227", "P228", "P229", "P230", "P231", "P232", "P233", "P234", "P235", "P236", "P237", "P238", "P239", "P240", "P241", "P242", "P243", "P244", "P245", "P246", "P247", "P248", "P249", "P250", "P251", "P252", "P253", "P254", "P255", "P256", "P257", "P258", "P259", "P260", "P261", "P262", "P263", "P264", "P265", "P266", "P267", "P268", "P269", "P270", "P271", "P272", "P273", "P281"]      # P273: D785; P272: D784; P271: D783; P270: D782; P244: D749; P243: D748; P242: D747; P241: D746; P240: D743; P239: D742; P238: D741; P237: D740; P236: D739; P235: D738; P234: D737; P233: D736; P232: D735; P231: D734; P230: D733; P229: D732; P228: D731; P227: D730; P226: D729; P225: D728; P224: D727; P223: D726; P222: D723; P221: D722; P220: D721; P219: D720; P218: D719; P217: D716; P216: D715; P215: D725; P214: D709; P213: D706; P212: D705; P211: D704; P210: D703; P209: D702; P208: D701; P207: D700; P206: D698; P205: D697; P204: D696; P203: D691; P196: D683; P197: D707; P198: D686; P199: D687; P200: D688; P201: D689; P202: D690; P188: D672; P189: D673; P190: D674; P191: D675; P192: D676; P193: D677; P194: D678; P182: D665; P183: D667; P184: D668; P185: D669; P186: D670; P187: D671;P168: D647; P169: D648; P170: D650; P171: D651; P172: D652; P173: D653; P174: D654; P175: D655; P176: D656; P177: D658; P178: D659; P179: D660; P180: D661; P181: D662; P56: D472; P80: D502; P81: D503; P82: D504; P83-P86: D507-D510; P87: D457, D458, D472; P89: D558; P91: D560; P92: D561; P93: D562; P94: D563; P95: D565; P96, P97: D571; P98: D572; P104, P105: D583; P106: D593; P107: D594; P108: D595; P113, P114: D596; P115: D597; P117, P118: D598; P119: D599; P123, P124: D601; P125: D602; P126: D603; P127: D604; P130: D611; P135: D613; P136: D614; P137, P138: D591; P144, P145: D624; P146: D617; P147: D616; P148: D625; P149, P150: D626; P151: D627; P152: D628; P153: D630; P154: D631, on P153; P155: D632; P156: D633; P157: D634; P158: D635; P161: D640; P162: D641; P163: D642; P164: D643; P165: D644; P166: D645; P167: D646
>>>>>>> origin/feat/egress-proxy
=======
    assert ids == [f"P{n}" for n in range(1, 71) if n not in (6, 13, 20, 32, 36, 37, 38, 39, 40, 44, 45, 53)] + ["P80", "P81", "P82", "P83", "P84", "P85", "P86", "P87", "P89", "P91", "P92", "P93", "P94", "P95", "P96", "P97", "P98", "P104", "P105", "P106", "P107", "P108", "P113", "P114", "P115", "P117", "P118", "P119", "P123", "P124", "P125", "P126", "P127", "P130", "P135", "P136", "P137", "P138", "P144", "P145", "P146", "P147", "P148", "P149", "P150", "P151", "P152", "P153", "P154", "P155", "P156", "P157", "P158", "P159", "P160", "P161", "P162", "P163", "P164", "P165", "P166", "P167", "P168", "P169", "P170", "P171", "P172", "P173", "P174", "P175", "P176", "P177", "P178", "P179", "P180", "P181", "P182", "P183", "P184", "P185", "P186", "P187", "P188", "P189", "P190", "P191", "P192", "P193", "P194", "P195", "P196", "P197", "P198", "P199", "P200", "P201", "P202", "P203", "P204", "P205", "P206", "P207", "P208", "P209", "P210", "P211", "P212", "P213", "P214", "P215", "P216", "P217", "P218", "P219", "P220", "P221", "P222", "P223", "P224", "P225", "P226", "P227", "P228", "P229", "P230", "P231", "P232", "P233", "P234", "P235", "P236", "P237", "P238", "P239", "P240", "P241", "P242", "P243", "P244", "P245", "P246", "P247", "P248", "P249", "P250", "P251", "P252", "P253", "P254", "P255", "P256", "P257", "P258", "P259", "P260", "P261", "P262", "P263", "P264", "P265", "P266", "P267", "P268", "P269", "P270", "P271", "P272", "P273", "P281", "P282"]      # P273: D785; P272: D784; P271: D783; P270: D782; P244: D749; P243: D748; P242: D747; P241: D746; P240: D743; P239: D742; P238: D741; P237: D740; P236: D739; P235: D738; P234: D737; P233: D736; P232: D735; P231: D734; P230: D733; P229: D732; P228: D731; P227: D730; P226: D729; P225: D728; P224: D727; P223: D726; P222: D723; P221: D722; P220: D721; P219: D720; P218: D719; P217: D716; P216: D715; P215: D725; P214: D709; P213: D706; P212: D705; P211: D704; P210: D703; P209: D702; P208: D701; P207: D700; P206: D698; P205: D697; P204: D696; P203: D691; P196: D683; P197: D707; P198: D686; P199: D687; P200: D688; P201: D689; P202: D690; P188: D672; P189: D673; P190: D674; P191: D675; P192: D676; P193: D677; P194: D678; P182: D665; P183: D667; P184: D668; P185: D669; P186: D670; P187: D671;P168: D647; P169: D648; P170: D650; P171: D651; P172: D652; P173: D653; P174: D654; P175: D655; P176: D656; P177: D658; P178: D659; P179: D660; P180: D661; P181: D662; P56: D472; P80: D502; P81: D503; P82: D504; P83-P86: D507-D510; P87: D457, D458, D472; P89: D558; P91: D560; P92: D561; P93: D562; P94: D563; P95: D565; P96, P97: D571; P98: D572; P104, P105: D583; P106: D593; P107: D594; P108: D595; P113, P114: D596; P115: D597; P117, P118: D598; P119: D599; P123, P124: D601; P125: D602; P126: D603; P127: D604; P130: D611; P135: D613; P136: D614; P137, P138: D591; P144, P145: D624; P146: D617; P147: D616; P148: D625; P149, P150: D626; P151: D627; P152: D628; P153: D630; P154: D631, on P153; P155: D632; P156: D633; P157: D634; P158: D635; P161: D640; P162: D641; P163: D642; P164: D643; P165: D644; P166: D645; P167: D646
>>>>>>> origin/feat/proxy-keys
=======
    assert ids == [f"P{n}" for n in range(1, 71) if n not in (6, 13, 20, 32, 36, 37, 38, 39, 40, 44, 45, 53)] + ["P80", "P81", "P82", "P83", "P84", "P85", "P86", "P87", "P89", "P91", "P92", "P93", "P94", "P95", "P96", "P97", "P98", "P104", "P105", "P106", "P107", "P108", "P113", "P114", "P115", "P117", "P118", "P119", "P123", "P124", "P125", "P126", "P127", "P130", "P135", "P136", "P137", "P138", "P144", "P145", "P146", "P147", "P148", "P149", "P150", "P151", "P152", "P153", "P154", "P155", "P156", "P157", "P158", "P159", "P160", "P161", "P162", "P163", "P164", "P165", "P166", "P167", "P168", "P169", "P170", "P171", "P172", "P173", "P174", "P175", "P176", "P177", "P178", "P179", "P180", "P181", "P182", "P183", "P184", "P185", "P186", "P187", "P188", "P189", "P190", "P191", "P192", "P193", "P194", "P195", "P196", "P197", "P198", "P199", "P200", "P201", "P202", "P203", "P204", "P205", "P206", "P207", "P208", "P209", "P210", "P211", "P212", "P213", "P214", "P215", "P216", "P217", "P218", "P219", "P220", "P221", "P222", "P223", "P224", "P225", "P226", "P227", "P228", "P229", "P230", "P231", "P232", "P233", "P234", "P235", "P236", "P237", "P238", "P239", "P240", "P241", "P242", "P243", "P244", "P245", "P246", "P247", "P248", "P249", "P250", "P251", "P252", "P253", "P254", "P255", "P256", "P257", "P258", "P259", "P260", "P261", "P262", "P263", "P264", "P265", "P266", "P267", "P268", "P269", "P270", "P271", "P272", "P273", "P283"]      # P283: D800; P273: D785; P272: D784; P271: D783; P270: D782; P244: D749; P243: D748; P242: D747; P241: D746; P240: D743; P239: D742; P238: D741; P237: D740; P236: D739; P235: D738; P234: D737; P233: D736; P232: D735; P231: D734; P230: D733; P229: D732; P228: D731; P227: D730; P226: D729; P225: D728; P224: D727; P223: D726; P222: D723; P221: D722; P220: D721; P219: D720; P218: D719; P217: D716; P216: D715; P215: D725; P214: D709; P213: D706; P212: D705; P211: D704; P210: D703; P209: D702; P208: D701; P207: D700; P206: D698; P205: D697; P204: D696; P203: D691; P196: D683; P197: D707; P198: D686; P199: D687; P200: D688; P201: D689; P202: D690; P188: D672; P189: D673; P190: D674; P191: D675; P192: D676; P193: D677; P194: D678; P182: D665; P183: D667; P184: D668; P185: D669; P186: D670; P187: D671;P168: D647; P169: D648; P170: D650; P171: D651; P172: D652; P173: D653; P174: D654; P175: D655; P176: D656; P177: D658; P178: D659; P179: D660; P180: D661; P181: D662; P56: D472; P80: D502; P81: D503; P82: D504; P83-P86: D507-D510; P87: D457, D458, D472; P89: D558; P91: D560; P92: D561; P93: D562; P94: D563; P95: D565; P96, P97: D571; P98: D572; P104, P105: D583; P106: D593; P107: D594; P108: D595; P113, P114: D596; P115: D597; P117, P118: D598; P119: D599; P123, P124: D601; P125: D602; P126: D603; P127: D604; P130: D611; P135: D613; P136: D614; P137, P138: D591; P144, P145: D624; P146: D617; P147: D616; P148: D625; P149, P150: D626; P151: D627; P152: D628; P153: D630; P154: D631, on P153; P155: D632; P156: D633; P157: D634; P158: D635; P161: D640; P162: D641; P163: D642; P164: D643; P165: D644; P166: D645; P167: D646
>>>>>>> origin/fix/harness-d800
    assert "P20" not in ids
    used = {p for _, _, patches, _, _ in rows() for p in patches.split(",") if p != "-"}
    assert used == set(ids)


def test_a_patch_listed_for_a_file_leaves_its_mark_in_it():
    marks = {"P54": ("j2.py", "def target_ok"), "P46": ("j2.py", "def _real_run_next"), "P80": ("j2.py", "def _real_data_held"), "P81": ("j2.py", "def _deliverable_ask"), "P82": ("j2_realization.py", "def host_faults"), "P83": ("j2.py", "def wake"), "P84": ("j2.py", "REMIND_MINUTES = "), "P85": ("j2.py", "def _over_budget"), "P86": ("j2.py", "P86 (D510)"), "P89": ("j2.py", "def _how_pick"), "P91": ("j2.py", "def _real_data_waits"), "P92": ("j2.py", "def built_folder_write"), "P93": ("j2.py", "def product_files_text"), "P94": ("j2.py", "P94 (D563)"), "P95": ("j2.py", "P95 (D565)"), "P96": ("j2.py", "P96 (D571)"), "P97": ("j2.py", "P97 (D571)"),"P42": ("j2.py", "def _env_install"), "P41": ("j2.py", "def real_run_env_problems"), "P35": ("j2.py", "def expect_mismatch"), "P34": ("j2.py", "ignore=shutil.ignore_patterns(\".claude\"))"), "P33": ("j2.py", "def _judge_real_run"), "P31": ("j2.py", "def home_expanded"), "P30": ("j2.py", "def _item_check_gate"), "P29": ("j2.py", "P29 (D431)"), "P28": ("j2.py", "def build_failure"), "P27": ("j2_artifacts.py", "key=_num) if os.path.isfile(p)]"), "P26": ("j2.py", "def _count_usd"), "P25": ("j2.py", "def budget_room"), "P24": ("j2.py", "PRICE_FMT = "), "P23": ("j2.py", "P23 (D247)"), "P22": ("j2.py", "def _repeat_stop"), "P21": ("j2.py", "from .rehydrate import HOST_FILES"), "P19": ("j2.py", "review_enabled"), "P3": ("j2.py", "run_dir=None"), "P4": ("j2.py", "def apply_override"), "P9": ("j2.py", "system_addendum"),
             "P55": ("j2.py", "P55 (D471)"), "P56": ("j2.py", "def _output_passed"), "P57": ("j2.py", "def _env_skip"), "P58": ("j2.py", "def _audit_text"), "P59": ("j2.py", "def not_run("), "P60": ("j2_realization.py", "P60 (D478)"), "P61": ("j2.py", "def _plan_assumptions"), "P62": ("j2.py", "def _known_gaps"), "P63": ("j2.py", "def _inputs_first"), "P64": ("j2.py", "def _gate_rejected"), "P65": ("j2.py", "def real_run_named"), "P66": ("j2.py", "def _path_facts"), "P67": ("j2.py", "def _built_names"), "P68": ("j2.py", "def spaced_paths"), "P69": ("j2.py", "def _send_held"), "P70": ("j2.py", "STEP_USD = "),"P52": ("j2.py", "def _settle_holds"),
             "P10": ("j2_template_lib.py", "def _mark_run_template_used"), "P11": ("j2.py", "def rehydrate"),
             "P14": ("j2.py", '(self.out or {}).get("single")'),
             "P17": ("j2_types.py", "def _create"), "P18": ("j2_types.py", "def register"),
             "P98": ("j2_types.py", "def take_repairs"), "P98 ": ("j2.py", "j2_types.take_repairs()"),      # D572
             "P104": ("j2.py", "P104 (D583)"), "P105": ("j2.py", "def charter_test"),      # D583
             "P113": ("j2_realization.py", "def real_run_items"), "P113 ": ("j2.py", "def _real_run_positions"),      # D596
             "P115": ("j2.py", "def _stamp_real_run_waiting"), "P115 ": ("j2_studio.py", "awaiting_real_run"),      # D597
             "P117": ("j2.py", "def _built_line"), "P117 ": ("j2_studio.py", "checks_failed"), "P118": ("j2_map.py", "failed=()"),      # D598
             "P119": ("j2.py", "def cap_item"),      # D599
             "P123": ("j2.py", "def deps_first"), "P124": ("j2.py", "def _dead_deps"),      # D601
             "P125": ("j2.py", "def _audit_limit"),      # D602
             "P127": ("j2.py", "def granted_rules"),      # D604
             "P130": ("j2_schema.py", "P130 (D611)"),      # D611
             "P135": ("j2.py", "def _checks_open"),      # D613
             "P136": ("j2_studio.py", "def flagged"), "P136 ": ("j2.py", "built_checks_failed"),      # D614
             "P137": ("j2.py", "mock_documents = None"),      # D591
             "P146": ("j2.py", "def _plain_build"),      # D617
             "P2 ": ("j2_types.py", "J2_AGENTS_DIR"),
             "P16": ("j2.py", '{**(_read(self.dir, "settings.json", {}) or {}), "decide_for_me": True}'),
             "P2": ("j2_realization.py", "J2_AGENTS_DIR")}
    by_file = {Path(v).name: patches.split(",") for v, _, patches, _, _ in rows() if v.endswith(".py")}
    for patch, (name, text) in marks.items():
        patch = patch.strip()
        assert patch in by_file[name], (patch, name)
        assert text in (ENGINE / name).read_text(encoding="utf-8"), (patch, text)


def test_p13_left_nothing_behind_in_the_vendored_j2():
    """The run list and the change list are Sutra's own code now (engine/runlist.py); the vendored j2.py has neither."""
    j2_text = (ENGINE / "j2.py").read_text(encoding="utf-8")
    assert "def run_list" not in j2_text and "def run_changes" not in j2_text and "def run_row" not in j2_text
    assert not re.search(r"\bP13\b", j2_text) and (ENGINE / "runlist.py").is_file()      # the id P13 as a word: P130, P135, P136 are other patches


def test_p1_j2_imports_the_studio_module_relative_and_the_studio_module_imports_no_sibling():
    """j2_studio.py (studio/1, the Simple view's records) is a code module: j2.py's import block names it, and it needs no edit."""
    tree = ast.parse((ENGINE / "j2.py").read_text(encoding="utf-8"))
    relative = {n.names[0].name for n in tree.body if isinstance(n, ast.ImportFrom) and n.level == 1 and n.module is None}
    assert {"j2_studio", "j2_send", "j2_template_lib", "llm"} <= relative
    studio = ast.parse((ENGINE / "j2_studio.py").read_text(encoding="utf-8"))
    assert sorted({a.name for n in ast.walk(studio) if isinstance(n, ast.Import) for a in n.names}) == ["re"]
    assert not [n for n in ast.walk(studio) if isinstance(n, ast.ImportFrom)]
    row = next(r for r in rows() if r[0] == "sutra_app/engine/j2_studio.py")
    # a byte copy until D597/D598/D614: P115 and P117 each add one key to a part (awaiting_real_run, checks_failed), P136 one rule for them,
    # P232 (D735) and P235 (D738) a part's kind from the planner's role, and nothing else
    assert set(row[2].split(",")) <= {"-", "P115", "P117", "P136", "P232", "P235"} and (row[2] == "-") == (row[3] == row[4]), row


def test_p1_j2_agent_views_has_no_sys_path_insert_and_imports_its_three_siblings_relative():
    tree = ast.parse((ENGINE / "j2_agent_views.py").read_text(encoding="utf-8"))
    relative = sorted(n.names[0].name for n in ast.walk(tree) if isinstance(n, ast.ImportFrom) and n.level == 1)
    assert relative == ["j2_agent_models", "j2_artifact_models", "j2_template_lib", "j2_types"]
    assert "sys.path" not in (ENGINE / "j2_agent_views.py").read_text(encoding="utf-8")


def vendor_module():
    spec = importlib.util.spec_from_file_location("vendor_j2_p1_under_test", REPO / "scripts" / "vendor_j2.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_p1_is_a_counted_rule_over_forty_three_import_lines():
    """D162: one rule for every code module, with the number of lines it changes recorded per file (44 since sync 7: j2_artifacts.py has 7;
    43 since D591: j2_artifact_lib.py had one)."""
    module = vendor_module()
    assert sum(module.P1_COUNTS.values()) == 43 and set(module.P1_COUNTS) <= {f"{n}.py" for n in CODE}
    for name in CODE:
        text = (ENGINE / f"{name}.py").read_text(encoding="utf-8")
        deleted = {"j2": 1}.get(name, 0)      # D591: P137 deletes the import of j2_artifact_lib that P1 had made package-relative
        assert len(module.p1_lines(text)) == module.P1_COUNTS.get(f"{name}.py", 0) - deleted, name


def test_p1_a_changed_count_stops_the_run_like_a_missing_anchor():
    module = vendor_module()
    with pytest.raises(module.VendorError, match="P1 expects 1 import line"):
        module.apply_p1("import j2_types\nimport j2_map\n", "j2_rules.py")        # one more than recorded
    with pytest.raises(module.VendorError, match="P1 expects 0 import line"):
        module.apply_p1("import j2_x\n", "j2_board.py")                            # a module that has none


def test_p1_the_rule_rewrites_every_form_and_leaves_comments_alone():
    module = vendor_module()
    module.P1_COUNTS["probe.py"] = 4
    try:
        text, n = module.apply_p1("import j2_x\nimport j2_y as Y      # why\n    import llm\nfrom j2_z import w, v\n"
                                  "# import j2_q\nimport json\n", "probe.py")
    finally:
        del module.P1_COUNTS["probe.py"]
    assert n == 4 and text == ("from . import j2_x\nfrom . import j2_y as Y      # why\n    from . import llm\n"
                               "from .j2_z import w, v\n# import j2_q\nimport json\n")


HOME_PATH = re.compile(r"/(?:Users|home)/[A-Za-z0-9_.-]+")        # a pattern, never a path (R5)


def test_p15_no_file_of_the_seed_holds_an_absolute_home_folder_path():
    found = {p.relative_to(ENGINE).as_posix() for p in (ENGINE / "seed").rglob("*") if p.is_file()
             and HOME_PATH.search(p.read_text(encoding="utf-8", errors="replace"))}
    assert found == set()


def test_p15_the_six_home_paths_of_the_seed_index_read_not_recorded_and_the_five_tmp_values_stay():
    index = json.loads(SEED_INDEX.read_text(encoding="utf-8"))
    libraries = [r["library"] for r in index["runs"].values()]          # `runs` is keyed by run id
    assert len(libraries) == 11 and libraries.count("not recorded") == 6
    assert sorted(x for x in libraries if x != "not recorded") == ["/tmp/j2-auto-lib", "/tmp/j2-live-library", "/tmp/j2-live-library-2",
                                                                    "/tmp/j2-rt-lib", "/tmp/j2-rt-lib"]


def test_p15_is_the_only_patch_of_a_seed_file_and_the_table_names_its_lines():
    seed = [(v, patches) for v, _, patches, _, _ in rows() if v.startswith("sutra_app/engine/seed/")]
    assert [v for v, patches in seed if patches != "-"] == ["sutra_app/engine/seed/library/index.json"]
    assert [patches for v, patches in seed if patches != "-"] == ["P15"]
    table = MD.read_text(encoding="utf-8").split("## Files")[0]
    row = next(line for line in table.splitlines() if line.startswith("| P15 |"))
    lines = re.findall(r"seed/library/index.json:(\d+)", row)
    assert len(lines) == 6
    text = SEED_INDEX.read_text(encoding="utf-8").splitlines()
    assert all('"library": "not recorded"' in text[int(n) - 1] for n in lines)


def test_the_seed_holds_what_sync_6_counts():
    """81 families and 107 versions (26 of them mock, 67 with `renamed_from` or `adapted_from`), 11 development runs and 4 run
    templates (sync 5: 32, 39, 8 and none)."""
    index = json.loads(SEED_INDEX.read_text(encoding="utf-8"))
    versions = sum(len(t["versions"]) for t in index["templates"])
    assert (len(index["templates"]), versions, len(index["runs"]), len(index["run_templates"])) == (81, 107, 11, 4)
    assert sorted(r["mock"] for r in index["runs"].values()) == [False] * 5 + [True] * 6
    assert sum(1 for t in index["templates"] for v in t["versions"] if v.get("renamed_from") or v.get("adapted_from")) == 67
    for row in index["run_templates"]:
        assert (ENGINE / "seed" / "library" / "run-templates" / row["id"] / "template.json").is_file()
        assert (ENGINE / "seed" / "library" / "run-templates" / row["id"] / "schema.json").is_file()
    assert sum(1 for t in index["templates"] for v in t["versions"] if v.get("mock") is True) == 26


def test_the_patch_line_ranges_point_at_real_lines():
    table = MD.read_text(encoding="utf-8").split("## Files")[0]
    for name, a, b in re.findall(r"(j2(?:_[a-z_]+)?\.py):(\d+)(?:-(\d+))?", table):
        lines = (ENGINE / name).read_text(encoding="utf-8").count("\n") + 1
        assert 1 <= int(a) <= (int(b) if b else int(a)) <= lines, (name, a, b)


@pytest.mark.skipif(not os.environ.get("SUTRA_J2_CHECKOUT"),
                    reason="SUTRA_J2_CHECKOUT is not set (an extraction of prototypes/j2 at the pinned commit)")
def test_the_tree_is_exactly_what_the_vendoring_script_derives_from_the_extraction():
    done = subprocess.run([sys.executable, str(REPO / "scripts" / "vendor_j2.py"), "--commit", PIN, "--check"], capture_output=True,
                          text=True, env={**os.environ, "PYTHONPATH": str(REPO)}, timeout=120)
    assert done.returncode == 0, done.stdout + done.stderr
    assert f"{FILES} files, ok" in done.stdout


def _fake_build(monkeypatch, edits):
    """build() over a tiny in-memory source: one role file, one artifacts file, the seed index, no code module."""
    module = vendor_module()
    files = {"agents/j2/identity.md": b"line one\nRun it after approval.\n", "artifacts/real_run.md": b"copied\n",
             "library/index.json": b"{}\n"}

    class Fake(module.Source):
        def __init__(self):
            self.commit, self.git = PIN, False

        def read(self, rel):
            return files.get(rel, b"")

        def tree(self, rel):
            return sorted(p for p in files if p.startswith(rel + "/"))

    for name, value in (("CODE", ()), ("ROLE_FILES", ("identity.md",)), ("REF_TOP", ()), ("REF_DOCS", ()), ("REF_TREES", ()),
                        ("EDITS", tuple(module.Edit(*e) for e in edits)), ("scrub_seed_index", lambda text: (text, [])),
                        ("TREES", (("artifacts", "sutra_app/engine/artifacts", ()),))):
        monkeypatch.setattr(module, name, value)
    return module, Fake()


def test_d452_a_data_edit_changes_the_vendored_file_and_names_its_patch(monkeypatch):
    module, src = _fake_build(monkeypatch, [("P46", "agents/j2/identity.md", "after approval", "once, unasked")])
    files, rows, ranges = module.build(src)
    assert files["sutra_app/engine/agents/j2/identity.md"] == b"line one\nRun it once, unasked.\n"
    row = next(r for r in rows if r[0] == "sutra_app/engine/agents/j2/identity.md")
    assert row[2] == "P46" and row[3] != row[4]
    assert ranges["P46"] == ["agents/j2/identity.md:2"]
    assert next(r for r in rows if r[0] == "sutra_app/engine/artifacts/real_run.md")[2] == ""


def test_d452_a_data_edit_for_a_file_that_is_not_vendored_stops_the_run(monkeypatch):
    module, src = _fake_build(monkeypatch, [("P46", "agents/j2/nosuch.md", "a", "b")])
    with pytest.raises(module.VendorError, match="not vendored"):
        module.build(src)


FR34 = ("RUN <code>", "RUN {code}", "Don't run", "Don't allow", "dry run", "on copies", "placeholder", "offline", "approval", "approved",
        "approves", "copies' paths", "refuses a build")


def test_d452_the_real_run_texts_promise_no_question_and_no_dry_run():
    """AC-25 (FR-31 to FR-34, review R1-1): the four vendored data files (the tools builder's prompt and the atom rules too), the prompt constants and runenv's docstring hold none of FR-34's
    phrases; VENDORED.md lists P46 for both data files with a vendored sha256 unlike J2's. (_real_run_note and the P33 prompt:
    test_engine_patches.py, test_p46_the_note_and_the_audit_prompt_promise_no_question.)"""
    from sutra_app.engine import j2
    # identity.md: its lines about running (J2's line 40 names "approval" as a process step a done-when item is not: unrelated)
    texts = {"identity.md": "\n".join(x for x in (ENGINE / "agents" / "j2" / "identity.md").read_text(encoding="utf-8").splitlines()
                                       if " run" in x.lower()),
             "real_run.md": (ENGINE / "artifacts" / "real_run.md").read_text(encoding="utf-8"),
             **{f: (ENGINE / "templates" / f).read_text(encoding="utf-8").replace("complete files, not placeholders", "")
                for f in ("builder.md", "atom_rules.md")},      # builder.md: "real, complete files, not placeholders" is unrelated
             "runenv": (ENGINE / "runenv.py").read_text(encoding="utf-8").split('"""')[1]
             .replace("`fix-real-run-approval`", ""),      # J2's branch name, where the module comes from
             **{k: getattr(j2, k) for k in ("REAL_RUN_EXPECT_RULE", "REAL_RUN_ENV_RULE", "REAL_RUN_NET_RULE", "SCRIPT_NET_RULE")}}
    for name, text in texts.items():
        for phrase in FR34:
            assert phrase.lower() not in text.lower(), (name, phrase)
    assert "code runs it once, when the rest is workable, and keeps a receipt" in texts["identity.md"]
    assert '"folder"' in texts["real_run.md"] and '"checks"' in texts["real_run.md"]
    assert "once, when the rest is workable" in texts["builder.md"]
    for vendored in ("sutra_app/engine/agents/j2/identity.md", "sutra_app/engine/artifacts/real_run.md",
                     "sutra_app/engine/templates/builder.md", "sutra_app/engine/templates/atom_rules.md"):
        row = next(r for r in rows() if r[0] == vendored)
        assert row[2] == ("P46,P48,P92" if vendored.endswith("real_run.md") else "P46") and row[3] != row[4], row      # P48 (D463): its folder sentence; P92 (D561): read-only when it runs
