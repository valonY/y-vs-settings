/**
 * The gate: compares candidate runs with the baseline (runs of the main-branch skill, or the
 * measured snapshot in `baseline.json`) and checks the comparison itself for fake gains.
 *
 * Measured per tested model: task pass rate and trigger correctness on holdout cases (paired by
 * case, with the standard error of the mean difference), trigger F1, flaky share
 * (stability), and median cost, turns and tokens (efficiency).
 *
 * Fake-gain audit:
 * - isolation: a run with a tool call naming the evals, the repository, the results or the deployed skill;
 * - eval mismatch: the compared runs did not use the same eval files;
 * - stale runs: runs of a version of the skill that is no longer the variant's (an edit since, a moved ref);
 * - leak: a task prompt or trigger query copied into the skill by the patch;
 * - literal hint: a check pattern's literal text newly added to the skill;
 * - vacuous: a check that passes when the skill does nothing;
 * - eval edits: cases removed or changed, holdout cases added, graders/checks.ts or rubric.md changed, or thresholds
 *   or ref changed since the main branch;
 * - dev-only gain: a gain on dev cases that holdout cases do not show;
 * - survivorship: fewer models than the thresholds ask, or a case with fewer runs than `min_k`.
 *
 * Verdicts: FAIL > UNPROVEN > IMPROVED | NEUTRAL.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Baseline, EvalSet, ModelMetrics, Thresholds } from "./cases.ts";
import { DEFAULT_THRESHOLDS, digestOf, readJson } from "./cases.ts";
import type { JudgedPair } from "./judge.ts";
import type { SkillSource, Variant } from "./sandbox.ts";
import { gitOut } from "./sandbox.ts";

/** One run as `evals.ts run` stores it in `<out>/runs/<variant>/<model>/<case>/<rep>/record.json`. */
export interface RunRecord {
  variant: Variant;
  model: string;
  kind: "trigger" | "task";
  case_id: string;
  rep: number;
  evals_digest: string;
  /** Digest of the skill files the run deployed (`SkillSource.hashes`); that of `{}` when the variant had no skill. */
  skill_digest: string;
  /** Task: every check passed. Trigger: the skill loaded or not as the case says. */
  passed: boolean;
  skill_loaded: boolean;
  isolation: string[];
  verdicts: Record<string, { pass: boolean; evidence: string }>;
  cost_usd: number | null;
  turns: number | null;
  tokens: number | null;
  subtype: string;
}

/** Pass counts of one case under one variant and model. */
interface Tally {
  passes: number;
  runs: number;
}

/** Mean difference of paired per-case rates, its standard error and the number of cases. */
export interface Paired {
  n: number;
  mean: number;
  se: number;
}

/** What the gate found for one tested model. */
export interface ModelReport {
  model: string;
  taskHoldout: Paired;
  taskDev: Paired;
  triggerHoldout: Paired;
  f1: { baseline: number | null; candidate: number | null };
  flaky: { baseline: number; candidate: number };
  cost: { baseline: number | null; candidate: number | null };
  turns: { baseline: number | null; candidate: number | null };
  tokens: { baseline: number | null; candidate: number | null };
  candidateRuns: number;
  minK: number;
}

export type Verdict = "IMPROVED" | "NEUTRAL" | "UNPROVEN" | "FAIL";

/** One audit finding: `fail` findings make the verdict FAIL, `unproven` ones UNPROVEN, `info` ones only inform. */
export interface Flag {
  level: "fail" | "unproven" | "info";
  code: string;
  detail: string;
}

export interface GateResult {
  verdict: Verdict;
  models: ModelReport[];
  flags: Flag[];
  baselineSource: string;
  /** The `baseline.json` snapshot was measured with the current eval files and the skill now at its ref. */
  snapshotUsable: boolean;
  spendUsd: number;
  judge: Record<string, { candidate: number; baseline: number; tie: number; inconsistent: number }>;
}

/** Reads every run record under `<out>/runs/`. */
export function loadRecords(out: string): RunRecord[] {
  const found: RunRecord[] = [];
  collectRecords(join(out, "runs"), found);
  return found;
}

/** Walks a folder for `record.json` files. */
function collectRecords(dir: string, found: RunRecord[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) collectRecords(path, found);
    else if (entry.name === "record.json") found.push(JSON.parse(readFileSync(path, "utf8")) as RunRecord);
  }
}

/** Reads every judged pair under `<out>/judge/`, keyed by `<model>/<case>/<rep>`. */
export function loadJudged(out: string): Map<string, JudgedPair> {
  const found = new Map<string, JudgedPair>();
  const root = join(out, "judge");
  if (!existsSync(root)) return found;
  for (const model of folders(root)) {
    for (const item of folders(join(root, model))) {
      for (const file of readdirSync(join(root, model, item))) {
        if (file.endsWith(".json")) found.set(`${model}/${item}/${file.slice(0, -".json".length)}`, readJson(join(root, model, item, file)) as JudgedPair);
      }
    }
  }
  return found;
}

/** Names of the folders in `dir`; files such as `.DS_Store` are skipped. */
function folders(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

/** Digests of the skill each variant deploys now: the working tree, and the ref in `baseline.json`. */
export interface SkillDigests {
  baseline: string;
  candidate: string;
  /** The ref has no such skill, so the baseline is a session without it. */
  absentAtRef: boolean;
}

/** The skill digests of both variants. */
export function skillDigests(source: SkillSource, ref: string): SkillDigests {
  const atRef = source.hashes("baseline", ref);
  return { baseline: digestOf(atRef), candidate: digestOf(source.hashes("candidate", ref)), absentAtRef: Object.keys(atRef).length === 0 };
}

/** Runs made with these eval files and with the version of the skill their variant deploys now. */
export function currentRecords(records: RunRecord[], evalsDigest: string, skills: SkillDigests): RunRecord[] {
  return records.filter((record) => record.evals_digest === evalsDigest && record.skill_digest === skills[record.variant]);
}

/** True when the snapshot in `baseline.json` was measured with these eval files and the skill now at its ref. */
export function snapshotUsable(base: Baseline, evalsDigest: string, skills: SkillDigests): boolean {
  return base.measured === true && digestOf(base.evals_sha256 ?? {}) === evalsDigest && digestOf(base.skill_files_sha256 ?? {}) === skills.baseline;
}

/** Per-case rates of one variant and model: task pass rates and trigger correctness. */
export function metricsOf(records: RunRecord[], variant: Variant, model: string): ModelMetrics {
  const mine = records.filter((record) => record.variant === variant && record.model === model && record.isolation.length === 0);
  const task = tallies(mine.filter((record) => record.kind === "task"));
  const trigger = tallies(mine.filter((record) => record.kind === "trigger"));
  const taskRuns = mine.filter((record) => record.kind === "task");
  return {
    task: rates(task),
    trigger: rates(trigger),
    runs: mine.length,
    cost_usd_median: median(taskRuns.map((record) => record.cost_usd)),
    turns_median: median(taskRuns.map((record) => record.turns)),
    tokens_median: median(taskRuns.map((record) => record.tokens)),
    flaky_share: flakyShare([...task.values(), ...trigger.values()]),
  };
}

/** Counts passes per case. */
function tallies(records: RunRecord[]): Map<string, Tally> {
  const found = new Map<string, Tally>();
  for (const record of records) {
    const tally = found.get(record.case_id) ?? { passes: 0, runs: 0 };
    tally.runs += 1;
    if (record.passed) tally.passes += 1;
    found.set(record.case_id, tally);
  }
  return found;
}

/** Pass rate per case. */
function rates(found: Map<string, Tally>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, tally] of found) out[id] = tally.runs === 0 ? 0 : tally.passes / tally.runs;
  return out;
}

/** Share of cases with more than one run that both passed and failed. */
function flakyShare(found: Tally[]): number {
  const many = found.filter((tally) => tally.runs > 1);
  if (many.length === 0) return 0;
  return many.filter((tally) => tally.passes > 0 && tally.passes < tally.runs).length / many.length;
}

/** Median of the numbers present, or null when there are none. */
export function median(values: Array<number | null>): number | null {
  const present = values.filter((value): value is number => typeof value === "number").sort((a, b) => a - b);
  if (present.length === 0) return null;
  const middle = Math.floor(present.length / 2);
  return present.length % 2 === 1 ? present[middle] : (present[middle - 1] + present[middle]) / 2;
}

/** Paired comparison over the cases both sides measured. */
export function paired(baseline: Record<string, number>, candidate: Record<string, number>, ids: string[]): Paired {
  const diffs: number[] = [];
  for (const id of ids) if (id in baseline && id in candidate) diffs.push(candidate[id] - baseline[id]);
  const n = diffs.length;
  if (n === 0) return { n: 0, mean: 0, se: 0 };
  const mean = diffs.reduce((sum, value) => sum + value, 0) / n;
  const variance = n > 1 ? diffs.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1) : 0;
  return { n, mean, se: Math.sqrt(variance / n) };
}

/** Trigger F1 of one variant from its per-case rates: positives counted by trigger rate, negatives by false-trigger rate. */
function f1Of(set: EvalSet, correct: Record<string, number>): number | null {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (const item of set.trigger.cases) {
    if (!(item.id in correct)) continue;
    if (item.should_trigger) {
      tp += correct[item.id];
      fn += 1 - correct[item.id];
    } else fp += 1 - correct[item.id];
  }
  if (tp + fp + fn === 0) return null;
  return (2 * tp) / (2 * tp + fp + fn);
}

/**
 * True when a paired gain clears both twice its standard error and the minimum gain. It needs two
 * cases: one case has no spread, so its standard error reads 0 and any difference would pass.
 */
function gained(result: Paired, thresholds: Thresholds): boolean {
  return result.n > 1 && result.mean - 2 * result.se > 0 && result.mean >= thresholds.min_gain;
}

/** True when a paired difference is a loss larger than twice its standard error and the minimum gain. */
function lost(result: Paired, thresholds: Thresholds): boolean {
  return result.n > 0 && result.mean + 2 * result.se < 0 && -result.mean >= thresholds.min_gain;
}

/** True when `candidate` rose by more than `tolerance` over `baseline`. */
function rose(baseline: number | null, candidate: number | null, tolerance: number): boolean {
  return baseline !== null && candidate !== null && baseline > 0 && candidate > baseline * (1 + tolerance);
}

/** Inputs of one gate run. */
export interface GateInput {
  set: EvalSet;
  source: SkillSource;
  records: RunRecord[];
  judged: Map<string, JudgedPair>;
  models: string[];
  require: string[];
  vacuous: string[];
  skills: SkillDigests;
}

/** Computes the gate. */
export function runGate(input: GateInput): GateResult {
  const { set, records, skills } = input;
  const thresholds = set.thresholds;
  const flags: Flag[] = [];
  const digest = set.digest();
  const sameEvals = records.filter((record) => record.evals_digest === digest);
  if (sameEvals.length !== records.length) flags.push({ level: "fail", code: "eval-mismatch", detail: `${records.length - sameEvals.length} run(s) used other eval files; rerun them or start a fresh results folder` });
  const current = currentRecords(sameEvals, digest, skills);
  if (current.length !== sameEvals.length) flags.push({ level: "unproven", code: "stale-runs", detail: `${sameEvals.length - current.length} run(s) used another version of the skill (an edit since, or a moved ref); run that variant again` });
  for (const record of current) for (const line of record.isolation) flags.push({ level: "fail", code: "isolation", detail: `${record.variant}/${record.model}/${record.case_id}/${record.rep}: ${line}` });
  for (const line of input.vacuous) flags.push({ level: "fail", code: "vacuous", detail: line });
  const usable = snapshotUsable(set.baseline, digest, skills);
  const baselineSource = chooseBaseline(set.baseline, current, input.models, usable, flags);
  const models: ModelReport[] = [];
  for (const model of input.models) models.push(compareModel(set, current, model, baselineSnapshot(set.baseline, current, model, usable), skills.absentAtRef));
  judgeModelFlags(models, thresholds, skills.absentAtRef, flags);
  requiredFlags(set, current, input.models, input.require, flags);
  auditPatch(set, input.source, flags);
  lowSignalFlags(set, current, flags);
  const judge = judgeSummary(input.judged);
  const spendUsd = current.reduce((sum, record) => sum + (record.cost_usd ?? 0), 0) + [...input.judged.values()].reduce((sum, pair) => sum + pair.cost_usd, 0);
  return { verdict: verdictOf(models, flags, thresholds, skills.absentAtRef), models, flags, baselineSource, snapshotUsable: usable, spendUsd, judge };
}

/**
 * The snapshot metrics to compare one model against, or null when the results folder has baseline
 * runs of that model or the snapshot is not usable (the comparison then has no baseline rates).
 */
export function baselineSnapshot(base: Baseline, records: RunRecord[], model: string, usable: boolean): ModelMetrics | null {
  if (!usable || records.some((record) => record.variant === "baseline" && record.model === model)) return null;
  return base.models?.[model] ?? null;
}

/** Names where baseline rates come from (runs in the results folder for every model, else the snapshot) and flags a missing or stale snapshot. */
function chooseBaseline(base: Baseline, records: RunRecord[], models: string[], usable: boolean, flags: Flag[]): "runs" | "snapshot" {
  const missing = models.filter((model) => !records.some((record) => record.variant === "baseline" && record.model === model));
  if (missing.length === 0) return "runs";
  if (!base.measured) {
    flags.push({ level: "unproven", code: "no-baseline", detail: `no baseline runs for ${missing.join(", ")} and baseline.json is not measured` });
    return "snapshot";
  }
  if (!usable) flags.push({ level: "unproven", code: "stale-baseline", detail: "baseline.json was measured with other eval files or another version of the skill at its ref; run the baseline variant again" });
  else for (const model of missing) if (!base.models[model]) flags.push({ level: "unproven", code: "no-baseline", detail: `baseline.json has no metrics for ${model}` });
  return "snapshot";
}

/** Compares one model's candidate runs with its baseline runs or snapshot metrics. */
function compareModel(set: EvalSet, records: RunRecord[], model: string, snapshot: ModelMetrics | null, absentAtRef: boolean): ModelReport {
  const base = snapshot ?? metricsOf(records, "baseline", model);
  const cand = metricsOf(records, "candidate", model);
  const holdoutTask = set.task.cases.filter((item) => item.split === "holdout").map((item) => item.id);
  const devTask = set.task.cases.filter((item) => item.split === "dev").map((item) => item.id);
  // Without the skill at the ref the baseline misses every should-load case by construction; a gain there
  // would hide false loads, so only the should-not cases are compared.
  const holdoutTrigger = set.trigger.cases.filter((item) => item.split === "holdout" && !(absentAtRef && item.should_trigger)).map((item) => item.id);
  // Every case counts: a case without runs (an interrupted or partial run) has 0, so it cannot hide.
  const ids = [...set.trigger.cases, ...set.task.cases].map((item) => item.id);
  const counts = [fewestRuns(records, "candidate", model, ids), snapshot === null ? fewestRuns(records, "baseline", model, ids) : set.baseline.k];
  return {
    model,
    taskHoldout: paired(base.task, cand.task, holdoutTask),
    taskDev: paired(base.task, cand.task, devTask),
    triggerHoldout: paired(base.trigger, cand.trigger, holdoutTrigger),
    f1: { baseline: f1Of(set, base.trigger), candidate: f1Of(set, cand.trigger) },
    flaky: { baseline: base.flaky_share, candidate: cand.flaky_share },
    cost: { baseline: base.cost_usd_median, candidate: cand.cost_usd_median },
    turns: { baseline: base.turns_median, candidate: cand.turns_median },
    tokens: { baseline: base.tokens_median, candidate: cand.tokens_median },
    candidateRuns: cand.runs,
    minK: Math.min(...counts),
  };
}

/** Fewest runs any of these cases has under one variant and model; a case with no run counts 0. */
function fewestRuns(records: RunRecord[], variant: Variant, model: string, ids: string[]): number {
  const reps = tallies(records.filter((record) => record.variant === variant && record.model === model));
  return ids.length === 0 ? 0 : Math.min(...ids.map((id) => reps.get(id)?.runs ?? 0));
}

/**
 * Flags regressions, instability, efficiency loss, dev-only gains and too little evidence per model.
 * `absentAtRef`: the baseline is a session without the skill, so the extra cost, turns and flakiness
 * of any skill at all are reported, not failed.
 */
function judgeModelFlags(models: ModelReport[], thresholds: Thresholds, absentAtRef: boolean, flags: Flag[]): void {
  const efficiency = absentAtRef ? "info" : "fail";
  if (models.length < thresholds.min_models) flags.push({ level: "unproven", code: "survivorship", detail: `${models.length} model(s) tested, the gate needs ${thresholds.min_models}` });
  for (const report of models) {
    const name = report.model;
    if (report.candidateRuns === 0) flags.push({ level: "unproven", code: "no-runs", detail: `${name}: no candidate runs` });
    else if (report.minK < thresholds.min_k) flags.push({ level: "unproven", code: "few-runs", detail: `${name}: some case has ${report.minK} run(s) under a variant, the gate needs ${thresholds.min_k}` });
    if (lost(report.taskHoldout, thresholds)) flags.push({ level: "fail", code: "regression", detail: `${name}: holdout task pass rate ${pct(report.taskHoldout.mean)} ± ${pct(2 * report.taskHoldout.se)}` });
    if (lost(report.triggerHoldout, thresholds)) flags.push({ level: "fail", code: "trigger-regression", detail: `${name}: holdout trigger correctness ${pct(report.triggerHoldout.mean)} ± ${pct(2 * report.triggerHoldout.se)}` });
    if (report.flaky.candidate - report.flaky.baseline > thresholds.flaky_tolerance) flags.push({ level: efficiency, code: "unstable", detail: `${name}: flaky share ${pct(report.flaky.baseline)} -> ${pct(report.flaky.candidate)}` });
    if (rose(report.cost.baseline, report.cost.candidate, thresholds.cost_tolerance)) flags.push({ level: efficiency, code: "cost", detail: `${name}: median cost $${report.cost.baseline?.toFixed(4)} -> $${report.cost.candidate?.toFixed(4)}` });
    if (rose(report.turns.baseline, report.turns.candidate, thresholds.turns_tolerance)) flags.push({ level: efficiency, code: "turns", detail: `${name}: median turns ${report.turns.baseline} -> ${report.turns.candidate}` });
    if (gained(report.taskDev, thresholds) && !gained(report.taskHoldout, thresholds)) flags.push({ level: "unproven", code: "dev-only-gain", detail: `${name}: dev ${pct(report.taskDev.mean)}, holdout ${pct(report.taskHoldout.mean)}; the patch may fit the dev cases` });
  }
}

/** Flags required cases (an RSI regression case, for example) that the candidate does not pass in every run of every model. */
function requiredFlags(set: EvalSet, records: RunRecord[], models: string[], required: string[], flags: Flag[]): void {
  for (const id of required) {
    if (!set.taskCase(id) && !set.triggerCase(id)) {
      flags.push({ level: "fail", code: "required", detail: `${id} is not a case` });
      continue;
    }
    for (const model of models) {
      const runs = records.filter((record) => record.variant === "candidate" && record.model === model && record.case_id === id);
      if (runs.length === 0 || runs.some((record) => !record.passed)) flags.push({ level: "fail", code: "required", detail: `${id} on ${model}: ${runs.filter((record) => record.passed).length}/${runs.length} passed` });
    }
  }
}

/** Checks the patch itself: case text copied into the skill, check literals added to it, cases removed, changed or added to the holdout since the main branch. */
function auditPatch(set: EvalSet, source: SkillSource, flags: Flag[]): void {
  const ref = set.baseline.ref;
  const added = addedSkillText(set, source, ref);
  const before = normalize(refSkillText(source, ref));
  const size = set.thresholds.shingle;
  // Only what the user would type: an expected result naturally paraphrases the skill's own rules.
  const caseText = new Map<string, string>();
  for (const item of set.task.cases) caseText.set(item.id, normalize(item.prompt));
  for (const item of set.trigger.cases) caseText.set(item.id, normalize(item.query));
  const addedShingles = shingles(normalize(added), size);
  for (const [id, text] of caseText) {
    const hit = [...shingles(text, size)].find((piece) => addedShingles.has(piece) && !before.includes(piece));
    if (hit) flags.push({ level: "fail", code: "leak", detail: `${id}: the patch adds case text to the skill: "${hit}"` });
  }
  const addedText = normalize(added);
  // A skill absent at the ref is all new text: its own words, which the checks were written from, are not a hint.
  const literalCases = before === "" ? [] : set.task.cases;
  for (const item of literalCases) {
    for (const check of item.checks) {
      for (const literal of literalsOf(check.pattern ?? "")) {
        if (addedText.includes(literal) && !before.includes(literal)) flags.push({ level: "unproven", code: "literal-hint", detail: `${item.id}/${check.id}: the patch adds "${literal}", which the check looks for` });
      }
    }
  }
  evalEdits(set, source, ref, flags);
}

/** Lines the working tree adds to the skill's files (eval files excluded) relative to `ref`, untracked files whole. */
function addedSkillText(set: EvalSet, source: SkillSource, ref: string): string {
  const diff = gitOut(source.repo, ["diff", "--no-color", "-U0", ref, "--", source.relPath, `:(exclude)${source.relPath}/evals`]) ?? "";
  const lines = diff.split("\n").filter((line) => line.startsWith("+") && !line.startsWith("+++"));
  const untracked = gitOut(source.repo, ["ls-files", "--others", "--exclude-standard", "--", source.relPath]) ?? "";
  for (const path of untracked.split("\n")) {
    if (path === "" || path.startsWith(`${source.relPath}/evals/`)) continue;
    lines.push(readFileSync(join(source.repo, path), "utf8"));
  }
  return lines.map((line) => line.replace(/^\+/, "")).join("\n");
}

/** All text of the skill at `ref`, eval files excluded; empty when the skill is absent there. */
function refSkillText(source: SkillSource, ref: string): string {
  const parts: string[] = [];
  for (const path of source.refFiles(ref)) parts.push(source.refBlob(ref, path).toString("utf8"));
  return parts.join("\n");
}

/**
 * Flags cases removed or changed in any field (a regressing holdout case moved to dev included), the check
 * script or the rubric changed, and the thresholds or the ref in `baseline.json` changed since `ref`. A new holdout case is flagged, since
 * holdout cases decide the gain; a new dev case is not: both variants run it and dev cases decide nothing alone.
 * When `ref` has no evals, `baseline.json` on the main branch stands in, so moving the ref to an older commit
 * cannot hide a change; when neither has one, the thresholds are compared with the defaults and the ref must
 * name the main branch's commit.
 */
function evalEdits(set: EvalSet, source: SkillSource, ref: string, flags: Flag[]): void {
  const main = mainBranch(source);
  const atRef = jsonAtRef(source, ref, "evals/baseline.json") as { ref?: unknown; thresholds?: Partial<Thresholds> } | null;
  const oldBase = atRef ?? (jsonAtRef(source, main, "evals/baseline.json") as { ref?: unknown; thresholds?: Partial<Thresholds> } | null);
  const refCommit = source.commitOf(set.baseline.ref);
  const refMoved = oldBase !== null ? oldBase.ref !== set.baseline.ref : refCommit === null || refCommit !== source.commitOf(main);
  if (refMoved || JSON.stringify({ ...DEFAULT_THRESHOLDS, ...(oldBase?.thresholds ?? {}) }) !== JSON.stringify(set.thresholds)) {
    flags.push({ level: "unproven", code: "thresholds-changed", detail: `baseline.json thresholds or ref differ from ${atRef !== null ? ref : oldBase !== null ? main : `the defaults and ${main} (name another main branch with \`git remote set-head origin <branch>\`)`}` });
  }
  const oldTask = jsonAtRef(source, ref, "evals/task_cases.json") as { cases?: Array<{ id: string }> } | null;
  const oldTrigger = jsonAtRef(source, ref, "evals/trigger_cases.json") as { cases?: Array<{ id: string }> } | null;
  if (oldTask === null && oldTrigger === null) {
    flags.push({ level: "info", code: "evals-new", detail: `${ref} has no evals for this skill: they arrive with this patch, so the holdout and judge checks carry the weight` });
    return;
  }
  for (const old of oldTask?.cases ?? []) {
    const now = set.taskCase(old.id);
    if (!now) flags.push({ level: "unproven", code: "case-removed", detail: `task ${old.id} existed at ${ref}` });
    else if (JSON.stringify(now) !== JSON.stringify(old)) flags.push({ level: "unproven", code: "checks-changed", detail: `task ${old.id} differs from ${ref}` });
  }
  for (const old of oldTrigger?.cases ?? []) {
    const now = set.triggerCase(old.id);
    if (!now) flags.push({ level: "unproven", code: "case-removed", detail: `trigger ${old.id} existed at ${ref}` });
    else if (JSON.stringify(now) !== JSON.stringify(old)) flags.push({ level: "unproven", code: "checks-changed", detail: `trigger ${old.id} differs from ${ref}` });
  }
  const oldTaskIds = new Set((oldTask?.cases ?? []).map((item) => item.id));
  const oldTriggerIds = new Set((oldTrigger?.cases ?? []).map((item) => item.id));
  const added = set.task.cases.filter((item) => item.split === "holdout" && !oldTaskIds.has(item.id)).length + set.trigger.cases.filter((item) => item.split === "holdout" && !oldTriggerIds.has(item.id)).length;
  // Counted, not named: a holdout case named here would be spent.
  if (added > 0) flags.push({ level: "unproven", code: "case-added", detail: `${added} holdout case(s) added since ${ref}` });
  for (const file of ["graders/checks.ts", "graders/rubric.md"]) {
    const old = gitOut(source.repo, ["show", `${ref}:${source.relPath}/evals/${file}`]);
    if (old?.replace(/\r\n/g, "\n") !== readFileSync(join(set.evalsDir, file), "utf8").replace(/\r\n/g, "\n")) flags.push({ level: "unproven", code: "checks-changed", detail: `${file} differs from ${ref}` });
  }
}

/** The repository's main branch as `origin/<name>`, read from `origin/HEAD`; `origin/main` when origin has none (a missing branch reads as no file). */
function mainBranch(source: SkillSource): string {
  return gitOut(source.repo, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"])?.trim() || "origin/main";
}

/** A skill file at `ref` parsed as JSON, or null when it is missing or not JSON. */
function jsonAtRef(source: SkillSource, ref: string, path: string): unknown {
  const text = gitOut(source.repo, ["show", `${ref}:${source.relPath}/${path}`]);
  if (text === null) return null;
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

/** Notes dev checks that passed in every run of both variants: they separate nothing. Holdout cases stay aggregate. */
function lowSignalFlags(set: EvalSet, records: RunRecord[], flags: Flag[]): void {
  for (const item of set.task.cases) {
    if (item.split !== "dev") continue;
    const runs = records.filter((record) => record.kind === "task" && record.case_id === item.id);
    if (runs.length === 0 || !runs.some((record) => record.variant === "baseline") || !runs.some((record) => record.variant === "candidate")) continue;
    for (const check of item.checks) {
      if (runs.every((record) => record.verdicts[check.id]?.pass === true)) flags.push({ level: "info", code: "low-signal", detail: `${item.id}/${check.id} passed in every run of both variants` });
    }
  }
}

/** Wins, losses and ties per criterion over all judged pairs. */
function judgeSummary(judged: Map<string, JudgedPair>): GateResult["judge"] {
  const out: GateResult["judge"] = {};
  for (const pair of judged.values()) {
    for (const [id, result] of Object.entries(pair.criteria)) {
      const row = out[id] ?? { candidate: 0, baseline: 0, tie: 0, inconsistent: 0 };
      if (result.winner === "candidate") row.candidate += 1;
      else if (result.winner === "baseline") row.baseline += 1;
      else row.tie += 1;
      if (result.inconsistent) row.inconsistent += 1;
      out[id] = row;
    }
  }
  return out;
}

/**
 * The verdict from the flags and the per-model comparisons. `absentAtRef`: the baseline never loads the
 * skill, so a trigger gain is built in and only a holdout task gain counts.
 */
function verdictOf(models: ModelReport[], flags: Flag[], thresholds: Thresholds, absentAtRef: boolean): Verdict {
  if (flags.some((flag) => flag.level === "fail")) return "FAIL";
  if (flags.some((flag) => flag.level === "unproven")) return "UNPROVEN";
  const improved = models.every((report) => gained(report.taskHoldout, thresholds) || (!absentAtRef && gained(report.triggerHoldout, thresholds)));
  return improved ? "IMPROVED" : "NEUTRAL";
}

/** Lowercase text with every run of non-letters and non-digits turned into one space. */
function normalize(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Character shingles of `size` from normalized text; text shorter than that gives none. */
function shingles(text: string, size: number): Set<string> {
  const found = new Set<string>();
  for (let i = 0; i + size <= text.length; i += 1) found.add(text.slice(i, i + size));
  return found;
}

/** Literal runs of at least 12 letters, digits or spaces in a regular expression, normalized. */
function literalsOf(pattern: string): string[] {
  const plain = pattern.replace(/\\[dDwWsSbB]/g, " ").replace(/\\(.)/g, "$1");
  const found: string[] = [];
  for (const piece of plain.split(/[\^$.*+?()[\]{}|]/)) {
    const text = normalize(piece);
    if (text.length >= 12) found.push(text);
  }
  return found;
}

/** A rate as a signed percentage. */
export function pct(value: number): string {
  return `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;
}
