# Each workflow states how it runs: model, effort, template, skills

Design for T1 and T2 of the plan "structure for how a workflow is designed", approved by the owner on 7 Dec 2026.

## Intent

Today every workflow of a run is built on the same model. In the Pulse run of 2 Dec 2026 (`j2-20261202-163542-a068`, 21 workflows) every builder call ran on `claude-sonnet-5-5` at `low` effort: writing `config.json` and defining the whole architecture got the same setting. The owner wants easy work off the higher models and harder work on stronger ones, with Adaptation making the call and every workflow showing what it runs on.

## Goals

- T1: every workflow carries a "how": its model, effort, template, skills and a one-sentence reason. The team page shows it.
- T2: two questions pick the model and effort, and builder calls really run on them.

## Non-goals

- Making, finding or delivering templates and skills (to-dos T3 to T7). In this round `template` is always `"none"` and `skills` is always `[]`.
- Measuring cost per model (T8), Codex models (T9), a model for Coordination (T10), sharing skills (T11).
- Model choice for Identity, Adaptation, Priority, Coordination, Audit and the judge: they keep the run's default.
- A release.

## Anti-goals

- A workflow must never run on a model the owner did not allow: any pick the owner made (for the agent, the run or the team) beats the plan's choice.
- A run without a certainty zone (realization off) must behave exactly as today.

## The two questions

1. Is everything already decided, or does the workflow still have to make a decision? The workflow's certainty zone answers it: `operate` is decided; `analyze`, `experiment` and `stabilize` are open.
2. Can a test check the result, or does someone have to judge it? Adaptation states it on each workflow as `check`: `"code"` or `"judge"`, with `check_reason` (one sentence).

Code refuses `check: "code"` on a workflow that has no test check. A test check is a verification of type `test-passed`, `named-test` or `behavior-steps`, or an expected output of kind `test` or `behavior`. The refusal goes back to Adaptation through the existing validator retry. A workflow that states no `check` (a code-built fix, an older mock) is read from its checks: a test check means `code`, anything else `judge`.

## The table

| | `check: code` | `check: judge` |
|---|---|---|
| Decided (`operate`) | haiku, `low`, backup sonnet | sonnet, `medium`, backup opus |
| Open (other zones) | sonnet, `high`, backup opus | opus, `high`, backup fable |

- Haiku runs at `medium` at least when the builder uses tools (Anthropic warns it may skip a check at `low`).
- The table is one JSON file, `sutra_app/engine/model_choice.json`, so values change without code edits.
- The owner chose these values on 7 Dec 2026 knowing that builders run at `low` today, so effort rises in three of the four boxes.

## Failure rule

The builder already retries inside a workflow with the failed checks attached (up to 3 attempts). The first and second attempt use the model; after two failed check runs of the same workflow the next attempt uses the backup. A failure that is not a failed check (missing real data or access, a stopped call) does not count.

## Approaches

- Who answers question 2. (a) Code reads it from the checks alone: no prompt change. (b) Adaptation states it and code refuses a false `code` claim. The owner chose (b): Adaptation makes the call. Cost: Adaptation's prompt changes, so the seven prompt goldens are re-recorded (D249).
- How the choice reaches the model router. (a) The server writes it into `choices.json`: the engine cannot write that file and the server does not know the plan. (b) The engine sends it with each builder call, and the router uses it only when the owner made no pick. Chosen (b): one optional field pair on the request, no new file, no server change.
- Table values: "as approved" over a cost-first variant; the owner's choice.

## The parts, as decided

- `sutra_app/engine/model_choice.py` and `model_choice.json`: the table and four pure functions (read a check, name a problem, build a workflow's how, pick the model for an attempt).
- `CompletionRequest` gains `provider` and `model` and accepts the five effort levels. `llm.ask` passes them. The router keeps them as `RouteContext.plan_pick` and uses that pick only when no owner pick and no session choice applies; a plan pick that cannot run is noted as "the plan's choice", never "your choice".
- `j2.py` (vendored, patch P89): the reply format asks for `check` and `check_reason`; the validator refuses a false `code`; registration stores `how` on the workflow when it has a zone; builder calls take model and effort from it; a failed check run is counted in `check_fails`; neither key goes into the agents' state, so no prompt grows.
- `adaptation.md` (P89, prompt-changing): the proposal lists `check` and `check_reason`, with a short section on the two answers.
- `j2_studio.record` (P89) adds `how` to a part's record; the team page's part drawer shows a "Runs on" row in React.
- Decision D551. P88 and D550 are left for work in flight on another branch.

## Left to the builder

The exact wording of code-made reasons, the test rig for a mock run, and the row's styling inside the existing part drawer.
