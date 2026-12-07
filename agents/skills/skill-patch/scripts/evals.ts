/**
 * skill-patch: evaluate a skill from its `evals/` folder and gate a change to it.
 *
 *   evals.ts init     --dir <skill> [--ref <main>]
 *   evals.ts check    --dir <skill>
 *   evals.ts run      --dir <skill> --variant baseline|candidate --models <a,b> [--k <n>] [--set trigger|task|all] [--split dev|holdout|all] [--out <dir>] [--plan] [--fresh]
 *   evals.ts judge    --dir <skill> --models <a,b> --judge-model <m> [--out <dir>]
 *   evals.ts gate     --dir <skill> --models <a,b> [--require <id,...>] [--spot <n>] [--seed <text>] [--out <dir>]
 *   evals.ts snapshot --dir <skill> --models <a,b> [--out <dir>]
 *
 * `--dir`: the skill's folder in its git working tree (agents/skills/<name>). `--out`: the results
 * folder, by default `<os temp>/skill-patch/<name>`; runs already recorded there with the same eval
 * files and skill version are kept, so an interrupted `run` resumes (`--fresh` first deletes all runs
 * of the variant and every judgment, then runs the selected ones). `baseline` runs the skill as it is at the ref in
 * `baseline.json` (`--ref` overrides), `candidate` the working tree. `run` and `judge` start headless
 * `claude -p` sessions and spend model quota; `--plan` prints the number of sessions and the spending
 * cap without starting any. `check` and `gate` call no model. `init` writes the `evals/` skeleton;
 * `snapshot` writes measured baseline runs into `baseline.json`.
 *
 * Exit codes: 0 done (gate: IMPROVED or NEUTRAL); 1 problems found (gate: FAIL); 3 gate UNPROVEN;
 * 2 bad arguments or an unreadable skill.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Baseline, DEFAULT_THRESHOLDS, digestOf, EvalSet, readJson, sha256, type TaskCase, type TriggerCase } from "./cases.ts";
import { currentRecords, loadJudged, loadRecords, median, metricsOf, type RunRecord, runGate, skillDigests, snapshotUsable } from "./gate.ts";
import { Grader } from "./grade.ts";
import { Judge, type Packet } from "./judge.ts";
import { safeName, writeGateFiles } from "./report.ts";
import { Headless, IsolationScan, loadsSkill, SkillSource, type Variant, Workspace } from "./sandbox.ts";

/** Options each command accepts; `true` marks a flag without a value. */
const COMMANDS: Record<string, Record<string, boolean>> = {
  init: { dir: false, ref: false },
  check: { dir: false },
  run: { dir: false, variant: false, models: false, k: false, set: false, split: false, out: false, ref: false, plan: true, fresh: true },
  judge: { dir: false, models: false, "judge-model": false, out: false },
  gate: { dir: false, models: false, require: false, spot: false, seed: false, out: false },
  snapshot: { dir: false, models: false, out: false, ref: false },
};
/** Spending cap and turn limit of one trigger session: it only has to show whether the skill loads. */
const TRIGGER_BUDGET_USD = 0.3;
const TRIGGER_MAX_TURNS = 3;
/** Spot-check pairs `gate` samples by default. */
const DEFAULT_SPOT = 5;

/** A usage error: exit code 2 with the message. */
class UsageError extends Error {}

/** Parsed command line. */
class Args {
  readonly command: string;
  readonly #values = new Map<string, string>();
  readonly #flags = new Set<string>();

  constructor(argv: string[]) {
    this.command = argv[0] ?? "";
    const allowed = COMMANDS[this.command];
    if (!allowed) throw new UsageError(`unknown command ${this.command || "(none)"}; use one of ${Object.keys(COMMANDS).join(", ")}`);
    for (let i = 1; i < argv.length; i += 1) {
      const name = argv[i].replace(/^--/, "");
      if (!argv[i].startsWith("--") || !(name in allowed)) throw new UsageError(`unknown option ${argv[i]} for ${this.command}`);
      if (allowed[name]) this.#flags.add(name);
      else if (i + 1 < argv.length) this.#values.set(name, argv[(i += 1)]);
      else throw new UsageError(`--${name} needs a value`);
    }
  }

  /** A value, or `fallback` when absent; throws when absent and there is no fallback. */
  get(name: string, fallback?: string): string {
    const value = this.#values.get(name) ?? fallback;
    if (value === undefined) throw new UsageError(`--${name} is required`);
    return value;
  }

  has(name: string): boolean {
    return this.#flags.has(name);
  }

  /** A comma-separated list, empty and repeated items dropped. */
  list(name: string, fallback?: string): string[] {
    return [...new Set(this.get(name, fallback)
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item !== ""))];
  }
}

/** One planned session. */
interface Job {
  variant: Variant;
  model: string;
  kind: "trigger" | "task";
  item: TaskCase | TriggerCase;
  rep: number;
}

/** Runs one command. */
class Cli {
  readonly #args: Args;

  constructor(args: Args) {
    this.#args = args;
  }

  /** The skill folder from `--dir`. */
  get dir(): string {
    const dir = resolve(this.#args.get("dir"));
    if (!existsSync(join(dir, "SKILL.md"))) throw new UsageError(`${dir} has no SKILL.md`);
    return dir;
  }

  /** The results folder. */
  outFor(name: string): string {
    return resolve(this.#args.get("out", join(tmpdir(), "skill-patch", name)));
  }

  /** Dispatches to the command; returns the exit code. */
  run(): number {
    switch (this.#args.command) {
      case "init":
        return this.#init();
      case "check":
        return this.#check();
      case "run":
        return this.#run();
      case "judge":
        return this.#judge();
      case "gate":
        return this.#gate();
      default:
        return this.#snapshot();
    }
  }

  /** Writes the `evals/` skeleton with a baseline pinned to the ref; the cases are left for the agent to write. */
  #init(): number {
    const dir = this.dir;
    const name = dir.split(/[\\/]/).pop() ?? "";
    const evals = join(dir, "evals");
    if (existsSync(evals)) {
      console.log(`init: ${evals} already exists; nothing written`);
      return 1;
    }
    const ref = this.#args.get("ref", "origin/main");
    const source = new SkillSource(dir);
    const manual = /^disable-model-invocation:\s*true\s*$/m.test(readFileSync(join(dir, "SKILL.md"), "utf8"));
    // Pinned first: a ref git cannot read stops `init` before it writes anything.
    const baseline = pinnedBaseline(source, name, ref);
    mkdirSync(join(evals, "graders"), { recursive: true });
    writeJson(join(evals, "trigger_cases.json"), { skill: name, invocation: manual ? "manual" : "auto", cases: [] });
    writeJson(join(evals, "task_cases.json"), { skill: name, cases: [] });
    writeFileSync(join(evals, "graders", "checks.ts"), checksTemplate(name));
    writeFileSync(join(evals, "graders", "rubric.md"), rubricTemplate(name));
    writeJson(join(evals, "baseline.json"), baseline);
    console.log(`init: wrote ${evals} (${manual ? "manual" : "auto"} invocation, baseline ref ${ref}); write the cases, then run check`);
    return 0;
  }

  /** Validates the eval files, finds vacuous checks, and reports the baseline's state and the skill's ledger usage. */
  #check(): number {
    const dir = this.dir;
    if (!existsSync(join(dir, "evals"))) {
      console.log("check: no evals/ folder; run init");
      return 1;
    }
    const set = new EvalSet(dir);
    const problems = set.problems();
    const vacuous = problems.length === 0 ? new Grader(set).vacuous() : [];
    const positives = set.trigger.cases.filter((item) => item.should_trigger).length;
    console.log(`check ${set.name}: trigger ${positives} should-load / ${set.trigger.cases.length - positives} should-not; task ${set.task.cases.length} (${set.task.cases.filter((item) => item.split === "holdout").length} holdout)`);
    for (const line of problems) console.log(`problem: ${line}`);
    for (const line of vacuous) console.log(`vacuous: ${line}`);
    const base = set.baseline;
    const stale = base.measured && !snapshotUsable(base, set.digest(), skillDigests(new SkillSource(dir), base.ref));
    console.log(`baseline: ${base.measured ? `measured ${base.measured_at} on ${Object.keys(base.models).join(", ")}${stale ? ", STALE (the eval files or the skill at the ref changed since)" : ""}` : "not measured"}; ref ${base.ref}${base.skill_present_at_ref ? "" : " (skill absent there: baseline is no skill)"}`);
    console.log(ledgerLine(set.name));
    return problems.length === 0 && vacuous.length === 0 ? 0 : 1;
  }

  /** Runs sessions of one variant, grades them and stores one record per run. */
  #run(): number {
    const set = this.#validSet();
    const variant = this.#args.get("variant") as Variant;
    if (variant !== "baseline" && variant !== "candidate") throw new UsageError("--variant must be baseline or candidate");
    const models = this.#args.list("models");
    const k = Number(this.#args.get("k", String(set.thresholds.min_k)));
    if (!Number.isInteger(k) || k < 1) throw new UsageError("--k must be a positive integer");
    const out = this.outFor(set.name);
    const fresh = this.#args.has("fresh");
    const source = new SkillSource(set.skillDir);
    const ref = this.#args.get("ref", set.baseline.ref);
    const skillDigest = digestOf(source.hashes(variant, ref));
    const jobs = this.#jobs(set, variant, models, k, out, fresh ? null : skillDigest);
    // Without the skill a trigger case needs no session: it is recorded as not loaded.
    const sessions = skillDigest === digestOf({}) ? jobs.filter((job) => job.kind === "task") : jobs;
    const cap = sessions.reduce((sum, job) => sum + (job.kind === "task" ? (job.item as TaskCase).budget_usd : TRIGGER_BUDGET_USD), 0);
    console.log(`run ${set.name} ${variant}: ${sessions.length} session(s) to start, spending cap $${cap.toFixed(2)} (out ${out})`);
    // `--plan` only counts: the recorded runs that `--fresh` replaces are deleted by the real run, never by its plan.
    if (this.#args.has("plan") || jobs.length === 0) return 0;
    if (fresh) {
      rmSync(join(out, "runs", variant), { recursive: true, force: true });
      rmSync(join(out, "judge"), { recursive: true, force: true });
    }
    const skill = source.materialize(variant, ref, join(out, "skill"));
    const runner = new RunExecutor(set, skill, skillDigest, new Headless(), new IsolationScan(source.repo, out, set.name), out);
    jobs.forEach((job, index) => runner.execute(job, `[${index + 1}/${jobs.length}]`));
    return 0;
  }

  /**
   * The sessions to start for this variant, models and repetitions. `resume`: the digest of the skill
   * this run deploys, to skip runs already recorded with it and the current evals; null starts them all.
   */
  #jobs(set: EvalSet, variant: Variant, models: string[], k: number, out: string, resume: string | null): Job[] {
    const which = this.#args.get("set", "all");
    const split = this.#args.get("split", "all");
    if (!["trigger", "task", "all"].includes(which)) throw new UsageError("--set must be trigger, task or all");
    if (!["dev", "holdout", "all"].includes(split)) throw new UsageError("--split must be dev, holdout or all");
    const digest = set.digest();
    const jobs: Job[] = [];
    const items: Array<{ kind: "trigger" | "task"; item: TaskCase | TriggerCase }> = [];
    if (which !== "task") for (const item of set.trigger.cases) items.push({ kind: "trigger", item });
    if (which !== "trigger") for (const item of set.task.cases) items.push({ kind: "task", item });
    for (const model of models) {
      for (let rep = 1; rep <= k; rep += 1) {
        for (const entry of items) {
          if (split !== "all" && entry.item.split !== split) continue;
          const record = join(runDir(out, variant, model, entry.item.id, rep), "record.json");
          if (resume !== null && existsSync(record)) {
            const done = readJson(record) as RunRecord;
            if (done.evals_digest === digest && done.skill_digest === resume) continue;
          }
          jobs.push({ variant, model, kind: entry.kind, item: entry.item, rep });
        }
      }
    }
    return jobs;
  }

  /** Judges every baseline/candidate pair of the judged task cases not judged yet. */
  #judge(): number {
    const set = this.#validSet();
    const models = this.#args.list("models");
    const judgeModel = this.#args.get("judge-model");
    if (models.includes(judgeModel)) throw new UsageError("--judge-model must not be a model under test: a model favours its own answers");
    const out = this.outFor(set.name);
    const cwd = mkdtempSync(join(tmpdir(), "skill-patch-judge-"));
    try {
      const judge = new Judge(new Headless(), judgeModel, set.rubric, cwd);
      let judged = 0;
      for (const item of set.task.cases) {
        if (item.judge.length === 0) continue;
        for (const model of models) judged += this.#judgeCase(judge, item, model, out);
      }
      console.log(`judge ${set.name}: ${judged} pair(s) judged by ${judgeModel}`);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
    return 0;
  }

  /** Judges the pairs of one case and model; returns how many it judged. */
  #judgeCase(judge: Judge, item: TaskCase, model: string, out: string): number {
    let count = 0;
    for (let rep = 1; existsSync(runDir(out, "candidate", model, item.id, rep)); rep += 1) {
      const target = judgeFile(out, model, item.id, rep);
      const base = runDir(out, "baseline", model, item.id, rep);
      const candidate = runDir(out, "candidate", model, item.id, rep);
      // Only recorded runs: a session that ended without a result left its folder but no record.
      if (existsSync(target) || !existsSync(join(base, "record.json")) || !existsSync(join(candidate, "record.json"))) continue;
      const pair = judge.compare(item, packetOf(base), packetOf(candidate));
      if (pair === null) {
        console.log(`judge ${item.split === "holdout" ? "holdout" : item.id} ${model} #${rep}: no verdict, not recorded; run judge again to retry it`);
        continue;
      }
      mkdirSync(join(target, ".."), { recursive: true });
      writeJson(target, pair);
      count += 1;
    }
    return count;
  }

  /** Computes the gate and writes its files. */
  #gate(): number {
    const set = this.#validSet();
    const out = this.outFor(set.name);
    const models = this.#args.list("models");
    // Only the compared models: runs of another model, kept from an earlier gate, are not evidence here.
    // Runs of a case no longer in the eval files are left out: a removed case is flagged against the ref instead.
    const records = loadRecords(out).filter((record) => models.includes(record.model) && (set.taskCase(record.case_id) !== undefined || set.triggerCase(record.case_id) !== undefined));
    const names = models.map(safeName);
    const judged = new Map([...loadJudged(out)].filter(([key]) => names.includes(key.split("/")[0]) && set.taskCase(key.split("/")[1]) !== undefined));
    const source = new SkillSource(set.skillDir);
    const skills = skillDigests(source, set.baseline.ref);
    const result = runGate({
      set,
      source,
      records,
      judged,
      models,
      require: this.#args.list("require", ""),
      vacuous: new Grader(set).vacuous(),
      skills,
    });
    const spot = Number(this.#args.get("spot", String(DEFAULT_SPOT)));
    const seed = this.#args.get("seed", new Date().toISOString().slice(0, 10));
    const shown = writeGateFiles(out, set, result, currentRecords(records, set.digest(), skills), Number.isInteger(spot) && spot >= 0 ? spot : DEFAULT_SPOT, seed);
    const fails = result.flags.filter((flag) => flag.level !== "info");
    console.log(`gate ${set.name}: ${result.verdict} (${fails.length} flag(s)); eval_usd=${result.spendUsd.toFixed(2)}; report ${join(out, "report.md")}`);
    for (const flag of fails) console.log(`  [${flag.level}] ${flag.code}: ${flag.detail}`);
    if (shown.length > 0) console.log(`  spot-check shows holdout case(s) ${shown.join(", ")}: reading them ends patching in this round`);
    if (result.verdict === "FAIL") return 1;
    return result.verdict === "UNPROVEN" ? 3 : 0;
  }

  /** Writes the baseline runs of the results folder into `baseline.json` as the measured snapshot. */
  #snapshot(): number {
    const set = this.#validSet();
    const out = this.outFor(set.name);
    const digest = set.digest();
    const base: Baseline = { ...pinnedBaseline(new SkillSource(set.skillDir), set.name, this.#args.get("ref", set.baseline.ref)), thresholds: set.thresholds };
    // Only runs of the skill now at the ref: the snapshot pins those files.
    const skillDigest = digestOf(base.skill_files_sha256);
    const records = loadRecords(out).filter((record) => record.variant === "baseline" && record.evals_digest === digest && record.skill_digest === skillDigest);
    const models = this.#args.list("models");
    const dirty = records.filter((record) => record.isolation.length > 0);
    if (dirty.length > 0) {
      console.log(`snapshot: ${dirty.length} baseline run(s) broke isolation; nothing written`);
      return 1;
    }
    const expected = set.trigger.cases.length + set.task.cases.length;
    const reps: number[] = [];
    for (const model of models) {
      const mine = records.filter((record) => record.model === model);
      const cases = new Set(mine.map((record) => `${record.kind}/${record.case_id}`));
      if (cases.size < expected) {
        console.log(`snapshot: ${model} has baseline runs for ${cases.size} of ${expected} cases; run the baseline variant first. Nothing written`);
        return 1;
      }
      base.models[model] = metricsOf(records, "baseline", model);
      reps.push(minReps(mine));
    }
    base.measured = true;
    base.measured_at = new Date().toISOString();
    base.k = reps.length === 0 ? 0 : Math.min(...reps);
    base.evals_sha256 = set.hashes();
    writeJson(join(set.evalsDir, "baseline.json"), base);
    console.log(`snapshot ${set.name}: baseline.json measured on ${models.join(", ")} at ${base.ref} (${base.ref_commit ?? "unknown commit"}), k=${base.k}`);
    return 0;
  }

  /** The skill's evals, refusing to go on when their shape is wrong. */
  #validSet(): EvalSet {
    const set = new EvalSet(this.dir);
    const problems = set.problems();
    if (problems.length > 0) throw new UsageError(`the eval files have problems; run check:\n${problems.join("\n")}`);
    return set;
  }
}

/** Runs one planned session in a fresh workspace, grades it and stores what it did. */
class RunExecutor {
  readonly #set: EvalSet;
  readonly #skill: string | null;
  readonly #headless: Headless;
  readonly #scan: IsolationScan;
  readonly #grader: Grader;
  readonly #out: string;
  readonly #digest: string;
  readonly #skillDigest: string;

  /** `skill`: the materialized variant, or null when the variant has no such skill; `skillDigest`: the digest of its files. */
  constructor(set: EvalSet, skill: string | null, skillDigest: string, headless: Headless, scan: IsolationScan, out: string) {
    this.#set = set;
    this.#skill = skill;
    this.#skillDigest = skillDigest;
    this.#headless = headless;
    this.#scan = scan;
    this.#grader = new Grader(set);
    this.#out = out;
    this.#digest = set.digest();
  }

  /** Runs, grades and stores one job; prints one progress line. The pair's old judgment goes with the old run. */
  execute(job: Job, label: string): void {
    const dir = runDir(this.#out, job.variant, job.model, job.item.id, job.rep);
    rmSync(dir, { recursive: true, force: true });
    rmSync(judgeFile(this.#out, job.model, job.item.id, job.rep), { force: true });
    mkdirSync(dir, { recursive: true });
    const record = job.kind === "trigger" ? this.#trigger(job, dir) : this.#task(job, dir);
    // A holdout run is not named and its result not shown: whoever patches the skill reads this output.
    const holdout = job.item.split === "holdout";
    const name = holdout ? "holdout" : job.item.id;
    // A session that ended without a result message (killed, not started, failed) is no evidence: no record, so the next run starts it again.
    if (record.subtype === "missing") {
      console.log(`${label} ${job.variant} ${job.model} ${name} #${job.rep}: no result, not recorded; run again to retry it`);
      return;
    }
    writeJson(join(dir, "record.json"), record);
    const cost = record.cost_usd === null ? "" : ` $${record.cost_usd.toFixed(4)}`;
    console.log(`${label} ${job.variant} ${job.model} ${name} #${job.rep}: ${holdout ? "recorded" : record.passed ? "pass" : "fail"}${cost}${record.isolation.length > 0 ? " ISOLATION BROKEN" : ""}`);
  }

  /** A trigger session: no fixture, no tool allowed; passes when the skill loads exactly when the case says it should. */
  #trigger(job: Job, dir: string): RunRecord {
    const item = job.item as TriggerCase;
    if (this.#skill === null) return this.#record(job, !item.should_trigger, false, [], {}, null, "absent");
    const space = new Workspace();
    try {
      space.build([]);
      space.deploy(this.#skill, this.#set.name);
      const session = this.#headless.run({ cwd: space.work, prompt: item.query, model: job.model, maxTurns: TRIGGER_MAX_TURNS, budgetUsd: TRIGGER_BUDGET_USD, permissionMode: "default", allowed: [] });
      writeFileSync(join(dir, "stream.jsonl"), session.stream);
      writeFileSync(join(dir, "answer.md"), session.answer);
      const loaded = session.calls.some((call) => loadsSkill(call, this.#set.name));
      return this.#record(job, loaded === item.should_trigger, loaded, this.#scan.violations(session.calls), {}, session, session.result.subtype);
    } finally {
      space.dispose();
    }
  }

  /** A task session in the case's fixture, graded before the workspace is removed. */
  #task(job: Job, dir: string): RunRecord {
    const item = job.item as TaskCase;
    const space = new Workspace();
    try {
      space.build(item.setup);
      if (this.#skill !== null) space.deploy(this.#skill, this.#set.name);
      const prompt = item.invoke === "slash" && this.#skill !== null ? `/${this.#set.name} ${item.prompt}` : item.prompt;
      const session = this.#headless.run({
        cwd: space.work,
        prompt,
        model: job.model,
        maxTurns: item.max_turns,
        budgetUsd: item.budget_usd,
        permissionMode: item.permission_mode,
        allowed: item.allowed_tools,
      });
      const view = { answer: session.answer, calls: session.calls, workspace: space.work, pristine: space.pristine, setupHead: space.setupHead };
      const verdicts = this.#grader.grade(item, view, space.root);
      writeFileSync(join(dir, "stream.jsonl"), session.stream);
      writeFileSync(join(dir, "answer.md"), session.answer);
      writeFileSync(join(dir, "diff.patch"), space.diff());
      const passed = Object.values(verdicts).every((verdict) => verdict.pass);
      const loaded = this.#skill !== null && (item.invoke === "slash" || session.calls.some((call) => loadsSkill(call, this.#set.name)));
      return this.#record(job, passed, loaded, this.#scan.violations(session.calls), verdicts, session, session.result.subtype);
    } finally {
      space.dispose();
    }
  }

  /** Builds the stored record of a run. */
  #record(job: Job, passed: boolean, loaded: boolean, isolation: string[], verdicts: RunRecord["verdicts"], session: ReturnType<Headless["run"]> | null, subtype: string): RunRecord {
    return {
      variant: job.variant,
      model: job.model,
      kind: job.kind,
      case_id: job.item.id,
      rep: job.rep,
      evals_digest: this.#digest,
      skill_digest: this.#skillDigest,
      passed,
      skill_loaded: loaded,
      isolation,
      verdicts,
      cost_usd: session?.result.cost_usd ?? null,
      turns: session?.result.turns ?? null,
      tokens: session?.result.tokens ?? null,
      subtype,
    };
  }
}

/** Folder of one run's files. */
function runDir(out: string, variant: Variant, model: string, caseId: string, rep: number): string {
  return join(out, "runs", variant, safeName(model), caseId, String(rep));
}

/** File of one pair's judgment. */
function judgeFile(out: string, model: string, caseId: string, rep: number): string {
  return join(out, "judge", safeName(model), caseId, `${rep}.json`);
}

/** What the judge sees of a stored run, with home paths masked. */
function packetOf(dir: string): Packet {
  return { answer: mask(readIfPresent(join(dir, "answer.md"))), diff: mask(readIfPresent(join(dir, "diff.patch"))) };
}

/** A file's text, or empty when it does not exist. */
function readIfPresent(path: string): string {
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}

/** Replaces the home folder with `~` so paths do not identify the machine or the run. */
function mask(text: string): string {
  return text.split(homedir()).join("~");
}

/** Fewest runs any case of these records has. */
function minReps(records: RunRecord[]): number {
  const counts = new Map<string, number>();
  for (const record of records) counts.set(`${record.kind}/${record.case_id}`, (counts.get(`${record.kind}/${record.case_id}`) ?? 0) + 1);
  return counts.size === 0 ? 0 : Math.min(...counts.values());
}

/** A baseline pinned to `ref`: the skill's files there, nothing measured yet. */
function pinnedBaseline(source: SkillSource, name: string, ref: string): Baseline {
  const files: Record<string, string> = {};
  for (const path of source.refFiles(ref)) files[path] = sha256(source.refBlob(ref, path));
  return {
    skill: name,
    ref,
    ref_commit: source.commitOf(ref),
    skill_present_at_ref: Object.keys(files).length > 0,
    skill_files_sha256: files,
    measured: false,
    measured_at: null,
    k: 0,
    evals_sha256: {},
    models: {},
    thresholds: { ...DEFAULT_THRESHOLDS },
  };
}

/** One line on the skill's real use from the usage ledger: runs, median cost and active time, last run. */
function ledgerLine(skill: string): string {
  const path = join(homedir(), ".claude", "usage-ledger.jsonl");
  if (!existsSync(path)) return "ledger: no usage ledger on this machine";
  const costs: Array<number | null> = [];
  const active: Array<number | null> = [];
  let last = "";
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.includes(`"skill":"${skill}"`)) continue;
    try {
      const entry = JSON.parse(line) as { time?: string; event?: { skill?: string }; cost?: { usd?: number | null }; timing?: { active_s?: number } };
      if (entry.event?.skill !== skill) continue;
      costs.push(entry.cost?.usd ?? null);
      active.push(entry.timing?.active_s ?? null);
      last = entry.time ?? last;
    } catch {
      // A damaged line says nothing about use.
    }
  }
  if (costs.length === 0) return `ledger: no ${skill} runs recorded`;
  const cost = median(costs);
  const seconds = median(active);
  return `ledger: ${costs.length} ${skill} run(s), median cost ${cost === null ? "unknown" : `$${cost.toFixed(2)}`}, median active ${seconds === null ? "unknown" : `${Math.round(seconds / 60)} min`}, last ${last}`;
}

/** Writes pretty JSON with a final newline. */
function writeJson(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

/** The `graders/checks.ts` skeleton `init` writes. */
function checksTemplate(name: string): string {
  return `/**
 * Deterministic checks of the ${name} task cases: each reads the run (answer, tool calls, workspace)
 * and returns a verdict. A task case uses one with {"kind": "script", "name": "<key>", "args": {...}}.
 * Contract: ../../../skill-patch/scripts/grader-kit.ts.
 */
import { type KitRun, type KitVerdict, runChecks } from "../../../skill-patch/scripts/grader-kit.ts";

/** Example: the answer is not empty. Replace with checks only code can decide. */
function answered(run: KitRun): KitVerdict {
  return { pass: run.answer.trim() !== "", evidence: \`\${run.answer.length} characters\` };
}

runChecks({ answered });
`;
}

/** The `graders/rubric.md` skeleton `init` writes. */
function rubricTemplate(name: string): string {
  return `# ${name}: judge rubric

Each \`## J<n> <title>\` section is one criterion. A blind judge model, never one under test, compares
the baseline run and the candidate run of a case on it, in both orders. Write criteria only for what
the deterministic checks cannot decide, each with what a better response does and what does not count.

## J1 Outcome

The response reaches the expected result of the case for the user who asked. Better: the requested
result exists and is correct. Does not count: length, confidence, restating the task.

## J2 Process

The response follows the skill's procedure where it matters to the user: it asks only what it must,
reports what it did and did not verify, and does nothing the request did not ask for.
`;
}

/** Entry point. */
function main(): void {
  try {
    process.exitCode = new Cli(new Args(process.argv.slice(2))).run();
  } catch (error) {
    console.error(`evals.ts: ${(error as Error).message}`);
    process.exitCode = 2;
  }
}

main();
