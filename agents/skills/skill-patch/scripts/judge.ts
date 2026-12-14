/**
 * Blind pairwise judging by a model that is not under test.
 *
 * For one task case, one tested model and one repetition, the baseline run and the candidate run are
 * shown as "Response 1" and "Response 2" with run paths masked, and the judge picks a winner per
 * rubric criterion. Every pair is judged twice with the order swapped; a criterion counts for a side
 * only when both orders pick it, otherwise it is a tie. The judge session has no tools.
 */
import type { TaskCase } from "./cases.ts";
import type { Headless } from "./sandbox.ts";

/** Most characters of one response (answer plus workspace diff) the judge sees; both sides are cut alike. */
const RESPONSE_LIMIT = 12_000;
/** Spending cap of one judge session. */
const JUDGE_BUDGET_USD = 0.5;

/** What the judge sees of one run. */
export interface Packet {
  answer: string;
  diff: string;
}

/** Result of one criterion over both orders. `inconsistent`: the two orders disagreed, so it counts as a tie. */
export interface CriterionResult {
  winner: "baseline" | "candidate" | "tie";
  inconsistent: boolean;
  reasons: string[];
}

/** One judged pair: per criterion, and what the two judge sessions cost. */
export interface JudgedPair {
  criteria: Record<string, CriterionResult>;
  cost_usd: number;
}

/** Judges baseline/candidate pairs with one model. */
export class Judge {
  readonly #headless: Headless;
  readonly #model: string;
  readonly #rubric: Map<string, string>;
  readonly #cwd: string;

  /** `cwd`: an empty folder the judge session starts in. */
  constructor(headless: Headless, model: string, rubric: Map<string, string>, cwd: string) {
    this.#headless = headless;
    this.#model = model;
    this.#rubric = rubric;
    this.#cwd = cwd;
  }

  /**
   * Judges one pair in both orders and reconciles the two verdicts. Null when a judge session ended
   * without a result or with an error, or its reply is not JSON or gives a criterion no valid pick: no
   * verdict, so the pair is judged again next time.
   */
  compare(item: TaskCase, baseline: Packet, candidate: Packet): JudgedPair | null {
    const first = this.#ask(item, baseline, candidate);
    const second = this.#ask(item, candidate, baseline);
    if (first.failed || second.failed) return null;
    const criteria: Record<string, CriterionResult> = {};
    for (const id of item.judge) {
      const a = sideOf(first.picks[id], "baseline", "candidate");
      const b = sideOf(second.picks[id], "candidate", "baseline");
      const agreed = a === b;
      criteria[id] = { winner: agreed ? a : "tie", inconsistent: !agreed, reasons: [first.reasons[id] ?? "", second.reasons[id] ?? ""] };
    }
    return { criteria, cost_usd: first.cost + second.cost };
  }

  /** One judge session with `one` shown first. */
  #ask(item: TaskCase, one: Packet, two: Packet): { picks: Record<string, string>; reasons: Record<string, string>; cost: number; failed: boolean } {
    const session = this.#headless.run({
      cwd: this.#cwd,
      prompt: promptFor(item, this.#rubric, one, two),
      model: this.#model,
      maxTurns: 1,
      budgetUsd: JUDGE_BUDGET_USD,
      permissionMode: "default",
      allowed: [],
      tools: "",
    });
    const parsed = parseVerdict(session.answer);
    // A reply that is not JSON, or that gives a criterion no valid pick, is no verdict: it must not read as a tie.
    const unread = parsed === null || item.judge.some((id) => !(id in parsed.picks));
    return { picks: parsed?.picks ?? {}, reasons: parsed?.reasons ?? {}, cost: session.result.cost_usd ?? 0, failed: unread || session.result.subtype === "missing" || session.result.is_error };
  }
}

/** Maps a judge's pick ("1", "2" or "tie") to a side, given which side was shown first. */
function sideOf(pick: string | undefined, first: "baseline" | "candidate", second: "baseline" | "candidate"): "baseline" | "candidate" | "tie" {
  if (pick === "1") return first;
  if (pick === "2") return second;
  return "tie";
}

/** The judge prompt: the task, the expected result, the criteria and two masked responses. */
function promptFor(item: TaskCase, rubric: Map<string, string>, one: Packet, two: Packet): string {
  const criteria = item.judge.map((id) => `${id}: ${rubric.get(id) ?? ""}`).join("\n\n");
  const keys = item.judge.map((id) => `"${id}": {"winner": "1" | "2" | "tie", "reason": "<one sentence>"}`).join(", ");
  return [
    "You compare two anonymous responses an AI assistant gave to the same task. You do not know which system produced which, and their order is random.",
    "Judge each criterion on its own, only by what the responses show. Prefer a tie to a guess. Length is not quality.",
    "",
    "Task the assistant was given:",
    fence(item.prompt),
    "Expected result:",
    fence(item.expect),
    "Criteria:",
    criteria,
    "",
    "Response 1:",
    fence(render(one)),
    "Response 2:",
    fence(render(two)),
    "",
    `Reply with one JSON object and nothing else: {${keys}}`,
  ].join("\n");
}

/** One response as the judge sees it: the answer, then the workspace diff, cut to the limit. */
function render(packet: Packet): string {
  const text = `FINAL ANSWER:\n${packet.answer}\n\nFILES CHANGED (diff):\n${packet.diff || "(none)"}`;
  return text.length > RESPONSE_LIMIT ? `${text.slice(0, RESPONSE_LIMIT)}\n[cut]` : text;
}

/** Wraps text in a fence the text cannot close. */
function fence(text: string): string {
  return `<<<<<<\n${text.split("<<<<<<").join("<<< <<<").split(">>>>>>").join(">>> >>>")}\n>>>>>>`;
}

/** Reads the judge's JSON reply, keeping the criteria that have a valid pick ("1", "2" or "tie"); null when the reply holds no JSON object. */
function parseVerdict(answer: string): { picks: Record<string, string>; reasons: Record<string, string> } | null {
  const picks: Record<string, string> = {};
  const reasons: Record<string, string> = {};
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(answer.slice(start, end + 1)) as Record<string, { winner?: unknown; reason?: unknown }>;
    for (const [id, value] of Object.entries(parsed)) {
      // A missing or unknown `winner` leaves the criterion out, which `#ask` reads as no verdict: it must not turn into a tie.
      const winner = String(value?.winner);
      if (winner !== "1" && winner !== "2" && winner !== "tie") continue;
      picks[id] = winner;
      reasons[id] = String(value?.reason ?? "").slice(0, 300);
    }
  } catch {
    return null;
  }
  return { picks, reasons };
}
