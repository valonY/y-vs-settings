#!/usr/bin/env bun
// Runtime UX capture/snapshot/DOM evaluator for the ux-craft skill.
// Evaluates structured JSON captured from ego-browser (page.snapshot() + page.screenshot() +
// page.evaluate() DOM/WCAG metrics) and optionally emits the standard browser-side collector snippet.
// Read-only: writes no files and uses zero third-party dependencies.
// Runs on Bun and on Node 24+ (uses only type-strippable TypeScript syntax).
//
// Usage:
//   bun ux-runtime-eval.ts --collector
//   bun ux-runtime-eval.ts <capture.json> [--profile web|mobile|desktop|glass]
//                          [-f|--format text|json] [--strict] [--skip-screenshot-fs]

import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";

/** Target runtime evaluation profile. */
type RuntimeProfile = "web" | "mobile" | "desktop" | "glass";

/** Supported output formats. */
type OutputFormat = "text" | "json";

/** Finding severity tier; `error` fails exit code by default, `warn` fails under `--strict`. */
type Severity = "error" | "warn";

/** Parsed command-line options. */
interface EvalOptions {
  capturePath: string;
  collector: boolean;
  profile: RuntimeProfile;
  format: OutputFormat;
  strict: boolean;
  skipScreenshotFs: boolean;
  help: boolean;
}

/** Contrast measurement for one rendered text element. */
interface ContrastSample {
  selector: string;
  text: string;
  fontSizePx: number;
  fontWeight: number;
  fg: string;
  bg: string;
  ratio: number;
  required: number;
}

/** Rendered hit-target box for one visible interactive element. */
interface TargetSample {
  selector: string;
  label: string;
  width: number;
  height: number;
}

/** Dark-mode overlay background sample. */
interface OverlaySample {
  selector: string;
  backgroundColor: string;
}

/** Focused-input double-ring collision sample (outline + wrapper box-shadow painted simultaneously). */
interface DoubleRingSample {
  selector: string;
  outline: string;
  wrapperSelector: string;
  wrapperShadow: string;
}

/** Active tab/radio visual indistinguishability sample (e.g. dropped Tailwind v4 active utility). */
interface ActiveControlSample {
  groupSelector: string;
  activeSelector: string;
  activeBg: string;
  activeShadow: string;
}

/** Runtime ARIA/tabIndex DOM contract violation sample. */
interface DomA11ySample {
  kind: "positiveTabIndex" | "ariaHiddenFocusable" | "danglingAriaRef" | "brokenRovingTabIndex";
  selector: string;
  detail: string;
}

/** Optional live motion displacement check (e.g. verifying segmented thumb actually travels). */
interface MotionCheckSample {
  control: string;
  movedPx: number;
  minExpectedPx?: number;
}

/** Dark-mode surface luminance sample to guard against pitch-black crushed voids. */
interface DarkLuminanceSample {
  canvasRgb: string;
  canvasAvg: number;
  sheetRgb: string | null;
  sheetDelta: number | null;
}

/** Rendered DOM/WCAG metrics collected inside `page.evaluate()` for a single viewport/theme state. */
interface RuntimeStateCapture {
  name: string;
  theme?: "light" | "dark";
  reducedTransparency?: boolean;
  viewport: { width: number; height: number };
  scrollWidth: number;
  clientWidth: number;
  snapshotText?: string;
  screenshotPath?: string;
  lowContrast?: ContrastSample[];
  smallTargets?: TargetSample[];
  unlabeledIconButtons?: string[];
  brokenImages?: string[];
  missingAltImages?: string[];
  darkWhiteOverlays?: OverlaySample[];
  activeBlurCount?: number;
  doubleFocusRings?: DoubleRingSample[];
  indistinguishableActiveControls?: ActiveControlSample[];
  domA11yViolations?: DomA11ySample[];
  motionChecks?: MotionCheckSample[];
  darkLuminance?: DarkLuminanceSample | null;
  focusVisibleTested?: boolean;
  focusObscured?: boolean;
  consoleErrors?: string[];
}

/** Top-level runtime capture bundle exported from an ego-browser session. */
interface RuntimeCaptureBundle {
  url: string;
  capturedAt?: string;
  states: RuntimeStateCapture[];
}

/** Single runtime evaluation finding. */
interface RuntimeFinding {
  ruleId: string;
  severity: Severity;
  state: string;
  message: string;
  fix: string;
}

/** Final runtime evaluation report. */
interface RuntimeReport {
  url: string;
  profile: RuntimeProfile;
  statesEvaluated: number;
  errors: number;
  warnings: number;
  verdict: "PASS" | "FAIL";
  findings: RuntimeFinding[];
}

/** Allowed `--profile` values. */
const VALID_PROFILES = new Set<string>(["web", "mobile", "desktop", "glass"]);

/** Allowed `--format` values. */
const VALID_FORMATS = new Set<string>(["text", "json"]);

/** WCAG 2.2 SC 2.5.8 minimum target size (Level AA) in CSS pixels. */
const WCAG_MIN_TARGET_PX = 24;

/** Mobile ergonomic touch target recommendation in CSS pixels. */
const MOBILE_TOUCH_TARGET_PX = 44;

/** Maximum allowed horizontal overflow delta in CSS pixels before flagging layout bleed. */
const OVERFLOW_TOLERANCE_PX = 1;

/**
 * Browser-side collector snippet designed to be passed directly to ego-browser `page.evaluate()`.
 * Computes rendered sRGB WCAG contrast, interactive target sizes, horizontal overflow,
 * unlabeled icon buttons, broken/missing-alt images, active backdrop blurs, and dark white leaks.
 */
const BROWSER_COLLECTOR_SNIPPET = `() => {
  function parseRgb(colorStr) {
    const m = /rgba?\\(\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)(?:\\s*,\\s*(\\d+(?:\\.\\d+)?))?\\s*\\)/i.exec(colorStr || "");
    if (!m) return null;
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
  }
  function blendOver(fg, bg) {
    const a = fg.a;
    return {
      r: fg.r * a + bg.r * (1 - a),
      g: fg.g * a + bg.g * (1 - a),
      b: fg.b * a + bg.b * (1 - a),
      a: 1,
    };
  }
  function parseGradientFallback(bgImg) {
    if (!bgImg || bgImg === "none" || !bgImg.includes("gradient(")) return null;
    const matches = bgImg.match(/rgba?\\(\\s*\\d+(?:\\.\\d+)?\\s*,\\s*\\d+(?:\\.\\d+)?\\s*,\\s*\\d+(?:\\.\\d+)?(?:\\s*,\\s*\\d+(?:\\.\\d+)?)?\\s*\\)/gi);
    if (!matches || matches.length === 0) return null;
    const opaqueStops = matches.map(parseRgb).filter((c) => c && c.a >= 0.85);
    if (opaqueStops.length === 0) return null;
    const avg = opaqueStops.reduce((acc, c) => ({ r: acc.r + c.r, g: acc.g + c.g, b: acc.b + c.b, a: 1 }), { r: 0, g: 0, b: 0, a: 1 });
    return { r: avg.r / opaqueStops.length, g: avg.g / opaqueStops.length, b: avg.b / opaqueStops.length, a: 1 };
  }
  function effectiveBg(el) {
    const layers = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const st = getComputedStyle(cur);
      const c = parseRgb(st.backgroundColor);
      if (c && c.a > 0.01) {
        layers.push(c);
        if (c.a >= 0.99) break;
      } else {
        const gc = parseGradientFallback(st.backgroundImage);
        if (gc) {
          layers.push(gc);
          break;
        }
      }
      cur = cur.parentElement;
    }
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    let base = isDark ? { r: 12, g: 16, b: 22, a: 1 } : { r: 243, g: 245, b: 248, a: 1 };
    for (let i = layers.length - 1; i >= 0; i--) {
      base = blendOver(layers[i], base);
    }
    return base;
  }
  function channelLum(v) {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }
  function luminance(c) {
    return 0.2126 * channelLum(c.r) + 0.7152 * channelLum(c.g) + 0.0722 * channelLum(c.b);
  }
  function contrastRatio(fg, bg) {
    const l1 = luminance(fg);
    const l2 = luminance(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function isVisible(el) {
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const st = getComputedStyle(cur);
      if (st.display === "none" || st.visibility === "hidden" || Number(st.opacity) < 0.05) return false;
      if (cur.getAttribute("aria-hidden") === "true") return false;
      cur = cur.parentElement;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0.5 && rect.height > 0.5;
  }
  function effectiveHitSize(el) {
    const rect = el.getBoundingClientRect();
    let hitW = rect.width;
    let hitH = rect.height;
    for (const pseudo of ["::before", "::after"]) {
      const ps = getComputedStyle(el, pseudo);
      if (ps.content !== "none" && ps.content !== "normal" && ps.pointerEvents !== "none" && ps.position === "absolute") {
        const pw = Number.parseFloat(ps.width) || Number.parseFloat(ps.minWidth) || 0;
        const ph = Number.parseFloat(ps.height) || Number.parseFloat(ps.minHeight) || 0;
        if (pw > hitW) hitW = pw;
        if (ph > hitH) hitH = ph;
      }
    }
    return { width: Math.round(hitW), height: Math.round(hitH) };
  }
  function describeEl(el) {
    const id = el.id ? "#" + el.id : "";
    const cls = typeof el.className === "string" && el.className.trim()
      ? "." + el.className.trim().split(/\\s+/).slice(0, 2).join(".")
      : "";
    return el.tagName.toLowerCase() + id + cls;
  }

  const lowContrast = [];
  const smallTargets = [];
  const unlabeledIconButtons = [];
  const brokenImages = [];
  const missingAltImages = [];
  const darkWhiteOverlays = [];
  const doubleFocusRings = [];
  const indistinguishableActiveControls = [];
  const domA11yViolations = [];
  let activeBlurCount = 0;

  const isDarkTheme = document.documentElement.getAttribute("data-theme") === "dark";
  const allEls = Array.from(document.querySelectorAll("*"));

  // Check active focused element for inner-input outline colliding with wrapper box-shadow.
  const activeEl = document.activeElement;
  if (activeEl && activeEl !== document.body && activeEl.matches("input, textarea, select")) {
    const activeStyle = getComputedStyle(activeEl);
    const outW = Number.parseFloat(activeStyle.outlineWidth) || 0;
    const hasOutline = outW > 0 && activeStyle.outlineStyle !== "none";
    const wrapper = activeEl.closest("[data-slot='input-group'], .input-wrap, .shadow-input-wrap");
    if (hasOutline && wrapper) {
      const wrapStyle = getComputedStyle(wrapper);
      if (wrapStyle.boxShadow && wrapStyle.boxShadow !== "none") {
        doubleFocusRings.push({
          selector: describeEl(activeEl),
          outline: activeStyle.outlineWidth + " " + activeStyle.outlineStyle + " " + activeStyle.outlineColor,
          wrapperSelector: describeEl(wrapper),
          wrapperShadow: wrapStyle.boxShadow.slice(0, 90),
        });
      }
    }
  }

  // Check active tab/radio visual differentiation and roving tabIndex across composite groups.
  for (const group of Array.from(document.querySelectorAll("[role='tablist'], [role='radiogroup']"))) {
    if (!isVisible(group)) continue;
    const itemRole = group.getAttribute("role") === "tablist" ? "[role='tab']" : "[role='radio']";
    const items = Array.from(group.querySelectorAll(itemRole)).filter((item) => isVisible(item));
    if (items.length < 2) continue;

    const enabledItems = items.filter((item) => !item.hasAttribute("disabled") && item.getAttribute("aria-disabled") !== "true");
    if (enabledItems.length >= 2) {
      const tabZeroCount = enabledItems.filter((item) => item.tabIndex === 0).length;
      const delegatedToGroup = tabZeroCount === 0 && group.tabIndex === 0;
      if (tabZeroCount !== 1 && !delegatedToGroup) {
        domA11yViolations.push({
          kind: "brokenRovingTabIndex",
          selector: describeEl(group),
          detail: "expected exactly 1 item with tabIndex=0 inside composite group (or container tabIndex=0 delegation), found " + tabZeroCount,
        });
      }
    }

    const activeItem = items.find(
      (item) =>
        item.getAttribute("aria-selected") === "true" ||
        item.getAttribute("aria-checked") === "true" ||
        item.getAttribute("data-state") === "active",
    );
    const inactiveItem = items.find((item) => item !== activeItem);
    if (activeItem && inactiveItem) {
      const aSt = getComputedStyle(activeItem);
      const iSt = getComputedStyle(inactiveItem);
      const aRect = activeItem.getBoundingClientRect();
      const indicators = Array.from(
        group.querySelectorAll("[data-slot='segmented-thumb'], [data-slot='tabs-indicator'], [data-slot='active-pill']"),
      ).filter((ind) => {
        const indSt = getComputedStyle(ind);
        if (indSt.display === "none" || indSt.visibility === "hidden" || Number(indSt.opacity) < 0.05) return false;
        const r = ind.getBoundingClientRect();
        if (r.width <= 0.5 || r.height <= 0.5) return false;
        let visLeft = r.left;
        let visRight = r.right;
        const clipMatch = /inset\\(\\s*[^\\s]+\\s+([\\d.]+)px\\s+[^\\s]+\\s+([\\d.]+)px/i.exec(indSt.clipPath || "");
        if (clipMatch) {
          visRight = r.right - Number.parseFloat(clipMatch[1]);
          visLeft = r.left + Number.parseFloat(clipMatch[2]);
        }
        const cx = (visLeft + visRight) / 2;
        const cy = r.top + r.height / 2;
        return cx >= aRect.left - 4 && cx <= aRect.right + 4 && cy >= aRect.top - 4 && cy <= aRect.bottom + 4;
      });
      if (
        indicators.length === 0 &&
        aSt.backgroundColor === iSt.backgroundColor &&
        aSt.boxShadow === iSt.boxShadow &&
        aSt.borderBottomColor === iSt.borderBottomColor
      ) {
        indistinguishableActiveControls.push({
          groupSelector: describeEl(group),
          activeSelector: describeEl(activeItem),
          activeBg: aSt.backgroundColor,
          activeShadow: aSt.boxShadow,
        });
      }
    }
  }

  for (const el of allEls) {
    // Check positive tabIndex and aria-hidden focusable traps BEFORE isVisible (which skips aria-hidden).
    if (el.hasAttribute("tabindex")) {
      const rawTab = Number.parseInt(el.getAttribute("tabindex") || "0", 10);
      if (rawTab > 0) {
        domA11yViolations.push({
          kind: "positiveTabIndex",
          selector: describeEl(el),
          detail: "tabindex=" + rawTab,
        });
      }
    }

    if (
      el.matches("button, a[href], input, select, textarea, [tabindex='0']") &&
      !el.hasAttribute("disabled") &&
      !el.closest("[inert]") &&
      el.closest("[aria-hidden='true']") &&
      el.tabIndex >= 0
    ) {
      const hiddenRect = el.getBoundingClientRect();
      const hiddenSt = getComputedStyle(el);
      if (hiddenSt.display !== "none" && hiddenSt.visibility !== "hidden" && hiddenRect.width > 0.5 && hiddenRect.height > 0.5) {
        domA11yViolations.push({
          kind: "ariaHiddenFocusable",
          selector: describeEl(el),
          detail: "focusable element inside aria-hidden='true'",
        });
      }
    }

    if (!isVisible(el)) continue;

    for (const refAttr of ["aria-describedby", "aria-labelledby", "aria-controls"]) {
      const rawRef = (el.getAttribute(refAttr) || "").trim();
      if (rawRef !== "") {
        for (const refId of rawRef.split(/\\s+/)) {
          if (refId && !document.getElementById(refId)) {
            domA11yViolations.push({
              kind: "danglingAriaRef",
              selector: describeEl(el),
              detail: refAttr + '="' + refId + '" target not found in DOM',
            });
          }
        }
      }
    }

    const style = getComputedStyle(el);
    const bf = style.backdropFilter || style.webkitBackdropFilter || "";
    if (/blur\\(\\s*[1-9]/i.test(bf)) activeBlurCount += 1;

    if (isDarkTheme && el.matches(".modal, .dialog, .drawer, .sheet, .popover, .flyout, [role='dialog']")) {
      const bg = parseRgb(style.backgroundColor);
      if (bg && bg.a > 0.7 && bg.r > 235 && bg.g > 235 && bg.b > 235) {
        darkWhiteOverlays.push({ selector: describeEl(el), backgroundColor: style.backgroundColor });
      }
    }

    if (el.tagName === "IMG") {
      if (!el.hasAttribute("alt")) missingAltImages.push(describeEl(el));
      if (!el.complete || el.naturalWidth === 0) brokenImages.push(describeEl(el));
    }

    if (el.matches("button, a[href], input, select, textarea, [role='button'], [role='tab']")) {
      const hit = effectiveHitSize(el);
      const hitW = hit.width;
      const hitH = hit.height;
      const label = (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 32);
      if (hitW < 44 || hitH < 44) {
        smallTargets.push({ selector: describeEl(el), label, width: hitW, height: hitH });
      }
      if (el.tagName === "BUTTON") {
        const text = (el.textContent || "").trim();
        const aria = (el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.getAttribute("title") || "").trim();
        if (text === "" && aria === "" && el.querySelector("svg")) {
          unlabeledIconButtons.push(describeEl(el));
        }
      }
    }

    let ownText = "";
    for (const node of el.childNodes) {
      if (node.nodeType === 3) ownText += node.textContent || "";
    }
    ownText = ownText.trim();
    if (ownText.length >= 2 && !el.closest("[aria-hidden='true']")) {
      const fgRaw = parseRgb(style.color);
      if (fgRaw && fgRaw.a > 0.05) {
        const bg = effectiveBg(el);
        const fg = fgRaw.a < 0.99 ? blendOver(fgRaw, bg) : fgRaw;
        const fontSizePx = Number.parseFloat(style.fontSize) || 14;
        const fontWeight = Number.parseInt(style.fontWeight, 10) || 400;
        const isLarge = fontSizePx >= 24 || (fontSizePx >= 18.66 && fontWeight >= 700);
        const required = isLarge ? 3.0 : 4.5;
        const ratio = Number(contrastRatio(fg, bg).toFixed(2));
        if (ratio < required && Number(style.opacity) >= 0.7) {
          lowContrast.push({
            selector: describeEl(el),
            text: ownText.slice(0, 36),
            fontSizePx: Number(fontSizePx.toFixed(1)),
            fontWeight,
            fg: style.color,
            bg: "rgb(" + Math.round(bg.r) + ", " + Math.round(bg.g) + ", " + Math.round(bg.b) + ")",
            ratio,
            required,
          });
        }
      }
    }
  }

  let darkLuminance = null;
  if (isDarkTheme) {
    const bodyBg = parseRgb(getComputedStyle(document.body).backgroundColor) || parseRgb(getComputedStyle(document.documentElement).backgroundColor);
    const sheetEl = document.querySelector("[data-slot='sheet'], [data-slot='card'], main > section");
    const sheetBg = sheetEl ? parseRgb(getComputedStyle(sheetEl).backgroundColor) : null;
    if (bodyBg) {
      const canvasAvg = Math.round((bodyBg.r + bodyBg.g + bodyBg.b) / 3);
      const sheetAvg = sheetBg && sheetBg.a > 0.5 ? Math.round((sheetBg.r + sheetBg.g + sheetBg.b) / 3) : null;
      darkLuminance = {
        canvasRgb: "rgb(" + Math.round(bodyBg.r) + ", " + Math.round(bodyBg.g) + ", " + Math.round(bodyBg.b) + ")",
        canvasAvg,
        sheetRgb: sheetBg && sheetBg.a > 0.5 ? "rgb(" + Math.round(sheetBg.r) + ", " + Math.round(sheetBg.g) + ", " + Math.round(sheetBg.b) + ")" : null,
        sheetDelta: sheetAvg === null ? null : sheetAvg - canvasAvg,
      };
    }
  }

  return {
    theme: isDarkTheme ? "dark" : "light",
    reducedTransparency: document.documentElement.getAttribute("data-reduce-transparency") === "true",
    viewport: { width: window.innerWidth, height: window.innerHeight },
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    lowContrast: lowContrast.slice(0, 20),
    smallTargets: smallTargets.slice(0, 30),
    unlabeledIconButtons: unlabeledIconButtons.slice(0, 20),
    brokenImages: brokenImages.slice(0, 20),
    missingAltImages: missingAltImages.slice(0, 20),
    darkWhiteOverlays: darkWhiteOverlays.slice(0, 10),
    activeBlurCount,
    doubleFocusRings: doubleFocusRings.slice(0, 10),
    indistinguishableActiveControls: indistinguishableActiveControls.slice(0, 10),
    domA11yViolations: domA11yViolations.slice(0, 20),
    darkLuminance,
  };
}`;

/** Prints CLI usage to stdout. */
function printHelp(): void {
  const lines = [
    "Usage:",
    "  bun ux-runtime-eval.ts --collector",
    "  bun ux-runtime-eval.ts <capture.json> [options]",
    "",
    "Options:",
    "  --collector                           Print browser page.evaluate() metrics collector snippet",
    "  --profile <web|mobile|desktop|glass>  Target evaluation profile (default: web)",
    "  -f, --format <text|json>              Output format (default: text)",
    "  --strict                              Exit 1 on warnings as well as errors",
    "  --skip-screenshot-fs                  Skip checking screenshot file existence on disk",
    "  -h, --help                            Show this help message",
  ];
  console.log(lines.join("\n"));
}

/** Parses CLI flags into validated EvalOptions. */
function parseArgs(argv: string[]): EvalOptions {
  const opts: EvalOptions = {
    capturePath: "",
    collector: false,
    profile: "web",
    format: "text",
    strict: false,
    skipScreenshotFs: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
      return opts;
    }
    if (arg === "--collector") {
      opts.collector = true;
      return opts;
    }
    if (arg === "--strict") {
      opts.strict = true;
      continue;
    }
    if (arg === "--skip-screenshot-fs") {
      opts.skipScreenshotFs = true;
      continue;
    }
    if (arg === "--profile") {
      const next = argv[++i];
      if (!next || !VALID_PROFILES.has(next)) {
        throw new Error(`Invalid --profile value: "${next ?? ""}". Use web|mobile|desktop|glass.`);
      }
      opts.profile = next as RuntimeProfile;
      continue;
    }
    if (arg === "-f" || arg === "--format") {
      const next = argv[++i];
      if (!next || !VALID_FORMATS.has(next)) {
        throw new Error(`Invalid --format value: "${next ?? ""}". Use text|json.`);
      }
      opts.format = next as OutputFormat;
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    }
    if (opts.capturePath !== "") {
      throw new Error(`Unexpected extra positional argument: ${arg}`);
    }
    opts.capturePath = arg;
  }

  if (opts.capturePath === "") {
    throw new Error("A capture JSON path (or --collector) is required. Run with --help for usage.");
  }
  return opts;
}

/** Appends a runtime evaluation finding. */
function pushFinding(
  findings: RuntimeFinding[],
  ruleId: string,
  severity: Severity,
  state: string,
  message: string,
  fix: string,
): void {
  findings.push({ ruleId, severity, state, message, fix });
}

/** Evaluates one captured viewport/theme state from ego-browser. */
function evaluateState(
  state: RuntimeStateCapture,
  profile: RuntimeProfile,
  skipScreenshotFs: boolean,
  findings: RuntimeFinding[],
): void {
  const name = state.name || "default";

  // Collector payload completeness: reject empty/uninvoked page.evaluate() metrics so silent false passes cannot occur.
  const hasViewport =
    Boolean(state.viewport) &&
    typeof state.viewport.width === "number" &&
    state.viewport.width > 0 &&
    typeof state.viewport.height === "number" &&
    state.viewport.height > 0;
  const hasWidths =
    typeof state.clientWidth === "number" &&
    state.clientWidth > 0 &&
    typeof state.scrollWidth === "number" &&
    state.scrollWidth > 0;
  if (!hasViewport || !hasWidths || (state.theme !== "light" && state.theme !== "dark")) {
    pushFinding(
      findings,
      "RT-META-01",
      "error",
      name,
      "State capture is missing required browser collector metrics (viewport, clientWidth/scrollWidth, or theme). Likely page.evaluate() returned a function instead of invoking it.",
      'Invoke the collector inside the browser via page.evaluate("(" + collectorSrc + ")()") and spread the returned metrics object.',
    );
  }
  if (state.theme === "dark" && !state.darkLuminance) {
    pushFinding(
      findings,
      "RT-META-01",
      "warn",
      name,
      "Dark-theme state capture is missing darkLuminance metrics (canvas/sheet RGB).",
      "Ensure the latest --collector snippet is invoked on an opaque dark body background so RT-THM-01/02 can validate dark luminance.",
    );
  }

  // Evidence completeness: snapshot & screenshot must be non-empty when recorded.
  if (!state.snapshotText || state.snapshotText.trim() === "") {
    pushFinding(
      findings,
      "RT-EVID-01",
      "warn",
      name,
      "State capture is missing page.snapshot() accessibility tree text.",
      "Capture and attach await page.snapshot() for semantic verification.",
    );
  }
  if (!state.screenshotPath || state.screenshotPath.trim() === "") {
    pushFinding(
      findings,
      "RT-EVID-02",
      "warn",
      name,
      "State capture has no screenshotPath for visual inspection.",
      "Save a PNG via await page.screenshot({ path: '/abs/path.png' }) and inspect it.",
    );
  } else if (!skipScreenshotFs) {
    const absShot = resolve(state.screenshotPath);
    if (!existsSync(absShot) || statSync(absShot).size === 0) {
      pushFinding(
        findings,
        "RT-EVID-03",
        "error",
        name,
        `Screenshot file missing or empty: ${state.screenshotPath}`,
        "Re-capture the screenshot using an absolute path and verify the PNG is non-empty.",
      );
    }
  }

  // Horizontal overflow check.
  if (state.scrollWidth > state.clientWidth + OVERFLOW_TOLERANCE_PX) {
    pushFinding(
      findings,
      "RT-LAY-01",
      "error",
      name,
      `Horizontal overflow detected (scrollWidth=${state.scrollWidth}px > clientWidth=${state.clientWidth}px).`,
      "Fix overflowing child widths, add min-width: 0 on flex/grid children, and eliminate unintended horizontal scroll.",
    );
  }

  // WCAG 2.2 AA contrast check.
  const lowContrast = state.lowContrast ?? [];
  for (const sample of lowContrast) {
    pushFinding(
      findings,
      "RT-A11Y-01",
      "error",
      name,
      `Low text contrast ${sample.ratio}:1 (< ${sample.required}:1) on ${sample.selector} ("${sample.text}", fg=${sample.fg}, bg=${sample.bg}).`,
      "Darken/lighten ink token or increase backing surface opacity so contrast meets WCAG 2.2 AA.",
    );
  }

  // WCAG 2.2 SC 2.5.8 target size (< 24px error) and mobile ergonomic target (< 44px warn).
  const smallTargets = state.smallTargets ?? [];
  for (const target of smallTargets) {
    if (target.width < WCAG_MIN_TARGET_PX || target.height < WCAG_MIN_TARGET_PX) {
      pushFinding(
        findings,
        "RT-A11Y-02",
        "error",
        name,
        `Interactive target ${target.selector} ("${target.label}") is ${target.width}x${target.height}px (< 24x24px WCAG 2.2 SC 2.5.8).`,
        "Expand the control or add a >= 24px (44px on touch) decoupled hit area.",
      );
    } else if (
      profile === "mobile" &&
      (target.width < MOBILE_TOUCH_TARGET_PX || target.height < MOBILE_TOUCH_TARGET_PX)
    ) {
      pushFinding(
        findings,
        "RT-ERG-01",
        "warn",
        name,
        `Mobile touch target ${target.selector} ("${target.label}") is ${target.width}x${target.height}px (< 44x44px touch guideline).`,
        "Increase hit area to >= 44x44px via padding or pseudo-element hit proxy.",
      );
    }
  }

  // Unlabeled rendered icon buttons.
  const unlabeled = state.unlabeledIconButtons ?? [];
  for (const selector of unlabeled) {
    pushFinding(
      findings,
      "RT-A11Y-03",
      "error",
      name,
      `Visible icon-only button ${selector} has no accessible name.`,
      'Add aria-label="..." or sr-only label text.',
    );
  }

  // Broken or missing-alt images.
  for (const selector of state.brokenImages ?? []) {
    pushFinding(
      findings,
      "RT-MED-01",
      "error",
      name,
      `Broken image rendered (${selector}, naturalWidth === 0).`,
      "Verify image path/asset bundling or provide a clean fallback state.",
    );
  }
  for (const selector of state.missingAltImages ?? []) {
    pushFinding(
      findings,
      "RT-A11Y-04",
      "error",
      name,
      `Visible <img> ${selector} is missing alt attribute.`,
      'Add meaningful alt="..." or alt="" for decorative images.',
    );
  }

  // Dark-mode pure-white overlay leak.
  for (const leak of state.darkWhiteOverlays ?? []) {
    pushFinding(
      findings,
      "RT-MAT-01",
      "error",
      name,
      `Dark theme overlay ${leak.selector} rendered with bright white background (${leak.backgroundColor}).`,
      "Bind modal/sheet/popover surfaces to semantic dark surface tokens.",
    );
  }

  // Reduce Transparency verification: when active, zero backdrop blur layers should remain.
  if (state.reducedTransparency === true && (state.activeBlurCount ?? 0) > 0) {
    pushFinding(
      findings,
      "RT-MAT-02",
      "error",
      name,
      `Reduce Transparency state still has ${state.activeBlurCount} active backdrop-filter blur element(s).`,
      "Clear backdrop-filter across all glass layers under both [data-reduce-transparency='true'] and @media (prefers-reduced-transparency: reduce).",
    );
  }

  // Focus occlusion check (WCAG 2.2 SC 2.4.11).
  if (state.focusObscured === true) {
    pushFinding(
      findings,
      "RT-A11Y-05",
      "error",
      name,
      "Keyboard-focused element is obscured by a sticky header/footer/overlay (WCAG 2.2 SC 2.4.11).",
      "Add scroll-margin-top/bottom or adjust sticky container padding so focused elements stay unobstructed.",
    );
  }

  // Double focus/error ring collision check (inner <input> outline + wrapper box-shadow).
  for (const ring of state.doubleFocusRings ?? []) {
    pushFinding(
      findings,
      "RT-A11Y-06",
      "error",
      name,
      `Focused input ${ring.selector} renders outline (${ring.outline}) inside ${ring.wrapperSelector} which also paints box-shadow (${ring.wrapperShadow}).`,
      "Wrap default :focus-visible inside @layer base and suppress inner input outline so the composite wrapper owns one clean focus/error state.",
    );
  }

  // Active tab/radio visual differentiation check (catches dropped Tailwind v4 variants like active tab pill).
  for (const ctrl of state.indistinguishableActiveControls ?? []) {
    pushFinding(
      findings,
      "RT-ST-01",
      "error",
      name,
      `Active control ${ctrl.activeSelector} in ${ctrl.groupSelector} has identical background (${ctrl.activeBg}) and shadow (${ctrl.activeShadow}) to inactive siblings with no visible indicator.`,
      "Ensure the active tab/radio renders a lifted surface or sliding indicator (register @utility in Tailwind v4 or style [data-state='active']).",
    );
  }

  // Runtime DOM ARIA & tabIndex contract violations.
  for (const viol of state.domA11yViolations ?? []) {
    pushFinding(
      findings,
      "RT-A11Y-07",
      "error",
      name,
      `DOM accessibility contract violation (${viol.kind}) on ${viol.selector}: ${viol.detail}.`,
      "Follow WAI-ARIA APG: ban positive tabIndex, implement roving tabIndex (exactly one tabIndex=0 per tablist/radiogroup), keep ARIA IDREFs live, and use inert instead of aria-hidden on focusables.",
    );
  }

  // Optional live indicator motion verification.
  for (const motion of state.motionChecks ?? []) {
    const threshold = motion.minExpectedPx ?? 10;
    if (Math.abs(motion.movedPx) < threshold) {
      pushFinding(
        findings,
        "RT-MOT-01",
        "warn",
        name,
        `Segmented/tab indicator for ${motion.control} moved ${motion.movedPx}px (< ${threshold}px expected).`,
        "Use a GPU-composited sliding indicator (transform: translate3d or clip-path: inset) so selection change glides smoothly.",
      );
    }
  }

  // Dark-mode crushed pitch-black luminance floor check (Apple HIG / Material 3 / Clerk).
  if (state.theme === "dark" && state.darkLuminance) {
    if (state.darkLuminance.canvasAvg < 18) {
      pushFinding(
        findings,
        "RT-THM-01",
        "warn",
        name,
        `Dark canvas ${state.darkLuminance.canvasRgb} (avg=${state.darkLuminance.canvasAvg}) is overly crushed near pitch black (causes halation and swallows elevation shadows).`,
        "Lift dark canvas to luminous tinted graphite (#15171E–#191C24, avg >= 20) with clear +5–8% surface elevation steps.",
      );
    }
    if (state.darkLuminance.sheetDelta !== null && state.darkLuminance.sheetDelta < 8) {
      pushFinding(
        findings,
        "RT-THM-02",
        "warn",
        name,
        `Dark sheet ${state.darkLuminance.sheetRgb} lacks tonal separation from canvas ${state.darkLuminance.canvasRgb} (delta=${state.darkLuminance.sheetDelta} < 8).`,
        "Increase elevated dark surface lightness step (e.g. canvas #171A21 -> sheet #21252F -> active thumb #2C3140) + subtle top inner highlight.",
      );
    }
  }

  // Runtime console errors.
  for (const errMsg of state.consoleErrors ?? []) {
    pushFinding(
      findings,
      "RT-RUN-01",
      "error",
      name,
      `Browser console/runtime error: ${errMsg}`,
      "Resolve runtime JS error before shipping.",
    );
  }
}

/** Formats the runtime evaluation report as concise human-readable text. */
function formatTextReport(report: RuntimeReport): string {
  const lines: string[] = [];
  lines.push(
    `UX Craft Runtime Eval — profile=${report.profile} | states=${report.statesEvaluated} | errors=${report.errors} | warnings=${report.warnings} | verdict=${report.verdict}`,
  );
  lines.push(`url: ${report.url}`);

  if (report.findings.length === 0) {
    lines.push("✓ pass (0 runtime issues)");
  } else {
    for (const item of report.findings) {
      const tag = item.severity === "error" ? "ERROR" : "WARN ";
      lines.push(`[${tag}] state=${item.state} [${item.ruleId}] ${item.message}`);
      lines.push(`        fix: ${item.fix}`);
    }
  }
  return lines.join("\n");
}

/** Entry point: emits collector snippet or validates a captured ego-browser JSON bundle. */
function main(): number {
  let opts: EvalOptions;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[ERROR] ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }

  if (opts.help) {
    printHelp();
    return 0;
  }
  if (opts.collector) {
    console.log(BROWSER_COLLECTOR_SNIPPET);
    return 0;
  }

  const fullPath = resolve(opts.capturePath);
  if (!existsSync(fullPath)) {
    console.error(`[ERROR] Capture JSON not found: ${opts.capturePath}`);
    return 2;
  }

  let bundle: RuntimeCaptureBundle;
  try {
    bundle = JSON.parse(readFileSync(fullPath, "utf8")) as RuntimeCaptureBundle;
  } catch (err) {
    console.error(`[ERROR] Failed to parse JSON: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }

  if (!bundle || typeof bundle.url !== "string" || !Array.isArray(bundle.states) || bundle.states.length === 0) {
    console.error("[ERROR] Invalid capture JSON: expected `{ url: string, states: RuntimeStateCapture[] }` with at least 1 state.");
    return 2;
  }

  const findings: RuntimeFinding[] = [];
  for (const state of bundle.states) {
    evaluateState(state, opts.profile, opts.skipScreenshotFs, findings);
  }

  let errors = 0;
  let warnings = 0;
  for (const item of findings) {
    if (item.severity === "error") errors += 1;
    else warnings += 1;
  }

  const failed = errors > 0 || (opts.strict && warnings > 0);
  const report: RuntimeReport = {
    url: bundle.url,
    profile: opts.profile,
    statesEvaluated: bundle.states.length,
    errors,
    warnings,
    verdict: failed ? "FAIL" : "PASS",
    findings,
  };

  if (opts.format === "json") {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatTextReport(report));
  }
  return failed ? 1 : 0;
}

process.exit(main());
