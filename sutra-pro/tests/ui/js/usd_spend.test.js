"use strict";
// E35 (D467): the live view's words for what a run has spent against its dollar limit, "budget reached" and "Raise budget" kept in the plain texts,
// and a run that waits at its budget: it shows Raise budget and Stop here, never Start over (review R1-2).
// Everything is taken from the ported page itself. Run with: node --test tests/ui/js/usd_spend.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "../../../sutra_app/ui");
const PAGE = fs.readFileSync(path.join(ROOT, "pages/j2_ui.html"), "utf8");
const line = from => { const i = PAGE.indexOf(from); assert.ok(i >= 0, `${from} is in the page`); return PAGE.slice(i, PAGE.indexOf("\n", i)); };
const block = from => { const i = PAGE.indexOf(from); assert.ok(i >= 0, `${from} is in the page`); return PAGE.slice(i, PAGE.indexOf("\n}", i) + 2); };
const ctx = vm.createContext({});
ctx.window = ctx;
ctx.BudgetChip = require(path.join(ROOT, "static/js/budget_chip.js"));
const cleaners = PAGE.slice(PAGE.indexOf("const AGENT = "), PAGE.indexOf("const STAGES = [")).split("\nconst usdWords")[0];
const raise = PAGE.slice(PAGE.indexOf("function sRaise("), PAGE.indexOf("function sCardClick("));
vm.runInContext([line("const usdWords = "), cleaners, line("const isReady = "), line("const failed = "),
  'const APPROVE = ["send_confirm", "approval", "ruling_budget"], sNoun = () => "website", esc = String;',
  block("function sPhase("), raise, line("function optLabel("),
  "this.got = {usdWords, plain, failed, sPhase, sRaise, optLabel};"].join("\n"), ctx);
const {usdWords, plain, failed, sPhase, sRaise, optLabel} = ctx.got;

const OPTIONS = ["Raise budget by $10 and keep going. Or type your own amount", "Stop here"];
const waiting = {status: "waiting", outcome: "Stopped: budget reached, $20.10 of $20.", error: null, usd: {used: 20.1, limit: 20},
  paused: {kind: "limit", budget_stop: true, choices: ["continue", "stop"], questions: [{question: "Raise budget by $10 and keep going, or stop here?", options: OPTIONS, budget: [10, 0]}]}};

test("spend is shown against the limit", () => {
  assert.equal(usdWords({usd: {used: 3.1234, limit: 20}}), "$3.12 of $20 spent");
  assert.equal(usdWords({usd: {used: 0, limit: 12.5}}), "$0 of $12.50 spent");
  assert.equal(usdWords(waiting), "$20.10 of $20 spent");
});
test("no dollar limit, no words", () => {
  for (const s of [{}, {usd: null}, {usd: {used: 0, limit: 0}}]) assert.equal(usdWords(s), "");
});
test("the stop line keeps its word; other budgets stay plain", () => {
  assert.equal(plain("Stopped: budget reached, $20.40 of $20."), "Stopped: budget reached, $20.40 of $20.");
  assert.equal(plain("the budget is tight"), "The effort is tight");
});
test("a run waiting at its budget is not over: nothing says Start over", () => {
  assert.equal(failed(waiting), false);
  assert.equal(sPhase(waiting, [{}]), "Waiting for your answer");
});
test("its card offers Raise budget and Stop here", () => {
  assert.deepEqual(OPTIONS.map(o => optLabel("limit", o)), OPTIONS);
  const html = sRaise(waiting, "limit", true);
  assert.match(html, /value="\$10"/);
  assert.match(html, /data-raise>Raise budget<\/button>/);
});
test("a dollar question's own box asks for an amount, any other question's for your own words", () => {
  const from = PAGE.indexOf('(live && s.paused && s.paused.usd ?'), hint = PAGE.slice(from, PAGE.indexOf(")", from) + 1);
  const box = (live, s) => vm.runInContext(`(function (live, s) { return ${hint}; })`, ctx)(live, s);
  assert.equal(box(true, {paused: {usd: true}}), "Or type an amount, like $5…");
  for (const [live, s] of [[true, {paused: {}}], [true, {}], [false, {paused: {usd: true}}]]) assert.equal(box(live, s), "Or say it in your own words…");
});
test("any other dollar question keeps its own button", () => {
  const s = {...waiting, outcome: "Paused: ...", paused: {kind: "limit", questions: [{options: ["Add $10 and keep going: more", "Finish"], budget: [10, 0]}]}};
  assert.match(sRaise(s, "limit", true), /data-raise>Add and keep going<\/button>/);
});
test("a run that really stopped, or crashed, still says so", () => {
  assert.equal(failed({...waiting, paused: null}), true);
  assert.equal(sPhase({...waiting, paused: null}, []), "The team stopped here. You can start over.");
  assert.equal(failed({error: "x", paused: waiting.paused, outcome: ""}), true);
  assert.equal(failed({outcome: "Crashed: x", paused: null}), true);
});
