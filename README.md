# Sutra --- the operating system for AI-native companies

**Sutra is an operating system for AI-native companies.** It brings
governance, memory, per-turn discipline, and a fleet feedback loop to
AI-assisted company operations.

Claude Code gives you a brilliant agent. Sutra makes it a **Chief of
Staff**: governance, memory, per-turn discipline, and a fleet feedback
loop --- so one founder can run many companies through the same
operating system, and every company running it makes the canon better
for all of them.

Sutra's goal is to make running a company with AI an **installable
discipline**: a founder can use one command to bring together the
governance, memory, and operating loop that otherwise exist only as
practice.

## What Sutra provides

Sutra focuses on the operating discipline around AI-assisted company
work:

-   **Governance:** Shared rules and operating discipline for how work
    is carried out.
-   **Memory:** Context that supports continuity across work.
-   **Per-turn discipline:** A structured approach to individual AI
    execution turns.
-   **Fleet feedback loop:** Learnings from companies using the
    operating system feed back into the shared canon.
-   **Deterministic workflows:** Native moves Sutra beyond prompt
    discipline towards a real engine built around deterministic
    workflows and the Work-Atom primitive.

These are the ideas behind Sutra's approach to AI-native company
operations. For implementation details, follow the canonical
documentation linked below.

## Get started (60 seconds)

Install Sutra:

``` bash
curl -fsSL https://sankalpasawa.github.io/sutra/install.sh | bash
```

Then in any project:

``` bash
cd your/project && claude
```

Start Sutra:

``` text
/core:start
```

The story, pillars, and hardstops: **[Sutra
website](https://sankalpasawa.github.io/sutra/)**.

## Sutra's product ecosystem

Sutra has three important parts in this repository:

### Sutra plugin for Claude Code

The shipping Sutra plugin provides skills, hooks, and governance within
Claude Code. Its capabilities are continuously tested and folded back
into the plugin and the shared canon.

Source: [`marketplace/plugin/`](marketplace/plugin/)

### Native --- the deterministic engine

Native is Sutra rebuilt as a **real engine** --- deterministic workflows
and the Work-Atom primitive --- instead of prompt discipline inside
Claude Code. It is the productization of everything the plugin has
proven in production.

Native runtime details are canonical in:

-   [`os/engines/NATIVE-ENGINE.md`](os/engines/NATIVE-ENGINE.md)
-   [`os/decisions/`](os/decisions/)
-   [`os/native/README.md`](os/native/README.md)

> **Canon note:** Native runtime details are canonical in
> [`os/engines/NATIVE-ENGINE.md`](os/engines/NATIVE-ENGINE.md) and the
> ADRs in [`os/decisions/`](os/decisions/). If anything in this README
> conflicts with those, the canon docs win. Orientation index:
> [`os/native/README.md`](os/native/README.md).

### Sutra Pro --- desktop app

The desktop app is **Sutra Pro** ([`sutra-pro/`](sutra-pro/README.md))
for macOS and Windows: you chat with Sutra, and one org chart of
departments grows with each request.

It drives your own `claude` or `codex` login, never an API key.

-   Downloads are the releases tagged `sutra-pro-v*` ([all Sutra Pro
    releases](https://github.com/sankalpasawa/sutra/releases?q=sutra-pro)).
-   Moving chats over from the old app:
    [`sutra-pro/docs/MIGRATING-FROM-SUTRA.md`](sutra-pro/docs/MIGRATING-FROM-SUTRA.md).

### How the parts fit together

  -----------------------------------------------------------------------
  Component                           What it is
  ----------------------------------- -----------------------------------
  Sutra plugin                        The shipping Claude Code plugin:
                                      skills, hooks, and governance

  Native                              The deterministic engine: workflows
                                      and the Work-Atom primitive

  Sutra Pro                           The desktop app for macOS and
                                      Windows
  -----------------------------------------------------------------------

## What is Native?

Native is Sutra rebuilt as a **real engine** --- deterministic workflows
and the Work-Atom primitive --- instead of prompt discipline inside
Claude Code. It is the productization of everything the plugin has
proven in production.

For the canonical runtime design and decisions, start with
[`os/engines/NATIVE-ENGINE.md`](os/engines/NATIVE-ENGINE.md) and
[`os/decisions/`](os/decisions/). The orientation index is
[`os/native/README.md`](os/native/README.md).

## What is Sankalp actually doing?

The question everyone asks --- answered by behavior, not title.

-   **Daily loop:** discover what Claude Code can newly do → understand
    it → fold it into Sutra (plugin + canon) → keep Sutra a 1:1 map on
    top of Claude Code as it evolves.
-   **Proof:** every capability is dogfooded across his own portfolio
    --- six owned products, two client projects, one holding company ---
    before it ships to the fleet.
-   **Goal:** make running a company with AI an *installable discipline*
    --- one command gives a founder the governance, memory, and
    operating loop that today exist only as practice.
-   **Short term:** ship Native v1 while the plugin keeps proving the
    canon in production.
-   **Deliberately not done yet:** pricing, self-serve onboarding,
    revenue from the OS itself.

The full question-by-question ledger --- strategic, commercial,
tactical, and the honest OPEN items --- lives in
**[CLARITY.md](CLARITY.md)**.

## Desktop app history

The older 2.x desktop app ("Sutra" / "Sutra Beta", formerly
`marketplace/plugin/sutra-ui/`) was **retired on 2026-12-04**. Nothing
builds, tests or releases it any more; its code, release pipeline and
docs are kept verbatim in:

-   [`archive/2026-12-04-sutra-desktop-retired/`](archive/2026-12-04-sutra-desktop-retired/README.md)
-   Restore steps:
    [`archive/README.md`](archive/README.md#restore-the-sutra-desktop-app)

## Map of this repo

  -----------------------------------------------------------------------
  Path                                What it is
  ----------------------------------- -----------------------------------
  `marketplace/plugin/`               The shipping Sutra plugin (skills,
                                      hooks, governance)

  `sutra-pro/`                        Sutra Pro, the desktop app (macOS,
                                      Windows)

  `archive/`                          Retired code and docs kept
                                      verbatim, including the 2.x desktop
                                      app ([index](archive/README.md))

  `os/engines/NATIVE-ENGINE.md`       Native's canonical charter (source
                                      of truth)

  `os/decisions/`                     ADRs --- decision rationale of
                                      record

  `os/native/`                        Native canon, one part-file per
                                      concern
                                      ([index](os/native/README.md))

  `os/charters/`                      Cross-cutting charters (tokens,
                                      speed, permissions)

  `website/`                          The Sutra OS story page

  `CLARITY.md`                        Pitch ledger: every "what are you
                                      doing?" question, answered or OPEN

  `CATALOG.md` · `VISION.md` ·        Product vision + typed catalog
  `PRODUCT-VISION.md`                 
  -----------------------------------------------------------------------

## Further documentation

For more detail, start with these repository documents:

-   [Native Engine](os/engines/NATIVE-ENGINE.md) --- canonical Native
    runtime design.
-   [Native documentation index](os/native/README.md) --- orientation to
    the Native canon.
-   [Architecture decisions](os/decisions/) --- decision rationale of
    record.
-   [Product vision](PRODUCT-VISION.md) and [Vision](VISION.md).
-   [Product and capability catalog](CATALOG.md).
-   [Sutra Pro](sutra-pro/README.md) --- desktop app documentation.

------------------------------------------------------------------------

**Sutra --- the operating system for AI-native companies.**
