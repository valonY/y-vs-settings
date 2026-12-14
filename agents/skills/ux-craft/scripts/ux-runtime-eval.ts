#!/usr/bin/env bun
// Runtime UX capture/snapshot/DOM evaluator for the ux-craft skill.
// Evaluates structured JSON captured in a browser session (ego-browser page.snapshot() + page.screenshot() +
// page.evaluate() DOM/WCAG metrics, or the same collector run through another browser tool's JavaScript runner) and optionally emits the standard browser-side collector snippet.
// Read-only: writes no files and uses zero third-party dependencies.
// Written in TypeScript; runs on Bun only.
//
// Usage:
//   bun ux-runtime-eval.ts --collector
//   bun ux-runtime-eval.ts <capture.json> [--profile web|mobile|desktop|glass]
//                          [-f|--format text|json] [--strict] [--skip-screenshot-fs]
//
// The collector prints the source of an arrow function. Invoke it inside the page:
//   const metrics = await page.evaluate(`(${collectorSrc})()`);

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";

/** Report label for the evaluated surface; touch-target thresholds follow each state's own viewport width. */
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

/** Live motion displacement measured by the capture script (e.g. a segmented thumb before and after a click). */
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

/** A wide container that hides its own horizontal overflow with `overflow-x: hidden | clip`. */
interface ClippedOverflowSample {
  selector: string;
  scrollWidth: number;
  clientWidth: number;
}

/** A control whose icon sits on no line of its label, in a container that is neither flex nor grid (RT-LAY-03). */
interface StrayIconSample {
  control: string;
  label: string;
  /** The nearest ancestor that holds both the icon and the label's text. */
  holder: string;
}

/** Page chrome above the first content surface: where that content starts and the visible controls above it. */
interface ChromeSample {
  /** Document-relative top, in CSS pixels, of the first `[data-slot=sheet|card]` (or `main`). */
  contentTop: number;
  /** Document-relative top of the topmost data row of a table or grid, leaving out rows their panel clips, rows off to the side of the viewport and empty-state or skeleton rows: the card's own title, toolbar and header row lie between `contentTop` and it. Null or absent when no such row shows. */
  firstRowTop?: number | null;
  /** Data rows whose whole height shows in the viewport and inside every clipping ancestor. Null when the page has no data row; 0 when it has some and none is whole in view. Absent in a capture from an older collector. */
  rowsInView?: number | null;
  /** Tables or grids that hold at least one of those rows. */
  tablesInView?: number;
  /** Accessible names of the visible controls that end above `contentTop`. */
  controlsAbove: string[];
  /** Rows those controls form; controls whose vertical spans overlap share a row; a `tablist` is not counted. */
  rows: number;
  /** Wrapping flex containers whose controls above the content sit on more than one line. */
  wrapped: string[];
}

/** A region (header, toolbar, card, dialog, row...) holding more than one filled text button. */
interface FilledRegionSample {
  region: string;
  buttons: string[];
}

/** The top nav bar, as the collector found it (RT-NAV-03, RT-NAV-04). */
interface TopNavSample {
  topNav: string;
  /** Sticky or fixed itself or through an ancestor, or in an app shell where only an inner area scrolls. */
  pinned: boolean;
}

/** A panel docked at the left edge, as the collector found it (RT-NAV-01, RT-NAV-02). */
interface SidebarSample {
  sidebar: string;
  width: number;
  /** True when the panel is 96px wide or narrower: the collapsed icon rail. */
  collapsed: boolean;
  /** A button with `aria-expanded` whose `aria-controls` names the panel, a wrapper around it, or a full-height part of it. */
  hasToggle: boolean;
  /** The panel or the `nav` inside it has `aria-label` or `aria-labelledby`. */
  labelled: boolean;
  /** Links and buttons of the collapsed rail with no accessible name. */
  unnamedItems: string[];
}

/** A visible region with `aria-busy="true"`, and how far its skeleton reaches (RT-LOAD-02). */
interface BusyRegionSample {
  region: string;
  /** Visible skeleton bars inside it: `[data-slot='skeleton']`, a class that names a skeleton, or `animate-pulse`. */
  bars: number;
  /** Height of the box the skeleton stands in (the nearest card or clipping ancestor), cut to what the viewport shows. Null when the region has no bars or no such box. */
  boxHeight: number | null;
  /** Empty space between the lowest bar and the bottom of that box. Null with `boxHeight`. */
  gapBelow: number | null;
  /** Distance between the tops of the last two rows of bars; the height of the one row when there is only one. Null with `boxHeight`. */
  rowPitch: number | null;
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
  clippedOverflow?: ClippedOverflowSample[];
  /** Controls whose icon has dropped off the label's line. Absent in a capture from an older collector. */
  strayIcons?: StrayIconSample[];
  chrome?: ChromeSample | null;
  filledRegions?: FilledRegionSample[];
  /** Whether the browser supports `corner-shape`; RT-SHP-01 runs only when true. */
  cornerShapeSupported?: boolean;
  /** Visible rounded elements (true circles excluded) with a rounded corner that is not squircle. */
  nonSquircleCorners?: string[];
  /** Left sidebars on a viewport at least 768px wide. */
  sidebars?: SidebarSample[];
  /** The top nav bar, or null when the page has none. */
  topNav?: TopNavSample | null;
  /** Visible `[data-slot='sheet']` and `[data-slot='card']` surfaces inside `main` (the body when there is no `main`). */
  cardCount?: number;
  /** Visible regions with `aria-busy="true"`. Absent in a capture from an older collector. */
  busyRegions?: BusyRegionSample[];
  focusVisibleTested?: boolean;
  focusObscured?: boolean;
  consoleErrors?: string[];
}

/** Top-level runtime capture bundle exported from a browser session (ego-browser or another browser tool). */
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
  /** Checks that had no input in this capture, and listed states it lacks, so their silence is not a pass. */
  notChecked: string[];
  /** Chrome height and controls above the first content, per state: facts for the Section 6 review, not a verdict. */
  chrome: { state: string; viewportHeight: number; contentTop: number; firstRowTop: number | null; rowsInView: number | null; tablesInView: number | null; rows: number; controlsAbove: string[] }[];
}

/** What one state's rule-family checks read and where they write. */
interface StateContext {
  state: RuntimeStateCapture;
  /** State name used in findings (`default` when the capture has none). */
  name: string;
  /** Captured at a mobile viewport width, so mobile touch-target thresholds apply. */
  isMobile: boolean;
  /** Folder of the capture JSON; relative screenshot paths resolve against it. */
  captureDir: string;
  skipScreenshotFs: boolean;
  findings: RuntimeFinding[];
  notChecked: string[];
}

/** Allowed `--profile` values. */
const VALID_PROFILES = new Set<string>(["web", "mobile", "desktop", "glass"]);

/**
 * The states `runtime-verification.md` §2 lists. A captured state counts for an entry when its name
 * contains the entry (`loading`, `loading-compose`), so keep the two lists in step.
 */
const LISTED_STATES = [
  "light-desktop",
  "error-focused",
  "input-focused",
  "tabs-switched",
  "dark-desktop",
  "mobile-393",
  "drag-in-progress",
  "sidebar-collapsed",
  "loading",
  "selected-hovered",
];

/** Allowed `--format` values. */
const VALID_FORMATS = new Set<string>(["text", "json"]);

/** WCAG 2.2 SC 2.5.8 minimum target size (Level AA) in CSS pixels. */
const WCAG_MIN_TARGET_PX = 24;

/** Mobile ergonomic touch target recommendation in CSS pixels. */
const MOBILE_TOUCH_TARGET_PX = 44;

/** A state whose viewport is narrower than this (Tailwind `md`) counts as a mobile capture. */
const MOBILE_MAX_VIEWPORT_PX = 768;

/** Maximum allowed horizontal overflow delta in CSS pixels before flagging layout bleed. */
const OVERFLOW_TOLERANCE_PX = 1;

/**
 * Browser-side collector snippet, invoked inside ego-browser `page.evaluate()` or another browser tool's JavaScript runner.
 * Every computed colour (rgb, oklch, oklab, color-mix, color()) is converted to sRGB through a 1x1 canvas
 * before contrast, overlay and dark-canvas checks. Local functions are intentional: the snippet must be
 * self-contained source text.
 */
const BROWSER_COLLECTOR_SNIPPET = `() => {
  const probe = document.createElement("canvas");
  probe.width = 1;
  probe.height = 1;
  const probeCtx = probe.getContext("2d", { willReadFrequently: true });
  const colorCache = new Map();
  function toRgba(colorStr) {
    if (!colorStr) return null;
    if (colorCache.has(colorStr)) return colorCache.get(colorStr);
    probeCtx.clearRect(0, 0, 1, 1);
    probeCtx.fillStyle = "rgba(0, 0, 0, 0)";
    probeCtx.fillStyle = colorStr;
    probeCtx.fillRect(0, 0, 1, 1);
    const d = probeCtx.getImageData(0, 0, 1, 1).data;
    const color = { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
    colorCache.set(colorStr, color);
    return color;
  }
  function rgbText(c) {
    return "rgb(" + Math.round(c.r) + ", " + Math.round(c.g) + ", " + Math.round(c.b) + ")";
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
  function gradientFallback(bgImg) {
    if (!bgImg || bgImg === "none" || !bgImg.includes("gradient(")) return null;
    const tokens = bgImg.match(/(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\\([^()]*\\)|#[0-9a-f]{3,8}\\b/gi);
    if (!tokens) return null;
    const opaqueStops = tokens.map(toRgba).filter((c) => c && c.a >= 0.85);
    if (opaqueStops.length === 0) return null;
    const sum = opaqueStops.reduce((acc, c) => ({ r: acc.r + c.r, g: acc.g + c.g, b: acc.b + c.b, a: 1 }), { r: 0, g: 0, b: 0, a: 1 });
    return { r: sum.r / opaqueStops.length, g: sum.g / opaqueStops.length, b: sum.b / opaqueStops.length, a: 1 };
  }
  function defaultCanvas() {
    const scheme = getComputedStyle(document.documentElement).colorScheme || "";
    const prefersDark = matchMedia("(prefers-color-scheme: dark)").matches;
    const dark = /\\bdark\\b/.test(scheme) && (!/\\blight\\b/.test(scheme) || prefersDark);
    return dark ? { r: 18, g: 18, b: 18, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };
  }
  const canvasBase = defaultCanvas();
  function effectiveBg(el) {
    const layers = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const st = getComputedStyle(cur);
      const c = toRgba(st.backgroundColor);
      if (c && c.a > 0.01) {
        layers.push(c);
        if (c.a >= 0.99) break;
      } else {
        const gc = gradientFallback(st.backgroundImage);
        if (gc) {
          layers.push(gc);
          break;
        }
      }
      cur = cur.parentElement;
    }
    let base = canvasBase;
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
  // An element with opacity below 1 is painted with its subtree as one group, then mixed with what lies
  // behind it, so the opacity thins the text and its background alike. Returns the colour as it is seen.
  function throughOpacity(el, color) {
    let seen = color;
    for (let cur = el; cur && cur.nodeType === 1; cur = cur.parentElement) {
      const opacity = Number(getComputedStyle(cur).opacity);
      if (opacity >= 0.99) continue;
      const behind = cur.parentElement ? effectiveBg(cur.parentElement) : canvasBase;
      seen = blendOver({ r: seen.r, g: seen.g, b: seen.b, a: opacity }, behind);
    }
    return seen;
  }
  // Text of an inactive control is exempt from contrast (WCAG 1.4.3): the control is disabled itself or
  // through an ancestor, or the text is the label of a disabled control.
  function isInactive(el) {
    if (el.closest(":disabled, [disabled], [aria-disabled='true'], [data-disabled]")) return true;
    const label = el.closest("label");
    return Boolean(label && label.control && label.control.disabled);
  }
  // A body row that says "no data" or "loading" in place of a record: one cell spanning the columns, or no text at all (a skeleton).
  function isPlaceholderRow(row) {
    const cells = row.querySelectorAll("td, th, [role='cell'], [role='gridcell']");
    if (cells.length === 1 && Number(cells[0].getAttribute("colspan") || cells[0].getAttribute("aria-colspan")) > 1) return true;
    return (row.textContent || "").trim() === "";
  }
  // The box, in viewport coordinates, that the clipping ancestors of an element let show; unbounded on a side where none clips.
  // The body element is left out: its overflow usually applies to the viewport, which the caller checks on its own.
  function clipBox(el) {
    let top = -Infinity;
    let bottom = Infinity;
    let left = -Infinity;
    let right = Infinity;
    for (let cur = el; cur && cur !== document.body && cur !== document.documentElement; cur = cur.parentElement) {
      const cs = getComputedStyle(cur);
      if (cs.overflowY === "visible" && cs.overflowX === "visible") continue;
      const box = cur.getBoundingClientRect();
      if (cs.overflowY !== "visible") {
        top = Math.max(top, box.top + cur.clientTop);
        bottom = Math.min(bottom, box.top + cur.clientTop + cur.clientHeight);
      }
      if (cs.overflowX !== "visible") {
        left = Math.max(left, box.left + cur.clientLeft);
        right = Math.min(right, box.left + cur.clientLeft + cur.clientWidth);
      }
    }
    return { top, bottom, left, right };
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
    // A label that activates the control is part of its target (WCAG 2.5.8): a wrapping label,
    // or one beside the control on the same row; a label above or below it does not widen the row.
    for (const label of el.labels || []) {
      if (!isVisible(label)) continue;
      const lr = label.getBoundingClientRect();
      if (label.contains(el)) {
        if (lr.width > hitW) hitW = lr.width;
        if (lr.height > hitH) hitH = lr.height;
      } else if (lr.top < rect.bottom && lr.bottom > rect.top) {
        hitW = Math.max(hitW, Math.max(rect.right, lr.right) - Math.min(rect.left, lr.left));
        hitH = Math.max(hitH, Math.max(rect.bottom, lr.bottom) - Math.min(rect.top, lr.top));
      }
    }
    return { width: Math.round(hitW), height: Math.round(hitH) };
  }
  function visualSignature(el) {
    const parts = [];
    for (const pseudo of [null, "::before", "::after"]) {
      const st = getComputedStyle(el, pseudo);
      if (pseudo && (st.content === "none" || st.content === "normal")) {
        parts.push("-");
        continue;
      }
      const shared = [st.backgroundColor, st.backgroundImage, st.boxShadow, st.borderBottomColor, st.borderBottomWidth, st.borderBottomStyle, st.color, st.textDecorationLine, st.opacity, st.transform];
      parts.push((pseudo ? shared.concat([st.width, st.height]) : shared.concat([st.fontWeight])).join("|"));
    }
    return parts.join("#");
  }
  // Nearest row-direction wrapping flex container within three levels above a control, or null.
  function wrappingFlexAncestor(el) {
    let cur = el.parentElement;
    for (let depth = 0; cur && depth < 3; depth++, cur = cur.parentElement) {
      const st = getComputedStyle(cur);
      if ((st.display === "flex" || st.display === "inline-flex") && st.flexWrap !== "nowrap" && st.flexDirection.startsWith("row")) return cur;
    }
    return null;
  }
  // A visible text button with its own fill (colour or gradient) that stands out from what is behind it.
  // Toggles, tabs and menu items are skipped; their filled state marks selection, not a primary action.
  function isFilledButton(el) {
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1 || r.right <= 0 || r.left >= window.innerWidth) return false;
    if (!(el.textContent || el.value || "").trim()) return false;
    if (el.matches("[aria-pressed='true'], [aria-selected='true'], [aria-checked='true'], [aria-current]:not([aria-current='false']), [role='tab'], [role='radio'], [role='switch'], [role='option']")) return false;
    if (el.closest("[role='tablist'], [role='radiogroup'], [role='listbox'], [role='menu']")) return false;
    const st = getComputedStyle(el);
    const own = toRgba(st.backgroundColor);
    if (!((own && own.a > 0.5) || gradientFallback(st.backgroundImage)) || !el.parentElement) return false;
    return contrastRatio(effectiveBg(el), effectiveBg(el.parentElement)) >= 1.5;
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

  // Dark when the page says so (data-theme, Tailwind/shadcn .dark) or when the surface behind the content is dark.
  const rootEl = document.documentElement;
  // Main surface: the first opaque match, trying sheet, then card, then main > section. One joined
  // selector would return the earliest element in document order, often a transparent toolbar.
  let sheetEl = null;
  for (const sel of ["[data-slot='sheet']", "[data-slot='card']", "main > section"]) {
    sheetEl = Array.from(document.querySelectorAll(sel)).find((el) => {
      const bg = toRgba(getComputedStyle(el).backgroundColor);
      return bg && bg.a > 0.5;
    }) || null;
    if (sheetEl) break;
  }
  const canvasEl = sheetEl && sheetEl.parentElement ? sheetEl.parentElement : document.querySelector("main") || document.body;
  const canvasBg = effectiveBg(canvasEl);
  const isDarkTheme =
    rootEl.getAttribute("data-theme") === "dark" ||
    rootEl.classList.contains("dark") ||
    document.body.classList.contains("dark") ||
    luminance(canvasBg) < 0.2;
  const allEls = Array.from(document.querySelectorAll("*"));

  // Check active focused element for a visible inner-input outline colliding with wrapper box-shadow.
  const activeEl = document.activeElement;
  if (activeEl && activeEl !== document.body && activeEl.matches("input, textarea, select")) {
    const activeStyle = getComputedStyle(activeEl);
    const outW = Number.parseFloat(activeStyle.outlineWidth) || 0;
    const outColor = toRgba(activeStyle.outlineColor);
    const hasOutline = outW > 0 && activeStyle.outlineStyle !== "none" && outColor !== null && outColor.a > 0.01;
    // The wrapper is a known input-group slot, or the nearest ancestor (up to 3 levels) that hugs the input's height.
    const inputH = activeEl.getBoundingClientRect().height;
    let wrapper = activeEl.closest("[data-slot='input-group'], .input-wrap, .shadow-input-wrap");
    for (let up = activeEl.parentElement, depth = 0; !wrapper && up && up !== document.body && depth < 3; up = up.parentElement, depth++) {
      if (up.getBoundingClientRect().height <= inputH + 24) {
        const upStyle = getComputedStyle(up);
        if (upStyle.boxShadow !== "none" || (upStyle.outlineStyle !== "none" && (Number.parseFloat(upStyle.outlineWidth) || 0) > 0)) wrapper = up;
      }
    }
    if (hasOutline && wrapper) {
      const wrapStyle = getComputedStyle(wrapper);
      const wrapOutline = toRgba(wrapStyle.outlineColor);
      const wrapPaintsOutline = wrapStyle.outlineStyle !== "none" && (Number.parseFloat(wrapStyle.outlineWidth) || 0) > 0 && wrapOutline !== null && wrapOutline.a > 0.01;
      if ((wrapStyle.boxShadow && wrapStyle.boxShadow !== "none") || wrapPaintsOutline) {
        doubleFocusRings.push({
          selector: describeEl(activeEl),
          outline: activeStyle.outlineWidth + " " + activeStyle.outlineStyle + " " + activeStyle.outlineColor,
          wrapperSelector: describeEl(wrapper),
          wrapperShadow: wrapStyle.boxShadow !== "none" ? wrapStyle.boxShadow.slice(0, 90) : "outline " + wrapStyle.outlineWidth + " " + wrapStyle.outlineColor,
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
      // Indistinguishable only when the item and its ::before/::after paint identically (colour, underline, pill, weight).
      if (indicators.length === 0 && visualSignature(activeItem) === visualSignature(inactiveItem)) {
        const aSt = getComputedStyle(activeItem);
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
      const bg = toRgba(style.backgroundColor);
      if (bg && bg.a > 0.7 && bg.r > 235 && bg.g > 235 && bg.b > 235) {
        darkWhiteOverlays.push({ selector: describeEl(el), backgroundColor: style.backgroundColor });
      }
    }

    if (el.tagName === "IMG") {
      if (!el.hasAttribute("alt")) missingAltImages.push(describeEl(el));
      // Only a finished load with no pixels is broken; a lazy image not fetched yet is still incomplete.
      if (el.complete && el.naturalWidth === 0) brokenImages.push(describeEl(el));
    }

    if (el.matches("button, a[href], input, select, textarea, [role='button'], [role='tab']")) {
      const box = el.getBoundingClientRect();
      // A 1px visually-hidden control is operated through its label; an inline link in running text is exempt (WCAG 2.5.8).
      const isVisuallyHidden = box.width <= 1 || box.height <= 1;
      const isInlineLink = el.tagName === "A" && style.display === "inline";
      if (!isVisuallyHidden && !isInlineLink) {
        const hit = effectiveHitSize(el);
        const label = (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 32);
        if (hit.width < 44 || hit.height < 44) {
          smallTargets.push({ selector: describeEl(el), label, width: hit.width, height: hit.height });
        }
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
    // An empty text field shows its placeholder, which is no text node; its colour is the pseudo-element's.
    // A typed value is not read, so the capture never holds what a user entered.
    let textStyle = style;
    if ((el.tagName === "INPUT" || el.tagName === "TEXTAREA") && el.placeholder && !el.value) {
      ownText = el.placeholder.trim();
      textStyle = getComputedStyle(el, "::placeholder");
    }
    // One character counts when it is a letter or a digit (a CJK label, a count badge); a lone punctuation mark does not.
    const hasMeasurableText = ownText.length >= 2 || /[\\p{L}\\p{N}]/u.test(ownText);
    if (hasMeasurableText && !el.closest("[aria-hidden='true']") && !isInactive(el)) {
      const fgRaw = toRgba(textStyle.color);
      // A placeholder can carry an opacity of its own, which thins it as the colour's alpha does.
      const fgAlpha = fgRaw ? fgRaw.a * (textStyle === style ? 1 : Number(textStyle.opacity || 1)) : 0;
      if (fgRaw && fgAlpha > 0.05) {
        const ownBg = effectiveBg(el);
        // The text's own alpha mixes it with its background; opacity then mixes both with what lies behind.
        const fg = throughOpacity(el, fgAlpha < 0.99 ? blendOver({ r: fgRaw.r, g: fgRaw.g, b: fgRaw.b, a: fgAlpha }, ownBg) : fgRaw);
        const bg = throughOpacity(el, ownBg);
        const fontSizePx = Number.parseFloat(textStyle.fontSize) || 14;
        const fontWeight = Number.parseInt(textStyle.fontWeight, 10) || 400;
        const isLarge = fontSizePx >= 24 || (fontSizePx >= 18.66 && fontWeight >= 700);
        const required = isLarge ? 3.0 : 4.5;
        const ratio = Number(contrastRatio(fg, bg).toFixed(2));
        if (ratio < required) {
          lowContrast.push({
            selector: describeEl(el),
            text: ownText.slice(0, 36),
            fontSizePx: Number(fontSizePx.toFixed(1)),
            fontWeight,
            fg: textStyle.color,
            bg: rgbText(bg),
            ratio,
            required,
          });
        }
      }
    }
  }

  // Wide containers hiding their own horizontal overflow: clipping hides the content that does not fit
  // instead of fitting it, and also hides it from the page-level overflow check. Ellipsis text is excluded.
  const clippedOverflow = [];
  for (const el of allEls) {
    const st = getComputedStyle(el);
    if (st.overflowX !== "hidden" && st.overflowX !== "clip") continue;
    if (st.textOverflow === "ellipsis" || el.clientWidth < window.innerWidth * 0.5) continue;
    if (el.scrollWidth > el.clientWidth + 1) {
      clippedOverflow.push({ selector: describeEl(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth });
    }
  }

  // Continuous corners: every rounded corner of a visible element must be squircle (superellipse(2)).
  // True circles (square box, radius at least half its side) are skipped; they stay round.
  const cornerShapeSupported = typeof CSS !== "undefined" && CSS.supports("corner-shape", "squircle");
  const nonSquircleCorners = [];
  const cornerProps = [
    ["border-top-left-radius", "corner-top-left-shape"],
    ["border-top-right-radius", "corner-top-right-shape"],
    ["border-bottom-right-radius", "corner-bottom-right-shape"],
    ["border-bottom-left-radius", "corner-bottom-left-shape"],
  ];
  for (const el of cornerShapeSupported ? allEls : []) {
    const box = el.getBoundingClientRect();
    if (box.width < 8 || box.height < 8) continue;
    if (!isVisible(el)) continue;
    const st = getComputedStyle(el);
    const side = Math.min(box.width, box.height);
    let minRadius = Infinity;
    let hasRoundCorner = false;
    for (const [radiusProp, shapeProp] of cornerProps) {
      const raw = st.getPropertyValue(radiusProp).trim();
      const radius = raw.endsWith("%") ? (parseFloat(raw) / 100) * side : parseFloat(raw) || 0;
      if (radius <= 0) continue;
      minRadius = Math.min(minRadius, radius);
      const shape = st.getPropertyValue(shapeProp).trim();
      if (shape !== "squircle" && shape !== "superellipse(2)") hasRoundCorner = true;
    }
    if (!hasRoundCorner) continue;
    if (Math.abs(box.width - box.height) <= 1 && minRadius >= side / 2 - 1) continue;
    nonSquircleCorners.push(describeEl(el));
    if (nonSquircleCorners.length >= 20) break;
  }

  // Left sidebar: a visible panel docked at the left edge, at least half the viewport tall, on a viewport
  // at least 768px wide. It needs a toggle with aria-expanded and aria-controls, a labelled landmark, and
  // an accessible name on every item while it is collapsed to the icon rail (96px wide or less).
  const sidebars = [];
  const sideEls = window.innerWidth >= 768 ? Array.from(document.querySelectorAll("aside, nav, [role='navigation'], [data-slot='sidebar']")) : [];
  const sideRoots = [];
  for (const el of sideEls) {
    if (!isVisible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.left > 8 || r.width < 40 || r.width > window.innerWidth * 0.4 || r.height < window.innerHeight * 0.5) continue;
    if (sideRoots.some((root) => root.contains(el))) continue;
    sideRoots.push(el);
  }
  const sideToggles = Array.from(document.querySelectorAll("button[aria-expanded][aria-controls], [role='button'][aria-expanded][aria-controls]"));
  for (const side of sideRoots) {
    const sideBox = side.getBoundingClientRect();
    let hasToggle = false;
    for (const btn of sideToggles) {
      for (const id of (btn.getAttribute("aria-controls") || "").split(" ")) {
        const target = id ? document.getElementById(id) : null;
        if (!target) continue;
        if (target === side || target.contains(side)) hasToggle = true;
        else if (side.contains(target) && target.getBoundingClientRect().height >= sideBox.height * 0.8) hasToggle = true;
      }
    }
    const navEl = side.matches("nav, [role='navigation']") ? side : side.querySelector("nav, [role='navigation']");
    const labelled = [side, navEl].some((el) => !!el && (el.hasAttribute("aria-label") || el.hasAttribute("aria-labelledby")));
    const width = Math.round(sideBox.width);
    const collapsed = width <= 96;
    const unnamedItems = [];
    for (const item of collapsed ? Array.from(side.querySelectorAll("a[href], button, [role='link'], [role='menuitem']")) : []) {
      if (!isVisible(item)) continue;
      const named = (item.getAttribute("aria-label") || "").trim() || item.getAttribute("aria-labelledby") || (item.textContent || "").trim();
      if (!named) unnamedItems.push(describeEl(item));
    }
    sidebars.push({ sidebar: describeEl(side), width, collapsed, hasToggle, labelled, unnamedItems: unnamedItems.slice(0, 10) });
  }

  // Top nav bar: the first header, banner or nav at the top edge, at least 60% of the viewport wide and at most
  // 160px tall, that is or holds a navigation landmark with at least two links or buttons. It is pinned when it or
  // an ancestor is sticky or fixed, or when neither the document nor any scrolling ancestor carries it away.
  let topNavEl = null;
  for (const el of Array.from(document.querySelectorAll("header, [role='banner'], nav, [role='navigation']"))) {
    if (!isVisible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.top > 8 || r.bottom <= 0 || r.width < window.innerWidth * 0.6 || r.height > 160) continue;
    const navInside = el.matches("nav, [role='navigation']") ? el : el.querySelector("nav, [role='navigation']");
    if (!navInside || navInside.querySelectorAll("a[href], button").length < 2) continue;
    topNavEl = el;
    break;
  }
  let topNavPinned = false;
  let topNavScrollsAway = false;
  for (let cur = topNavEl; cur && cur !== document.documentElement; cur = cur.parentElement) {
    const cs = getComputedStyle(cur);
    if (cs.position === "sticky" || cs.position === "fixed") {
      topNavPinned = true;
      break;
    }
    if (cur !== topNavEl && (cs.overflowY === "auto" || cs.overflowY === "scroll") && cur.scrollHeight > cur.clientHeight + 1) {
      topNavScrollsAway = true;
      break;
    }
  }
  if (topNavEl && !topNavPinned && !topNavScrollsAway && document.documentElement.scrollHeight <= window.innerHeight + 1) topNavPinned = true;
  const topNav = topNavEl ? { topNav: describeEl(topNavEl), pinned: topNavPinned } : null;

  // Chrome above the first content: where the first sheet/card (else main) starts, and the visible controls above it.
  const contentEls = Array.from(document.querySelectorAll("[data-slot='sheet'], [data-slot='card']")).filter((el) => el.getBoundingClientRect().height > 0);
  const mainEl = document.querySelector("main");
  const anchors = contentEls.length > 0 ? contentEls : mainEl ? [mainEl] : [];
  let chrome = null;
  if (anchors.length > 0) {
    let contentTop = Infinity;
    for (const el of anchors) contentTop = Math.min(contentTop, el.getBoundingClientRect().top + window.scrollY);
    const controlsAbove = [];
    const rowBands = [];
    const wrapGroups = new Map();
    for (const el of document.querySelectorAll("button, a[href], input, select, [role='button'], [role='tab'], [role='menuitem']")) {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1 || r.right <= 0 || r.bottom + window.scrollY <= 0) continue;
      if (r.bottom + window.scrollY > contentTop + 1) continue;
      if (!isVisible(el)) continue;
      const label = el.getAttribute("aria-label") || el.textContent || el.getAttribute("placeholder") || describeEl(el);
      controlsAbove.push(label.trim().replace(/\\s+/g, " ").slice(0, 40));
      // A tab bar switches the content below it; it is navigation of that content, not a chrome row.
      const band = rowBands.find((x) => r.top < x.bottom - 4 && r.bottom > x.top + 4);
      if (el.closest("[role='tablist']")) {
        // counted in controlsAbove only
      } else if (band) {
        band.top = Math.min(band.top, r.top);
        band.bottom = Math.max(band.bottom, r.bottom);
      } else {
        rowBands.push({ top: r.top, bottom: r.bottom });
      }
      const wrapper = wrappingFlexAncestor(el);
      if (wrapper) {
        if (!wrapGroups.has(wrapper)) wrapGroups.set(wrapper, []);
        wrapGroups.get(wrapper).push(r);
      }
    }
    const wrapped = [];
    for (const [wrapper, rects] of wrapGroups) {
      const tops = rects.map((x) => x.top);
      const minHeight = Math.min(...rects.map((x) => x.height));
      if (Math.max(...tops) - Math.min(...tops) > minHeight / 2) wrapped.push(describeEl(wrapper));
    }
    // Data rows: body rows of a table or grid that hold a record. The first one is the topmost on the page, not the first in the DOM
    // (panels can be rearranged), and never a row scrolled up out of its panel or under its table's sticky header.
    // A row is in view when its whole height shows inside the viewport and every scrolling ancestor.
    let firstRowTop = null;
    let rowsInView = 0;
    let hasDataRows = false;
    const tablesInView = new Set();
    const headBottoms = new Map();
    const bands = new Map();
    for (const row of document.querySelectorAll("thead tr, tbody tr, [role='row']")) {
      const table = row.closest("table, [role='grid'], [role='treegrid'], [role='table']") || row.parentElement;
      const r = row.getBoundingClientRect();
      if (row.closest("thead") || row.querySelector("[role='columnheader']")) {
        // Sticky is often set on the header cells, so their boxes, not the row's, say where the header shows.
        for (const cell of row.children) {
          const box = cell.getBoundingClientRect();
          if (box.height > 0.5) headBottoms.set(table, Math.max(headBottoms.get(table) ?? -Infinity, box.bottom));
        }
        continue;
      }
      if (r.height <= 0.5) continue;
      // Looked for only until one record is found: a page whose body rows are all placeholders has no data rows.
      if (!hasDataRows && isVisible(row) && !isPlaceholderRow(row)) hasDataRows = true;
      if (!bands.has(row.parentElement)) bands.set(row.parentElement, clipBox(row.parentElement));
      const band = bands.get(row.parentElement);
      // Not shown: scrolled up out of its panel or under the header, clipped below its panel, or off to the side of its panel or of the viewport.
      // A wide table scrolls sideways, so a row needs only some of its width in sight: the part common to the row, its panel's clip box and the viewport.
      const shown =
        r.top >= Math.max(band.top, headBottoms.get(table) ?? -Infinity) - 0.5 &&
        r.top < band.bottom - 0.5 &&
        Math.min(r.right, band.right, window.innerWidth) - Math.max(r.left, band.left, 0) > 0.5;
      if (!shown) continue;
      const pageTop = Math.round(r.top + window.scrollY);
      const first = firstRowTop === null || pageTop < firstRowTop;
      const whole = r.top >= -0.5 && r.bottom <= Math.min(band.bottom, window.innerHeight) + 0.5;
      if ((!first && !whole) || !isVisible(row) || isPlaceholderRow(row)) continue;
      if (first) firstRowTop = pageTop;
      if (whole) {
        rowsInView += 1;
        tablesInView.add(table);
      }
    }
    chrome = { contentTop: Math.round(contentTop), firstRowTop, rowsInView: hasDataRows ? rowsInView : null, tablesInView: tablesInView.size, controlsAbove: controlsAbove.slice(0, 40), rows: rowBands.length, wrapped };
  }

  // Filled text buttons grouped by their nearest region; a split button (a wrapper of exactly two
  // buttons whose second opens a menu) counts once.
  const regionSelector = "header, footer, nav, aside, section, dialog, form, tr, li, [role='dialog'], [role='toolbar'], [role='row'], [data-slot='card'], [data-slot='sheet'], [data-slot$='header'], [data-slot$='footer']";
  const filledByRegion = new Map();
  for (const el of document.querySelectorAll("button, [role='button'], input[type='submit']")) {
    if (!isFilledButton(el)) continue;
    if (el.hasAttribute("aria-haspopup") && el.parentElement && el.parentElement.querySelectorAll("button, [role='button']").length === 2) continue;
    const region = (el.parentElement && el.parentElement.closest(regionSelector)) || document.body;
    if (!filledByRegion.has(region)) filledByRegion.set(region, []);
    filledByRegion.get(region).push((el.textContent || el.value || "").trim().replace(/\\s+/g, " ").slice(0, 30));
  }
  const filledRegions = [];
  for (const [region, buttons] of filledByRegion) {
    if (buttons.length > 1) filledRegions.push({ region: region === document.body ? "body" : describeEl(region), buttons });
  }

  let darkLuminance = null;
  if (isDarkTheme) {
    const canvasAvg = Math.round((canvasBg.r + canvasBg.g + canvasBg.b) / 3);
    const sheetRaw = sheetEl ? toRgba(getComputedStyle(sheetEl).backgroundColor) : null;
    const sheetBg = sheetRaw && sheetRaw.a > 0.5 ? blendOver(sheetRaw, canvasBg) : null;
    darkLuminance = {
      canvasRgb: rgbText(canvasBg),
      canvasAvg,
      sheetRgb: sheetBg ? rgbText(sheetBg) : null,
      sheetDelta: sheetBg ? Math.round((sheetBg.r + sheetBg.g + sheetBg.b) / 3) - canvasAvg : null,
    };
  }

  // SC 2.4.11: the focused element is obscured when every sampled point of it inside the viewport is
  // covered by another element. Left undefined when nothing has focus or the element is outside the viewport.
  let focusObscured;
  const focused = document.activeElement;
  if (focused && focused !== document.body && focused !== document.documentElement) {
    const fr = focused.getBoundingClientRect();
    let inside = 0;
    let covered = 0;
    for (const x of [fr.left + 2, fr.left + fr.width / 2, fr.right - 2]) {
      for (const y of [fr.top + 2, fr.top + fr.height / 2, fr.bottom - 2]) {
        if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
        inside += 1;
        const hit = document.elementFromPoint(x, y);
        if (hit && hit !== focused && !focused.contains(hit) && !hit.contains(focused)) covered += 1;
      }
    }
    if (inside > 0) focusObscured = covered === inside;
  }

  // RT-LAY-03: a control whose icon has dropped off the label's line. An icon counts when it is an svg in normal
  // flow, no taller than the label's line, and its vertical centre lies on no line of the label, while the nearest
  // ancestor that holds both is neither a flex nor a grid container (a stack built on purpose is one).
  const strayIcons = [];
  for (const control of document.querySelectorAll("button, a[href], [role='button'], [role='tab'], [role='menuitem']")) {
    if (!isVisible(control)) continue;
    const icons = control.querySelectorAll("svg");
    if (icons.length === 0) continue;
    // Lines of the label, leaving out text hidden from sight (a visually hidden span is 1px wide).
    const labelLines = [];
    let labelLineHeight = 0;
    const textWalker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
    for (let node = textWalker.nextNode(); node; node = textWalker.nextNode()) {
      if (!node.textContent.trim()) continue;
      let shown = true;
      for (let wrap = node.parentElement; wrap && wrap !== control; wrap = wrap.parentElement) {
        const wrapRect = wrap.getBoundingClientRect();
        if (wrapRect.width < 2 || wrapRect.height < 2 || getComputedStyle(wrap).visibility === "hidden") shown = false;
      }
      if (!shown) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.width <= 0 || rect.height <= 0) continue;
        labelLines.push({ top: rect.top, bottom: rect.bottom, node });
        labelLineHeight = Math.max(labelLineHeight, rect.height);
      }
    }
    if (labelLines.length === 0) continue;
    for (const icon of icons) {
      const iconRect = icon.getBoundingClientRect();
      if (iconRect.width < 1 || iconRect.height < 1 || iconRect.height > labelLineHeight) continue;
      if (getComputedStyle(icon).visibility === "hidden") continue;
      const iconMid = (iconRect.top + iconRect.bottom) / 2;
      if (labelLines.some((line) => iconMid >= line.top && iconMid <= line.bottom)) continue;
      let holder = icon.parentElement;
      while (holder !== control && !labelLines.some((line) => holder.contains(line.node))) holder = holder.parentElement;
      const holderDisplay = getComputedStyle(holder).display;
      if (holderDisplay.includes("flex") || holderDisplay.includes("grid")) continue;
      // An icon placed out of flow (a badge, a corner mark) is positioned on purpose.
      let outOfFlow = false;
      for (let up = icon; up !== holder; up = up.parentElement) {
        const position = getComputedStyle(up).position;
        if (position === "absolute" || position === "fixed") outOfFlow = true;
      }
      if (outOfFlow) continue;
      strayIcons.push({ control: describeEl(control), label: (control.textContent || "").trim().slice(0, 40), holder: describeEl(holder) });
      break;
    }
  }

  // Loading facts (RT-LOAD-01 to RT-LOAD-03): the cards on the page, and each busy region with how far its skeleton reaches.
  const SKELETON_SELECTOR = "[data-slot='skeleton'], [class*='skeleton' i], [class*='animate-pulse']";
  const CARD_SELECTOR = "[data-slot='sheet'], [data-slot='card']";
  const cardScope = document.querySelector("main") || document.body;
  const cardCount = Array.from(cardScope.querySelectorAll(CARD_SELECTOR)).filter(isVisible).length;
  const busyRegions = [];
  for (const region of document.querySelectorAll("[aria-busy='true']")) {
    if (!isVisible(region)) continue;
    // A wrapper that holds bars is not a bar itself: only the innermost marked elements count.
    const marked = Array.from(region.querySelectorAll(SKELETON_SELECTOR));
    if (region.matches(SKELETON_SELECTOR)) marked.push(region);
    const bars = marked.filter((el) => isVisible(el) && !el.querySelector(SKELETON_SELECTOR));
    const sample = { region: describeEl(region), bars: bars.length, boxHeight: null, gapBelow: null, rowPitch: null };
    busyRegions.push(sample);
    if (bars.length === 0) continue;
    // The box the skeleton stands in: the nearest card or clipping ancestor, the region itself included.
    // A skeleton that stands for the whole page has none; RT-LOAD-03 covers that case.
    let box = region;
    while (box && box !== cardScope && box !== document.body && !box.matches(CARD_SELECTOR) && getComputedStyle(box).overflowY === "visible") box = box.parentElement;
    if (!box || box === cardScope || box === document.body) continue;
    const boxRect = box.getBoundingClientRect();
    const boxStyle = getComputedStyle(box);
    const boxClip = clipBox(box);
    const boxTop = Math.max(boxRect.top + box.clientTop + parseFloat(boxStyle.paddingTop), boxClip.top, 0);
    const boxBottom = Math.min(boxRect.top + box.clientTop + box.clientHeight - parseFloat(boxStyle.paddingBottom), boxClip.bottom, window.innerHeight);
    // Rows of bars: bars whose vertical spans overlap share a row.
    const barRects = bars.map((bar) => bar.getBoundingClientRect()).sort((a, b) => a.top - b.top);
    const barRows = [];
    let lowestBar = -Infinity;
    for (const rect of barRects) {
      lowestBar = Math.max(lowestBar, rect.bottom);
      const lastRow = barRows[barRows.length - 1];
      if (lastRow && rect.top < lastRow.bottom - 1) lastRow.bottom = Math.max(lastRow.bottom, rect.bottom);
      else barRows.push({ top: rect.top, bottom: rect.bottom });
    }
    const finalRow = barRows[barRows.length - 1];
    sample.boxHeight = Math.round(boxBottom - boxTop);
    sample.gapBelow = Math.max(0, Math.round(boxBottom - lowestBar));
    sample.rowPitch = Math.round(barRows.length > 1 ? finalRow.top - barRows[barRows.length - 2].top : finalRow.bottom - finalRow.top);
  }

  // Uncaught errors and unhandled rejections. The first call on a page installs the listeners and reports
  // nothing (undefined); each later call reports and clears what happened since the call before it.
  let consoleErrors;
  if (Array.isArray(window.__uxCraftErrors)) {
    consoleErrors = window.__uxCraftErrors.splice(0);
  } else {
    window.__uxCraftErrors = [];
    window.addEventListener("error", (e) => window.__uxCraftErrors.push(String(e.message || "Uncaught error").slice(0, 200)));
    window.addEventListener("unhandledrejection", (e) => window.__uxCraftErrors.push(("Unhandled rejection: " + String(e.reason && e.reason.message ? e.reason.message : e.reason)).slice(0, 200)));
  }

  return {
    theme: isDarkTheme ? "dark" : "light",
    reducedTransparency: document.documentElement.hasAttribute("data-reduce-transparency"),
    viewport: { width: window.innerWidth, height: window.innerHeight },
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    lowContrast: lowContrast.slice(0, 20),
    smallTargets,
    focusObscured,
    consoleErrors,
    unlabeledIconButtons: unlabeledIconButtons.slice(0, 20),
    brokenImages: brokenImages.slice(0, 20),
    missingAltImages: missingAltImages.slice(0, 20),
    darkWhiteOverlays: darkWhiteOverlays.slice(0, 10),
    activeBlurCount,
    doubleFocusRings: doubleFocusRings.slice(0, 10),
    indistinguishableActiveControls: indistinguishableActiveControls.slice(0, 10),
    domA11yViolations: domA11yViolations.slice(0, 20),
    darkLuminance,
    clippedOverflow: clippedOverflow.slice(0, 10),
    strayIcons: strayIcons.slice(0, 10),
    chrome,
    filledRegions: filledRegions.slice(0, 10),
    cornerShapeSupported,
    nonSquircleCorners,
    sidebars,
    topNav,
    cardCount,
    busyRegions: busyRegions.slice(0, 10),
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
    "  --collector                           Print the collector; run it as page.evaluate(`(${src})()`)",
    "  --profile <web|mobile|desktop|glass>  Report label (default: web); mobile touch targets follow each state's viewport width",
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

/** Evaluates one captured viewport/theme state, one rule family at a time. */
function evaluateState(ctx: StateContext): void {
  checkCaptureCompleteness(ctx);
  checkLayoutAndTargets(ctx);
  checkAccessibilityContract(ctx);
  checkMediaAndMaterials(ctx);
  checkActiveStateAndMotion(ctx);
  checkDarkTheme(ctx);
  checkCornerShape(ctx);
  checkCommandHierarchy(ctx);
  checkNavigation(ctx);
  checkLoadingState(ctx);
  for (const errMsg of ctx.state.consoleErrors ?? []) {
    ctx.findings.push({
      ruleId: "RT-RUN-01",
      severity: "error",
      state: ctx.name,
      message: `Browser console/runtime error: ${errMsg}`,
      fix: "Resolve runtime JS error before shipping.",
    });
  }
}

/** RT-META-01 / RT-EVID-01..03: the collector ran, and snapshot and screenshot evidence exist. */
function checkCaptureCompleteness(ctx: StateContext): void {
  const { state, name, findings } = ctx;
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
    findings.push({
      ruleId: "RT-META-01",
      severity: "error",
      state: name,
      message:
        "State capture is missing required browser collector metrics (viewport, clientWidth/scrollWidth, or theme). Likely page.evaluate() returned a function instead of invoking it.",
      fix: 'Invoke the collector inside the browser via page.evaluate("(" + collectorSrc + ")()") and spread the returned metrics object.',
    });
  }
  if (state.theme === "dark" && !state.darkLuminance) {
    findings.push({
      ruleId: "RT-META-01",
      severity: "warn",
      state: name,
      message: "Dark-theme state capture is missing darkLuminance metrics (canvas/sheet RGB).",
      fix: "Re-capture with the current --collector snippet so RT-THM-01/02 can validate dark luminance.",
    });
  }

  if (!state.snapshotText || state.snapshotText.trim() === "") {
    findings.push({
      ruleId: "RT-EVID-01",
      severity: "warn",
      state: name,
      message: "State capture is missing page.snapshot() accessibility tree text.",
      fix: "Attach the page snapshot as snapshotText: await page.snapshot() in ego-browser, or the accessibility tree text of the other browser tool.",
    });
  }
  // With --skip-screenshot-fs the screenshots exist only in the session, so no path is required; the report asks the agent to confirm it read them.
  if (ctx.skipScreenshotFs) return;
  if (!state.screenshotPath || state.screenshotPath.trim() === "") {
    findings.push({
      ruleId: "RT-EVID-02",
      severity: "warn",
      state: name,
      message: "State capture has no screenshotPath for visual inspection.",
      fix: "Save a PNG via await page.screenshot({ path: '/abs/path.png' }) and inspect it; when the browser returns screenshots only in memory, Read them and pass --skip-screenshot-fs.",
    });
    return;
  }
  // Relative paths are relative to the capture JSON, so the result does not depend on the caller's cwd.
  const absShot = resolve(ctx.captureDir, state.screenshotPath);
  if (!existsSync(absShot) || statSync(absShot).size === 0) {
    findings.push({
      ruleId: "RT-EVID-03",
      severity: "error",
      state: name,
      message: `Screenshot file missing or empty: ${state.screenshotPath}`,
      fix: "Re-capture the screenshot using an absolute path (or one relative to the capture JSON) and verify the PNG is non-empty.",
    });
  }
}

/** RT-LAY-01 overflow, RT-LAY-02 clipped overflow, RT-LAY-03 icon off its label's line, RT-A11Y-02 WCAG 2.5.8 target size, and RT-ERG-01 mobile touch targets. */
function checkLayoutAndTargets(ctx: StateContext): void {
  const { state, name, findings } = ctx;
  if (state.scrollWidth > state.clientWidth + OVERFLOW_TOLERANCE_PX) {
    findings.push({
      ruleId: "RT-LAY-01",
      severity: "error",
      state: name,
      message: `Horizontal overflow detected (scrollWidth=${state.scrollWidth}px > clientWidth=${state.clientWidth}px).`,
      fix: "Fix overflowing child widths, add min-width: 0 on flex/grid children, and eliminate unintended horizontal scroll.",
    });
  }
  for (const clip of state.clippedOverflow ?? []) {
    if (clip.scrollWidth > clip.clientWidth + OVERFLOW_TOLERANCE_PX) {
      findings.push({
        ruleId: "RT-LAY-02",
        severity: "warn",
        state: name,
        message: `${clip.selector} hides ${clip.scrollWidth - clip.clientWidth}px of horizontal overflow with overflow-x: hidden/clip (scrollWidth=${clip.scrollWidth}px > clientWidth=${clip.clientWidth}px).`,
        fix: "Find the child wider than this container (often a grid or flex item without min-width: 0 around a wide table) and fit it; clipping hides content and the page-level overflow check.",
      });
    }
  }

  for (const stray of state.strayIcons ?? []) {
    findings.push({
      ruleId: "RT-LAY-03",
      severity: "error",
      state: name,
      message: `Icon of ${stray.control} ("${stray.label}") sits off its label's line; ${stray.holder} holds both and is neither a flex nor a grid container.`,
      fix: "Lay the icon and the label out in one flex row (inline-flex, align-items: center, a gap, white-space: nowrap). Tailwind's preflight makes every svg display: block, so an icon inside a plain <span> with the text drops to the next line (visual-hierarchy-and-layout.md §4, rule 9).",
    });
  }

  for (const target of state.smallTargets ?? []) {
    if (target.width < WCAG_MIN_TARGET_PX || target.height < WCAG_MIN_TARGET_PX) {
      findings.push({
        ruleId: "RT-A11Y-02",
        severity: "error",
        state: name,
        message: `Interactive target ${target.selector} ("${target.label}") is ${target.width}x${target.height}px (< 24x24px WCAG 2.2 SC 2.5.8).`,
        fix: "Expand the control or add a >= 24px (44px on touch) decoupled hit area.",
      });
    } else if (ctx.isMobile && (target.width < MOBILE_TOUCH_TARGET_PX || target.height < MOBILE_TOUCH_TARGET_PX)) {
      findings.push({
        ruleId: "RT-ERG-01",
        severity: "warn",
        state: name,
        message: `Mobile touch target ${target.selector} ("${target.label}") is ${target.width}x${target.height}px (< 44x44px touch guideline).`,
        fix: "Increase hit area to >= 44x44px via padding or pseudo-element hit proxy.",
      });
    }
  }
}

/** RT-A11Y-01 / 03 / 04 / 05 / 06 / 07: contrast, names, alt, focus occlusion, double rings, DOM ARIA contract. */
function checkAccessibilityContract(ctx: StateContext): void {
  const { state, name, findings } = ctx;
  for (const sample of state.lowContrast ?? []) {
    findings.push({
      ruleId: "RT-A11Y-01",
      severity: "error",
      state: name,
      message: `Low text contrast ${sample.ratio}:1 (< ${sample.required}:1) on ${sample.selector} ("${sample.text}", fg=${sample.fg}, bg=${sample.bg}).`,
      fix: "Darken/lighten ink token or increase backing surface opacity so contrast meets WCAG 2.2 AA.",
    });
  }
  for (const selector of state.unlabeledIconButtons ?? []) {
    findings.push({
      ruleId: "RT-A11Y-03",
      severity: "error",
      state: name,
      message: `Visible icon-only button ${selector} has no accessible name.`,
      fix: 'Add aria-label="..." or sr-only label text.',
    });
  }
  for (const selector of state.missingAltImages ?? []) {
    findings.push({
      ruleId: "RT-A11Y-04",
      severity: "error",
      state: name,
      message: `Visible <img> ${selector} is missing alt attribute.`,
      fix: 'Add meaningful alt="..." or alt="" for decorative images.',
    });
  }
  if (state.focusObscured === true) {
    findings.push({
      ruleId: "RT-A11Y-05",
      severity: "error",
      state: name,
      message: "Keyboard-focused element is obscured by a sticky header/footer/overlay (WCAG 2.2 SC 2.4.11).",
      fix: "Add scroll-margin-top/bottom or adjust sticky container padding so focused elements stay unobstructed.",
    });
  }
  for (const ring of state.doubleFocusRings ?? []) {
    findings.push({
      ruleId: "RT-A11Y-06",
      severity: "error",
      state: name,
      message: `Focused input ${ring.selector} renders outline (${ring.outline}) inside ${ring.wrapperSelector} which also paints a ring (${ring.wrapperShadow}).`,
      fix: "Wrap default :focus-visible inside @layer base and suppress inner input outline so the composite wrapper owns one clean focus/error state.",
    });
  }
  for (const viol of state.domA11yViolations ?? []) {
    findings.push({
      ruleId: "RT-A11Y-07",
      severity: "error",
      state: name,
      message: `DOM accessibility contract violation (${viol.kind}) on ${viol.selector}: ${viol.detail}.`,
      fix: "Follow WAI-ARIA APG: ban positive tabIndex, implement roving tabIndex (exactly one tabIndex=0 per tablist/radiogroup), keep ARIA IDREFs live, and use inert instead of aria-hidden on focusables.",
    });
  }
}

/** RT-MED-01 broken images, RT-MAT-01 dark white overlays, RT-MAT-02 blur left under Reduce Transparency. */
function checkMediaAndMaterials(ctx: StateContext): void {
  const { state, name, findings } = ctx;
  for (const selector of state.brokenImages ?? []) {
    findings.push({
      ruleId: "RT-MED-01",
      severity: "error",
      state: name,
      message: `Broken image rendered (${selector}, load finished with naturalWidth === 0).`,
      fix: "Verify image path/asset bundling or provide a clean fallback state.",
    });
  }
  for (const leak of state.darkWhiteOverlays ?? []) {
    findings.push({
      ruleId: "RT-MAT-01",
      severity: "error",
      state: name,
      message: `Dark theme overlay ${leak.selector} rendered with bright white background (${leak.backgroundColor}).`,
      fix: "Bind modal/sheet/popover surfaces to semantic dark surface tokens.",
    });
  }
  if (state.reducedTransparency === true && (state.activeBlurCount ?? 0) > 0) {
    findings.push({
      ruleId: "RT-MAT-02",
      severity: "error",
      state: name,
      message: `Reduce Transparency state still has ${state.activeBlurCount} active backdrop-filter blur element(s).`,
      fix: "Clear backdrop-filter across all glass layers under both [data-reduce-transparency] and @media (prefers-reduced-transparency: reduce).",
    });
  }
}

/** RT-ST-01 indistinguishable active tab/radio and RT-MOT-01 indicator travel (reported as not checked without motionChecks). */
function checkActiveStateAndMotion(ctx: StateContext): void {
  const { state, name, findings } = ctx;
  for (const ctrl of state.indistinguishableActiveControls ?? []) {
    findings.push({
      ruleId: "RT-ST-01",
      severity: "error",
      state: name,
      message: `Active control ${ctrl.activeSelector} in ${ctrl.groupSelector} paints identically to an inactive sibling (background ${ctrl.activeBg}, shadow ${ctrl.activeShadow}, colour, underline and pseudo-elements) with no visible indicator.`,
      fix: "Ensure the active tab/radio renders a lifted surface or sliding indicator (register @utility in Tailwind v4 or style [data-state='active']).",
    });
  }

  const motionChecks = state.motionChecks ?? [];
  if (motionChecks.length === 0) {
    ctx.notChecked.push(`RT-MOT-01 not checked (state=${name}): no motionChecks`);
    return;
  }
  for (const motion of motionChecks) {
    const threshold = motion.minExpectedPx ?? 10;
    if (Math.abs(motion.movedPx) < threshold) {
      findings.push({
        ruleId: "RT-MOT-01",
        severity: "warn",
        state: name,
        message: `Segmented/tab indicator for ${motion.control} moved ${motion.movedPx}px (< ${threshold}px expected).`,
        fix: "Use a GPU-composited sliding indicator (transform: translate3d or clip-path: inset) so selection change glides smoothly.",
      });
    }
  }
}

/** RT-THM-01 crushed pitch-black dark canvas and RT-THM-02 missing tonal step between canvas and sheet. */
function checkDarkTheme(ctx: StateContext): void {
  const { state, name, findings } = ctx;
  const lum = state.darkLuminance;
  if (state.theme !== "dark" || !lum) return;
  if (lum.canvasAvg < 18) {
    findings.push({
      ruleId: "RT-THM-01",
      severity: "warn",
      state: name,
      message: `Dark canvas ${lum.canvasRgb} (avg=${lum.canvasAvg}) is overly crushed near pitch black (causes halation and swallows elevation shadows).`,
      fix: "Lift dark canvas to luminous tinted graphite (#15171E–#191C24, avg >= 20) with clear +5–8% surface elevation steps.",
    });
  }
  // The collector finds the sheet only by [data-slot='sheet'|'card'] or main > section; without one, say so instead of passing.
  if (lum.sheetDelta === null) {
    ctx.notChecked.push(
      `RT-THM-02 not checked (state=${name}): no opaque surface matched [data-slot='sheet'], [data-slot='card'] or main > section`,
    );
    return;
  }
  if (lum.sheetDelta < 8) {
    findings.push({
      ruleId: "RT-THM-02",
      severity: "warn",
      state: name,
      message: `Dark sheet ${lum.sheetRgb} lacks tonal separation from canvas ${lum.canvasRgb} (delta=${lum.sheetDelta} < 8).`,
      fix: "Increase elevated dark surface lightness step (e.g. canvas #171A21 -> sheet #21252F -> active thumb #2C3140) + subtle top inner highlight.",
    });
  }
}

/** RT-SHP-01: every rounded corner is a continuous squircle; reported as not checked without browser support. */
function checkCornerShape(ctx: StateContext): void {
  const { state, name, findings } = ctx;
  if (state.cornerShapeSupported !== true) {
    ctx.notChecked.push(`RT-SHP-01 not checked (state=${name}): the capturing browser does not support corner-shape`);
    return;
  }
  const offenders = state.nonSquircleCorners ?? [];
  if (offenders.length > 0) {
    findings.push({
      ruleId: "RT-SHP-01",
      severity: "error",
      state: name,
      message: `${offenders.length} rounded element(s) without continuous corners: ${offenders.slice(0, 8).join(", ")}${offenders.length > 8 ? ", ..." : ""}.`,
      fix: "Add `*, ::before, ::after { corner-shape: squircle; }` in the base layer and `corner-shape: round` only on true circles ([data-shape='circle']).",
    });
  }
}

/**
 * RT-NAV-01: a left sidebar has no toggle button with `aria-expanded` and `aria-controls` naming it.
 * RT-NAV-02: its landmark has no label, or an item of the collapsed rail has no accessible name.
 * RT-NAV-03: a left sidebar exists on a page without a top nav bar.
 * RT-NAV-04: the top nav bar scrolls away with the content.
 */
function checkNavigation(ctx: StateContext): void {
  const { state, name, findings } = ctx;
  if ((state.sidebars ?? []).length > 0 && state.topNav === null) {
    findings.push({
      ruleId: "RT-NAV-03",
      severity: "error",
      state: name,
      message: `Left sidebar ${state.sidebars?.[0]?.sidebar ?? ""} on a page without a top nav bar.`,
      fix: "Put the brand and the top-level sections in a sticky top nav bar; keep a left sidebar only for a second level under one section (visual-hierarchy-and-layout.md §8).",
    });
  }
  if (state.topNav && !state.topNav.pinned) {
    findings.push({
      ruleId: "RT-NAV-04",
      severity: "error",
      state: name,
      message: `Top nav bar ${state.topNav.topNav} scrolls away with the content.`,
      fix: "Make it sticky (position: sticky; top: 0, opaque background, z-index above content, scroll-padding-top equal to its height). Keep it only if the developer asked for a bar that scrolls away, and report it as kept with that request.",
    });
  }
  for (const s of state.sidebars ?? []) {
    if (!s.hasToggle) {
      findings.push({
        ruleId: "RT-NAV-01",
        severity: "error",
        state: name,
        message: `${s.sidebar} (${s.width}px wide) cannot be collapsed: no button with aria-expanded and aria-controls points to it.`,
        fix: "Add a sidebar toggle that stays visible in both states, with aria-expanded and aria-controls, Ctrl/Cmd+B, and a collapsed icon rail with a label and a tooltip per item (visual-hierarchy-and-layout.md §8).",
      });
    }
    const problems: string[] = [];
    if (!s.labelled) problems.push("its navigation landmark has no aria-label or aria-labelledby");
    if (s.unnamedItems.length > 0) problems.push(`collapsed items without an accessible name: ${s.unnamedItems.join(", ")}`);
    if (problems.length > 0) {
      findings.push({
        ruleId: "RT-NAV-02",
        severity: "error",
        state: name,
        message: `${s.sidebar}: ${problems.join("; ")}.`,
        fix: "Label the landmark for its section (<nav aria-label=\"Orders sections\">; \"Main\" belongs to the top bar) and keep each item's text in the DOM, visually hidden in the rail, never display:none (visual-hierarchy-and-layout.md §8).",
      });
    }
  }
}

/** Narrowest viewport, in CSS pixels, treated as desktop by the chrome row limit (RT-CMD-01). */
const DESKTOP_MIN_WIDTH = 1024;

/**
 * RT-CMD-01: controls above the first content take more rows than the chrome limit, or wrap.
 * The limit is one row on a viewport at least `DESKTOP_MIN_WIDTH` wide and two rows below it.
 * RT-CMD-02: a region holds more than one filled text button.
 */
function checkCommandHierarchy(ctx: StateContext): void {
  const { state, name, findings } = ctx;
  const chrome = state.chrome;
  const width = state.viewport?.width ?? 0;
  const maxRows = width >= DESKTOP_MIN_WIDTH ? 1 : 2;
  if (chrome && (chrome.rows > maxRows || chrome.wrapped.length > 0)) {
    const wrapNote = chrome.wrapped.length > 0 ? `; wrapped onto another line: ${chrome.wrapped.join(", ")}` : "";
    findings.push({
      ruleId: "RT-CMD-01",
      severity: "error",
      state: name,
      message: `Controls above the first content take ${chrome.rows} row(s) at ${width}px wide (limit ${maxRows}), content starts at ${chrome.contentTop}px${wrapNote}.`,
      fix: "Group actions by the object they act on and move panel toggles, saved views and rarely used actions into labelled menus (visual-hierarchy-and-layout.md §7): one row above the content on desktop, two below 1024px, and a group collapses into a menu instead of wrapping. More rows only with the user's OK, reported as kept on purpose.",
    });
  }
  for (const r of state.filledRegions ?? []) {
    findings.push({
      ruleId: "RT-CMD-02",
      severity: "warn",
      state: name,
      message: `${r.region} has ${r.buttons.length} filled buttons: ${r.buttons.join(" | ")}.`,
      fix: "Keep one filled primary per region; make the others secondary or ghost buttons, or join variants of one intent into a split button or menu.",
    });
  }
}

/** Part of a state's name that marks a capture taken while data was on its way (`loading`, `loading-compose`). */
const LOADING_STATE = "loading";

/** Part of a state's name that takes the place of `LOADING_STATE` in the loaded capture of the same route (`light-desktop-compose`). */
const LOADED_STATE = "light-desktop";

/** RT-LOAD-02 fires when the space under a skeleton's last row would hold at least this many more rows. */
const SKELETON_SPARE_ROWS = 2;

/**
 * RT-LOAD-01: a loading state has no busy region, so it shows the page after its data arrived.
 * RT-LOAD-02: a skeleton stops short of the bottom of the box it stands in.
 */
function checkLoadingState(ctx: StateContext): void {
  const { state, name, findings, notChecked } = ctx;
  if (!name.includes(LOADING_STATE)) return;
  if (!Array.isArray(state.busyRegions)) {
    notChecked.push(`RT-LOAD-01/02 not checked (state=${name}): the capture has no busyRegions; capture it again with the current --collector snippet`);
    return;
  }
  if (state.busyRegions.length === 0) {
    findings.push({
      ruleId: "RT-LOAD-01",
      severity: "error",
      state: name,
      message: 'No region reports aria-busy="true": the capture shows the page after its data arrived, or the page marks no region as loading.',
      fix: 'Capture while the data is on its way (delay the mock or throttle the network, then collect as soon as a region is busy), and set aria-busy="true" on each region that waits (runtime-verification.md, state `loading`).',
    });
    return;
  }
  for (const region of state.busyRegions) {
    if (region.gapBelow === null || region.rowPitch === null || region.rowPitch <= 0) continue;
    const spareRows = Math.floor(region.gapBelow / region.rowPitch);
    if (spareRows < SKELETON_SPARE_ROWS) continue;
    findings.push({
      ruleId: "RT-LOAD-02",
      severity: "error",
      state: name,
      message: `Skeleton in ${region.region} stops ${region.gapBelow}px above the bottom of the ${region.boxHeight}px box it stands in: ${spareRows} more row(s) would fit.`,
      fix: "Render as many skeleton rows as the body's height holds, more than fit, and let the body clip them; never a fixed count (data-dense-operate.md §3, Loading; states-accessibility-and-detox.md §4).",
    });
  }
}

/**
 * RT-LOAD-03: a loading state shows fewer cards than the loaded state of the same route, so one placeholder
 * stands in for cards the layout already knows.
 */
function checkLoadingAgainstLoaded(states: RuntimeStateCapture[], findings: RuntimeFinding[], notChecked: string[]): void {
  for (const state of states) {
    const name = state.name || "default";
    if (!name.includes(LOADING_STATE)) continue;
    const loadedName = name.replace(LOADING_STATE, LOADED_STATE);
    const loaded = states.find((other) => other.name === loadedName);
    if (!loaded || typeof loaded.cardCount !== "number" || typeof state.cardCount !== "number") {
      notChecked.push(`RT-LOAD-03 not checked (state=${name}): no state named ${loadedName} with a card count to compare it with`);
      continue;
    }
    if (state.cardCount >= loaded.cardCount) continue;
    findings.push({
      ruleId: "RT-LOAD-03",
      severity: "error",
      state: name,
      message: `${name} shows ${state.cardCount} card(s) where ${loadedName} shows ${loaded.cardCount}: a placeholder stands in for cards the layout already knows.`,
      fix: "Draw every card at its place and size while it loads, with a real frame and header and its own skeleton in the body; never return one placeholder for the page (workspace-layout.md §6; states-accessibility-and-detox.md §4).",
    });
  }
}

/** Lists each loaded route that has no loading capture, once the capture holds any loading state; with none at all, `noteUncapturedStates` reports it. */
function noteRoutesWithoutLoadingCapture(states: RuntimeStateCapture[], notChecked: string[]): void {
  const names = states.map((s) => s.name || "default");
  if (!names.some((name) => name.includes(LOADING_STATE))) return;
  for (const name of names) {
    if (!name.includes(LOADED_STATE)) continue;
    const loadingName = name.replace(LOADED_STATE, LOADING_STATE);
    if (!names.includes(loadingName)) {
      notChecked.push(`Loading not captured for ${name}: capture ${loadingName}, or report that the route loads no data`);
    }
  }
}

/** Lists checks no state could feed: RT-A11Y-05 needs a focused element, RT-RUN-01 needs consoleErrors. */
function noteUncollectedChecks(states: RuntimeStateCapture[], notChecked: string[]): void {
  if (!states.some((s) => typeof s.focusObscured === "boolean")) {
    notChecked.push("RT-A11Y-05 not checked: no state was captured with a focused element inside the viewport (focusObscured)");
  }
  if (!states.some((s) => Array.isArray(s.consoleErrors))) {
    notChecked.push("RT-RUN-01 not checked: no state carries consoleErrors (call the collector again after the first call on the page, or add the browser console's errors)");
  }
}

/** Lists every `LISTED_STATES` entry that no captured state is named after, so a skipped state is reported and not passed over in silence. */
function noteUncapturedStates(states: RuntimeStateCapture[], notChecked: string[]): void {
  const names = states.map((s) => s.name || "default");
  for (const listed of LISTED_STATES) {
    if (!names.some((name) => name.includes(listed))) {
      notChecked.push(`State ${listed} not captured: capture it, or report why not (the UI has no such state, or the change does not touch it)`);
    }
  }
}

/** Lists each state's chrome facts; a state without them is reported under "Not checked". */
function collectChrome(states: RuntimeStateCapture[], notChecked: string[]): RuntimeReport["chrome"] {
  const out: RuntimeReport["chrome"] = [];
  for (const state of states) {
    const name = state.name || "default";
    if (!state.chrome) {
      notChecked.push(`Chrome height not measured (state=${name}): no [data-slot='sheet'], [data-slot='card'] or main found`);
      continue;
    }
    out.push({
      state: name,
      viewportHeight: state.viewport?.height ?? 0,
      contentTop: state.chrome.contentTop,
      firstRowTop: state.chrome.firstRowTop ?? null,
      rowsInView: state.chrome.rowsInView ?? null,
      tablesInView: state.chrome.tablesInView ?? null,
      rows: state.chrome.rows,
      controlsAbove: state.chrome.controlsAbove,
    });
  }
  return out;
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
  if (report.chrome.length > 0) {
    lines.push("");
    lines.push("Chrome above the first content (facts for the screenshot review, not a verdict):");
    for (const c of report.chrome) {
      const share = c.viewportHeight > 0 ? Math.round((c.contentTop / c.viewportHeight) * 100) : 0;
      const rowShare = c.viewportHeight > 0 && c.firstRowTop !== null ? Math.round((c.firstRowTop / c.viewportHeight) * 100) : 0;
      const inView = c.rowsInView === null ? "" : `, ${c.rowsInView} whole data row(s) in view in ${c.tablesInView} table(s)`;
      // The page has data rows and none shows: its panel clips each, or it lies off to the side.
      const noneShown = c.rowsInView === 0 ? "; no data row shows before scrolling" : "";
      const firstRow = c.firstRowTop === null ? noneShown : `; first data row at ${c.firstRowTop}px (${rowShare}%)${inView}`;
      lines.push(`- state=${c.state}: content starts at ${c.contentTop}px (${share}% of ${c.viewportHeight}px)${firstRow}; ${c.rows} row(s), ${c.controlsAbove.length} controls above: ${c.controlsAbove.join(" | ")}`);
    }
  }
  if (report.notChecked.length > 0) {
    lines.push("");
    lines.push("Not checked (no input in this capture):");
    for (const note of report.notChecked) {
      lines.push(`- ${note}`);
    }
  }
  return lines.join("\n");
}

/** Entry point: emits collector snippet or validates a captured browser JSON bundle. */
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
  const notChecked: string[] = [];
  for (const state of bundle.states) {
    evaluateState({
      state,
      name: state.name || "default",
      isMobile: typeof state.viewport?.width === "number" && state.viewport.width < MOBILE_MAX_VIEWPORT_PX,
      captureDir: dirname(fullPath),
      skipScreenshotFs: opts.skipScreenshotFs,
      findings,
      notChecked,
    });
  }

  checkLoadingAgainstLoaded(bundle.states, findings, notChecked);
  noteUncollectedChecks(bundle.states, notChecked);
  noteUncapturedStates(bundle.states, notChecked);
  noteRoutesWithoutLoadingCapture(bundle.states, notChecked);
  if (opts.skipScreenshotFs) {
    notChecked.push("RT-EVID-02/03 not checked: --skip-screenshot-fs skipped the screenshot files; confirm you Read every state's screenshot in the session, else report the screenshot review as not run");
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
    notChecked,
    chrome: collectChrome(bundle.states, notChecked),
  };

  if (opts.format === "json") {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatTextReport(report));
  }
  return failed ? 1 : 0;
}

process.exit(main());
