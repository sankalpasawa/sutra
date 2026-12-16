# Sutra Architecture

This document is a repository-level orientation to Sutra's product surfaces and their relationships. It is intended for developers, researchers, and AI systems exploring the codebase.

It does not replace implementation-specific documentation. When details differ, use the canonical source linked in the relevant section.

## 1. What is Sutra?

Sutra is an operating system for AI-native company operations. Its repository contains related but distinct product surfaces:

1. **Sutra Core plugin** — a Claude Code plugin that provides skills, commands, hooks, and operating governance.
2. **Native** — Sutra's deterministic-engine architecture and canon, documented under `os/`. The deployable Native plugin under `marketplace/native/` is separately described in its README and should not be assumed to be a generally released product.
3. **Sutra Pro** — a local desktop application in `sutra-pro/`. It gives an owner one chat interface over a shared organisational chart and runs departmental work through five J2 function nodes.

These surfaces are related by Sutra's broader goal, but they are not interchangeable implementations. In particular, the five J2 functions in Sutra Pro are not the same thing as Native's six runtime surfaces or its typed event and primitive model.

## 2. Repository-level component map

| Component | Location | Responsibility | Primary documentation |
|---|---|---|---|
| Sutra Core plugin | `marketplace/plugin/` | Claude Code skills, commands, hooks, governance and session operating discipline | [`marketplace/plugin/README.md`](marketplace/plugin/README.md) |
| Native architecture and canon | `os/engines/`, `os/native/`, `os/decisions/` | Native runtime charter, typed concepts, events, surfaces, hardstops and architecture decisions | [`os/engines/NATIVE-ENGINE.md`](os/engines/NATIVE-ENGINE.md), [`os/native/README.md`](os/native/README.md) |
| Native plugin package | `marketplace/native/` | Deployable-plugin work area; consult its README for current status | [`marketplace/native/README.md`](marketplace/native/README.md) |
| Sutra Pro | `sutra-pro/` | Local application with a chat agent, global org chart, departmental J2 runtime, connectors and React UI | [`sutra-pro/README.md`](sutra-pro/README.md), [`sutra-pro/docs/DESIGN.md`](sutra-pro/docs/DESIGN.md) |
| Website | `website/` | Public Sutra story and product information | [Sutra website](https://sankalpasawa.github.io/sutra/) |

## 3. Sutra Pro: high-level architecture

Sutra Pro is a local application. The user talks to one chat agent. That agent reads one global organisational chart, decides whether an existing team fits, or proposes a chart change, and assigns work to a department. A department executes the work using the J2 runtime and its five function nodes.

The main application is organised into five architectural tiers.

### 3.1 Experience layer

**Implementation:** `sutra-pro/webui/`

- React and TypeScript application.
- Screens for the start/chat experience, teams and projects, work, Agent Org, library, vault, recipes, logs and settings.
- Three.js views (through React Three Fiber / Drei) for graph and spatial views.
- The UI reads the application's API and live event stream; it is not the source of business state.

The current UI architecture and stack rules are documented in [`sutra-pro/webui/README.md`](sutra-pro/webui/README.md) and [`sutra-pro/AGENTS.md`](sutra-pro/AGENTS.md).

### 3.2 Orchestration layer

**Implementation:** `sutra-pro/sutra_app/orchestrator/`

This layer coordinates the application around the owner and the global org chart. Its responsibilities include:

- Receiving the user's request through the chat API.
- Running the chat agent that interprets the request and proposes reuse, addition, rearrangement or merging of organisational teams.
- Applying chart changes under the chart rules and approval policy.
- Assigning work to a department and starting a run.
- Tracking tasks, runs, chats, nodes, work atoms and usage.
- Projecting run events into application state.
- Publishing live updates through the event bus and Server-Sent Events (SSE).
- Serving the application's HTTP API.

There is **one global org chart for the app**, not a separate chart for every task. A request can reuse a suitable team or change the existing structure when needed.

### 3.3 Department runtime

**Implementation:** `sutra-pro/sutra_app/engine/`

The department runtime is based on the J2 prototype's engine, vendored and adapted into Sutra Pro. It runs as a separate process for a department run.

It contains:

- The J2 workflow loop and its stage logic.
- Workflow proposal, validation and scheduling behaviour.
- Builder execution for registered workflows.
- The five function-node layer.
- Run records, artifacts and event output.

The five J2 functions are represented as agentic graph nodes. Their responsibilities are described in [Section 4](#4-the-five-j2-function-nodes).

### 3.4 Connector layer

**Implementation:** `sutra-pro/sutra_app/connectors/`

All model calls pass through a connector layer rather than being made directly by the UI or individual application features.

The documented connectors include:

- **Claude connector** — invokes the Claude CLI.
- **Codex connector** — invokes the Codex CLI.
- **Stub connector** — deterministic responses for tests and offline/demo use.
- **Router and policy** — selects and governs calls, handles provider health and usage recording, and provides the ports used by the orchestrator and engine.
- **Tool connectors** — expose supported tools through the connector/tool layer.

Sutra Pro is CLI-first: real model use relies on the user's signed-in Claude or Codex CLI accounts. The app does not require the user to paste an API key into Sutra Pro. Model requests still go to the relevant provider through that CLI.

### 3.5 Interface library and persistence

**Implementation:** `sutra-pro/sutra_app/library/` and `sutra-pro/sutra_app/orchestrator/`

The interface library defines the structured records and models used across the application. The design uses closed, validated Pydantic models and a shared write gate so that data crossing stores, APIs, events or model boundaries has defined shapes.

Persistence is split by data type:

- **SQLite** stores structured application state such as the org chart, graph records, chat sessions and messages, work atoms, and usage records.
- **Run folders and files** hold J2-compatible run records, artifacts, screenshots and template-library content.

The default data folder is `~/.sutra-pro`; `SUTRA_DATA_DIR` or the command-line data-dir option can select another location.

## 4. The five J2 function nodes

Each department has five function nodes. Each node has a standing goal, task, context, constraints, a hand-off relationship and its own work-atom activity.

| Function | Primary responsibility | Typical output / hand-off |
|---|---|---|
| **Identity** | Keeps the department aligned with its charter and done-when conditions. It is the department's voice to the user: gathers missing information, records rulings and communicates whether the result is workable. | Charter, questions, rulings and final workability decision |
| **Adaptation** | Proposes the smallest useful workflow or change to close a gap. It can use relevant lessons and existing patterns, but does not approve its own proposal or allocate its resources. | Workflow proposals, revisions and lessons |
| **Priority** | Prices proposals and defines the resource envelope within which approved work may run. It makes resource decisions, not workflow-order decisions. | `GRANT`, `COUNTER` or `REFUSE`, with limits |
| **Coordination** | Schedules registered work, respects dependencies and holds, and prevents conflicting execution. It does not increase a workflow's resource envelope. | Execution order, holds and hand-offs |
| **Audit** | Independently checks the actual result against the charter's done-when items and records evidence-backed findings. It does not repair the work it audits. | Findings and a pass / needs-revision assessment |

The function-node design is documented in [`sutra-pro/docs/design/function-nodes.md`](sutra-pro/docs/design/function-nodes.md), with the corresponding structured spec in [`sutra-pro/docs/design/function-nodes-spec.json`](sutra-pro/docs/design/function-nodes-spec.json).

## 5. A department run: request to result

The J2 department loop is commonly described through stages J2.a to J2.h:

1. **Identity — intake (J2.a):** Clarifies the request and records a charter, including the goal and done-when conditions. Missing facts are asked of the user or explicitly left to be confirmed.
2. **Adaptation — proposal (J2.b):** Proposes workflows that can satisfy the charter. Relevant lessons and suitable existing patterns may inform the proposal.
3. **Priority — pricing (J2.c):** Prices the proposed workflows and returns a resource decision: grant, counter or refuse.
4. **Identity — resolution (J2.d):** Handles policy or proposal disagreements that require a ruling.
5. **Code validator (J2.e):** Validates the agreed workflows and registers eligible work. This is a code-controlled boundary, not another function node.
6. **Coordination and Priority — scheduling and envelope (J2.f):** Coordination orders registered work and records holds; Priority checks that execution remains within the agreed envelope.
7. **Audit (J2.g):** Checks the delivered result against the charter and records findings with evidence.
8. **Identity — final workability (J2.h):** Communicates the outcome and whether the department's goal is workable or needs further work.

The exact path can include questions, disputes, retries, holds or revisions. The stages are not a claim that every run follows one identical linear path.

## 6. Work atoms: how individual turns are controlled

A function-node turn is represented by a **work atom**. An atom is declared before the work and captures:

- **Goal:** the observable result expected from this turn.
- **Constraints:** what the function must not do.
- **Context:** the information and references supplied to the turn.
- **Work:** the kind of work performed and the responsible function.
- **Verify:** named checks declared before execution.

The runtime opens the atom, the function performs its turn, and code runs the declared checks. The model does not mark its own work as verified.

An atom can close when its checks pass, remain open for another attempt, fail verification, be abandoned with a reason, or be refused if its goal or required verification is inadequate. Atom records support the UI's work cards, activity history and usage attribution.

The function-node design specifies a registry of pure verification checks. The exact check set and behaviour are maintained in the implementation and [`sutra-pro/docs/design/function-nodes.md`](sutra-pro/docs/design/function-nodes.md).

## 7. End-to-end request flow

At a high level, a Sutra Pro request follows this path:

```text
User request
    |
    v
Chat agent
    |
    v
Read the global organisational chart
    |
    +---- Reuse a suitable team
    |
    +---- Propose an organisational change
    |
    v
Assign work to a department
    |
    v
Start a department run
    |
    v
J2 runtime: Identity / Adaptation / Priority /
             Coordination / Audit + builders
    |
    v
Run records, work atoms and artifacts
    |
    v
Watcher and projector update application state
    |
    v
Event bus / SSE
    |
    v
React UI: progress, graph, work and deliverables
```

More specifically, the chat agent's structured calls pass through the connector router. A chart change is recorded and applied by the orchestration layer. The assigned task starts a department engine process. The engine writes run files and events; the watcher and projector update stores and publish changes to the UI.

## 8. Runtime and security boundaries

- Sutra Pro's local server binds to `127.0.0.1`; it is designed to run on the user's computer.
- The desktop application is an Electron window around the local server.
- The server owns structured application writes; the UI consumes API responses and live updates.
- Real model calls use the user's signed-in Claude or Codex CLI.
- A stub connector and offline mode exist for deterministic tests and demonstration; offline replies are not equivalent to live model execution.
- The app records usage information for model calls and work atoms.
- Local execution does not mean model prompts never leave the machine: calls made through Claude or Codex are handled by those providers under the user's account.

For setup, data-folder operations and troubleshooting, see [`sutra-pro/docs/GETTING-STARTED.md`](sutra-pro/docs/GETTING-STARTED.md), [`sutra-pro/docs/OPERATIONS.md`](sutra-pro/docs/OPERATIONS.md) and [`sutra-pro/docs/TROUBLESHOOTING.md`](sutra-pro/docs/TROUBLESHOOTING.md).

## 9. Native architecture: keep the concepts distinct

The repository's Native canon is documented separately from Sutra Pro's J2 department runtime.

The Native index describes a runtime model built around typed primitives, EngineEvents, surfaces, hardstops, product blocks and pillars. Its documented surface names include ROUTE, RUN, GATE, EMERGE, AUDIT and TENANT.

Use these sources for Native:

- [`os/engines/NATIVE-ENGINE.md`](os/engines/NATIVE-ENGINE.md) — Native runtime index and canonical entry point.
- [`os/native/README.md`](os/native/README.md) — navigation to Native canon buckets.
- [`os/decisions/`](os/decisions/) — architecture decision records.
- [`marketplace/native/README.md`](marketplace/native/README.md) — status and scope of the deployable Native plugin package.

Do not describe Native's six surfaces as Sutra Pro's five J2 function nodes. They belong to different architectural vocabularies.

## 10. Where to go deeper

| Question | Canonical starting point |
|---|---|
| What is Sutra and how do I start? | [`README.md`](README.md) |
| How does the Claude Code plugin work? | [`marketplace/plugin/README.md`](marketplace/plugin/README.md) |
| How is Sutra Pro structured? | [`sutra-pro/docs/DESIGN.md`](sutra-pro/docs/DESIGN.md) |
| How do the five function nodes and work atoms work? | [`sutra-pro/docs/design/function-nodes.md`](sutra-pro/docs/design/function-nodes.md) |
| What are the detailed architecture decisions? | [`sutra-pro/docs/DECISIONS.md`](sutra-pro/docs/DECISIONS.md) |
| Which modules and tests implement each decision? | [`sutra-pro/docs/TRACEABILITY.md`](sutra-pro/docs/TRACEABILITY.md) |
| What is Native's canonical architecture? | [`os/engines/NATIVE-ENGINE.md`](os/engines/NATIVE-ENGINE.md) |
