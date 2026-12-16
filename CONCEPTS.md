# Sutra Concepts and Glossary

This document defines the main terms used across the Sutra repository. It is intended to help developers and AI systems interpret Sutra's product, architecture and documentation consistently.

Where a term has a product-specific meaning, the relevant product is named. Do not assume that similarly named concepts in Sutra Core, Native and Sutra Pro are the same implementation.

## 1. Product and platform terms

### Sutra

An operating system for AI-native company operations. Sutra brings together governance, memory, execution discipline and feedback from use. The repository contains the Sutra Core plugin, Native architecture/canon and Sutra Pro.

### AI-native company

A company that designs its operating processes around AI capabilities rather than adding AI as an isolated feature. In Sutra's context, this means organisational knowledge, responsibilities, workflows and operating rules are made available to AI-assisted work.

### Operating system for AI-native companies

Sutra's product positioning: a shared operating layer for how AI-assisted company work is governed, remembered, assigned, executed and improved. It is not a claim that Sutra replaces every business application or human decision-maker.

### Sutra Core plugin

The Claude Code plugin in `marketplace/plugin/`. It provides skills, slash commands, hooks and governance/session discipline for work performed in Claude Code. See [`marketplace/plugin/README.md`](marketplace/plugin/README.md).

### Native

The repository's deterministic-engine architecture and canon, entered through `os/engines/NATIVE-ENGINE.md` and `os/native/README.md`. Its documented vocabulary includes typed primitives, EngineEvents, runtime surfaces and hardstops. The deployable plugin work area is `marketplace/native/`; consult its README for its current implementation status.

### Sutra Pro

The local desktop application in `sutra-pro/`. It presents one chat interface over one global organisational chart. The chat agent can reuse a suitable team or propose changes to the chart, then assign work to a department that runs the J2 engine's five function nodes.

Sutra Pro is a distinct application from the retired 2.x desktop app. See [`sutra-pro/README.md`](sutra-pro/README.md).

## 2. Sutra Pro organisational concepts

### Global organisational chart

The single chart of departments and divisions maintained by Sutra Pro. It is shared across requests. The chat agent can reuse an existing team, add a team, rearrange the structure or propose a merge/split when the request requires it. It is not recreated separately for every task.

### Department / team

A unit in the global organisational chart that receives and executes work. A department runs the J2 workflow loop and has five function nodes.

### Division

A structural grouping within the organisational chart. Divisions can be moved or reorganised under the chart's change rules.

### Chat agent

The entry point through which the owner describes work. It reads the global org chart, decides whether an existing team fits or the chart needs a change, and assigns the request to a department. It is distinct from the five function nodes inside a department.

### Workflow

A registered unit of work proposed to satisfy part of a department's charter. A workflow has a goal, outputs, completion check, resource envelope and any dependencies needed for scheduling.

### Builder

A workflow-specific worker that carries out a registered workflow. Builders work within the workflow's declared scope; they are distinct from the five standing function nodes.

### Charter

The structured statement of what the department is trying to achieve, the relevant audience and rules, and the conditions by which completion is judged. In website and document work, the charter records the required outcomes and facts from the user's brief.

### Done-when condition

A testable outcome recorded in the charter. Audit evaluates the result against these conditions. A condition should describe one outcome that can be assessed independently.

### Template library

A local library of reusable workflow, section and run patterns. Sutra Pro can use relevant prior patterns and lessons to inform new proposals. Reuse should preserve the distinction between an exact fit and an adaptation for a different request.

### Run

One execution of a department's work for a request. A run has its own records, events, work atoms and generated artifacts.

## 3. The five J2 function nodes

Each Sutra Pro department has five function nodes. They are agentic graph nodes with standing goals, tasks, context, constraints and work-atom behaviour.

### Identity

Keeps the department aligned with its charter, done-when conditions, rules and authority boundary. Identity is the department's only voice to the user. It gathers missing information, records user answers and rulings, and communicates the final workability result.

### Adaptation

Proposes the smallest useful workflow or change that closes the gap between the current state and the charter. It can draw on relevant lessons and existing patterns. It does not approve its own plan, allocate resources or schedule execution.

### Priority

Prices proposed workflows and defines the resource envelope within which they may run. Its resource decision is `GRANT`, `COUNTER` or `REFUSE`. Priority prices work; it does not decide the execution order or judge the quality of the result.

### Coordination

Schedules registered work, respects dependencies and holds, and prevents conflicting execution. It does not raise a workflow's resource envelope or decide whether the result is correct.

### Audit

Independently examines the actual result against the charter's done-when conditions. It records findings with evidence and checks that a passing result is supported. Audit does not repair the work it is reviewing.

## 4. Work-atom vocabulary

### Work atom

The unit representing one turn of a function node. It is declared before the work and records the goal, constraints, context, work performed and verification checks. The code runs the checks; the model does not certify its own work.

### Goal

For a function node, the standing outcome that the node exists to achieve. For an atom, the specific observable outcome expected from that one turn. These are related but different fields.

### Task

The function's responsibility at its stage of the J2 loop. In the function-node design, `task` is the role/task description, not a separate stored Task object.

### Context

The information a node or atom is given for its work. Function-node context names the relevant information slice; atom context records the references supplied to a particular turn.

### Constraints

The limits a function must respect. They are declared on the function specification and carried into the atom. Some constraints are enforced structurally by schemas or code; others remain prompt- or audit-judged.

### Work

The declared kind of activity performed in an atom, such as an LLM call, code action or manual/user action.

### Verify

The checks declared before an atom's work and executed by code. Verification is the control that determines whether an atom can close. A failed check is recorded rather than silently treated as success.

### Atom lifecycle

An atom is opened before work, records the work and its evidence, then closes if verification succeeds. It can remain open for another attempt, fail verification, be abandoned with a reason or be refused if it lacks a valid goal/check.

## 5. J2 workflow-stage terms

| Stage | Function / mechanism | Meaning |
|---|---|---|
| J2.a | Identity | Intake and charter creation |
| J2.b | Adaptation | Workflow proposal |
| J2.c | Priority | Workflow pricing and resource decision |
| J2.d | Identity | Resolution of disagreements and rulings |
| J2.e | Code validator | Validates and registers agreed workflows |
| J2.f | Coordination + Priority | Scheduling, holds and run-envelope checks |
| J2.g | Audit | Evidence-backed review against done-when conditions |
| J2.h | Identity | Final workability decision and communication |

These are stages in the J2 department loop. J2.e is a code validator, not a sixth function node.

### GRANT / COUNTER / REFUSE

Priority's resource decision:
- **GRANT:** the proposal is accepted within a stated envelope.
- **COUNTER:** the proposal needs a revised price or envelope.
- **REFUSE:** the proposed work is not funded under the current constraints.

### Hold

A recorded reason a registered workflow cannot run yet, such as an unmet dependency or condition. Coordination schedules eligible work and records holds rather than silently running blocked work.

### Finding

An Audit record for a done-when condition. Findings should include evidence and indicate whether the result passes, needs revision or is blocked by insufficient evidence.

## 6. Runtime, integration and data terms

### Connector

An adapter through which Sutra Pro makes model calls. The documented connectors include Claude CLI, Codex CLI and a stub connector for tests/offline use.

### Connector router

The shared call path that applies provider policy/health handling and records usage. The UI, orchestrator and department engine use connector ports rather than each making provider calls independently.

### Stub connector / offline mode

A deterministic connector used for tests and demonstration without a live model login. Offline responses are canned/demo behaviour and should not be described as equivalent to live execution.

### Orchestrator

The Sutra Pro application layer that manages the chat agent, global org chart, assignments, tasks, runs, stores, event projection and API.

### Projector

The component that turns run records and events into application state for the graph, work views and other UI surfaces.

### Event bus / SSE

The live-update path used by the application to deliver changes from the server to the React interface. SSE means Server-Sent Events.

### Interface library

The Sutra Pro library of structured, validated models and records shared across application boundaries. It provides common shapes and validation rather than allowing each layer to invent its own data format.

### Local-first application

Sutra Pro's server runs on the user's computer and binds to `127.0.0.1`. Real model requests are still sent to Claude or Codex through the user's signed-in CLI. Local hosting does not mean that prompts sent to a model provider remain exclusively on the computer.

## 7. Native-specific vocabulary

These terms belong to the Native canon and should not be substituted for Sutra Pro's J2 function-node names.

### EngineEvent

A typed event in the Native runtime vocabulary. The Native index catalogues event types, their schemas, emitters, consumers and ordering invariants.

### Native surface

A named interface in Native's runtime model. The Native index lists ROUTE, RUN, GATE, EMERGE, AUDIT and TENANT.

### Hardstop

A Native-defined condition that stops execution when a specified invariant or safety boundary is breached. Each hardstop has a failure mode and recovery path.

### Primitive

A typed building block in the Native model, such as Domain, Charter, Workflow, Step, Trigger, ExecutionResult, EngineEvent, Tenant, DecisionProvenance or Approval.

For the authoritative definitions, see [`os/engines/NATIVE-ENGINE.md`](os/engines/NATIVE-ENGINE.md) and the linked part files under [`os/native/`](os/native/).

## 8. Important distinctions

| Do not conflate | Correct distinction |
|---|---|
| Chat agent vs. Identity | The chat agent routes the owner's request and manages the global org chart; Identity is the department's voice to the user inside a department run. |
| Function node vs. builder | Function nodes are the five standing J2 roles; builders execute individual registered workflows. |
| Workflow vs. work atom | A workflow is a registered unit of planned work; an atom is one verified turn of a function node. |
| Priority vs. Coordination | Priority prices work and sets its envelope; Coordination schedules registered work and manages holds. |
| Audit vs. verification | Audit reviews the delivered result against the charter; atom verification checks whether an individual function turn met its declared checks. |
| Sutra Pro's five functions vs. Native's six surfaces | They belong to different architectural models. |
| Local server vs. local-only model processing | The app server is local, but live model calls go to the provider through the signed-in CLI. |

## 9. Canonical references

- [Repository README](README.md)
- [Sutra Core plugin README](marketplace/plugin/README.md)
- [Sutra Pro README](sutra-pro/README.md)
- [Sutra Pro design overview](sutra-pro/docs/DESIGN.md)
- [Sutra Pro function-node design](sutra-pro/docs/design/function-nodes.md)
- [Sutra Pro getting started](sutra-pro/docs/GETTING-STARTED.md)
- [Sutra Pro decisions](sutra-pro/docs/DECISIONS.md)
- [Native architecture index](os/engines/NATIVE-ENGINE.md)
- [Native orientation index](os/native/README.md)
