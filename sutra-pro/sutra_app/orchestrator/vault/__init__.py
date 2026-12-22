"""The Vault: a READ-ONLY projection of what the agents already wrote, as notes, `[[wikilinks]]`, backlinks and a graph (SUTRA_VAULT_V1).

Nothing here is stored. Every note is a view of a file or a record that already exists, and every link, backlink and graph edge is derived per
request from the notes' own words and from relations the data already holds. The package is a port of the old Workspace backend
(`marketplace/plugin/sutra-ui/workspace_api.py`: tree, doc, search, resolve, filing) plus the one new thing it never had: links, backlinks and a graph.

    sources    the corpus: departments, runs and their `.md` documents (SQLite + the run folders), the skills (practice packs and workflow skills), the owner's
               notes and the Claude transcripts that belong to a run; the typed relations the data already holds
    links      `[[wikilink]]` parsing and resolving, and the link index with its backlinks
    tree       the department > run > document tree, bounded
    graph      the local graph (a note and its neighbours) and the global graph (all notes, clustered above a cap)
    service    the facade the routes call: tree, doc, search, resolve, filing, links, graph
    guards     path containment, the identity rule and the files that are never read
    text       titles, plain text, snippets with code-point ranges (the XSS posture: nothing renderable crosses the wire)
    stats      the stat-keyed read-through caches (a cache, never storage)
    transcripts  Claude's saved transcripts of a run, found by the run folder's encoded path and rendered as markdown

Invariants (the design's V1 to V6):

    V1  zero writes. This package opens no file for writing, runs no statement but SELECT and imports no store, engine or orchestrator mutator
        (`tests/orchestrator/test_vault_readonly.py` reads this package's source and proves it).
    V2  no storage change. Links, backlinks and the graph are derived; the only state is a read-through cache keyed by file stat.
    V3  the whole feature is behind `Settings.vault_v1` (env `SUTRA_VAULT_V1`, off by default); off, its routes do not exist.
    V4  a client path is only ever a LOOKUP KEY into the corpus. A file is opened from the absolute path the server itself built while listing,
        and only after its real path is checked to lie inside the real folder it was listed from. A credential file is neither listed nor read.
    V5  identity: a document is its data-relative path; a record (department, run, agent) is its typed ref. `resolve` is the only translator.
    V6  bounded: the corpus holds at most `TREE_MAX_DOC_ROWS` file-backed notes (the newest); a broken or vanished row is skipped, never fatal.
"""
