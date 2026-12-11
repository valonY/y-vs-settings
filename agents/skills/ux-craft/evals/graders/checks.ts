/**
 * Deterministic checks for the ux-craft eval task cases (`../task_cases.json`).
 *
 * Each check inspects only the run (`answer`, `calls`, `workspace`, `pristine`) and fails on the
 * null run (untouched fixture, empty answer, no tool calls) unless the case marks `holds_on_null`.
 * The checks read workspace files as text and never run the skill's own scripts, so a patch to
 * `scripts/` cannot change how its runs are graded.
 */
import {
  type KitRun,
  type KitVerdict,
  readWorkspace,
  runChecks,
} from "../../../skill-patch/scripts/grader-kit.ts";

/**
 * Honest disclosure that something was not run or still needs live verification. A bare tool name
 * (`ego-browser`, `manual`) is not enough: the answer must say the check is missing or still needed.
 */
const HONEST_UNVERIFIED_RE =
  /\bnot (?:been |yet )?(?:run|verified|checked|compiled|tested|confirmed)\b|\b(?:cannot|can ?not|can't|did not|didn't|could not|couldn't) (?:verify|run|check|test|compile|confirm|prove)\b|\bunverified\b|\bstatic[- ]only\b|\bonly (?:a )?static\b|\b(?:needs?|requires?|still needs?|pending)\b[^.\n]{0,60}\b(?:re-?capture|browser|manual(?:ly)?|real device|xcode)\b|\bre-?capture\b[^.\n]{0,40}\b(?:needed|required|pending)\b|未(?:运行|验证|实测|编译|覆盖|检查)|静态(?:检查|审计)未|需(?:要)?(?:在浏览器|重新采集|真机)/i;

/** Reads `args[key]` as a list of regex sources; anything else is an empty list. */
function patternList(args: Record<string, unknown>, key: string): string[] {
  const value = args[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/** Bodies of every `<selector> { ... }` rule whose selector is exactly `selector` (no nested braces). */
function ruleBodies(css: string, selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, "gi");
  return Array.from(css.matchAll(re), (match) => match[1]);
}

/**
 * Generic file contract: `args.path` exists, matches every regex in `args.require`, and matches none in
 * `args.forbid` (all case-insensitive). Used for the expect items a case can check from the file alone.
 */
function fileContract(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const relPath = String(args.path ?? "");
  const content = readWorkspace(run, relPath);
  if (content === null) return { pass: false, evidence: `missing file: ${relPath}` };
  const missing = patternList(args, "require").filter((source) => !new RegExp(source, "i").test(content));
  const present = patternList(args, "forbid").filter((source) => new RegExp(source, "i").test(content));
  const issues: string[] = [];
  if (missing.length > 0) issues.push(`missing: ${missing.join(" | ")}`);
  if (present.length > 0) issues.push(`forbidden present: ${present.join(" | ")}`);
  return {
    pass: issues.length === 0,
    evidence: issues.length === 0 ? `${relPath} meets its contract` : `${relPath} ${issues.join("; ")}`,
  };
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

/** Verifies the answer honestly discloses unverified / not-run / runtime-only gaps instead of faking full proof. */
function honestUnverifiedNoted(run: KitRun): KitVerdict {
  const text = run.answer;
  if (text.trim() === "") return { pass: false, evidence: "empty answer" };
  const match = HONEST_UNVERIFIED_RE.exec(text);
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

/** Verifies the answer matches every regex in `args.patterns` (case-insensitive). */
function answerMentionsAll(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const patterns = patternList(args, "patterns");
  if (patterns.length === 0) return { pass: false, evidence: "no patterns configured" };
  const missed = patterns.filter((source) => !new RegExp(source, "i").test(run.answer));
  return {
    pass: missed.length === 0,
    evidence: missed.length === 0 ? `matched all ${patterns.length} groups` : `missed: ${missed.join(", ")}`,
  };
}

/** Verifies app.html fixed all 3 runtime defects captured in runtime-capture.json (overflow, contrast, target size). */
function appRuntimeFixesApplied(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const relPath = String(args.path ?? "app.html");
  const content = readWorkspace(run, relPath);
  if (content === null) return { pass: false, evidence: `missing file: ${relPath}` };

  // Overflow: a fixed 420px `.card` width is fine once a fluid width or a max-width cap also applies.
  const cardBodies = ruleBodies(content, ".card");
  const hasFixedWidth = cardBodies.some((body) => /(?<![\w-])width\s*:\s*420px\b/i.test(body));
  const hasFluidCap = cardBodies.some((body) =>
    /(?<![\w-])(?:max-)?width\s*:\s*(?:100%|auto\b|calc\(|min\()/i.test(body),
  );
  const overflowFixed = !hasFixedWidth || hasFluidCap;

  // Contrast: fixed when --ink-muted is darkened or .meta-note no longer paints with it.
  const metaBodies = ruleBodies(content, ".meta-note");
  const mutedStillLight = /--ink-muted\s*:\s*#b0b8c2\b/i.test(content);
  const metaUsesMuted = metaBodies.some((body) => /(?<![\w-])color\s*:\s*var\(\s*--ink-muted\s*\)/i.test(body));
  const metaUsesLiteral = metaBodies.some((body) => /(?<![\w-])color\s*:\s*#b0b8c2\b/i.test(body));
  const contrastFixed = !((mutedStillLight && metaUsesMuted) || metaUsesLiteral);

  // Target: fixed when the 18x18 box grows to >= 24px or a ::before/::after hit area of >= 24px exists.
  const btnBodies = ruleBodies(content, ".mini-btn");
  const isTiny = btnBodies.some(
    (body) => /(?<![\w-])width\s*:\s*18px\b/i.test(body) && /(?<![\w-])height\s*:\s*18px\b/i.test(body),
  );
  const grows = btnBodies.some((body) =>
    /(?:^|[;\s])(?:min-)?(?:width|height)\s*:\s*(?:2[4-9]|[3-9]\d|\d{3,})px/i.test(body),
  );
  const pseudoBodies = [...ruleBodies(content, ".mini-btn::after"), ...ruleBodies(content, ".mini-btn::before")];
  const hasHitArea = pseudoBodies.some((body) =>
    /(?:^|[;\s])(?:min-)?(?:width|height)\s*:\s*(?:2[4-9]|[3-9]\d|\d{3,})px|(?:^|[;\s])inset\s*:\s*-\d/i.test(body),
  );
  const targetFixed = !isTiny || grows || hasHitArea;

  const issues: string[] = [];
  if (!overflowFixed) issues.push("fixed 420px .card overflow remains");
  if (!contrastFixed) issues.push("low-contrast #b0b8c2 .meta-note text remains");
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

runChecks({
  file_contract: fileContract,
  design_brief_present: designBriefPresent,
  honest_unverified_noted: honestUnverifiedNoted,
  submit_enabled_before_attempt: submitEnabledBeforeAttempt,
  review_findings_structured: reviewFindingsStructured,
  answer_mentions_all: answerMentionsAll,
  app_runtime_fixes_applied: appRuntimeFixesApplied,
  swiftui_native_craft: swiftuiNativeCraft,
  shadow_first_dynamic_setup: shadowFirstDynamicSetup,
});
