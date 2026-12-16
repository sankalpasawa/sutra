# Sutra Use Cases

This document describes practical workflows supported by the capabilities documented in the Sutra repository, with a focus on Sutra Pro. The examples are grounded in the current product documentation and seeded templates; they are not a promise that every possible request is automatically supported.

## 1. Organise work across an AI-native company

**Problem:** A founder has multiple kinds of work and does not want to create a new team structure for every request.

**How Sutra Pro helps:**

1. The owner describes the work in the main chat.
2. The chat agent reads the one global organisational chart.
3. It decides whether an existing department fits or whether the chart should be extended or reorganised.
4. It assigns the work to a department.
5. The department runs the J2 workflow loop and reports progress and results.

**Relevant capabilities:** Chat agent, global org chart, departments/divisions, chart-change records, task assignment and run tracking.

**Relevant documentation:** [`sutra-pro/docs/DESIGN.md`](sutra-pro/docs/DESIGN.md), [`sutra-pro/docs/GETTING-STARTED.md`](sutra-pro/docs/GETTING-STARTED.md).

## 2. Build a website from a business brief

**Problem:** A business needs a website based on its actual audience, services/products, facts and visitor needs.

**Example request:** "Build a website for a boutique where visitors can browse products, filter by size and price, and place an order."

**How Sutra Pro helps:**

1. Identity clarifies the business, audience, visitor needs and required facts.
2. Identity records a charter with separate done-when conditions.
3. Adaptation proposes workflows to build the required sections and interactions.
4. Priority prices the proposed work and sets its resource envelope.
5. The code validator registers eligible workflows.
6. Coordination schedules the work; builders produce their assigned sections.
7. Audit checks the result against the charter and records evidence-backed findings.
8. Identity communicates whether the result is workable or needs revision.

**Grounded examples in the repository:** The seeded `thread-boutique-website` run template includes product browsing, product id/price display, WhatsApp ordering and filtering by size and price. Other seeded website templates cover a yoga studio and fitness studio.

**Relevant capabilities:** Website charter, workflow proposal, builder execution, viewport checks where configured, Audit findings and reusable run templates.

**Relevant documentation:** `sutra-pro/sutra_app/engine/templates/website/`, `sutra-pro/sutra_app/engine/seed/library/run-templates/`.

## 3. Produce product and technical documents

**Problem:** A founder or team needs a structured set of product and technical documents rather than an unstructured chat response.

**Examples:**
- Product Requirements Document (PRD).
- High-Level Design (HLD).
- Low-Level Design (LLD).
- A folder of project notes or Markdown files.

**How Sutra Pro helps:**

1. Identity records the document's subject, audience, facts, standards, rules and completion conditions.
2. Adaptation proposes workflows for the required sections.
3. Builders create the document sections.
4. Audit checks the completed sections against the charter.

The document and notes templates define their own charter shapes and completion conditions.

**Relevant capabilities:** Document and notes templates, section-level workflows, generated files and Audit.

**Relevant documentation:** `sutra-pro/sutra_app/engine/templates/document/`, `sutra-pro/sutra_app/engine/templates/notes/`.

## 4. Coordinate a multi-stage product package

**Problem:** A project needs several related deliverables that should be planned and produced in a coherent sequence.

**Grounded example:** The seeded "Iron Grove Fitness: PRD, HLD, LLD and Website" run template contains stages for PRD, HLD, LLD and website, with workflows and dependencies between sections.

**How Sutra Pro helps:**

- Represents the requested stages as workflows and deliverables.
- Records dependencies between workflows.
- Uses Priority to set resource envelopes.
- Uses Coordination to schedule registered work and record holds.
- Tracks progress and results through the run.

This is a documented seeded template example, not a claim that every multi-stage project can be completed without user input or review.

**Relevant capabilities:** Multi-stage run templates, workflow dependencies, scheduling, holds and deliverable tracking.

**Relevant documentation:** `sutra-pro/sutra_app/engine/seed/library/run-templates/iron-grove-fitness-prd-hld-lld-and-website/`.

## 5. Reuse and adapt prior work

**Problem:** Similar requests recur, and teams should not have to design every workflow from scratch.

**How Sutra Pro helps:**

- Maintains a template library with run templates and reusable section patterns.
- Makes relevant lessons available to Adaptation when it proposes work.
- Can reuse an appropriate pattern or adapt one to the current request.
- Retains the relationship between a template and the run from which it was made.

**Example:** A website workflow pattern for a boutique can inform a later boutique website request. Facts and requirements still need to be checked against the new brief; a template should not cause details to be invented or copied blindly.

**Relevant capabilities:** Template library, run-template matching, lessons and Adaptation.

**Relevant documentation:** `sutra-pro/sutra_app/engine/seed/library/run-templates/`, `sutra-pro/sutra_app/orchestrator/` (library and recipe modules).

## 6. Verify work against explicit completion criteria

**Problem:** A generated deliverable can look complete while still missing requirements or containing unsupported claims.

**How Sutra Pro helps:**

1. The charter records the done-when conditions.
2. Audit examines the actual result against those conditions.
3. Findings are recorded with evidence.
4. A passing finding must be supported; missing evidence is not silently treated as success.
5. Code-level checks can override a model's unsupported pass where a mechanical check identifies a problem.
6. Identity communicates the outcome and, where necessary, the next revision path.

This is distinct from work-atom verification: atom verification checks one function turn, while Audit evaluates the department's delivered result against its charter.

**Relevant capabilities:** Charters, done-when lists, Audit, evidence records and work-atom verification.

**Relevant documentation:** [`sutra-pro/docs/design/function-nodes.md`](sutra-pro/docs/design/function-nodes.md).

## 7. Understand and monitor work as it runs

**Problem:** The owner needs to see what the system is doing, which team or function is working, and where work is waiting or has failed.

**How Sutra Pro helps:**

- The global org chart shows departments and divisions.
- The Agent Org graph shows the workflow graph and relationships between nodes.
- Function-node views expose goals, tasks, context, constraints, hand-offs and work-atom activity.
- Work and run views show deliverables and progress.
- Logs and usage views help inspect execution activity and model usage.
- Live events update the interface while work proceeds.

**Relevant capabilities:** Agent Org, org chart, graph, work atoms, run events, logs and usage records.

**Relevant documentation:** [`sutra-pro/docs/GETTING-STARTED.md`](sutra-pro/docs/GETTING-STARTED.md), [`sutra-pro/docs/DESIGN.md`](sutra-pro/docs/DESIGN.md).

## 8. Try the application without a live model

**Problem:** A developer wants to inspect the interface or exercise the basic application flow without making live model calls.

**How Sutra Pro helps:**

- Start the application with `sutra-pro --offline`.
- The stub connector supplies deterministic demo responses.
- The app can be explored without a Claude or Codex login.

**Limit:** Offline responses are canned/demo behaviour. They are not a substitute for testing a real model-backed run.

**Relevant documentation:** [`sutra-pro/docs/GETTING-STARTED.md`](sutra-pro/docs/GETTING-STARTED.md).

## 9. Choose the right Sutra surface

| Need | Relevant surface |
|---|---|
| Add operating discipline, commands, skills and hooks to Claude Code | Sutra Core plugin (`marketplace/plugin/`) |
| Explore Sutra's deterministic-engine architecture and canon | Native (`os/engines/`, `os/native/`, `os/decisions/`) |
| Use one chat over a global org chart and departmental J2 execution | Sutra Pro (`sutra-pro/`) |

These surfaces have related goals but different implementation boundaries. For example, Sutra Pro's five J2 function nodes should not be described as Native's six runtime surfaces.

## 10. Scope and expectations

- Sutra Pro is designed as a local application; its server binds to `127.0.0.1`.
- Live model work uses the user's signed-in Claude or Codex CLI through the connector layer.
- User input and approval are still required when the system needs missing facts or a consequential decision.
- The presence of a template does not guarantee that it fits a new request; facts and completion conditions must be checked.
- The offline mode is for demonstration and testing, not a live autonomous workflow.
- Capabilities and implementation details can change. Use the linked design and implementation documents as the source of truth.

---

**Sutra — the operating system for AI-native companies.**
