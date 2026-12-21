"""template-library/1: the templates and run templates a library holds, read for the Library page and the shared library.

D785: no run makes or uses a template any more (the router, the generator, run templates and auto reuse went with the
default-off settings template_library, artifact_schema, run_templates and auto_reuse; the host's catalog step and the seed
library went too). What is left reads what a library already holds, checks a template that comes from the shared
library (D501) and stores it:
    GenericTemplate      read FROM templates/<artifact>/generic.json (generic_problems() and `python3 j2_template_lib.py`
                         check every file).
    SpecialisedTemplate  extends one generic ("<artifact>/<section>@generic/1"), keeps every required field of it.
    library/<artifact>/<section-slug>/<template-slug>/v<N>/{spec.json, model.py, schema.json, meta.json}, library/index.json
    library/run-templates/<id>/template.json
Versions are immutable: the same sha is the same version, any change is v<N+1>.

Python 3.9: Optional/List/Dict.
"""
import contextlib
import copy
import hashlib
import json
import os
from sutra_app import oslayer
from sutra_app.engine import j2_studio      # P136 (D614): written absolute, so P1's count of package-relative sibling imports (a baseline rule) stays as it was
import re
import sys
import tempfile
import time
from typing import Any, ClassVar, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

from . import j2_artifact_models as AM
from . import j2_rules
from . import j2_types
from .j2_artifact_models import FieldSpec, ObjectSpec

SCHEMA = "template-library/1"
HERE = os.path.dirname(os.path.abspath(__file__))
MAX_FIELDS = 25
SCALARS = ("string", "integer", "boolean")
NAME_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]*$")
OBJ_RE = re.compile(r"^[A-Z][A-Za-z0-9]*$")
TYPE_RE = AM.TYPE_RE
RULE_KEYS = {"rule", "name", "from", "path", "prefix", "target", "values", "anchor_path", "html_path",
             "required_target", "fail_text", "missing_text"}
RULE_NEEDS = {"ids_sequential": ("path", "prefix"), "ids_unique": ("path",), "ref_exists": ("path", "target"),
              "enum": ("path", "values"), "hex": ("path",), "css_safe": ("path",), "html_no_page_tags": ("path",),
              "anchor_selector": ("path",), "anchor_in_html": ("anchor_path", "html_path"), "not_empty": ("path",),
              "one_of_present": ("path",), "url_prefix": ("path", "prefix")}
SINGLE_PATH = {"ids_sequential", "ids_unique", "ref_exists", "enum", "hex", "anchor_selector", "url_prefix"}
NOT_RECORDED = "not recorded"


def artifacts():
    """Every artifact with a generic template, in artifacts/types.json order (the output types, and the style guide a
    form names)."""
    return tuple(j2_types.templated())


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", str(text or "").lower()).strip("-") or "template"


def sha_of(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()


# ---------------------------------------------------------------- the interface library's Template classes
class MadeBy(BaseModel):
    model_config = ConfigDict(extra="forbid")
    run: str
    workflow: str
    atom: str
    agent: str


class Context(BaseModel):
    model_config = ConfigDict(extra="forbid")
    business_type: str
    facts_used: List[str]
    fingerprint: str


class Template(BaseModel):
    """The base class: closed (extra="forbid"), and every write is checked (allowed types only, known rule types only,
    every rule path resolves to a field, identifier names without dunders, at most 25 fields)."""
    model_config = ConfigDict(extra="forbid")
    KIND: ClassVar[str] = ""
    name: str
    artifact: str
    section: str
    version: int = 1
    kind: Literal["generic", "specialised"]
    description: str = ""
    fields: List[FieldSpec]
    objects: List[ObjectSpec] = Field(default_factory=list)
    rules: List[Dict[str, Any]] = Field(default_factory=list)
    sha: str = ""

    @model_validator(mode="after")
    def _checked(self):
        bad = shape_problems(self)
        if bad:
            raise ValueError("; ".join(bad))
        return self

    def content(self):
        """What the sha covers: the template itself, not its version number or its provenance."""
        d = self.model_dump(exclude={"sha", "version", "made_by", "context", "used_by"}, exclude_none=False)
        return d

    def compute_sha(self):
        return sha_of(self.content())

    def ref(self):
        return f"{self.name}@{self.version}"


class GenericTemplate(Template):
    """The generic layer: one per (artifact, section), read from the artifact's generic.json."""
    KIND: ClassVar[str] = "generic"
    kind: Literal["generic"] = "generic"


class SpecialisedTemplate(Template):
    """A workflow's own template: extends one generic and keeps every required field of it."""
    KIND: ClassVar[str] = "specialised"
    kind: Literal["specialised"] = "specialised"
    extends: str
    made_by: MadeBy
    context: Context
    used_by: List[Dict[str, Any]] = Field(default_factory=list)

    @model_validator(mode="after")
    def _keeps_generic(self):
        want = generic_ref(self.artifact, self.section)
        if self.extends != want:
            raise ValueError(f"extends must be {want!r}, not {self.extends!r}")
        gen = generic(self.artifact, self.section)
        if gen is None:
            raise ValueError(f"there is no generic template for {self.artifact} {self.section!r}")
        bad = keeps_problems(gen, self)
        if bad:
            raise ValueError("; ".join(bad))
        return self


def generic_ref(artifact, section):
    return f"{artifact}/{slug(section)}@generic/{AM.VERSION}"


# ---------------------------------------------------------------- the checks (one list of reasons, never a raise)
def _objs(t):
    return {o.name: o for o in t.objects}


_parse_type = AM.parse_type


def _field_problems(where, fields, objs):
    out = []
    if len(fields) > MAX_FIELDS:
        out.append(f"{where} has {len(fields)} fields; at most {MAX_FIELDS} are allowed")
    seen = set()
    for f in fields:
        n = f.name
        if not NAME_RE.match(n) or "__" in n:
            out.append(f"{where}: field name {n!r} is not an identifier (letters, digits and _ only, no dunder)")
        if n in seen:
            out.append(f"{where}: field {n!r} appears twice")
        seen.add(n)
        kind, obj = _parse_type(f.type)
        if kind is None:
            out.append(f"{where}.{n}: type {f.type!r} is not allowed (string, integer, boolean, list[string], "
                       "list[<Object>] or <Object>)")
            continue
        if obj and obj not in objs:
            out.append(f"{where}.{n}: object type {obj!r} is not defined in the spec")
        if f.enum is not None:
            if kind not in ("string", "list_string"):
                out.append(f"{where}.{n}: an enum is allowed on string and list[string] only")
            elif not f.enum or any(not isinstance(v, str) or not v.strip() for v in f.enum):
                out.append(f"{where}.{n}: the enum must list non-empty strings")
            elif len(set(f.enum)) != len(f.enum):
                out.append(f"{where}.{n}: the enum repeats a value")
        if f.nullable and kind not in ("string", "obj"):
            out.append(f"{where}.{n}: only a string or an object may be nullable")
    return out


def _cycle(objs):
    """The name of an object that contains itself (the transport forbids recursion), or None."""
    def deps(name):
        return [_parse_type(f.type)[1] for f in objs[name].fields if _parse_type(f.type)[1]]
    state = {}

    def visit(n):
        if state.get(n) == 1:
            return n
        if state.get(n) == 2 or n not in objs:
            return None
        state[n] = 1
        for d in deps(n):
            hit = visit(d)
            if hit:
                return hit
        state[n] = 2
        return None
    for n in objs:
        hit = visit(n)
        if hit:
            return hit
    return None


def resolve(t, path):
    """None when a rule path resolves to a field of the template, else the reason. Paths: "a", "a.b" (a is an
    object), "a[].b" (a is a list of objects), "a[]", "a.*" (every value of the object a)."""
    objs = _objs(t)
    fields = {f.name: f for f in t.fields}
    parts = str(path or "").split(".")
    if not path or any(not p for p in parts):
        return f"rule path {path!r} is empty or malformed"
    for i, part in enumerate(parts):
        last = i == len(parts) - 1
        if part == "*":
            return None if last and i > 0 else f"rule path {path!r}: * must come last, after an object"
        star = part.endswith("[]")
        key = part[:-2] if star else part
        if fields is None or key not in fields:
            return f"rule path {path!r}: {key!r} is not a field of the template"
        kind, obj = _parse_type(fields[key].type)
        if star:
            if kind not in ("list_obj", "list_string"):
                return f"rule path {path!r}: {key!r} is not a list"
            fields = {f.name: f for f in objs[obj].fields} if kind == "list_obj" and obj in objs else None
        elif kind == "obj" and obj in objs:
            fields = {f.name: f for f in objs[obj].fields}
        else:
            fields = None
            if not last and parts[i + 1] != "*":
                return f"rule path {path!r}: {key!r} has no fields under it"
            if not last and kind != "obj":
                return f"rule path {path!r}: {key!r} is not an object"
    return None


def rule_problems(t, rules):
    out = []
    for n, r in enumerate(rules, 1):
        if not isinstance(r, dict):
            out.append(f"rule {n} is not an object")
            continue
        typ = r.get("rule")
        if typ not in j2_rules.RULE_TYPES:
            out.append(f"rule {n}: unknown rule type {typ!r} (known: {', '.join(sorted(j2_rules.RULE_TYPES))})")
            continue
        extra = set(r) - RULE_KEYS
        if extra:
            out.append(f"rule {n} ({typ}): unknown key(s) {', '.join(sorted(extra))}")
        if not str(r.get("name") or "").strip():
            out.append(f"rule {n} ({typ}): it needs a name a reader can read")
        for k in RULE_NEEDS[typ]:
            if r.get(k) in (None, "", []):
                out.append(f"rule {n} ({typ}): {k} is missing")
        if typ in SINGLE_PATH and not isinstance(r.get("path"), str):
            out.append(f"rule {n} ({typ}): path must be one path")
        if typ == "enum" and not (isinstance(r.get("values"), list) and all(isinstance(v, str) for v in r["values"])):
            out.append(f"rule {n} (enum): values must be a list of strings")
        if typ == "ref_exists" and str(r.get("target") or "").partition(".")[0] not in ("this",) + artifacts():
            out.append(f"rule {n} (ref_exists): target must start with this. or an artifact's name ("
                       + ", ".join(artifacts()) + ")")
        for key in ("path", "anchor_path", "html_path"):
            v = r.get(key)
            for p in (v if isinstance(v, list) else [v] if v else []):
                why = resolve(t, p) if isinstance(p, str) else f"rule path {p!r} is not a string"
                if why:
                    out.append(f"rule {n} ({typ}): {why}")
    return out


def shape_problems(t):
    objs = _objs(t)
    out = _field_problems("fields", t.fields, objs)
    names = [o.name for o in t.objects]
    for o in t.objects:
        if not OBJ_RE.match(o.name):
            out.append(f"object name {o.name!r} must be a CapWord identifier")
        out += _field_problems(o.name, o.fields, objs)
    if len(set(names)) != len(names):
        out.append("an object is defined twice")
    hit = _cycle(objs)
    if hit:
        out.append(f"object {hit!r} contains itself; recursion is not allowed")
    if not out:
        out += rule_problems(t, t.rules)
    if not str(t.name or "").strip():
        out.append("the template needs a name")
    return out


def _keeps_obj(gen_objs, sp_objs, gname, sname, where):
    """Every required field of a generic object is still in the specialised one, with a compatible type."""
    out = []
    g, s = gen_objs.get(gname), sp_objs.get(sname)
    if g is None or s is None:
        return [f"{where}: object {sname!r} is missing"]
    have = {f.name: f for f in s.fields}
    for gf in g.fields:
        out += _keep_field(gf, have.get(gf.name), gen_objs, sp_objs, f"{where}.{gf.name}")
    return out


def _keep_field(gf, sf, gen_objs, sp_objs, where):
    if not gf.required:
        if sf is None:
            return []
    if sf is None:
        return [f"{where}: the generic's required field {gf.name!r} is dropped"]
    if gf.required and not sf.required:
        return [f"{where}: required in the generic, so it stays required"]
    gk, go = _parse_type(gf.type)
    sk, so = _parse_type(sf.type)
    if gk != sk:
        return [f"{where}: type {sf.type!r} doesn't keep the generic's {gf.type!r}"]
    if gf.enum and (not sf.enum or not set(sf.enum) <= set(gf.enum)):
        return [f"{where}: the enum may only narrow the generic's ({', '.join(gf.enum)})"]
    if go:
        return _keeps_obj(gen_objs, sp_objs, go, so, where)
    return []


def keeps_problems(gen, sp):
    """A specialised template keeps every required field of its generic (it may narrow a string to an enum, add
    fields and rewrite descriptions)."""
    have = {f.name: f for f in sp.fields}
    out = []
    for gf in gen.fields:
        out += _keep_field(gf, have.get(gf.name), _objs(gen), _objs(sp), gf.name)
    return out


def refusal(data):
    """The reasons a spec is refused ([] when it passes every check)."""
    try:
        SpecialisedTemplate.model_validate(data)
        return []
    except Exception as e:
        return [re.sub(r"^section: (?:Value error, )?", "", x) for x in AM.errors_of(e)]


# ---------------------------------------------------------------- the generic layer, read from generic.json (the source)
DOCUMENT = AM.DOCUMENT      # agent-views/1: the document-level generic template (the whole document, not one section)
_GENERIC = {}               # id of a generic.json entry -> (the entry, its GenericTemplate)


def document_model(artifact):
    """The whole-document model when the artifact's generic.json has a document-level template, else None."""
    return AM.doc_model(artifact) if j2_types.preset_document(artifact) is not None else None


def generic_model(artifact, section):
    """The model of one generic template: a section's, or the whole document's for the section "Document"."""
    return document_model(artifact) if section == DOCUMENT else AM.section_models(artifact).get(section)


def document_render(artifact):
    """The human-readable template of a document: how its data renders to markdown, section by section (render_section),
    as the headings the parsers and conditions read."""
    model = document_model(artifact)
    file = j2_types.info(artifact)["file"] if artifact in j2_types.names() else f"{artifact}.md"
    return {"format": "markdown", "file": file, "title": f"# {model.template()}" if model else "",
            "sections": [{"heading": f"## {t['section']}", "template": t["name"], "fields": [f["name"] for f in t["fields"]]}
                         for t in j2_types.preset(artifact)],
            "from": "j2_artifact_models.render_section(kind, section, data), one section after the other, in this order"}


def generic(artifact, section):
    """The GenericTemplate of one section, read from its artifact's generic.json (None when there is none). The section
    "Document" is the whole document's template (agent-views/1), its objects taken from the sections."""
    artifact = str(artifact or "")
    entry = j2_types.preset_document(artifact) if section == DOCUMENT else j2_types.preset_section(artifact, section)
    if entry is None:
        return None
    hit = _GENERIC.get(id(entry))
    if hit is not None and hit[0] is entry:
        return hit[1]
    fields, objects = AM.entry_spec(artifact, entry)
    t = GenericTemplate(name=entry["name"], artifact=artifact, section=section, version=entry.get("version") or AM.VERSION,
                        description=entry.get("description") or "", fields=fields, objects=objects,
                        rules=[dict(r) for r in entry.get("rules") or []])
    t.sha = t.compute_sha()
    _GENERIC[id(entry)] = (entry, t)
    return t


def generic_sections(artifact):
    """Every generic section of an artifact, the Document last when its file has one."""
    return list(j2_types.preset_sections(artifact)) + ([DOCUMENT] if j2_types.preset_document(artifact) is not None else [])


# ---------------------------------------------------------------- the check: every generic.json is valid and builds
class RenderBlock(BaseModel):
    """One block of a section's "render": a line of its own fields, or one line per item of a list field."""
    model_config = ConfigDict(extra="forbid")
    text: Optional[str] = None
    each: Optional[str] = None
    line: Optional[str] = None
    head: Optional[str] = None
    unless: Optional[str] = None
    join: Optional[str] = None
    gap: bool = False
    after_body: bool = False


class OneOf(BaseModel):
    model_config = ConfigDict(extra="forbid")
    fields: List[str]
    message: str


class GenericEntry(BaseModel):
    """One template of a generic.json, as a person writes it: the fields and rules of a GenericTemplate, plus the
    model's name, the conditions it comes from, what a reply may leave out and how the data is rendered."""
    model_config = ConfigDict(extra="forbid")
    name: str
    artifact: str
    section: str
    version: int
    kind: Literal["generic"]
    description: str = ""
    model: Optional[str] = None
    conditions: List[str] = Field(default_factory=list)
    fact_fields: bool = False
    fields: List[FieldSpec]
    objects: Optional[List[ObjectSpec]] = None
    reply_optional: Optional[List[str]] = None
    requires_one_of: List[OneOf] = Field(default_factory=list)
    rules: List[Dict[str, Any]] = Field(default_factory=list)
    render: Optional[List[RenderBlock]] = None


class GenericFile(BaseModel):
    """templates/<artifact>/generic.json: the closed shape of the whole file."""
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    schema_: Literal["template-library/1"] = Field(alias="schema")
    artifact: str
    kind: Literal["generic"]
    version: int
    from_: str = Field(default="", alias="from")
    assumptions_section: bool = False      # code closes the document with "Assumptions to confirm" (j2.assemble_doc)
    templates: List[GenericEntry] = Field(min_length=1)


def _value_problem(t, spec, item_fields):
    """Why one {value} of a render line names nothing (None when it resolves). item_fields: the fields of the list's
    items for an "each" line ({} for a list of strings), None for a "text" line."""
    path, how, _ = AM.value_spec(spec)
    if how and how not in AM.FILTERS:
        return f"{{{spec}}}: unknown filter {how!r} (known: {', '.join(AM.FILTERS)})"
    if path in ("#", "_"):
        return None if item_fields is not None else f"{{{spec}}} only works in an \"each\" line"
    if item_fields is None:
        return resolve(t, path)
    return None if path.split(".")[0] in item_fields else f"{{{spec}}}: {path!r} is not a field of the list's items"


def render_problems(t, blocks):
    """Every reason a section's render blocks can't be written from its fields ([] when they can)."""
    out, objs, fields = [], _objs(t), {f.name: f for f in t.fields}
    for n, b in enumerate(blocks or [], 1):
        if (b.text is None) == (b.each is None) or (b.each is not None and b.line is None):
            out.append(f"render {n}: a block is either \"text\", or \"each\" with a \"line\"")
            continue
        item_fields = None
        if b.each is not None:
            kind, obj = _parse_type(fields[b.each].type) if b.each in fields else (None, None)
            if kind not in ("list_obj", "list_string"):
                out.append(f"render {n}: each {b.each!r} is not a list field of the template")
                continue
            item_fields = {f.name for f in objs[obj].fields} if kind == "list_obj" and obj in objs else set()
            if b.unless and b.unless not in item_fields:
                out.append(f"render {n}: unless {b.unless!r} is not a field of the list's items")
        try:
            parts = AM.line_parts(b.text if b.text is not None else b.line)
        except ValueError as e:
            out.append(f"render {n}: {e}")
            continue
        for kind, x in parts:
            for spec in ([x] if kind == "value" else [y for k, y in x if k == "value"] if kind == "maybe" else []):
                why = _value_problem(t, spec, item_fields)
                if why:
                    out.append(f"render {n}: {why}")
    return out


def _target_problem(artifact, rule):
    """Why a ref_exists rule's target names nothing (None when it resolves): "this.<path>" is a field of one of this
    artifact's sections, "<artifact>.<path>" a field of one of that artifact's."""
    where, _, path = str(rule.get("target") or "").partition(".")
    other = artifact if where == "this" else where
    if other not in artifacts():
        return f"target {rule.get('target')!r}: {where!r} is not this or an artifact with a template"
    for sec in j2_types.preset_sections(other):
        try:
            g = generic(other, sec)
        except Exception:      # a section that doesn't check is named under its own entry
            continue
        if g is not None and resolve(g, path) is None:
            return None
    return f"target {rule.get('target')!r}: no section of {other} has {path!r}"


def generic_problems(names=None):
    """Every reason a generic.json is not a valid source ([] when all are): each file follows the closed shape, names
    its own artifact, has unique sections, and every template passes the template checks (allowed types, rule paths
    that resolve, render lines that name its fields), builds its model and its transport schema, and its rules and
    render run. Checked for every artifact with a template, or the named ones."""
    out = []
    for a in (names or artifacts()):
        p = j2_types.template_path(a)
        where = os.path.relpath(p, HERE) if p.startswith(HERE) else p
        try:
            with open(p, encoding="utf-8") as f:
                raw = json.load(f)
        except (OSError, ValueError) as e:
            out.append(f"{where}: can't be read ({type(e).__name__}: {e})")
            continue
        try:
            doc = GenericFile.model_validate(raw)
        except Exception as e:
            out += [f"{where}: {x}" for x in AM.errors_of(e)]
            continue
        if doc.artifact != a:
            out.append(f"{where}: artifact is {doc.artifact!r}, but the file is {a}'s")
        secs = [t.section for t in doc.templates]
        if len(set(secs)) != len(secs):
            out.append(f"{where}: a section appears twice")
        if DOCUMENT in secs and secs[-1] != DOCUMENT:
            out.append(f"{where}: the {DOCUMENT} template comes last")
        if secs == [DOCUMENT]:
            out.append(f"{where}: it needs at least one section")
        for e in doc.templates:
            at = f"{where} {e.section!r}"
            if e.artifact != a or e.version != doc.version:
                out.append(f"{at}: artifact and version must be the file's ({a}, {doc.version})")
            if e.model is not None and not OBJ_RE.match(e.model):
                out.append(f"{at}: model {e.model!r} must be a CapWord identifier")
            try:
                t = generic(a, e.section)
                model = generic_model(a, e.section)
                AM.reply_schema(model, {})
            except Exception as err:      # the template checks (shape_problems) raise with every reason
                out += [f"{at}: {x}" for x in (AM.errors_of(err) if hasattr(err, "errors") else [f"{type(err).__name__}: {err}"])]
                continue
            known = {f.name for f in t.fields} | {f.name for o in t.objects for f in o.fields}
            for n in e.reply_optional or []:
                if n not in known:
                    out.append(f"{at}: reply_optional names {n!r}, which is not a field")
            for r in e.requires_one_of:
                out += [f"{at}: requires_one_of names {n!r}, which is not a field" for n in r.fields
                        if n not in {f.name for f in t.fields}]
            if e.section == DOCUMENT:
                if e.rules or e.render or e.conditions:
                    out.append(f"{at}: rules, render and conditions belong to the sections")
                continue
            out += [f"{at}: {x}" for x in render_problems(t, e.render)]
            for r in t.rules:
                if r.get("rule") == "ref_exists":
                    why = _target_problem(a, r)
                    if why:
                        out.append(f"{at}: rule {r.get('name')!r}: {why}")
            broke = [r["evidence"] for r in j2_rules.run_rules(a, e.section, {}, {}) if "could not run" in str(r["evidence"])
                     or "unknown rule type" in str(r["evidence"])]
            out += [f"{at}: {x}" for x in broke]
            try:
                AM.render_section(a, e.section, {})
            except Exception as err:
                out.append(f"{at}: render fails on empty data ({type(err).__name__}: {err})")
    return out


# ---------------------------------------------------------------- runtime: the class is built from spec.json
TemplateBase = AM.Artifact      # the base of every runtime class, generic or specialised
_attr = AM.attr
_field_args = AM.field_args


def class_name(t):
    return AM.class_name(t.name, t.version)


def _obj_order(t):
    return AM.obj_order(t.objects)


def build_model(t, label=None):
    """The runtime class of a template, from its spec with pydantic.create_model (kept by content). model.py is never
    imported for this. label: what the builder and the receipts call it instead of its own name (a run template's
    section template is named after the business it was first made for)."""
    if isinstance(t, dict):
        t = (SpecialisedTemplate if t.get("kind") == "specialised" else GenericTemplate).model_validate(t)
    label = label or f"{t.name} v{t.version}"
    return AM.build_class(class_name(t), label, t.section, t.fields, t.objects, optional=_optional_names(t), template=label)


def _optional_names(t):
    """The transport marks a field optional when a generic template of its artifact does (reply_optional, or the fields
    that are not required), or when the template added it as not required."""
    gen = generic(t.artifact, t.section)
    gnames = {f.name for f in gen.fields} | {f.name for o in gen.objects for f in o.fields} if gen else set()
    added = {f.name for f in t.fields if not f.required and f.name not in gnames}
    added |= {f.name for o in t.objects for f in o.fields if not f.required and f.name not in gnames}
    return set(AM.reply_optional(t.artifact)) | added


def transport(t):
    """schema.json: the draft-07 transport schema of a template (definitions, closed objects, nothing the transport
    forbids), from its runtime class."""
    if isinstance(t, dict):
        t = SpecialisedTemplate.model_validate(t)
    model = build_model(t)
    raw = json.loads(json.dumps(model.model_json_schema(by_alias=True)).replace("#/$defs/", "#/definitions/"))
    raw.pop("$schema", None)
    if "$defs" in raw:
        raw["definitions"] = raw.pop("$defs")
    return {"$schema": "http://json-schema.org/draft-07/schema#", **AM._clean(copy.deepcopy(raw), _optional_names(t))}


def validate(t, data):
    """(dict or None, [errors]): the template's runtime class, then the generic model on the generic fields (so the
    generic's shape - what its requires_one_of asks for - still holds)."""
    model = build_model(t)
    obj, errs = AM.validate(model, AM.normalise(model, data))
    if errs:
        return None, errs
    got = obj.model_dump(by_alias=True)
    gmodel = AM.section_models(t.artifact).get(t.section)
    if gmodel is not None:
        gnames = {(f.alias or n) for n, f in gmodel.model_fields.items()}
        _, gerrs = AM.validate(gmodel, AM.normalise(gmodel, {k: v for k, v in got.items() if k in gnames}))
        if gerrs:
            return None, gerrs
    return got, []


# ---------------------------------------------------------------- codegen: model.py, readable and deterministic
def _py_src_type(f):
    kind, obj = _parse_type(f.type)
    lit = lambda vals: "Literal[" + ", ".join(json.dumps(v, ensure_ascii=False) for v in vals) + "]"
    tp = {"string": lit(f.enum) if f.enum else "str", "integer": "int", "boolean": "bool",
          "list_string": f"List[{lit(f.enum)}]" if f.enum else "List[str]",
          "list_obj": f"List[{obj}]", "obj": obj}[kind]
    if f.nullable or (kind == "obj" and not f.required):
        tp = f"Optional[{tp}]"
    return tp


def _py_src_field(f):
    args = _field_args(f)
    parts = []
    if "default_factory" in args:
        parts.append("default_factory=list")
    elif "default" in args:
        parts.append("default=" + ("None" if args["default"] is None else repr(args["default"])))
    if "alias" in args:
        parts.append(f"alias={args['alias']!r}")
    parts.append("description=" + json.dumps(args["description"], ensure_ascii=False))
    return f"    {_attr(f.name)}: {_py_src_type(f)} = Field({', '.join(parts)})"


def codegen(t):
    """model.py: Python source generated from spec.json. For people and agents to read and reuse; J2 builds the class
    from spec.json at runtime and never imports this file."""
    if isinstance(t, dict):
        t = SpecialisedTemplate.model_validate(t)
    objs = _objs(t)
    head = [f"# GENERATED by j2_template_lib.codegen() from spec.json ({SCHEMA}). Do not edit: change spec.json.",
            f"# Template: {t.name} v{t.version} ({t.artifact} / {t.section}, {t.kind}"
            + (f", extends {t.extends}" if getattr(t, "extends", None) else "") + ")",
            f"# spec sha: {t.sha or t.compute_sha()}",
            "# J2 never imports or execs this file: at runtime the class is built from spec.json with",
            "# pydantic.create_model. It is here to read and to reuse.",
            "from typing import List, Literal, Optional  # noqa: F401", "",
            "from pydantic import BaseModel, ConfigDict, Field", "",
            "CONFIG = ConfigDict(extra=\"forbid\", str_strip_whitespace=True, populate_by_name=True)", ""]
    body = []
    for n in _obj_order(t):
        body += ["", f"class {n}(BaseModel):", "    model_config = CONFIG", ""]
        body += [_py_src_field(f) for f in objs[n].fields]
        body.append("")
    body += ["", f"class {class_name(t)}(BaseModel):", "    model_config = CONFIG", ""]
    body += [_py_src_field(f) for f in t.fields]
    body += ["", "", f"TEMPLATE = {class_name(t)}", ""]
    return "\n".join(head + body)


# ---------------------------------------------------------------- the library (library/ at the repo root)
def lib_dir():
    return os.environ.get("J2_LIBRARY_DIR") or os.path.join(HERE, "library")


def _write(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    text = obj if isinstance(obj, str) else json.dumps(obj, indent=2, ensure_ascii=False) + "\n"
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".tmp-")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    oslayer.replace(tmp, path)


def _read(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def index():
    return _read(os.path.join(lib_dir(), "index.json")) or {"schema": SCHEMA, "templates": []}


def _save_index(idx):
    idx["templates"].sort(key=lambda e: (e["artifact"], e["section"], e["slug"]))
    _write(os.path.join(lib_dir(), "index.json"), idx)


def vdir(artifact, section, tslug, version):
    return os.path.join(lib_dir(), artifact, slug(section), tslug, f"v{version}")


def _enums(t):
    out = {}
    for f in t.fields:
        if f.enum:
            out[f.name] = list(f.enum)
    for o in t.objects:
        for f in o.fields:
            if f.enum:
                out[f"{o.name}.{f.name}"] = list(f.enum)
    return out


FILES = ("spec.json", "model.py", "schema.json", "meta.json")


def load_dir(d):
    """(spec, meta, files) of one template folder (a library version, or a run's saved copy), or None."""
    spec = _read(os.path.join(d, "spec.json"))
    if not spec:
        return None
    files = {}
    for n in FILES:
        try:
            with open(os.path.join(d, n), encoding="utf-8") as f:
                files[n] = f.read()
        except OSError:
            files[n] = None
    return spec, _read(os.path.join(d, "meta.json")) or {}, files


def load(artifact, section_slug, tslug, version):
    """(spec, meta, files) of one stored library version, or None. A version that was moved into another family
    (move_versions: its row says renamed_from) opens where it is now, so an older reference still resolves."""
    got = load_dir(os.path.join(lib_dir(), artifact, section_slug, tslug, f"v{version}"))
    if got or tslug == "generic":
        return got
    now = moved_to(artifact, section_slug, tslug, version)
    return load_dir(os.path.join(lib_dir(), artifact, section_slug, now[0], f"v{now[1]}")) if now else None


def _old_ref(v):
    """(slug, version) a moved version had before (its renamed_from), or None."""
    name, _, n = str(v.get("renamed_from") or "").rpartition("@")
    return (slug(name), int(n)) if name and n.isdigit() else None


def moved_to(artifact, section_slug, tslug, version):
    """(slug, version) where the version once stored as tslug v<version> is now, or None."""
    try:
        version = int(version)
    except (TypeError, ValueError):
        return None
    for e in index()["templates"]:
        if e["artifact"] == artifact and e["section_slug"] == section_slug:
            for v in e["versions"]:
                if _old_ref(v) == (tslug, version):
                    return e["slug"], v["version"]
    return None


def _numbers_taken(idx, artifact, section, tslug):
    """Every version number a family has or had: its versions, and the ones moved out of it. A number is never used
    twice, so an old reference to a moved version can never mean a newer one."""
    here = {v["version"] for e in idx["templates"] if e["artifact"] == artifact and e["section"] == section
            and e["slug"] == tslug for v in e["versions"]}
    gone = {_old_ref(v)[1] for e in idx["templates"] if e["artifact"] == artifact and e["section"] == section
            for v in e["versions"] if (_old_ref(v) or ("",))[0] == tslug}
    return here | gone


# ---------------------------------------------------------------- a run's own copy of the templates it used
def run_tpl_rel(rec):
    """Where a run keeps its copy of one decision's template: templates/<artifact>/<section-slug>/<slug>@v<N>."""
    return "/".join(("templates", rec["artifact"], slug(rec["section"]), f"{slug(rec['template'])}@v{rec['version']}"))     # P12: a path in a record is POSIX on every system


def run_saved_dir(run_dir, rec):
    """The folder of a decision's saved copy when the run has one (its "saved" path, inside the run), else None."""
    rel = rec.get("saved")
    if not rel or not run_dir or os.path.isabs(rel) or ".." in re.split(r"[\\/]", rel):          # P12: either separator, on every system
        return None
    d = os.path.join(run_dir, rel)
    return d if os.path.isfile(os.path.join(d, "spec.json")) else None


def run_templates(run_dir):
    """GET /api/run-templates: the run's decisions, each with where its template can be read from now: "from this
    run" (its saved copy), "from library" (the library has that version), else "not recorded"."""
    rec = _read(os.path.join(run_dir, "templates.json")) if run_dir else None
    out = []
    for d in (rec or {}).get("decisions") or []:
        group = decision_group(d, run_dir)      # read here, where the run folder is known (a type only the run recorded)
        out.append({**d, "source": _source(run_dir, d), **({"group": group} if group else {})})
    return out


def type_data(name, run_dir=None):
    """What the library reads of a type, from data only: its entry in artifacts/types.json (an output type or a record,
    the local types included) with every field it leaves out taken from its form's entry, "{name}" filled in. A type
    types.json does not have is read from the run's own record of it (artifacts.json's row for that type). None when
    neither names it. No form or type name is compared anywhere: the fields say what the type is ("form", "output",
    "folder", "file", "label")."""
    d = {"types": j2_types.entries(), "forms": j2_types.forms()}      # D780: what this process declared, and the records
    e = next((t for t in d["types"] if t.get("name") == name), None)
    if e is None and run_dir:
        rows = (_read(os.path.join(run_dir, "artifacts.json")) or {}).get("rows") or []
        e = next((r for r in rows if isinstance(r, dict) and r.get("type") == name and r.get("kind") == "type"), None)
        e = {**e, "label": e.get("label") or e.get("name"), "name": name} if e else None
    if e is None and j2_types.NAME_RE.match(str(name or "")):      # D780: any well-formed name a run recorded is a deliverable
        e = j2_types.entry(name)
    if e is None:
        return None
    form = (d.get("forms") or {}).get(e.get("form"))
    out = {**(form if isinstance(form, dict) else {}), **e}
    return {k: (v.replace("{name}", str(name)) if isinstance(v, str) else v) for k, v in out.items()}


def decision_group(d, run_dir=None):
    """The group a routing decision is counted in: its type's "group" when the type data gives one, else its form's name
    as artifacts/types.json has it (type_data). Any type has one: a document, a page, a folder of files, an image.
    None for an artifact that is no type (a form's style guide for one)."""
    t = type_data(d.get("artifact"), run_dir)
    return (t.get("group") or t.get("form") or None) if t else None


def decision_scopes(decisions, run_dir=None):
    """The scope buttons of a run's Library tab, from type data: one per group its decisions fall in, in the order of
    types.json. A group with one type is labelled by that type's label; a group with several by its form's "label" when
    types.json gives one, else by the form's name. [{"key": the group, "label": ..., "types": [...]}]."""
    seen = {}
    for dec in decisions or []:
        g = decision_group(dec, run_dir)
        if g is not None:
            seen.setdefault(g, {})[dec.get("artifact")] = True
    order = [t.get("name") for t in j2_types.entries()]
    rank = lambda g: min([order.index(a) if a in order else len(order) for a in seen[g]])
    forms = j2_types.forms()
    out = []
    for g in sorted(seen, key=rank):
        kinds = list(seen[g])
        one = type_data(kinds[0], run_dir) if len(kinds) == 1 else None
        form = forms.get(g) if isinstance(forms.get(g), dict) else {}
        out.append({"key": g, "label": str((one or {}).get("label") or form.get("label") or g.replace("_", " ").capitalize()),
                    "types": kinds})
    return out


def decision_kind(d):
    """A routing decision's action as the page names it: the recorded "extended" is shown as "adapted"."""
    return {"extended": "adapted"}.get(d.get("action"), d.get("action"))


def reuse_rows(decisions, run_dir=None):
    """The decisions of a run started from a run template, each with the group and the kind the Library tab's filters
    read (decision_group, decision_kind)."""
    return [{**d, "group": d.get("group") or decision_group(d, run_dir), "kind_shown": decision_kind(d)} for d in decisions or []]


def reuse_counts(decisions, run_dir=None):
    """A run's routing decisions counted for the page: per group (decision_group: the type's form as types.json names
    it; an artifact that is no type, the style guide for one, is left out), how many were created, adapted (the recorded action
    "extended"), reused and generic, the total, and how many came from a run template (None when no decision says)."""
    out = {}
    for d in decisions or []:
        group = decision_group(d, run_dir)
        if group is None:
            continue
        g = out.setdefault(group, {"created": 0, "adapted": 0, "reused": 0, "generic": 0, "total": 0, "from_template": None})
        k = decision_kind(d)
        if k in ("created", "adapted", "reused", "generic"):
            g[k] += 1
        g["total"] += 1
        if "from_template" in d:
            g["from_template"] = (g["from_template"] or 0) + (1 if d["from_template"] is True else 0)
    return out


def run_template_use(run_dir):
    """What a run that started from a run template shows on its Library tab: the template (id, name, how many of its
    workflows were selected, the stages added beyond it), the counts (reuse_counts) and the template generator's AI
    calls in this run (template_calls.jsonl; no file, no call). None for a run without a run template.
    J2_AUTO_REUSE=1: a template the run picked itself has "auto": True and its "match"; a run that found no similar
    one is {"scratch": True, "best": the best-scoring template's name and score, or None} with the same counts."""
    rec = _read(os.path.join(run_dir, "templates.json")) if run_dir else None
    rt = (rec or {}).get("run_template")
    auto = (rec or {}).get("auto_reuse")
    calls = os.path.join(run_dir, "template_calls.jsonl") if run_dir else ""
    n = sum(1 for line in open(calls, encoding="utf-8") if line.strip()) if os.path.isfile(calls) else 0
    if not isinstance(rt, dict) or not rt.get("id"):
        if not isinstance(auto, dict) or not auto:
            return None
        best = (auto.get("scores") or [None])[0]
        return {"scratch": True, "best": {k: best.get(k) for k in ("id", "name", "score", "why_not") if k in best} if best else None,
                "threshold": auto.get("threshold"), "generator_calls": n, "counts": reuse_counts(rec.get("decisions"), run_dir),
                "scopes": decision_scopes(rec.get("decisions"), run_dir)}
    return {"id": rt["id"], "name": rt.get("name") or rt["id"], "selected": len(rt.get("selected") or []), "of": rt.get("of"),
            "added_stages": list(rt.get("added_stages") or []), "in_library": get_run_template(rt["id"]) is not None,
            **({"auto": True, "match": rt.get("match")} if rt.get("auto") else {}),
            "generator_calls": n, "counts": reuse_counts(rec.get("decisions"), run_dir),
            "scopes": decision_scopes(rec.get("decisions"), run_dir)}


def _source(run_dir, d):
    if run_saved_dir(run_dir, d):
        return "from this run"
    if d.get("kind") == "generic":
        return "from library" if generic(d.get("artifact"), d.get("section")) else "not recorded"
    if d.get("kind") == "run-template":      # a folder of files made from a run template: the run template is the source
        return "from library" if get_run_template(d.get("template")) else "not recorded"
    return "from library" if load(d["artifact"], slug(d["section"]), slug(d["template"]), d["version"]) else "not recorded"


def get(ref, artifact, section):
    """A stored SpecialisedTemplate by "name@version" (or by slug), with its used_by from meta.json; None if absent."""
    name, _, ver = str(ref or "").rpartition("@")
    if not name or not ver.lstrip("v").isdigit():
        return None
    for e in index()["templates"]:
        if e["artifact"] == artifact and e["section"] == section and (e["name"] == name or e["slug"] == slug(name)):
            v = next((x for x in e["versions"] if x["version"] == int(ver.lstrip("v"))), None)
            if not v:
                break
            got = load(artifact, slug(section), e["slug"], v["version"])
            if not got:
                return None
            spec, meta, _ = got
            return SpecialisedTemplate.model_validate({**spec, "used_by": meta.get("used_by") or []})
    now = moved_to(artifact, slug(section), slug(name), ver.lstrip("v"))      # moved into another family since: where it is now
    if now:
        got = load(artifact, slug(section), now[0], now[1])
        if got:
            return SpecialisedTemplate.model_validate({**got[0], "used_by": got[1].get("used_by") or []})
    return None


LOCK_WAIT_S = 30.0      # P10: the most a run waits for the library lock


class LibraryBusy(RuntimeError):
    """P10: another run held the library lock for LOCK_WAIT_S seconds. J2's router treats any error as 'use the generic
    template' (j2.py _route_template)."""


@contextlib.contextmanager
def _library_lock():
    """P10: one writer at a time, across processes: an exclusive lock on <library>/.lock around a whole read-modify-write of the index.
    J2 read the index, changed it and wrote it back with no lock, so two runs storing different templates could lose one
    entry. Waits at most LOCK_WAIT_S seconds, then raises LibraryBusy."""
    os.makedirs(lib_dir(), exist_ok=True)
    fd = os.open(os.path.join(lib_dir(), ".lock"), os.O_RDWR | oslayer.O_BINARY | os.O_CREAT, 0o600)
    try:
        deadline = time.monotonic() + LOCK_WAIT_S
        while not oslayer.try_lock(fd):
            if time.monotonic() >= deadline:
                raise LibraryBusy(f"the template library is locked by another run (waited {LOCK_WAIT_S:g} s)") from None
            time.sleep(0.05)
        try:
            yield
        finally:
            oslayer.unlock(fd)
    finally:
        os.close(fd)


def store(t, fingerprint=None):
    with _library_lock():       # P10
        return _store(t, fingerprint)


def _store(t, fingerprint=None):
    """Write a specialised template, checked again here: (template, version, created). The same sha is the same
    version (nothing written); any change is v<N+1>. Versions are immutable."""
    data = t.model_dump() if isinstance(t, BaseModel) else dict(t)
    data.pop("used_by", None)
    t = SpecialisedTemplate.model_validate({**data, "used_by": []})      # checked at every write
    sha = t.compute_sha()
    idx = index()
    tslug = slug(t.name)
    entry = next((e for e in idx["templates"] if e["artifact"] == t.artifact and e["section"] == t.section
                  and e["slug"] == tslug), None)
    if entry:
        same = next((v for v in entry["versions"] if v["sha"] == sha), None)
        if same:
            return get(f"{t.name}@{same['version']}", t.artifact, t.section), same["version"], False
        version = max(_numbers_taken(idx, t.artifact, t.section, tslug)) + 1
    else:
        version = max(_numbers_taken(idx, t.artifact, t.section, tslug) or {0}) + 1
        entry = {"artifact": t.artifact, "section": t.section, "section_slug": slug(t.section), "slug": tslug,
                 "name": t.name, "kind": "specialised", "extends": t.extends, "versions": []}
        idx["templates"].append(entry)
    t.version, t.sha = version, sha
    d = vdir(t.artifact, t.section, tslug, version)
    spec = t.model_dump(exclude={"used_by"})
    schema = transport(t)
    src = codegen(t)
    _write(os.path.join(d, "spec.json"), spec)
    _write(os.path.join(d, "schema.json"), schema)
    _write(os.path.join(d, "model.py"), src)
    meta = {"schema": SCHEMA, "name": t.name, "version": version, "sha": sha, "schema_sha": sha_of(schema),
            "model_sha": hashlib.sha256(src.encode("utf-8")).hexdigest(), "class": class_name(t),
            "created": time.strftime("%Y-%m-%dT%H:%M:%S"), "fingerprints": [t.context.fingerprint],
            "used_by": []}
    _write(os.path.join(d, "meta.json"), meta)
    entry["versions"].append(_version_row(t, meta))
    entry["description"] = t.description
    _save_index(idx)
    return t, version, True


def _version_row(t, meta):
    return {"version": t.version, "sha": t.sha, "schema_sha": meta["schema_sha"], "description": t.description,
            "fingerprints": list(meta.get("fingerprints") or []), "business_type": t.context.business_type,
            "facts": list(t.context.facts_used), "fields": [f.name for f in t.fields], "enums": _enums(t),
            "made_by": t.made_by.model_dump(), "used_by": list(meta.get("used_by") or [])}


# ---------------------------------------------------------------- the need: what a workflow's section must carry
SETTINGS_PATH = os.path.join(HERE, "templates", "library-settings.json")
_SETTINGS = {}


def settings():
    """templates/library-settings.json (library-settings/1): the word list, the fact shapes and the routing numbers
    the library works with. Read again only when the file changes; code holds none of them."""
    key = (os.path.getmtime(SETTINGS_PATH), os.path.getsize(SETTINGS_PATH))
    if _SETTINGS.get("key") != key:
        with open(SETTINGS_PATH, encoding="utf-8") as f:
            data = json.load(f)
        shapes = data["fact_shapes"]
        _SETTINGS.update(key=key, data=data, stop=set(data["stop_words"]),
                         facts=[(re.compile(x["pattern"], re.I), x) for x in data["fact_fields"]],
                         not_compared=re.compile(shapes["not_compared"]),
                         hard=re.compile("|".join(shapes["hard"].values())))
    return _SETTINGS["data"]






# ---------------------------------------------------------------- mock builder data, and the readable view
def rule_sentence(r):
    """A rule as a plain sentence (the Readable view)."""
    p = r.get("path")
    p = ", ".join(p) if isinstance(p, list) else str(p or r.get("anchor_path") or "")
    s = {"ids_sequential": f"{p} ids run {r.get('prefix')}1, {r.get('prefix')}2, ... in order, each once",
         "ids_unique": f"every id in {p} appears once",
         "ref_exists": f"every id named in {p} exists in {r.get('target')}",
         "enum": f"{p} is one of: {', '.join(r.get('values') or [])}",
         "hex": f"every value of {p} is a hex colour", "css_safe": f"{p} hold plain CSS only",
         "html_no_page_tags": f"{p} has no <html>, <head> or <body> tags",
         "anchor_selector": f"{p} is an id selector like #classes",
         "anchor_in_html": f"the anchor points at an element in {r.get('html_path')}",
         "not_empty": f"{p} must be given", "one_of_present": f"at least one of {p} is given",
         "url_prefix": f"{p} starts with {r.get('prefix')} (or is empty)"}.get(r.get("rule"), str(r.get("name")))
    return s[:1].upper() + s[1:] + "."


def library_view():
    """GET /api/library: every template grouped by artifact and section, the generic layer included."""
    groups = {}
    for a in artifacts():
        for sec in generic_sections(a):
            g = generic(a, sec)
            groups.setdefault(a, {})[sec] = {"generic": {"name": g.name, "version": g.version, "sha": g.sha,
                                                         "description": g.description,
                                                         "fields": [f.name for f in g.fields]},
                                             "templates": []}
    for e in index()["templates"]:
        slot = groups.setdefault(e["artifact"], {}).setdefault(e["section"], {"generic": None, "templates": []})
        slot["templates"].append(e)
    return {"schema": SCHEMA, "dir": os.path.relpath(lib_dir(), HERE) if lib_dir().startswith(HERE) else lib_dir(),
            "groups": groups}


def template_view(artifact, section_slug, tslug, version, run_dir=None):
    """GET /api/library/<artifact>/<section>/<slug>/v<N>: the four files with their shas, and the readable form.
    "generic" as the slug serves the generic template (generic.json's entry, its schema and a model listing). With a
    run_dir, the run's own saved copy comes first ("from this run"), then the library ("from library"); a template
    neither has is "not recorded"."""
    if run_dir:
        decs = (_read(os.path.join(run_dir, "templates.json")) or {}).get("decisions") or []
        mine = [d for d in decs if d.get("artifact") == artifact and slug(d.get("section")) == section_slug
                and (slug(d.get("template")) == tslug or (tslug == "generic" and d.get("kind") == "generic"))
                and (tslug == "generic" or d.get("version") == version)]
        for d in mine:
            sd = run_saved_dir(run_dir, d)
            if sd:
                spec, meta, files = load_dir(sd)
                cls = GenericTemplate if spec.get("kind") == "generic" else SpecialisedTemplate
                t = cls.model_validate({**spec, **({"used_by": meta.get("used_by") or []} if cls is SpecialisedTemplate
                                                   else {})})
                return {"template": spec, "meta": meta, "files": _with_sha(files), "readable": readable(t),
                        "source": "from this run", "saved": d.get("saved")}
        got = _library_view_of(artifact, section_slug, tslug, version)
        if got:
            return {**got, "source": "from library"}
        if mine:
            d = mine[-1]
            return {"template": {"name": d.get("template"), "version": d.get("version"), "artifact": artifact,
                                 "section": d.get("section"), "kind": d.get("kind")}, "meta": {}, "files": {},
                    "readable": None, "source": "not recorded", "saved": d.get("saved")}
        return None
    got = _library_view_of(artifact, section_slug, tslug, version)
    # "shelf": the same template as Shelf 2 shows it (structure only, with the outputs made from it)
    return {**got, "source": "from library", "shelf": template_skeleton(f"{artifact}/{section_slug}/{tslug}/v{version}")} if got else None


def _library_view_of(artifact, section_slug, tslug, version):
    if tslug == "generic":
        sec = next((s for s in generic_sections(artifact) if slug(s) == section_slug), None) if artifact in artifacts() else None
        if sec is None:
            return None
        t = generic(artifact, sec)
        gpath = j2_types.template_path(artifact)
        try:
            with open(gpath, encoding="utf-8") as f:
                gtext = f.read()
        except OSError:
            gtext = None
        schema = AM.transport_schema(generic_model(artifact, sec))
        stext = json.dumps(schema, indent=2, ensure_ascii=False) + "\n"
        spec = t.model_dump(exclude_none=True)
        files = {"generic.json": gtext, "spec.json": json.dumps(spec, indent=2, ensure_ascii=False) + "\n",
                 "model.py": codegen_generic(t), "schema.json": stext}
        rd = readable(t)
        if sec == DOCUMENT:      # the human-readable template too: how the document renders, section by section
            render = document_render(artifact)
            files["render.md"] = (f"{render['title']}\n\n" + "\n".join(f"{x['heading']}\n{x['template']}: {', '.join(x['fields'])}\n" for x in render["sections"])
                                  + f"\n<!-- {render['from']} -->\n")
            rd = {**rd, "render": render}
        return {"template": spec, "meta": {"used_by": [], "kind": "generic"}, "files": _with_sha(files), "readable": rd}
    got = load(artifact, section_slug, tslug, version)
    if not got:
        return None
    spec, meta, files = got
    t = SpecialisedTemplate.model_validate({**spec, "used_by": meta.get("used_by") or []})
    return {"template": spec, "meta": meta, "files": _with_sha(files), "readable": readable(t)}


def codegen_generic(t):
    """The generic template's model listing, from the same codegen (the runtime generic is built from the same entry)."""
    head = f"# The generic template is {generic_model(t.artifact, t.section).__name__}, built from templates/{t.artifact}/generic.json " \
           "when it is loaded; this listing is codegen() of its entry.\n"
    return head + codegen(t)


def run_example(run_dir, spec, tslug):
    """The data a run's builder sent for this template's section, when the run used this template (else None)."""
    rec = _read(os.path.join(run_dir, "templates.json")) or {}
    used = [d for d in rec.get("decisions") or [] if d.get("artifact") == spec.get("artifact")
            and d.get("section") == spec.get("section")
            and (slug(d.get("template")) == tslug or (tslug == "generic" and d.get("kind") == "generic"))
            and (tslug == "generic" or d.get("version") == spec.get("version"))]
    if not used:
        return None
    doc = _read(os.path.join(run_dir, f"{spec.get('artifact')}.json")) or {}
    data = (doc.get("sections") or {}).get(spec.get("section"))
    return {"workflow": used[-1].get("workflow"), "data": data} if data else None


def _with_sha(files):
    return {n: {"text": v, "sha": hashlib.sha256(v.encode("utf-8")).hexdigest() if v is not None else None}
            for n, v in files.items()}


def readable(t):
    objs = _objs(t)
    row = lambda f: {"name": f.name, "type": f.type, "required": f.required, "description": f.description,
                     "enum": f.enum or [], "nullable": f.nullable}
    gen = generic(t.artifact, t.section) if t.kind == "specialised" else None
    gnames = {f.name for f in gen.fields} if gen else None
    return {"name": t.name, "version": t.version, "kind": t.kind, "artifact": t.artifact, "section": t.section,
            "description": t.description, "extends": getattr(t, "extends", None),
            "fields": [{**row(f), "added": gnames is not None and f.name not in gnames} for f in t.fields],
            "objects": [{"name": o.name, "fields": [row(f) for f in o.fields]} for o in t.objects],
            "rules": ([{"sentence": rule_sentence(r), "from": r.get("from"), "own": False}
                       for r in (gen.rules if gen else [])]
                      + [{"sentence": rule_sentence(r), "from": r.get("from"), "own": t.kind == "specialised"}
                         for r in t.rules])}


# ---------------------------------------------------------------- the catalog: every run's templates, collected into library/
# python3 j2_template_lib.py --collect [--runs DIR]: every run with a templates.json gives its specialised template versions
# to the committed library (same spec sha = same version, the run added to used_by; a free number is kept; a taken number
# with another sha becomes the next free one, "renumbered_from" says where it came from), with provenance (made_by with its
# date, the business, live or mock) in meta.json and index.json, and a "runs" section in index.json so the library page
# can show every run without reading runs/. Nothing is overwritten or deleted.
RUN_ID = re.compile(r"^j2-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)")
ACTIONS = ("created", "extended", "reused", "generic")


def run_date(run_id):
    """The date and time in a run id (j2-20261103-184249 -> 2026-11-03 18:42:49), else "not recorded"."""
    m = RUN_ID.match(str(run_id or ""))
    return f"{m[1]}-{m[2]}-{m[3]} {m[4]}:{m[5]}:{m[6]}" if m else NOT_RECORDED


def run_facts(run_dir):
    """What a run recorded about itself: its business (goal.json), live or mock and the model (chat.jsonl's meta line),
    its date (its id). Missing records are "not recorded"."""
    rid = os.path.basename(run_dir.rstrip(os.sep))
    g = _read(os.path.join(run_dir, "goal.json")) or {}
    meta = {}
    try:
        with open(os.path.join(run_dir, "chat.jsonl"), encoding="utf-8") as f:
            first = json.loads(f.readline() or "{}")
        meta = first if first.get("meta") else {}
    except (OSError, ValueError):
        pass
    return {"run": rid, "date": run_date(rid), "business": j2_types.title_of(g) or NOT_RECORDED,      # D785: the one title reader
            "business_type": g.get("business_type") or NOT_RECORDED,
            "mock": bool(meta["mock"]) if "mock" in meta else NOT_RECORDED,
            "provider": meta.get("provider") or NOT_RECORDED, "model": meta.get("model") or NOT_RECORDED}


def catalog_view():
    """GET /api/catalog: the library page outside any run. From library/: the templates grouped by artifact and section
    (the generic layer included), every run that gave templates, newest first, and Shelf 2 ("shelf": the run templates
    and every type with its sections, as skeleton rows). From the runs folder: Shelf 1 ("artifacts": every whole
    artifact a saved run produced; none on a fresh clone)."""
    view = library_view()
    runs = index().get("runs") or {}
    rows = sorted(runs.values(), key=lambda r: r.get("date") or "", reverse=True)
    shelf = shelf_templates()      # the /library page's two shelves (shelf/1), from the same door: no route of their own
    return {"schema": SCHEMA, "dir": view["dir"], "run_templates": run_template_list(), "groups": view["groups"],
            "runs": rows, "artifacts": shelf_artifacts()["artifacts"],
            "shelf": {"schema": SHELF_SCHEMA, "run_templates": shelf["run_templates"], "types": shelf["types"]}}


# ---------------------------------------------------------------- run templates (run-template/1): one named template per finished run
# A run template bundles ALL the workflows of one finished run, so a new run starts from a name, not from single sections:
#     library/run-templates/<id>/{template.json, schema.json}, listed in library/index.json under "run_templates".
# It is made from the run's own records only (workflows.json, templates.json, goal.json and the stage goals): each workflow
# with its stage, its section and the section template its builder filled ("name@version", as the library holds it). The
# done-when texts keep their shape but not the business: every recorded fact is replaced by a slot (<studio name>), and
# facts_slots lists the slot names only. `python3 j2_template_lib.py --run-template <run_dir> --name "<name>"` builds one.
RUN_TEMPLATE_SCHEMA = "run-template/1"
RUN_TEMPLATE_DIR = "run-templates"
KEY_RE = re.compile(r"^W-\d+$")
EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
PHONE_RE = re.compile(r"\+?\d[\d ()-]{8,}\d")
PIN_RE = re.compile(r"\b\d{6}\b")
PLACE_RE = re.compile(r"\b(?:floor|street|road|lane|avenue|nagar|block|sector|building)\b", re.I)
DAY_TIME_RE = re.compile(r"\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\b.*\b\d{1,2}[:.]\d{2}\b", re.I)
ID_LIST_RE = re.compile(r"\(([A-Z])\d+(?:, [A-Z]\d+)*\)")
SLOT_RE = re.compile(r"<([a-z][a-z ]*)>")


class RunTemplateWorkflow(BaseModel):
    """One workflow of a run template. section_template is "name@version" as the library holds it (the generic layout's
    own name when the run's builder filled the generic one); covers are done-when texts with slots, never facts."""
    model_config = ConfigDict(extra="forbid")
    key: str
    name: str
    stage: str
    artifact: str
    section: str
    section_template: str
    section_template_kind: Literal["generic", "specialised", "not recorded"] = NOT_RECORDED
    depends_on: List[str] = Field(default_factory=list)
    covers: List[str] = Field(default_factory=list)
    made_from: str = ""      # the workflow's id in the run it was made from
    fix: bool = False        # it fixed an Audit finding of that run: not planned work, used again only if the finding comes back


class RunTemplate(BaseModel):
    """run-template/1: closed, checked at every write (keys W-1.., in order, each once; depends_on names earlier keys;
    every workflow's stage is one of stages; no slot is used that facts_slots does not list)."""
    model_config = ConfigDict(extra="forbid")
    schema_: str = Field(RUN_TEMPLATE_SCHEMA, alias="schema")
    id: str
    name: str
    description: str = ""
    business_type: str = NOT_RECORDED
    made_from_run: str
    mock: Any = NOT_RECORDED      # True (a mock run), False (a live run) or "not recorded"
    stages: List[str]
    workflows: List[RunTemplateWorkflow]
    facts_slots: List[str] = Field(default_factory=list)
    # stage -> what a stage whose output is a folder of files made: {"folder", "files": [paths inside it], "test"}.
    # Structure only (names of files, never their text). A stage whose output is one file has no entry.
    outputs: Dict[str, Dict[str, Any]] = Field(default_factory=dict)
    made_by: Dict[str, Any] = Field(default_factory=dict)
    used_by: List[Dict[str, Any]] = Field(default_factory=list)
    created: str = ""

    @model_validator(mode="after")
    def _checked(self):
        bad = []
        for stage, o in self.outputs.items():
            files = o.get("files")
            if stage not in self.stages or not isinstance(files, list) or not files \
                    or any(not isinstance(f, str) or not f or f.startswith(("/", "..")) or "/../" in f for f in files):
                bad.append(f"outputs[{stage!r}] must name a stage and list its files, as paths inside its folder")
        if self.id != slug(self.id) or not self.name.strip():
            bad.append("id must be a slug and name must be given")
        keys = [w.key for w in self.workflows]
        if keys != [f"W-{i}" for i in range(1, len(keys) + 1)]:
            bad.append("workflow keys must run W-1, W-2, ... in order")
        for i, w in enumerate(self.workflows):
            if w.stage not in self.stages:
                bad.append(f"{w.key}: stage {w.stage!r} is not one of the template's stages")
            late = [d for d in w.depends_on if d not in keys[:i]]
            if late:
                bad.append(f"{w.key}: depends_on {late} names no earlier workflow")
        order = [w.stage for w in self.workflows]
        if [s for i, s in enumerate(order) if i == 0 or order[i - 1] != s] != self.stages:
            bad.append("the workflows must be grouped by stage, in the order of stages")
        if self.mock not in (True, False, NOT_RECORDED):
            bad.append("mock must be true, false or \"not recorded\"")
        used = {m for w in self.workflows for t in [w.name] + w.covers for m in SLOT_RE.findall(t)}
        extra = sorted(used - set(self.facts_slots) - set(ID_SLOTS.values()))
        if extra:
            bad.append(f"slots used but not listed in facts_slots: {extra}")
        if bad:
            raise ValueError("; ".join(bad))
        return self


ID_SLOTS = {"R": "requirement ids", "C": "component ids", "G": "goal ids", "S": "section ids"}


def _noun(business_type):
    """The word a business is called by in a slot: the last word of its recorded type ("yoga studio" -> studio); a run
    that recorded no real type (a type name, "business") is a business."""
    w = re.findall(r"[a-z]+", str(business_type or "").lower())
    return w[-1] if w and w[-1] not in set(j2_types.names()) | {"business", "recorded", "document"} else "business"


def run_types(run_dir):
    """{type name: type_data} of every output type a run can have made: the types of artifacts/types.json, then the
    types only the run's own artifacts.json records."""
    names = list(j2_types.names())
    for r in (_read(os.path.join(run_dir, "artifacts.json")) or {}).get("rows") or []:
        if isinstance(r, dict) and r.get("kind") in ("type", None) and r.get("type") and r["type"] not in names:      # D780: no list to find it in
            names.append(r["type"])
    return {n: t for n in names for t in [type_data(n, run_dir)] if t}


def folder_of(t):
    """The folder a type's builder writes its files in, inside the run folder (the type data's "folder"), else None: a
    type with one is a folder of files, whatever it is called."""
    f = str((t or {}).get("folder") or "").strip().strip("/")
    return f if f and not f.startswith(".") and ".." not in f.split("/") else None


def folder_files(run_dir, folder):
    """The files of a run's output folder, as sorted paths inside it (hidden files and caches left out)."""
    root, out = os.path.join(run_dir, folder), []
    for d, dirs, files in os.walk(root):
        dirs[:] = sorted(x for x in dirs if not x.startswith((".", "__")))
        out += [os.path.relpath(os.path.join(d, f), root).replace(os.sep, "/") for f in files if not f.startswith(".")]
    return sorted(out)


def _library_ref(rid, d):
    """("name@version", kind) of a decision's template as the library holds it now: the version the catalog gave it
    (a collected run's ref, which may be renumbered), else the run's own number when the library has that version."""
    if d is None:
        return NOT_RECORDED, NOT_RECORDED
    if d.get("kind") == "generic":
        return f"{d.get('template')}@{d.get('version') or AM.VERSION}", "generic"
    row = ((index().get("runs") or {}).get(rid) or {}).get("decisions") or []
    hit = next((x for x in row if x.get("workflow") == d.get("workflow") and x.get("artifact") == d.get("artifact")
                and x.get("template") == d.get("template") and x.get("ref")), None)
    if hit:      # the catalog's own reference: the family (a moved version is in another one now) and the number it has there
        e = next((e for e in index()["templates"] if e["artifact"] == d.get("artifact") and e["slug"] == hit["ref"].get("slug")
                  and e["section_slug"] == hit["ref"].get("section_slug")), None)
        return f"{e['name'] if e else d.get('template')}@{hit['ref']['version']}", "specialised"
    return f"{d.get('template')}@{d.get('version')}", "specialised"




def run_template_dir(tid):
    return os.path.join(lib_dir(), RUN_TEMPLATE_DIR, slug(tid))


def _run_template_row(rt):
    return {"id": rt.id, "name": rt.name, "description": rt.description, "business_type": rt.business_type,
            "stages": list(rt.stages), "workflows": len(rt.workflows), "mock": rt.mock, "made_from_run": rt.made_from_run,
            "created": rt.created, "used_by": len(rt.used_by)}


def save_run_template(rt):
    """Write library/run-templates/<id>/template.json and schema.json, and list it in index.json ("run_templates").
    Built again from the same run under the same name, it keeps its created time and its used_by."""
    rt = RunTemplate.model_validate(rt.model_dump(by_alias=True) if isinstance(rt, BaseModel) else rt)
    old = get_run_template(rt.id)
    if old is not None:
        if old.made_from_run != rt.made_from_run:
            raise ValueError(f"a run template named {old.name!r} exists, made from {old.made_from_run}; choose another name")
        rt.created, rt.used_by = old.created, old.used_by
    d = run_template_dir(rt.id)
    _write(os.path.join(d, "template.json"), rt.model_dump(by_alias=True))
    _write(os.path.join(d, "schema.json"), RunTemplate.model_json_schema(by_alias=True))
    idx = index()
    idx["run_templates"] = sorted([r for r in idx.get("run_templates") or [] if r.get("id") != rt.id]
                                  + [_run_template_row(rt)], key=lambda r: r["name"].lower())
    _save_index(idx)
    return rt


def get_run_template(tid):
    """A stored RunTemplate by id (or by its name), or None."""
    tid = str(tid or "")
    row = next((r for r in index().get("run_templates") or [] if tid in (r.get("id"), r.get("name"))), None)
    data = _read(os.path.join(run_template_dir(row["id"] if row else tid), "template.json")) if (row or tid == slug(tid)) else None
    try:
        return RunTemplate.model_validate(data) if data else None
    except ValueError:
        return None


def run_template_list():
    """The names first: one row per run template (name, business type, stages, number of workflows, live or mock)."""
    return list(index().get("run_templates") or [])


def section_template_ref(w):
    """Where a run template's workflow's section template opens in the library ({artifact, section_slug, slug,
    version}), and whether the library has it; None for "not recorded"."""
    w = w if isinstance(w, dict) else w.model_dump()
    name, _, ver = str(w.get("section_template") or "").rpartition("@")
    if not name or not ver.isdigit() or w.get("section_template_kind") == NOT_RECORDED:
        return None
    if w["section_template_kind"] == "generic":
        return {"artifact": w["artifact"], "section_slug": slug(w["section"]), "slug": "generic", "version": 1,
                "in_library": generic(w["artifact"], w["section"]) is not None}
    return {"artifact": w["artifact"], "section_slug": slug(w["section"]), "slug": slug(name), "version": int(ver),
            "in_library": load(w["artifact"], slug(w["section"]), slug(name), int(ver)) is not None}


def run_template_view(tid):
    """GET /api/run-template?id=: one run template with, per workflow, where its section template opens."""
    rt = get_run_template(tid)
    if rt is None:
        return None
    out = rt.model_dump(by_alias=True)
    for w in out["workflows"]:
        w["ref"] = section_template_ref(w)
    out["stage_labels"] = {k: str((type_data(k) or {}).get("label") or k) for k in rt.stages}
    runs = index().get("runs") or {}      # a run that used it and was collected: its counts; otherwise not recorded
    out["used_by"] = [{**u, "counts": reuse_counts(runs[u["run"]].get("decisions")) if u.get("run") in runs else NOT_RECORDED,
                       **({"scopes": decision_scopes(runs[u["run"]].get("decisions"))} if u.get("run") in runs else {})}
                      for u in rt.used_by]
    out["shelf"] = run_template_skeleton(rt.id)      # the same run template as Shelf 2 shows it (structure only)
    return out


# ---------------------------------------------------------------- the Sutra library: two shelves (shelf/1)
# Shelf 1, Artifacts: one entry per WHOLE artifact a run produced, read from the local runs folder when the page asks
# (never copied into library/, never committed). Its sections nest inside it, each with the template it was made from.
# Shelf 2, Artifact templates: structure only. Run templates first, then every artifact type of artifacts/types.json
# with its sections, and under each section the generic skeleton, then the business variants as skeletons: every fact
# the maker run's charter recorded is replaced by a slot, so no business value is shown. Every template lists the
# outputs made from it (Shelf 1), and every artifact names the templates it was made from (Shelf 2).
# find_artifact(need) and find_template(need) give the reuse order: a finished artifact first, then a template.
SHELF_SCHEMA = "shelf/1"
SHELF_MAX_TEXT = 400_000      # the most text of one file a view carries


def runs_root(root=None):
    """The folder of saved runs: the one given, else J2_RUNS_DIR, else runs/ beside this file (as j2.py reads it)."""
    return root or os.environ.get("J2_RUNS_DIR") or os.path.join(HERE, "runs")


def _run_dirs(root=None):
    """Every saved run folder that recorded a charter or its workflows, newest first."""
    root = runs_root(root)
    names = sorted((n for n in os.listdir(root) if RUN_ID.match(n)), reverse=True) if os.path.isdir(root) else []
    return [os.path.join(root, n) for n in names
            if os.path.isfile(os.path.join(root, n, "goal.json")) or os.path.isfile(os.path.join(root, n, "workflows.json"))]


def _run_dir(rid, root=None):
    """A saved run's folder by its id (only a name a run id has, inside the runs folder), else None."""
    d = os.path.join(runs_root(root), str(rid or ""))
    return d if RUN_ID.match(str(rid or "")) and "/" not in str(rid) and os.path.isdir(d) else None


def _text(path):
    try:
        with open(path, encoding="utf-8") as f:
            return f.read(SHELF_MAX_TEXT + 1)
    except (OSError, UnicodeDecodeError):
        return None


# ---- slots: the charter's own facts, named by the charter field that holds them (no word or pattern decides a name)
def charter_slots(run_dir=None, extra=()):
    """[(value, slot name)] of one run's charter: every fact its goal.json and stage charters recorded, named by the
    field that holds it. A field the settings file lists under slots.named gives its own name ("site_name" ->
    <site name>); an entry of a list the settings file lists under slots.listed is named by the list and its place
    ("facts" -> <fact 3>). extra: more (value, slot) pairs, a template's own recorded business name for one. Values
    that record nothing (slots.skip, and no_business_type) are left out. The values never leave this function's
    callers as text: only the slot names are shown."""
    conf = settings()["slots"]
    said = lambda x: " ".join(str(x or "").lower().split())
    skip = {said(x) for x in conf["skip"] + settings()["no_business_type"]} | {said(n) for n in j2_types.names()}
    goals = []
    if run_dir and os.path.isdir(run_dir):
        goals.append(_read(os.path.join(run_dir, "goal.json")) or {})
        for n in sorted(os.listdir(run_dir)):
            if re.fullmatch(r"stage-[\w-]+\.json", n):
                goals.append((_read(os.path.join(run_dir, n)) or {}).get("goal") or {})
    out, seen = [], set()

    def add(value, slot):
        value = str(value or "").strip()
        if len(value) >= conf["min_length"] and said(value) not in seen and said(value) not in skip:
            seen.add(said(value))
            out.append((value, slot))
    for value, slot in extra or ():
        add(value, slot)
    for g in goals:
        for k in conf["named"]:
            if isinstance(g.get(k), str):
                add(g[k], k.replace("_", " "))
    place = {}
    for g in goals:
        for k in conf["listed"]:
            one = k[:-1] if k.endswith("s") else k
            for v in g.get(k) or []:
                if isinstance(v, str) and said(v) not in seen:
                    place[k] = place.get(k, 0) + 1
                    add(v, f"{one.replace('_', ' ')} {place[k]}")
    return out


def with_slots(text, slots):
    """A text with every charter value replaced by its slot, in one pass: the longest value first (a value inside
    another is not cut), whole values only (600 inside 1600 is left alone), whatever the case. A slot already in the
    text (<site name>) is left as it is, so a value is never replaced inside a slot's own name."""
    t = str(text or "")
    by = {}
    for value, slot in slots:
        by.setdefault(value.lower(), slot)      # the first name a value was given holds
    if not by or not t:
        return t
    values = sorted(by, key=lambda v: -len(v))
    rx = re.compile(r"<[A-Za-z0-9 ]+>|(?<![A-Za-z0-9])(?:" + "|".join(re.escape(v) for v in values) + r")(?![A-Za-z0-9])", re.I)
    return rx.sub(lambda m: m.group(0) if m.group(0).startswith("<") else f"<{by[m.group(0).lower()]}>", t)


def _structure_words():
    """The text of the generic layer (every templates/<type>/generic.json template, lower case): the words the
    structure itself is written in. A charter value that is one of them ("name", "email": a form's field names a
    charter listed) is structure, not a business value, and stays readable on the templates shelf."""
    return json.dumps([generic(a, sec).model_dump() for a in artifacts() for sec in generic_sections(a)], ensure_ascii=False).lower()


def _business_only(slots, structure=None):
    """slots without the values the generic layer itself uses (_structure_words)."""
    text = _structure_words() if structure is None else structure
    return [(v, s) for v, s in slots
            if not re.search(r"(?<![a-z0-9])" + re.escape(v.lower()) + r"(?![a-z0-9])", text)]


_SLOTS = {}


def _all_slots(root=None):
    """Every business value any run's charter or any stored version recorded, for the text of a template another
    run made (an adapted_from, a description carried over): [(value, slot)]. A named field keeps its name
    (<site name>); a listed fact is <fact>, not numbered, since the number is the maker run's own. Read again only when
    a run folder or the library index changed."""
    dirs = _run_dirs(root)
    stamp = lambda p: os.path.getmtime(p) if os.path.exists(p) else None
    key = (runs_root(root), lib_dir(), stamp(os.path.join(lib_dir(), "index.json")), tuple((d, stamp(os.path.join(d, "goal.json"))) for d in dirs))
    if _SLOTS.get("key") == key:
        return list(_SLOTS["rows"])
    out, seen = [], set()
    first = settings()["slots"]["named"][0].replace("_", " ")
    rows = [(d, ()) for d in dirs] + [(None, [((r.get("business") or ""), first)]) for r in (index().get("runs") or {}).values()]
    rows += [(None, [((v.get("business") or {}).get("name"), first)] + [(f, "fact") for f in v.get("facts") or []])
             for e in index()["templates"] for v in e["versions"]]
    for d, extra in rows:
        for value, slot in charter_slots(d, extra):
            if value.lower() not in seen:
                seen.add(value.lower())
                out.append((value, re.sub(r" \d+$", "", slot)))
    out = _business_only(out)
    _SLOTS.update(key=key, rows=out)
    return list(out)


def _maker_slots(meta, spec, root=None):
    """The slots of the run that made a template version: that run's charter when its folder is here, the business
    name the library recorded with the version, and the charter facts the version itself records (facts_used)."""
    rid = ((meta or {}).get("made_by") or (spec or {}).get("made_by") or {}).get("run")
    biz = ((meta or {}).get("business") or {}).get("name")
    first = settings()["slots"]["named"][0].replace("_", " ")
    own = charter_slots(_run_dir(rid, root), [(biz, first)] if biz else ())
    have = {v.lower() for v, _ in own}
    more = [f for f in ((spec or {}).get("context") or {}).get("facts_used") or [] if isinstance(f, str) and f.lower() not in have]
    return _business_only(own + [(f, "fact") for f in more if len(f.strip()) >= settings()["slots"]["min_length"]])


def skeleton(spec, slots):
    """A template's structure with no business value in it: its fields, objects and rules as they are; its name and
    every description with the charter's values replaced by slots; every enum (a list of values a business gave)
    replaced by one slot named for its field; the facts it was made from as a count only."""
    fix = lambda x: with_slots(x, slots)
    slot_of = lambda name: f"<{str(name).replace('_', ' ')}>"

    def field(f):
        out = {k: f[k] for k in ("name", "type", "required", "nullable") if k in f}
        out["description"] = fix(f.get("description"))
        if f.get("enum"):
            out["enum"] = [slot_of(f.get("name"))]
        return out

    def rule(r):
        r = dict(r)
        if "values" in r:
            r["values"] = [slot_of(r.get("path") or r.get("name") or "values")]
        return {k: (fix(v) if isinstance(v, str) and k in ("name", "from") else v) for k, v in r.items()}
    facts = (spec.get("context") or {}).get("facts_used") or []
    return {"name": fix(spec.get("name")), "version": spec.get("version"), "kind": spec.get("kind"),
            "artifact": spec.get("artifact"), "section": spec.get("section"),
            **({"extends": spec["extends"]} if spec.get("extends") else {}),
            "description": fix(spec.get("description")),
            "fields": [field(f) for f in spec.get("fields") or []],
            "objects": [{"name": o.get("name"), "fields": [field(f) for f in o.get("fields") or []]} for o in spec.get("objects") or []],
            "rules": [rule(r) for r in spec.get("rules") or []],
            **({"facts": f"<{len(facts)} facts of the business>"} if spec.get("kind") == "specialised" else {})}


# ---- Shelf 1: whole artifacts, from the runs folder
def template_key(artifact, section, name=None, version=1):
    """How both shelves name one template: "<artifact>/<section slug>/<template slug>/v<N>" ("generic" for the generic
    one), the same path the library opens it by."""
    return f"{artifact}/{slug(section)}/{slug(name) if name else 'generic'}/v{version if name else 1}"


def _decision_template(rid, k, d):
    """{name, version, kind, key, in_library} of the template a routing decision filled, as the library holds it now
    (a renumbered or moved version resolves to where it is)."""
    sec = d.get("section")
    if d.get("kind") == "generic" or not d.get("template"):
        g = generic(k, sec)
        return {"name": g.name if g else d.get("template") or NOT_RECORDED, "version": 1, "kind": "generic",
                "key": template_key(k, sec), "in_library": g is not None}
    ref, _ = _library_ref(rid, d)
    name, _, ver = ref.rpartition("@")
    ver = int(ver) if str(ver).isdigit() else d.get("version")
    now = moved_to(k, slug(sec), slug(name), ver)
    tslug, ver = now if now else (slug(name), ver)
    e = next((e for e in index()["templates"] if e["artifact"] == k and e["section_slug"] == slug(sec) and e["slug"] == tslug), None)
    here = bool(e) and any(int(v["version"]) == int(ver) for v in e["versions"])
    return {"name": e["name"] if e else name, "version": ver, "kind": "specialised",
            "key": f"{k}/{slug(sec)}/{tslug}/v{ver}", "in_library": here}


def _repeats(k):
    """True for a type whose template has one section template, filled once per workflow (no whole-artifact one)."""
    try:
        return len(j2_types.preset_sections(k)) == 1 and j2_types.preset_document(k) is None
    except (OSError, ValueError, KeyError):
        return False


def run_artifacts(run_dir):
    """The whole artifacts one run produced: one entry per output type whose file (or folder of files) is in the run
    folder, with the run's business and date, its checks, the template the whole artifact was made from and, nested,
    its sections, each with the template its builder filled."""
    run_dir = os.path.abspath(run_dir).rstrip(os.sep)
    rid = os.path.basename(run_dir)
    facts = run_facts(run_dir)
    rec = _read(os.path.join(run_dir, "templates.json")) or {}
    decs = rec.get("decisions") or []
    wfs = _read(os.path.join(run_dir, "workflows.json")) or []
    names = {str(w.get("id")): str(w.get("name") or "") for w in wfs if isinstance(w, dict)}
    summary = _read(os.path.join(run_dir, "summary.json")) or {}
    rows = {r.get("type"): r for r in (_read(os.path.join(run_dir, "artifacts.json")) or {}).get("rows") or [] if isinstance(r, dict)}
    rt = rec.get("run_template") if isinstance(rec.get("run_template"), dict) else None
    rt_lib = get_run_template(rt["id"]) if rt and rt.get("id") else None
    out = []
    for k, t in run_types(run_dir).items():
        folder = folder_of(t)
        files = folder_files(run_dir, folder) if folder else []
        file = str(t.get("file") or "")
        if not (files if folder else file and "*" not in file and os.path.isfile(os.path.join(run_dir, file))):
            continue
        known = k in artifacts() and (k in j2_types.HOST or (k == j2_types.LEGACY_PAGE and j2_types.legacy_page(run_dir)))      # D785: never a declared name
        secs, seen = [], {}
        for d in decs:
            if d.get("artifact") != k or d.get("kind") == "run-template":
                continue
            key = (d.get("section"), d.get("workflow")) if known and _repeats(k) else (d.get("section"),)
            row = {"section": d.get("section"), "workflow": d.get("workflow"), "label": names.get(str(d.get("workflow")), ""),
                   "action": decision_kind(d), "template": _decision_template(rid, k, d)}
            if key in seen:
                secs[seen[key]] = row      # a later decision for the same section (a revision): the one that held
            else:
                seen[key] = len(secs)
                secs.append(row)
        if not secs and known:      # a run that recorded no routing: the sections its data file holds, from the generic layout
            data = (_read(os.path.join(run_dir, f"{k}.json")) or {}).get("sections") or {}
            for sec in generic_sections(k):
                if sec in data and sec != DOCUMENT:
                    secs.append({"section": sec, "workflow": None, "label": "", "action": "generic",
                                 "template": _decision_template(rid, k, {"section": sec, "kind": "generic"})})
        whole = None
        if known and DOCUMENT in generic_sections(k):
            whole = _decision_template(rid, k, {"section": DOCUMENT, "kind": "generic"})
        elif known and _repeats(k):
            whole = _decision_template(rid, k, {"section": generic_sections(k)[0], "kind": "generic"})
        from_rt = None
        if rt_lib is not None and k in rt_lib.stages:
            from_rt = {"id": rt_lib.id, "name": rt_lib.name, "key": f"rt/{rt_lib.id}", "auto": bool(rt.get("auto"))}
        mine = [w for w in wfs if isinstance(w, dict) and str(w.get("id")) in set(map(str, (rows.get(k) or {}).get("workflows") or []))]
        checks = {"workflows": {"done": sum(1 for w in mine if w.get("status") == "done" and not j2_studio.flagged(w, mine)), "of": len(mine)} if mine else NOT_RECORDED}      # P136 (D614)
        if summary.get("output_type") == k:
            for name in ("conditions", "necessary_conditions"):
                c = summary.get(name)
                if isinstance(c, dict) and "met" in c and "total" in c:
                    checks["conditions"] = {"met": c["met"], "of": c["total"]}
                    break
            dw = summary.get("done_when")
            if isinstance(dw, list) and dw:
                checks["done_when"] = {"passed": sum(1 for x in dw if isinstance(x, dict) and (x.get("pass") is True or str(x.get("verdict")).upper() == "PASS")), "of": len(dw)}
        valid = (_read(os.path.join(run_dir, f"{k}.json")) or {}).get("valid") if not folder else None
        if isinstance(valid, bool):
            checks["data_valid"] = valid
        data_file = f"{k}.json" if not folder and os.path.isfile(os.path.join(run_dir, f"{k}.json")) else file if file.endswith(".json") else None
        listing = {"folder": folder, "files": [{"path": f, "bytes": os.path.getsize(os.path.join(run_dir, folder, f)),
                                                 "sha256": hashlib.sha256(open(os.path.join(run_dir, folder, f), "rb").read()).hexdigest()} for f in files]} if folder else None
        out.append({"id": f"{rid}/{k}", "run": rid, "type": k, "label": str(t.get("label") or k), "tag": str(t.get("tag") or ""),
                    "data_file": data_file, "listing": listing,
                    "business": facts["business"], "business_type": facts["business_type"], "date": facts["date"], "mock": facts["mock"],
                    "status": summary.get("status") or NOT_RECORDED, "checks": checks,
                    "file": (folder + "/") if folder else file, "files": files, "preview": t.get("preview") or ("folder" if folder else None),
                    "made_from": whole, "run_template": from_rt, "sections": secs})
    return out


_ARTS = {}


def _all_artifacts(root=None):
    """Every run's whole artifacts, read again only when a run folder, the library index or the types file changed."""
    dirs = _run_dirs(root)
    stamp = lambda p: os.path.getmtime(p) if os.path.exists(p) else None
    key = (runs_root(root), lib_dir(), stamp(os.path.join(lib_dir(), "index.json")), tuple(j2_types.names()),
           tuple((d, stamp(d), stamp(os.path.join(d, "templates.json")), stamp(os.path.join(d, "summary.json"))) for d in dirs))
    if _ARTS.get("key") != key:
        _ARTS.update(key=key, rows=[a for d in dirs for a in run_artifacts(d)])
    return [dict(a) for a in _ARTS["rows"]]


def outputs_by_template(arts):
    """{template key: [the artifacts made from it]}: the whole artifact for its own template and its run template, and
    each section for the template its builder filled. Shelf 2's "Outputs made from this template"."""
    out = {}
    for a in arts:
        base = {"id": a["id"], "run": a["run"], "type": a["type"], "label": a["label"]}
        for key in [x["key"] for x in (a["made_from"], a["run_template"]) if x]:
            out.setdefault(key, []).append(base)
        for s in a["sections"]:
            out.setdefault(s["template"]["key"], []).append({**base, "section": s["section"], **({"workflow": s["workflow"]} if s.get("workflow") else {})})
    return out


def shelf_artifacts(run=None, root=None):
    """Shelf 1: every whole artifact of every saved run, newest run first. run: the entries of that run are marked."""
    arts = _all_artifacts(root)
    for a in arts:
        a["highlight"] = bool(run) and a["run"] == run
    return {"schema": SHELF_SCHEMA, "shelf": "artifacts", "run": run or None, "runs_dir": os.path.basename(runs_root(root).rstrip(os.sep)),
            "artifacts": arts}


# ---- Shelf 2: artifact templates, structure only
def shelf_templates(run=None, root=None):
    """Shelf 2: the run templates, then every artifact type with its sections; under each section the generic template
    first, then the business variants, their names with slots in place of the business. Each row has how many outputs
    were made from it. run: what that run made ("made") or filled ("used") is marked."""
    arts = _all_artifacts(root)
    made_from = outputs_by_template(arts)
    everyone = _all_slots(root)
    used = {s["template"]["key"] for a in arts if run and a["run"] == run for s in a["sections"]} \
        | {x["key"] for a in arts if run and a["run"] == run for x in (a["made_from"], a["run_template"]) if x}
    mark = lambda key, maker=None: "made" if run and maker == run else "used" if key in used else None
    slots_of = {}

    def slots(rid, biz):
        if (rid, biz) not in slots_of:
            slots_of[(rid, biz)] = charter_slots(_run_dir(rid, root), [(biz, settings()["slots"]["named"][0].replace("_", " "))] if biz else ()) + everyone
        return slots_of[(rid, biz)]
    types = []
    for a in artifacts():
        t = type_data(a) or {}
        secs = []
        for sec in generic_sections(a):
            g = generic(a, sec)
            gkey = template_key(a, sec)
            variants = []
            for e in index()["templates"]:
                if e["artifact"] != a or e["section"] != sec:
                    continue
                for v in e["versions"]:
                    rid = (v.get("made_by") or {}).get("run")
                    key = f"{a}/{slug(sec)}/{e['slug']}/v{v['version']}"
                    variants.append({"key": key, "name": with_slots(e["name"], slots(rid, (v.get("business") or {}).get("name"))),
                                     "version": v["version"], "mock": v.get("mock", NOT_RECORDED), "made_by_run": rid,
                                     "fields": len(v.get("fields") or []), "outputs": len(made_from.get(key) or []),
                                     "highlight": mark(key, rid)})
            secs.append({"section": sec, "whole": sec == DOCUMENT,
                         "generic": {"key": gkey, "name": g.name, "version": 1, "fields": len(g.fields),
                                     "outputs": len(made_from.get(gkey) or []), "highlight": mark(gkey)},
                         "variants": variants})
        types.append({"type": a, "label": str(t.get("label") or a.replace("_", " ").capitalize()), "tag": str(t.get("tag") or ""),
                      "is_type": bool(t), "sections": secs})
    rts = []
    for r in run_template_list():
        key = f"rt/{r['id']}"
        s = slots(r.get("made_from_run"), None)
        rts.append({"id": r["id"], "key": key, "name": with_slots(r["name"], s), "stages": r.get("stages") or [],
                    "workflows": r.get("workflows"), "mock": r.get("mock"), "made_from_run": r.get("made_from_run"),
                    "outputs": len(made_from.get(key) or []), "highlight": mark(key, r.get("made_from_run"))})
    return {"schema": SHELF_SCHEMA, "shelf": "templates", "run": run or None, "run_templates": rts, "types": types}


def template_skeleton(key, root=None):
    """One section template of Shelf 2 with its three views, structure only. Summary: what it is, the run that made it,
    and the outputs made from it (Shelf 1). Agent-readable: its skeleton as JSON. Human-readable: its fields, objects
    and rules as a person reads them, from the same skeleton."""
    parts = str(key or "").split("/")
    if len(parts) != 4 or not re.fullmatch(r"v\d+", parts[3]):
        return None
    a, sslug, tslug, version = parts[0], parts[1], parts[2], int(parts[3][1:])
    got = _library_view_of(a, sslug, tslug, version) if a in artifacts() else None
    if not got:
        return None
    spec, meta = got["template"], got["meta"] or {}
    now = f"{a}/{sslug}/{slug(spec['name']) if spec.get('kind') == 'specialised' else 'generic'}/v{spec.get('version') if spec.get('kind') == 'specialised' else 1}"
    everyone = _all_slots(root)
    slots = (_maker_slots(meta, spec, root) + everyone) if spec.get("kind") == "specialised" else []
    sk = skeleton(spec, slots)
    link = lambda ref: None if not ref else {"name": with_slots(str(ref).rpartition("@")[0], everyone), "version": str(ref).rpartition("@")[2],
                                             "key": f"{a}/{sslug}/{slug(str(ref).rpartition('@')[0])}/v{str(ref).rpartition('@')[2]}"}
    outs = outputs_by_template(_all_artifacts(root)).get(now) or []
    mb = meta.get("made_by") or spec.get("made_by") or {}
    summary = {"key": now, "name": sk["name"], "version": sk["version"], "kind": sk["kind"], "artifact": a, "section": spec.get("section"),
               "extends": spec.get("extends"), "generic_key": template_key(a, spec.get("section")),
               "made_by": {k: mb.get(k) for k in ("run", "workflow", "date") if mb.get(k)} if sk["kind"] == "specialised" else None,
               "mock": meta.get("mock", NOT_RECORDED) if sk["kind"] == "specialised" else None,
               "adapted_from": link(meta.get("adapted_from")), "fields": len(sk["fields"]), "outputs": outs}
    return {"schema": SHELF_SCHEMA, "summary": summary, "agent": [{"name": "skeleton.json", "text": json.dumps(sk, indent=2, ensure_ascii=False)}],
            "human": {"format": "fields", "skeleton": sk}}


def run_template_skeleton(tid, root=None):
    """One run template of Shelf 2 with its three views. Summary: the whole bundle (its stages and workflows, as the
    run template pane shows them) and the outputs made from it. Agent-readable: its skeleton as JSON (no business name,
    no use list). Human-readable: stage by stage, each workflow with what it covers, in slots."""
    rt = get_run_template(tid)
    if rt is None:
        return None
    slots = charter_slots(_run_dir(rt.made_from_run, root)) + _all_slots(root)
    fix = lambda x: with_slots(x, slots)
    ref = lambda w: section_template_ref(w)
    wfs = [{"key": w.key, "name": fix(w.name), "stage": w.stage, "section": w.section,
            "section_template": fix(w.section_template), "section_template_kind": w.section_template_kind,
            "template_key": (lambda r: f"{r['artifact']}/{r['section_slug']}/{r['slug']}/v{r['version']}" if r else None)(ref(w)),
            "depends_on": list(w.depends_on), "covers": [fix(c) for c in w.covers], "fix": w.fix} for w in rt.workflows]
    sk = {"schema": RUN_TEMPLATE_SCHEMA, "id": "<run template id>", "name": fix(rt.name), "stages": list(rt.stages),
          "facts_slots": list(rt.facts_slots), "outputs": rt.outputs, "workflows": wfs}
    outs = outputs_by_template(_all_artifacts(root)).get(f"rt/{rt.id}") or []
    labels = {k: str((type_data(k) or {}).get("label") or k) for k in rt.stages}
    summary = {"key": f"rt/{rt.id}", "id": rt.id, "name": sk["name"], "kind": "run-template", "stages": list(rt.stages), "stage_labels": labels,
               "workflows": len(wfs), "mock": rt.mock, "made_by": {"run": rt.made_from_run, "date": run_date(rt.made_from_run)},
               "facts_slots": list(rt.facts_slots), "outputs": outs}
    shown = {**sk, "workflows": [{k: v for k, v in w.items() if k != "template_key"} for w in wfs]}      # a template's address holds its stored name: a link, never text
    return {"schema": SHELF_SCHEMA, "summary": summary, "agent": [{"name": "skeleton.json", "text": json.dumps(shown, indent=2, ensure_ascii=False)}],
            "human": {"format": "run-template", "skeleton": sk, "stage_labels": labels}}


if __name__ == "__main__":      # python3 j2_template_lib.py: check every templates/<artifact>/generic.json
    # generic.json is the hand-edited source: nothing is written, every file is checked
    problems = generic_problems()
    for a in artifacts():
        p = j2_types.template_path(a)
        print(f"{os.path.relpath(p, HERE)}: {len(j2_types.template_file(a))} template(s)")
    for x in problems:
        print("  problem:", x)
    print("every generic.json is valid and builds its models and rules" if not problems else f"{len(problems)} problem(s)")
    sys.exit(1 if problems else 0)
