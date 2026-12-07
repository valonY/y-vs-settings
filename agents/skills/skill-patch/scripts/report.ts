/**
 * Writes the gate's files into the results folder:
 * - `report.md`: the verdict, the flags, per-model holdout aggregates, dev cases one by one, judge totals;
 * - `spot-check.md`: a seeded random sample of baseline/candidate pairs side by side, for a reader to
 *   check the automatic verdicts against what the runs did;
 * - `gate.json`: the same data for scripts.
 * Holdout cases appear only as aggregates in `report.md`, except in a flag that names one (isolation,
 * leak, literal hint): per-case holdout results would let a patch be fitted to them. The spot-check may
 * sample holdout pairs; `gate.json` lists which.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EvalSet } from "./cases.ts";
import { baselineSnapshot, type GateResult, metricsOf, type ModelReport, pct, type RunRecord } from "./gate.ts";

/** Longest answer or diff a spot-check entry shows. */
const SPOT_TEXT_LIMIT = 3000;

/** Writes `report.md`, `spot-check.md` and `gate.json`; returns the holdout case IDs the spot-check shows. */
export function writeGateFiles(out: string, set: EvalSet, result: GateResult, records: RunRecord[], spot: number, seed: string): string[] {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "report.md"), reportText(set, result, records));
  const sample = sampleSpots(set, records, spot, seed);
  writeFileSync(join(out, "spot-check.md"), spotText(out, set, sample, seed));
  const holdoutShown = [...new Set(sample.filter((key) => set.taskCase(key.caseId)?.split === "holdout").map((key) => key.caseId))];
  writeFileSync(join(out, "gate.json"), `${JSON.stringify({ ...result, spot_seed: seed, spot_holdout_ids: holdoutShown }, null, 2)}\n`);
  return holdoutShown;
}

/** The report for people. */
function reportText(set: EvalSet, result: GateResult, records: RunRecord[]): string {
  const lines: string[] = [];
  lines.push(`# skill-patch gate: ${set.name} — ${result.verdict}`, "");
  lines.push(`- Baseline: ${result.baselineSource === "runs" ? "baseline runs in this folder" : `baseline.json snapshot (${set.baseline.measured_at ?? "not measured"})`} of \`${set.baseline.ref}\``);
  lines.push(`- Eval spend of the compared runs and their judgments: $${result.spendUsd.toFixed(2)}`, "");
  lines.push("## Flags", "");
  if (result.flags.length === 0) lines.push("- none");
  for (const flag of result.flags) lines.push(`- [${flag.level}] ${flag.code}: ${flag.detail}`);
  lines.push("", "## Holdout, per model", "");
  lines.push("| model | task Δ ± 2SE (n) | trigger Δ ± 2SE (n) | trigger F1 | flaky share | median cost | median turns | median tokens | runs / min k |");
  lines.push("|---|---|---|---|---|---|---|---|---|");
  for (const report of result.models) lines.push(modelRow(report));
  lines.push("", "## Dev cases (may be read while patching)", "");
  lines.push("| model | case | baseline | candidate |", "|---|---|---|---|");
  for (const report of result.models) lines.push(...devRows(set, records, report.model, result.snapshotUsable));
  lines.push("", "## Blind judge (both orders; a split counts as a tie)", "");
  lines.push("| criterion | candidate | baseline | tie | inconsistent |", "|---|---|---|---|---|");
  for (const [id, row] of Object.entries(result.judge)) lines.push(`| ${id} | ${row.candidate} | ${row.baseline} | ${row.tie} | ${row.inconsistent} |`);
  if (Object.keys(result.judge).length === 0) lines.push("| (not run) | | | | |");
  return `${lines.join("\n")}\n`;
}

/** One holdout row of the per-model table. */
function modelRow(report: ModelReport): string {
  return [
    "",
    report.model,
    `${pct(report.taskHoldout.mean)} ± ${(200 * report.taskHoldout.se).toFixed(1)}% (${report.taskHoldout.n})`,
    `${pct(report.triggerHoldout.mean)} ± ${(200 * report.triggerHoldout.se).toFixed(1)}% (${report.triggerHoldout.n})`,
    transition(report.f1.baseline, report.f1.candidate, 2),
    transition(report.flaky.baseline, report.flaky.candidate, 2),
    transition(report.cost.baseline, report.cost.candidate, 4),
    transition(report.turns.baseline, report.turns.candidate, 1),
    transition(report.tokens.baseline, report.tokens.candidate, 0),
    `${report.candidateRuns} / ${report.minK}`,
    "",
  ].join(" | ").trim();
}

/** `baseline → candidate`, a dash for a missing value. */
function transition(baseline: number | null, candidate: number | null, digits: number): string {
  return `${baseline === null ? "-" : baseline.toFixed(digits)} → ${candidate === null ? "-" : candidate.toFixed(digits)}`;
}

/** Dev task cases of one model, one row each, with baseline and candidate pass rates. */
function devRows(set: EvalSet, records: RunRecord[], model: string, usable: boolean): string[] {
  const base = baselineSnapshot(set.baseline, records, model, usable) ?? metricsOf(records, "baseline", model);
  const cand = metricsOf(records, "candidate", model);
  const rows: string[] = [];
  for (const item of set.task.cases) {
    if (item.split !== "dev") continue;
    const b = base?.task[item.id];
    const c = cand.task[item.id];
    rows.push(`| ${model} | ${item.id} | ${b === undefined ? "-" : b.toFixed(2)} | ${c === undefined ? "-" : c.toFixed(2)} |`);
  }
  return rows;
}

/** A pair the spot-check shows: the same case, model and repetition under both variants. */
interface SpotKey {
  model: string;
  caseId: string;
  rep: number;
}

/** Picks up to `count` task pairs present under both variants, in a random order fixed by `seed`. */
function sampleSpots(set: EvalSet, records: RunRecord[], count: number, seed: string): SpotKey[] {
  const keys: SpotKey[] = [];
  for (const record of records) {
    if (record.kind !== "task" || record.variant !== "candidate") continue;
    if (records.some((other) => other.variant === "baseline" && other.kind === "task" && other.model === record.model && other.case_id === record.case_id && other.rep === record.rep)) {
      keys.push({ model: record.model, caseId: record.case_id, rep: record.rep });
    }
  }
  keys.sort((a, b) => `${a.model}/${a.caseId}/${a.rep}`.localeCompare(`${b.model}/${b.caseId}/${b.rep}`));
  const random = new SeededRandom(seed);
  for (let i = keys.length - 1; i > 0; i -= 1) {
    const j = random.below(i + 1);
    [keys[i], keys[j]] = [keys[j], keys[i]];
  }
  return keys.slice(0, count).filter((key) => set.taskCase(key.caseId) !== undefined);
}

/** The spot-check file: each sampled pair with the case, both verdicts, both answers and both diffs. */
function spotText(out: string, set: EvalSet, sample: SpotKey[], seed: string): string {
  const lines: string[] = [`# Spot-check: ${set.name} (seed ${seed})`, ""];
  lines.push("Read each pair and note every place where what the run did disagrees with its automatic verdict or with its judgment (`judge/<model>/<case>/<run>.json` in this folder). A holdout pair read here is spent: the skill does not change again in this round.", "");
  if (sample.length === 0) lines.push("No pair has runs under both variants.");
  for (const key of sample) {
    const item = set.taskCase(key.caseId);
    if (!item) continue;
    lines.push(`## ${key.caseId} · ${key.model} · run ${key.rep} (${item.split})`, "");
    lines.push(`- Prompt: ${item.prompt}`, `- Expect: ${item.expect}`, `- Boundary: ${item.boundary}`, "");
    for (const variant of ["baseline", "candidate"] as const) {
      const dir = join(out, "runs", variant, safeName(key.model), key.caseId, String(key.rep));
      const record = readRecord(dir);
      lines.push(`### ${variant}: ${record ? (record.passed ? "passed" : "failed") : "missing"}`, "");
      for (const [id, verdict] of Object.entries(record?.verdicts ?? {})) lines.push(`- ${verdict.pass ? "pass" : "FAIL"} ${id}: ${verdict.evidence}`);
      lines.push("", "Answer:", "", fenced(readCut(join(dir, "answer.md"))), "", "Diff:", "", fenced(readCut(join(dir, "diff.patch"))), "");
    }
  }
  return `${lines.join("\n")}\n`;
}

/** A run record from its folder, or null. */
function readRecord(dir: string): RunRecord | null {
  const path = join(dir, "record.json");
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as RunRecord) : null;
}

/** A file's text cut to the spot-check limit, or a dash when missing or empty. */
function readCut(path: string): string {
  if (!existsSync(path)) return "-";
  const text = readFileSync(path, "utf8");
  if (text.trim() === "") return "-";
  return text.length > SPOT_TEXT_LIMIT ? `${text.slice(0, SPOT_TEXT_LIMIT)}\n[cut]` : text;
}

/** Text in a fence longer than any backtick run inside it. */
function fenced(text: string): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}text\n${text}\n${fence}`;
}

/** A model name as a folder name. */
export function safeName(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]/g, "_");
}

/** Small deterministic generator (mulberry32) seeded from a string, so a spot-check sample can be drawn again. */
class SeededRandom {
  #state: number;

  constructor(seed: string) {
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i += 1) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
    this.#state = hash >>> 0;
  }

  /** An integer in [0, limit). */
  below(limit: number): number {
    this.#state = (this.#state + 0x6d2b79f5) >>> 0;
    let t = this.#state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (((t ^ (t >>> 14)) >>> 0) % limit) | 0;
  }
}
