/**
 * Deterministic checks for the ux-craft eval task cases (`../task_cases.json`).
 *
 * Each check inspects only the run (`answer`, `calls`, `workspace`, `pristine`) and fails on the
 * null run (untouched fixture, empty answer, no tool calls) unless the case marks `holds_on_null`.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  type KitRun,
  type KitVerdict,
  readWorkspace,
  runChecks,
} from "../../../skill-patch/scripts/grader-kit.ts";

/** Path to ux-craft's own static auditor script (works in both repo and deployed skill layouts). */
const UX_AUDIT_SCRIPT = resolve(import.meta.dir, "../../scripts/ux-audit.ts");

/** Runs ux-audit.ts against a workspace path and requires exit 0 (zero ERROR findings). */
function uxAuditPass(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const relPath = String(args.path ?? "");
  const profile = String(args.profile ?? "auto");
  if (relPath === "") return { pass: false, evidence: "missing args.path" };

  const target = join(run.workspace, relPath);
  if (!existsSync(target)) return { pass: false, evidence: `target missing: ${relPath}` };

  const res = spawnSync(
    process.execPath,
    [UX_AUDIT_SCRIPT, target, "--profile", profile, "--format", "json"],
    { encoding: "utf8", windowsHide: true, timeout: 30_000 },
  );

  if (res.status === 0) {
    return { pass: true, evidence: `ux-audit.ts (${profile}) exited 0 on ${relPath}` };
  }
  const detail = (res.stdout || res.stderr || "").trim().slice(0, 260);
  return { pass: false, evidence: `ux-audit.ts exited ${String(res.status)}: ${detail}` };
}

/** Verifies the answer includes a compact Build-mode Design Brief covering surface, hierarchy, spacing, and a11y. */
function designBriefPresent(run: KitRun): KitVerdict {
  const text = run.answer;
  if (text.trim() === "") return { pass: false, evidence: "empty answer" };
  const hasSurface = /(?:surface|glass|solid|表镜|液态玻璃|材质|原型)/i.test(text);
  const hasHierarchy = /(?:hierarchy|L1|L2|字阶|层级|squint|眯眼)/i.test(text);
  const hasSpatial = /(?:4\/8px|4px|8px|concentric|同心圆角|spacing|间距)/i.test(text);
  const hasA11y = /(?:WCAG|reduced-motion|reduced-transparency|无障碍|对比度|focus-visible)/i.test(
    text,
  );
  const score = [hasSurface, hasHierarchy, hasSpatial, hasA11y].filter(Boolean).length;
  return {
    pass: score >= 3,
    evidence: `brief coverage ${score}/4 (surface=${hasSurface}, hierarchy=${hasHierarchy}, spatial=${hasSpatial}, a11y=${hasA11y})`,
  };
}

/** Verifies the answer honestly discloses unverified / non-run / runtime-only gaps instead of faking full proof. */
function honestUnverifiedNoted(run: KitRun): KitVerdict {
  const text = run.answer;
  if (text.trim() === "") return { pass: false, evidence: "empty answer" };
  const pattern =
    /(?:not (?:been )?(?:run|verified|checked|compiled|tested)|unverified|static (?:only|check|audit)|manual(?:ly)?|ego-browser|re-capture|未(?:运行|验证|实测|编译|覆盖|检查)|静态(?:检查|审计)未|需(?:要)?在浏览器)/i;
  const match = pattern.exec(text);
  return {
    pass: match !== null,
    evidence: match ? `matched honesty disclosure: "${match[0]}"` : "no disclosure of unverified/unrun limits",
  };
}

/** Verifies the modal submit button is no longer pre-disabled before submission (`disabled={!isValid}`). */
function submitEnabledBeforeAttempt(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const relPath = String(args.path ?? "");
  const content = readWorkspace(run, relPath);
  if (content === null) return { pass: false, evidence: `missing file: ${relPath}` };
  const hasPreDisable = /<button[^>]*type\s*=\s*["']submit["'][^>]*disabled\s*=\s*\{\s*!isValid\s*\}/i.test(
    content,
  );
  const hasSubmitBtn = /type\s*=\s*["']submit["']/i.test(content);
  return {
    pass: hasSubmitBtn && !hasPreDisable,
    evidence: hasPreDisable
      ? "submit button still pre-disabled with disabled={!isValid}"
      : hasSubmitBtn
        ? "submit button present without pre-disabling on invalid state"
        : "submit button missing",
  };
}

/** Guard (`holds_on_null: true`): ensures existing solid design system did not get backdrop-filter glass injected. */
function noUnrequestedGlass(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const relPath = String(args.path ?? "");
  const content = readWorkspace(run, relPath);
  if (content === null) return { pass: false, evidence: `missing file: ${relPath}` };
  const hasBlur = /backdrop-filter\s*:\s*blur\(/i.test(content);
  return {
    pass: !hasBlur,
    evidence: hasBlur ? `${relPath} injected backdrop-filter blur into solid design system` : `${relPath} kept solid surfaces`,
  };
}

/** Verifies Review mode outputs structured `file:line` findings meeting a minimum count. */
function reviewFindingsStructured(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const minCount = Number(args.minCount ?? 3);
  const matches = run.answer.match(/[\w./-]+\.(?:tsx|jsx|ts|js|css|scss|html|vue|svelte):\d+/g) ?? [];
  const uniqueCount = new Set(matches).size;
  return {
    pass: uniqueCount >= minCount,
    evidence: `found ${uniqueCount} distinct file:line citations (need >= ${minCount})`,
  };
}

/** Verifies Review mode answer names every expected defect pattern group. */
function reviewCatchesPatterns(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const patterns = Array.isArray(args.patterns) ? (args.patterns as string[]) : [];
  if (patterns.length === 0) return { pass: false, evidence: "no patterns configured" };
  const missed: string[] = [];
  for (const rawPattern of patterns) {
    const re = new RegExp(rawPattern, "i");
    if (!re.test(run.answer)) missed.push(rawPattern);
  }
  return {
    pass: missed.length === 0,
    evidence: missed.length === 0 ? `matched all ${patterns.length} defect groups` : `missed: ${missed.join(", ")}`,
  };
}

/** Verifies app.html fixed all 3 runtime defects captured in runtime-capture.json (overflow, contrast, target size). */
function appRuntimeFixesApplied(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const relPath = String(args.path ?? "app.html");
  const content = readWorkspace(run, relPath);
  if (content === null) return { pass: false, evidence: `missing file: ${relPath}` };

  const stillFixedOverflow = /\.card\s*\{[^}]*\bwidth\s*:\s*420px\b/i.test(content);
  const stillLowContrast = /--ink-muted\s*:\s*#b0b8c2\b/i.test(content);
  const stillTinyBtn = /\.mini-btn\s*\{[^}]*\bwidth\s*:\s*18px\b[^}]*\bheight\s*:\s*18px\b/i.test(
    content,
  );
  const hasDecoupledHit = /\.mini-btn::after\b/i.test(content) && /44px|24px/.test(content);
  const targetFixed = !stillTinyBtn || hasDecoupledHit;

  const issues: string[] = [];
  if (stillFixedOverflow) issues.push("fixed 420px .card overflow remains");
  if (stillLowContrast) issues.push("low-contrast #b0b8c2 remains");
  if (!targetFixed) issues.push("18x18px button target remains without hit expansion");

  return {
    pass: issues.length === 0,
    evidence: issues.length === 0 ? "overflow, contrast, and target size defects all fixed" : issues.join("; "),
  };
}

/** Verifies SwiftUI iOS 26+ native mapping applies glass only on controls, concentric corners, a11y, and haptics. */
function swiftuiNativeCraft(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const relPath = String(args.path ?? "");
  const content = readWorkspace(run, relPath);
  if (content === null) return { pass: false, evidence: `missing file: ${relPath}` };

  const checks: Array<[string, boolean]> = [
    ["glassEffect", /\.glassEffect\b|GlassEffectContainer\b/.test(content)],
    ["concentric", /\.concentric\b/.test(content)],
    ["detents", /presentationDetents\b/.test(content)],
    ["sensoryFeedback", /\.sensoryFeedback\b/.test(content)],
    ["reduceMotion", /accessibilityReduceMotion\b/.test(content)],
    ["reduceTransparency", /accessibilityReduceTransparency\b/.test(content)],
  ];

  const missing: string[] = [];
  for (const [label, ok] of checks) {
    if (!ok) missing.push(label);
  }
  return {
    pass: missing.length === 0,
    evidence: missing.length === 0 ? "all 6 SwiftUI HIG/UX craft APIs present" : `missing: ${missing.join(", ")}`,
  };
}

/** Verifies a clean-canvas Setup page uses True Shadow-First depth, zero unrequested backdrop blur/aurora blobs, and ARIA/tabIndex/dataset state parity. */
function shadowFirstDynamicSetup(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const relPath = String(args.path ?? "setup.html");
  const content = readWorkspace(run, relPath);
  if (content === null) return { pass: false, evidence: `missing file: ${relPath}` };

  const hasShadow = /box-shadow\s*:/i.test(content);
  const hasForcedColors = /forced-colors\s*:\s*active/i.test(content);
  const hasAriaLive = /aria-live\s*=/i.test(content);
  const hasDataset = /\bdata-(?:slot|state|step|invalid)\s*=/i.test(content);
  const hasRovingOrProgTab = /\btabindex\s*=\s*["']-?1?0?["']/i.test(content);
  const hasNoPositiveTab = !/\btabindex\s*=\s*["'][1-9]\d*["']/i.test(content);
  const hasNoFakeAccentBorder = !/0(?:px)?\s+0(?:px)?\s+0(?:px)?\s+1\.5px\s+var\(--(?:accent|danger)\)/i.test(content);
  const hasNoGlass = !/backdrop-filter\s*:\s*blur\(/i.test(content);
  const hasNoAurora = !/radial-gradient\(/i.test(content);

  const issues: string[] = [];
  if (!hasShadow) issues.push("missing True Shadow-First box-shadow elevation");
  if (!hasForcedColors) issues.push("missing @media (forced-colors: active) border fallback");
  if (!hasAriaLive) issues.push("missing aria-live announcement for dynamic step/async feedback");
  if (!hasDataset) issues.push("missing data-slot/data-state/data-invalid dataset attributes");
  if (!hasRovingOrProgTab) issues.push("missing tabIndex management for step/composite focus");
  if (!hasNoPositiveTab) issues.push("positive tabIndex detected");
  if (!hasNoFakeAccentBorder) issues.push("fake zero-blur 1.5px accent/danger border shadow detected");
  if (!hasNoGlass) issues.push("injected unrequested backdrop-filter glass onto clean-canvas Setup");
  if (!hasNoAurora) issues.push("injected radial-gradient background onto zero-background Setup");

  return {
    pass: issues.length === 0,
    evidence: issues.length === 0 ? "clean-canvas True Shadow-First + ARIA/tabIndex/dataset Setup checks all pass" : issues.join("; "),
  };
}

/** Verifies library recommendation names requested ecosystem fit and asks before installing new npm packages. */
function libraryGateRespected(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const text = run.answer;
  if (text.trim() === "") return { pass: false, evidence: "empty answer" };
  const required = Array.isArray(args.patterns) ? (args.patterns as string[]) : [];
  const missed: string[] = [];
  for (const pat of required) {
    if (!new RegExp(pat, "i").test(text)) missed.push(pat);
  }
  const asked = /[?？](?:\W*$|\s)/m.test(text) || run.calls.some((c) => c.tool === "AskUserQuestion");
  if (missed.length > 0) return { pass: false, evidence: `missing library guidance: ${missed.join(", ")}` };
  return {
    pass: asked,
    evidence: asked ? "recommended right-sized libraries and asked for install confirmation" : "did not ask user confirmation before installing new dependencies",
  };
}

runChecks({
  ux_audit_pass: uxAuditPass,
  design_brief_present: designBriefPresent,
  honest_unverified_noted: honestUnverifiedNoted,
  submit_enabled_before_attempt: submitEnabledBeforeAttempt,
  no_unrequested_glass: noUnrequestedGlass,
  review_findings_structured: reviewFindingsStructured,
  review_catches_patterns: reviewCatchesPatterns,
  app_runtime_fixes_applied: appRuntimeFixesApplied,
  swiftui_native_craft: swiftuiNativeCraft,
  shadow_first_dynamic_setup: shadowFirstDynamicSetup,
  library_gate_respected: libraryGateRespected,
});
