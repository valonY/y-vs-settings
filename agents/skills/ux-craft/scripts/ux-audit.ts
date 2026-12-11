#!/usr/bin/env bun
// Static UI/UX hygiene auditor for the ux-craft skill.
// Scans one or more files or directories (.html, .htm, .css, .scss, .tsx, .jsx, .vue, .svelte,
// .ts, .js, .mjs, .cjs) in two passes: per-file line-accurate checks and cross-file project checks.
// Read-only: writes no files and uses zero third-party dependencies.
// Runs on Bun and on Node 24+ (uses only type-strippable TypeScript syntax).
//
// Usage:
//   bun ux-audit.ts <file-or-dir...> [--profile auto|web|mobile|desktop|glass]
//                   [-f|--format text|json] [--strict] [--license-strict] [--offline]

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";

/** Supported surface/platform audit profiles. */
type AuditProfile = "auto" | "web" | "mobile" | "desktop" | "glass";

/** Resolved profile after inspecting project signals when `--profile auto` is used. */
type ResolvedProfile = "web" | "mobile" | "desktop" | "glass";

/** Supported output formats. */
type OutputFormat = "text" | "json";

/** Finding severity tier; `error` fails exit code by default, `warn` fails under `--strict`. */
type Severity = "error" | "warn";

/** Parsed command-line options. */
interface AuditOptions {
  targets: string[];
  profile: AuditProfile;
  format: OutputFormat;
  strict: boolean;
  licenseStrict: boolean;
  offline: boolean;
  help: boolean;
}

/** Single static audit finding with exact source location when applicable. */
interface Finding {
  ruleId: string;
  severity: Severity;
  category: string;
  file: string;
  line: number | null;
  message: string;
  fix: string;
}

/** Opening HTML/JSX tag parsed by the character-level scanner. */
interface OpeningTag {
  tag: string;
  line: number;
  openStart: number;
  openEnd: number;
  attrs: string;
  selfClosing: boolean;
}

/** Pre-processed views of a single source file preserving 1-based line numbers. */
interface ParsedFile {
  fullPath: string;
  displayPath: string;
  ext: string;
  isHtmlLike: boolean;
  isMarkupCapable: boolean;
  isStyleCapable: boolean;
  codeOnly: string;
  cssView: string;
  markupView: string;
  scriptView: string;
  tags: OpeningTag[];
}

/** Cross-file signals aggregated during Pass 1 for Pass 2 project-level checks. */
interface ProjectSignals {
  fileCount: number;
  hasHtml: boolean;
  hasStyle: boolean;
  hasMobileHints: boolean;
  hasDesktopHints: boolean;
  hasDarkTheme: boolean;
  hasBackdropFilter: boolean;
  hasReducedTransparencyMedia: boolean;
  hasReducedTransparencyAttr: boolean;
  hasMicroGrain: boolean;
  hasRazorRim: boolean;
  hasCssMotion: boolean;
  hasCssReducedMotion: boolean;
  hasRafLoop: boolean;
  hasJsReducedMotion: boolean;
  hasOutlineNone: boolean;
  hasFocusVisible: boolean;
  hasViewportCover: boolean;
  hasSafeArea: boolean;
  hasOverscroll: boolean;
  hasTapHighlight: boolean;
  hasTouchAction: boolean;
  hasHoverRule: boolean;
  hasButtonElement: boolean;
  hasActiveFeedback: boolean;
  hasNumericUi: boolean;
  hasTabularNums: boolean;
  hasTailwindV4: boolean;
  tw4PlainClasses: Set<string>;
  tw4Utilities: Set<string>;
}

/** Structured JSON report shape. */
interface AuditReport {
  profile: ResolvedProfile;
  filesScanned: number;
  errors: number;
  warnings: number;
  verdict: "PASS" | "FAIL";
  findings: Finding[];
  notChecked: string[];
}

/** File extensions eligible for UI/UX static auditing. */
const SUPPORTED_EXTS = new Set([
  ".html",
  ".htm",
  ".css",
  ".scss",
  ".tsx",
  ".jsx",
  ".vue",
  ".svelte",
  ".ts",
  ".js",
  ".mjs",
  ".cjs",
]);

/** Directories skipped during recursive directory traversal. */
const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".svelte-kit",
  "coverage",
  "vendor",
]);

/** HTML/JSX tags tracked by the character-level opening tag scanner. */
const AUDITED_TAGS = new Set([
  "div",
  "span",
  "button",
  "img",
  "meta",
  "input",
  "textarea",
  "h1",
  "h2",
  "h3",
  "a",
]);

/** Allowed `--profile` values. */
const VALID_PROFILES = new Set<string>(["auto", "web", "mobile", "desktop", "glass"]);

/** Allowed `--format` values. */
const VALID_FORMATS = new Set<string>(["text", "json"]);

/** Static checks cannot prove visual or runtime ergonomics; always disclosed in output. */
const STATIC_BLIND_SPOTS = [
  "Computed WCAG contrast ratio on final rendered light/dark layers",
  "Visual hierarchy, squint test, optical alignment, and real-device typography",
  "Actual keyboard Tab focus order, focus trapping, and sticky-bar occlusion (SC 2.4.11)",
  "Live spring feel, frame pacing, and real touch ergonomics",
];

/** High-frequency AI purple-pink cliché hex codes and Tailwind gradient clichés. */
const AI_PURPLE_RE =
  /#(?:7c3aed|a855f7|c026d3|ec4899|db2777|9333ea)\b|from-purple-\d+\s+[^\n"']*to-pink-\d+/i;

/** Fabricated marketing/placeholder metrics and fake Dynamic Island toast identifiers. */
const FABRICATED_OR_FAKE_ISLAND_RE =
  /\blorem\s+ipsum\b|99\.9%|100,000\+|\b(?:fake-island|dynamic-island-(?:toast|alert|popup)|showIslandToast)\b/i;

/** Implementation/physics terms that should not leak into user-facing titles or buttons. */
const PHYSICS_JARGON_RE =
  /(?:Snell|斯涅尔|菲涅尔|IOR\s*1\.|3D\s*液态玻璃|日光\s*Mica|恒容拉伸比|光枢)/i;

/** Internal design-spec / rubric terms that should never appear in user-facing UI copy. */
const META_SPEC_COPY_RE =
  /(?:Shadow-First|无彩色渐变背景|不预禁用|防抖校验|零\s*CLS|Archetype\s+\d)/i;

/** Zero-blur solid spread shadow acting as a disguised hard border (e.g. `0 0 0 1px rgba(..., 0.13)` or `0 0 0 1.5px var(--accent)`). */
const FAKE_BORDER_SHADOW_RE =
  /0(?:px)?\s+0(?:px)?\s+0(?:px)?\s+(?:1(?:\.5)?|2)px\s+(?:var\(--(?:accent|danger|primary)\)|rgba\(\s*(?:\d+\s*,\s*){3}(?:0?\.(?:1[0-9]|[2-9]\d?)|1(?:\.0+)?)\s*\)|#[0-9a-f]{3,8}\b)/i;

/** Boolean data-* attribute assigned literal `"false"` (pitfall: CSS `[data-*]` still matches). */
const DATA_BOOL_FALSE_RE =
  /\bdata-(?:invalid|disabled|open|checked|active|selected|loading|error)\s*=\s*(?:["']false["']|\{\s*false\s*\})/i;

/** Tailwind v4 state/interaction variant applied to a single class token. */
const TW_VARIANT_CLASS_RE =
  /\b(?:data-\[[^\]]+\]|aria-\[[^\]]+\]|hover|focus|focus-visible|focus-within|active|disabled|group-hover|peer-focus):([a-z][a-z0-9-]+)\b/g;

/** Closed-source OS font names checked only under `--license-strict`. */
const CLOSED_SOURCE_FONT_RE =
  /\b(?:Microsoft YaHei|Segoe UI|PingFang|Hiragino|SF Pro|SF Mono|Helvetica Neue|Consolas|SimHei|SimSun|Arial|Times New Roman|Menlo)\b|微软雅黑/i;

/** External font/CSS CDNs checked only under `--offline`. */
const EXTERNAL_CDN_RE = /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|unpkg\.com/i;

/** Raw Emoji codepoint ranges used to catch Emoji-as-UI-icon clutter (keeps monochrome ✓/✕). */
const RAW_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2728}-\u{27BF}]/u;

/** Wide thick white inset ramps typical of Frutiger Aero plastic pillow bevels. */
const THICK_BEVEL_RE = /inset\s+0\s+1[2-9]px\s+2\dpx|inset\s+0\s+[2-9]\dpx/i;

/** High-saturation radial gradient alpha (>= 0.50). */
const HIGH_SAT_RADIAL_RE =
  /radial-gradient\([^;\n]*rgba\(\s*(?:[0-9]{1,3}\s*,\s*){3}0?\.(?:[5-9]\d?)\s*\)/i;

/** Raw user input or unescaped template interpolation assigned to innerHTML / dangerouslySetInnerHTML. */
const UNSAFE_HTML_RE =
  /\.innerHTML\s*(?:\+?=)\s*(?:[^;]*(?:\bvalue\b|\bquery\b|\binput\b|\braw\b|\bprompt\b|location\.)|`[^`]*\$\{(?!\s*(?:escHtml|escapeHtml|sanitize|DOMPurify\.sanitize|Number|parseInt)\s*\())|dangerouslySetInnerHTML\s*=\s*\{\{\s*__html\s*:\s*(?!\s*(?:escHtml|escapeHtml|sanitize|DOMPurify\.sanitize)\s*\()/i;

/** Prints CLI usage text to stdout. */
function printHelp(): void {
  const lines = [
    "Usage:",
    "  bun ux-audit.ts <file-or-dir...> [options]",
    "",
    "Options:",
    "  --profile <auto|web|mobile|desktop|glass>  Target profile (default: auto)",
    "  -f, --format <text|json>                   Output format (default: text)",
    "  --strict                                   Exit 1 on warnings as well as errors",
    "  --license-strict                           Flag closed-source OS font names",
    "  --offline                                  Flag external font/CSS CDN links",
    "  -h, --help                                 Show this help message",
  ];
  console.log(lines.join("\n"));
}

/** Parses CLI arguments into validated AuditOptions, throwing on invalid flags or missing targets. */
function parseArgs(argv: string[]): AuditOptions {
  const opts: AuditOptions = {
    targets: [],
    profile: "auto",
    format: "text",
    strict: false,
    licenseStrict: false,
    offline: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
      return opts;
    }
    if (arg === "--strict") {
      opts.strict = true;
      continue;
    }
    if (arg === "--license-strict") {
      opts.licenseStrict = true;
      continue;
    }
    if (arg === "--offline") {
      opts.offline = true;
      continue;
    }
    if (arg === "--profile") {
      const next = argv[++i];
      if (!next || !VALID_PROFILES.has(next)) {
        throw new Error(`Invalid --profile value: "${next ?? ""}". Use auto|web|mobile|desktop|glass.`);
      }
      opts.profile = next as AuditProfile;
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
    opts.targets.push(arg);
  }

  if (opts.targets.length === 0) {
    throw new Error("At least one file or directory path is required. Run with --help for usage.");
  }
  return opts;
}

/** Recursively collects supported source files from explicit paths, deduplicated and sorted. */
function collectTargetFiles(targets: string[]): string[] {
  const seen = new Set<string>();
  const collected: string[] = [];

  for (const rawTarget of targets) {
    const full = resolve(rawTarget);
    if (!existsSync(full)) {
      throw new Error(`Path not found: ${rawTarget}`);
    }
    const stat = statSync(full);
    if (stat.isDirectory()) {
      walkDirectory(full, seen, collected);
    } else if (stat.isFile()) {
      if (!seen.has(full)) {
        seen.add(full);
        collected.push(full);
      }
    }
  }

  collected.sort();
  return collected;
}

/** Module-level recursive directory walker skipping generated/dependency folders. */
function walkDirectory(dirPath: string, seen: Set<string>, out: string[]): void {
  const entries = readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walkDirectory(join(dirPath, entry.name), seen, out);
      continue;
    }
    if (!entry.isFile()) continue;
    const ext = extname(entry.name).toLowerCase();
    if (!SUPPORTED_EXTS.has(ext)) continue;
    const full = join(dirPath, entry.name);
    if (!seen.has(full)) {
      seen.add(full);
      out.push(full);
    }
  }
}

/** Replaces every non-newline character in text with a space so line numbers never shift. */
function maskPreserveLines(segment: string): string {
  return segment.replace(/[^\r\n]/g, " ");
}

/** Strips block comments (`/* ... *\/`) and safe line comments (`// ...`) outside quotes while preserving lines. */
function stripScriptCommentsPreserveLines(src: string): string {
  const out: string[] = [];
  let quote = "";
  let i = 0;

  while (i < src.length) {
    const ch = src[i];
    const next = i + 1 < src.length ? src[i + 1] : "";

    if (quote !== "") {
      out.push(ch);
      if (ch === "\\" && i + 1 < src.length) {
        out.push(next);
        i += 2;
        continue;
      }
      if (ch === quote) quote = "";
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      out.push(ch);
      i += 1;
      continue;
    }

    if (ch === "/" && next === "*") {
      const endIdx = src.indexOf("*/", i + 2);
      const sliceEnd = endIdx === -1 ? src.length : endIdx + 2;
      out.push(maskPreserveLines(src.slice(i, sliceEnd)));
      i = sliceEnd;
      continue;
    }

    // Only treat `//` as a line comment when preceded by start-of-line or whitespace,
    // avoiding URLs (`https://`) and escaped slashes inside regex literals (`\/`).
    const prev = i > 0 ? src[i - 1] : "\n";
    if (ch === "/" && next === "/" && (prev === "\n" || prev === "\r" || prev === " " || prev === "\t")) {
      let endIdx = i + 2;
      while (endIdx < src.length && src[endIdx] !== "\n" && src[endIdx] !== "\r") {
        endIdx += 1;
      }
      out.push(maskPreserveLines(src.slice(i, endIdx)));
      i = endIdx;
      continue;
    }

    out.push(ch);
    i += 1;
  }

  return out.join("");
}

/** Extracts only matching tag bodies (such as `<script>` or `<style>`) while masking everything else to preserve lines. */
function extractTagBodiesPreserveLines(src: string, tagName: "script" | "style"): string {
  const re = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`, "gi");
  let out = "";
  let cursor = 0;
  let match: RegExpExecArray | null = re.exec(src);

  while (match !== null) {
    const openEnd = match.index + match[0].indexOf(">") + 1;
    const closeStart = openEnd + match[1].length;
    out += maskPreserveLines(src.slice(cursor, openEnd));
    out += match[1];
    cursor = closeStart;
    match = re.exec(src);
  }

  out += maskPreserveLines(src.slice(cursor));
  return out;
}

/** Masks `<script>` or `<style>` blocks in HTML-like files while preserving line breaks. */
function maskTagBlocksPreserveLines(src: string, tagName: "script" | "style"): string {
  const re = new RegExp(`<${tagName}\\b[^>]*>[\\s\\S]*?<\\/${tagName}>`, "gi");
  return src.replace(re, maskPreserveLines);
}

/**
 * Character-level scanner for HTML/JSX opening tags.
 * Respects string quotes and `{ ... }` JSX expression braces so arrow functions (`=>`)
 * inside attributes never prematurely close a tag.
 */
function scanOpeningTags(markup: string): OpeningTag[] {
  const tags: OpeningTag[] = [];
  let line = 1;
  let i = 0;

  while (i < markup.length) {
    const ch = markup[i];
    if (ch === "\n") {
      line += 1;
      i += 1;
      continue;
    }
    if (ch !== "<") {
      i += 1;
      continue;
    }

    const nameStart = i + 1;
    let nameEnd = nameStart;
    while (nameEnd < markup.length && /[a-zA-Z0-9-]/.test(markup[nameEnd])) {
      nameEnd += 1;
    }

    const rawName = markup.slice(nameStart, nameEnd);
    const lowerName = rawName.toLowerCase();
    const afterName = nameEnd < markup.length ? markup[nameEnd] : "";
    const validBoundary = afterName === "" || /[\s/>]/.test(afterName);

    if (!validBoundary || !AUDITED_TAGS.has(lowerName) || rawName !== lowerName) {
      i += 1;
      continue;
    }

    const startLine = line;
    let cursor = nameEnd;
    let quote = "";
    let braceDepth = 0;
    let closedAt = -1;
    const limit = Math.min(markup.length, i + 4000);

    while (cursor < limit) {
      const c = markup[cursor];
      if (quote !== "") {
        if (c === "\\" && cursor + 1 < limit) {
          cursor += 2;
          continue;
        }
        if (c === quote) quote = "";
        cursor += 1;
        continue;
      }
      if (c === "'" || c === '"' || c === "`") {
        quote = c;
        cursor += 1;
        continue;
      }
      if (c === "{") {
        braceDepth += 1;
        cursor += 1;
        continue;
      }
      if (c === "}" && braceDepth > 0) {
        braceDepth -= 1;
        cursor += 1;
        continue;
      }
      if (c === ">" && braceDepth === 0) {
        closedAt = cursor;
        break;
      }
      cursor += 1;
    }

    if (closedAt === -1) {
      i += 1;
      continue;
    }

    const rawAttrs = markup.slice(nameEnd, closedAt);
    const trimmedAttrs = rawAttrs.trim();
    const selfClosing = trimmedAttrs.endsWith("/");
    const attrs = selfClosing ? trimmedAttrs.slice(0, -1).trim() : trimmedAttrs;

    tags.push({
      tag: lowerName,
      line: startLine,
      openStart: i,
      openEnd: closedAt + 1,
      attrs,
      selfClosing,
    });

    // Advance outer cursor only past `<tag` so nested tags inside JSX expressions still scan.
    i = nameEnd;
  }

  return tags;
}

/** Reads and pre-processes a file into comment-stripped style/markup/script views and parsed tags. */
function parseSourceFile(fullPath: string): ParsedFile {
  const ext = extname(fullPath).toLowerCase();
  const raw = readFileSync(fullPath, "utf8");
  const rel = relative(process.cwd(), fullPath);
  const displayPath = rel && !rel.startsWith("..") ? rel : fullPath;

  const isHtmlLike = ext === ".html" || ext === ".htm" || ext === ".vue" || ext === ".svelte";
  const isStyleOnly = ext === ".css" || ext === ".scss";
  const isJsx = ext === ".tsx" || ext === ".jsx";
  const isMarkupCapable = isHtmlLike || isJsx;
  const isStyleCapable = isHtmlLike || isStyleOnly || isJsx;

  let codeOnly = raw;
  let cssView = "";
  let markupView = "";
  let scriptView = "";

  if (isHtmlLike) {
    const noHtmlComments = raw.replace(/<!--[\s\S]*?-->/g, maskPreserveLines);
    const rawScript = extractTagBodiesPreserveLines(noHtmlComments, "script");
    scriptView = stripScriptCommentsPreserveLines(rawScript);
    const rawStyle = extractTagBodiesPreserveLines(noHtmlComments, "style");
    cssView = rawStyle.replace(/\/\*[\s\S]*?\*\//g, maskPreserveLines);
    const withoutScript = maskTagBlocksPreserveLines(noHtmlComments, "script");
    markupView = maskTagBlocksPreserveLines(withoutScript, "style");
    codeOnly = noHtmlComments.replace(/\/\*[\s\S]*?\*\//g, maskPreserveLines);
  } else if (isStyleOnly) {
    codeOnly =
      ext === ".scss"
        ? stripScriptCommentsPreserveLines(raw)
        : raw.replace(/\/\*[\s\S]*?\*\//g, maskPreserveLines);
    cssView = codeOnly;
  } else {
    codeOnly = stripScriptCommentsPreserveLines(raw);
    scriptView = codeOnly;
    if (isJsx) {
      markupView = codeOnly;
      cssView = codeOnly;
    }
  }

  const tags = isMarkupCapable ? scanOpeningTags(markupView) : [];

  return {
    fullPath,
    displayPath,
    ext,
    isHtmlLike,
    isMarkupCapable,
    isStyleCapable,
    codeOnly,
    cssView,
    markupView,
    scriptView,
    tags,
  };
}

/** Creates an empty ProjectSignals accumulator for Pass 2 cross-file analysis. */
function createInitialSignals(): ProjectSignals {
  return {
    fileCount: 0,
    hasHtml: false,
    hasStyle: false,
    hasMobileHints: false,
    hasDesktopHints: false,
    hasDarkTheme: false,
    hasBackdropFilter: false,
    hasReducedTransparencyMedia: false,
    hasReducedTransparencyAttr: false,
    hasMicroGrain: false,
    hasRazorRim: false,
    hasCssMotion: false,
    hasCssReducedMotion: false,
    hasRafLoop: false,
    hasJsReducedMotion: false,
    hasOutlineNone: false,
    hasFocusVisible: false,
    hasViewportCover: false,
    hasSafeArea: false,
    hasOverscroll: false,
    hasTapHighlight: false,
    hasTouchAction: false,
    hasHoverRule: false,
    hasButtonElement: false,
    hasActiveFeedback: false,
    hasNumericUi: false,
    hasTabularNums: false,
    hasTailwindV4: false,
    tw4PlainClasses: new Set<string>(),
    tw4Utilities: new Set<string>(),
  };
}

/** Aggregates cross-file signals from a single parsed file into ProjectSignals. */
function collectFileSignals(file: ParsedFile, signals: ProjectSignals): void {
  signals.fileCount += 1;
  if (file.isHtmlLike) signals.hasHtml = true;
  if (file.ext === ".css" || file.ext === ".scss" || (file.isHtmlLike && /\S/.test(file.cssView))) {
    signals.hasStyle = true;
  }

  const all = file.codeOnly;
  const css = file.cssView;
  const script = file.scriptView;

  if (
    /viewport-fit\s*=\s*cover|apple-mobile-web-app-capable|safe-area-inset-|393px|tab-bar|iphone/i.test(
      all,
    )
  ) {
    signals.hasMobileHints = true;
  }
  if (/(?:windows\s*11|fluent\s*2|win11|taskbar|titlebar|desktop-workbench)/i.test(all)) {
    signals.hasDesktopHints = true;
  }
  if (
    /\[data-theme\s*=\s*["']dark["']\]|prefers-color-scheme\s*:\s*dark|\bdark:|data-theme\s*=\s*["']dark["']/i.test(
      all,
    )
  ) {
    signals.hasDarkTheme = true;
  }
  if (/backdrop-filter\s*:\s*blur\(|backdrop-blur/i.test(all)) {
    signals.hasBackdropFilter = true;
  }
  if (/prefers-reduced-transparency\s*:\s*reduce/i.test(all)) {
    signals.hasReducedTransparencyMedia = true;
  }
  if (/reduce-transparency/i.test(all)) {
    signals.hasReducedTransparencyAttr = true;
  }
  if (/feTurbulence|fractalNoise|--grain/i.test(all)) {
    signals.hasMicroGrain = true;
  }
  if (/mask-composite\s*:\s*exclude|-webkit-mask-composite\s*:\s*xor/i.test(css)) {
    signals.hasRazorRim = true;
  }
  if (/(?:^|[;{\s])(?:transition|animation)\s*:|@keyframes\b|\b(?:animate-|transition-)/i.test(all)) {
    signals.hasCssMotion = true;
  }
  if (/prefers-reduced-motion|motion-reduce:/i.test(css) || /motion-reduce:/i.test(file.markupView)) {
    signals.hasCssReducedMotion = true;
  }
  if (/\brequestAnimationFrame\s*\(/i.test(script)) {
    signals.hasRafLoop = true;
  }
  if (/prefers-reduced-motion/i.test(script)) {
    signals.hasJsReducedMotion = true;
  }
  if (/outline\s*:\s*(?:none|0)\b|\boutline-none\b/i.test(all)) {
    signals.hasOutlineNone = true;
  }
  if (/:focus-visible\b|\bfocus-visible:/i.test(all)) {
    signals.hasFocusVisible = true;
  }
  if (/viewport-fit\s*=\s*cover/i.test(all)) {
    signals.hasViewportCover = true;
  }
  if (/env\(\s*safe-area-inset-(?:top|bottom|left|right)/i.test(all)) {
    signals.hasSafeArea = true;
  }
  if (/overscroll-behavior|\boverscroll-(?:contain|none)\b/i.test(all)) {
    signals.hasOverscroll = true;
  }
  if (/-webkit-tap-highlight-color\s*:\s*transparent/i.test(all)) {
    signals.hasTapHighlight = true;
  }
  if (/touch-action\s*:|\btouch-(?:manipulation|pan-|none)\b/i.test(all)) {
    signals.hasTouchAction = true;
  }
  if (/:hover\b|\bhover:/i.test(all)) {
    signals.hasHoverRule = true;
  }
  if (/<button\b/i.test(file.markupView)) {
    signals.hasButtonElement = true;
  }
  if (/:active\b|\bactive:/i.test(all)) {
    signals.hasActiveFeedback = true;
  }
  if (/(?:kpi|metric|timer|countdown|clock|price|stat|hero-num|h-num|hrsR)/i.test(all)) {
    signals.hasNumericUi = true;
  }
  if (/tabular-nums|font-feature-settings\s*:[^;]*["']tnum["']/i.test(all)) {
    signals.hasTabularNums = true;
  }
  if (/@import\s+["']tailwindcss["']/.test(css)) {
    signals.hasTailwindV4 = true;
  }
  if (file.isStyleCapable && /\S/.test(css)) {
    collectCssClassInventory(css, signals.tw4PlainClasses, signals.tw4Utilities);
  }
}

/** Collects plain `.class-name` selectors and `@utility name` declarations for Tailwind v4 variant verification. */
function collectCssClassInventory(
  css: string,
  plainClasses: Set<string>,
  utilities: Set<string>,
): void {
  const utilRe = /@utility\s+([a-z][a-z0-9-]*)\b/gi;
  let utilMatch = utilRe.exec(css);
  while (utilMatch !== null) {
    utilities.add(utilMatch[1]);
    utilMatch = utilRe.exec(css);
  }

  const blocks = scanCssBlocks(css);
  for (const block of blocks) {
    const classRe = /(?:^|[\s,+~>(])\.([a-z][a-z0-9-]*)(?=[\s.:#[,>+~)]|$)/gi;
    let clsMatch = classRe.exec(block.selector);
    while (clsMatch !== null) {
      plainClasses.add(clsMatch[1]);
      clsMatch = classRe.exec(block.selector);
    }
  }
}

/** Resolves `auto` into a concrete platform/surface profile using collected project signals. */
function resolveProfile(requested: AuditProfile, signals: ProjectSignals): ResolvedProfile {
  if (requested !== "auto") return requested;
  if (signals.hasDesktopHints) return "desktop";
  if (signals.hasMobileHints) return "mobile";
  return "web";
}

/** Pushes a finding into the output list. */
function recordFinding(
  findings: Finding[],
  ruleId: string,
  severity: Severity,
  category: string,
  file: string,
  line: number | null,
  message: string,
  fix: string,
): void {
  findings.push({ ruleId, severity, category, file, line, message, fix });
}

/** Extracts text inside `<tag>...</tag>` up to the first matching closing tag, or empty string. */
function extractElementInnerHtml(markup: string, tag: OpeningTag): string {
  if (tag.selfClosing) return "";
  const closePattern = new RegExp(`<\\/${tag.tag}\\s*>`, "i");
  const slice = markup.slice(tag.openEnd);
  const match = closePattern.exec(slice);
  if (!match) return "";
  return slice.slice(0, match.index);
}

/** Checks parsed HTML/JSX opening tags for accessibility, semantics, ARIA/tabIndex, jargon, and mobile input rules. */
function auditMarkupTags(
  file: ParsedFile,
  profile: ResolvedProfile,
  findings: Finding[],
): void {
  const htmlIds = file.isHtmlLike ? collectStaticHtmlIds(file.markupView) : null;

  for (const tag of file.tags) {
    // UX-A11Y-07: Positive tabIndex scrambles natural DOM focus order (WAI-ARIA APG / WCAG 2.4.3).
    const posTabMatch = /\btabindex\s*=\s*(?:["']\s*([1-9]\d*)\s*["']|\{\s*([1-9]\d*)\s*\})/i.exec(
      tag.attrs,
    );
    if (posTabMatch) {
      const val = posTabMatch[1] ?? posTabMatch[2];
      recordFinding(
        findings,
        "UX-A11Y-07",
        "error",
        "accessibility",
        file.displayPath,
        tag.line,
        `Positive tabIndex="${val}" on <${tag.tag}> disrupts natural keyboard navigation order.`,
        'Use only tabIndex="0" (natural order) or tabIndex="-1" (programmatic/roving focus); never positive integers.',
      );
    }

    // UX-A11Y-08: aria-hidden="true" on a focusable interactive element traps keyboard/screen-reader users.
    const isAriaHidden = /\baria-hidden\s*=\s*(?:["']true["']|\{\s*true\s*\})/i.test(tag.attrs);
    const isDisabledOrInert = /\b(?:disabled|inert)\b/i.test(tag.attrs);
    const isNaturallyFocusable =
      tag.tag === "button" ||
      tag.tag === "input" ||
      tag.tag === "textarea" ||
      (tag.tag === "a" && /\bhref\s*=/i.test(tag.attrs));
    const hasZeroTab = /\btabindex\s*=\s*(?:["']0["']|\{\s*0\s*\})/i.test(tag.attrs);
    const hasNegTab = /\btabindex\s*=\s*(?:["']-1["']|\{\s*-1\s*\})/i.test(tag.attrs);
    if (isAriaHidden && !isDisabledOrInert && ((isNaturallyFocusable && !hasNegTab) || hasZeroTab)) {
      recordFinding(
        findings,
        "UX-A11Y-08",
        "error",
        "accessibility",
        file.displayPath,
        tag.line,
        `Focusable <${tag.tag}> has aria-hidden="true" (creates silent keyboard focus trap).`,
        'Remove aria-hidden from focusable elements, or use the native HTML `inert` attribute to disable both focus and AT exposure.',
      );
    }

    // UX-A11Y-09: Static ARIA IDREF pointing to missing ID in standalone HTML documents.
    if (htmlIds !== null) {
      auditStaticAriaIdRefs(file.displayPath, tag, htmlIds, findings);
    }

    if (tag.tag === "img") {
      const hasAlt = /\balt\s*=|\{\s*\.\.\./i.test(tag.attrs);
      if (!hasAlt) {
        recordFinding(
          findings,
          "UX-A11Y-04",
          "error",
          "accessibility",
          file.displayPath,
          tag.line,
          "<img> is missing an alt attribute.",
          'Add descriptive alt="..." text, or alt="" when strictly decorative.',
        );
      }
      continue;
    }

    if (tag.tag === "div" || tag.tag === "span") {
      const hasClick = /\bonclick\s*=/i.test(tag.attrs);
      const isStopOnly = /stopPropagation\s*\(\s*\)\s*\}?$/i.test(tag.attrs);
      if (hasClick && !isStopOnly) {
        const hasRole = /\brole\s*=/i.test(tag.attrs);
        const hasKeyboard = /\b(?:onkeydown|onkeyup|onkeypress|tabindex)\s*=/i.test(tag.attrs);
        if (!hasRole || !hasKeyboard) {
          recordFinding(
            findings,
            "UX-A11Y-02",
            "error",
            "accessibility",
            file.displayPath,
            tag.line,
            `Clickable <${tag.tag}> lacks semantic role or keyboard handler.`,
            "Use native <button> for actions or <a> for navigation; otherwise add role, tabIndex, and key handler.",
          );
        }
      }
      continue;
    }

    if (tag.tag === "button") {
      const inner = extractElementInnerHtml(file.markupView, tag);
      const hasSvgOrIcon = /<svg\b|<[A-Z][A-Za-z0-9]*Icon\b/.test(inner);
      const hasLabelAttr = /\b(?:aria-label|aria-labelledby|title)\s*=|\{\s*\.\.\./i.test(tag.attrs);
      const hasSrOnly = /\b(?:sr-only|visually-hidden)\b/i.test(inner);
      const strippedVisible = inner
        .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
        .replace(/<[^>]+>/g, "")
        .trim();

      if (hasSvgOrIcon && strippedVisible === "" && !hasLabelAttr && !hasSrOnly) {
        recordFinding(
          findings,
          "UX-A11Y-03",
          "error",
          "accessibility",
          file.displayPath,
          tag.line,
          "Icon-only <button> has no accessible name.",
          'Add aria-label="..." (or an sr-only text span) describing the action.',
        );
      }

      if (PHYSICS_JARGON_RE.test(strippedVisible)) {
        recordFinding(
          findings,
          "UX-SLOP-04",
          "error",
          "anti-slop",
          file.displayPath,
          tag.line,
          "User-facing <button> exposes rendering/physics jargon.",
          "Replace technical terms with plain user language; move material/debug controls into a settings menu.",
        );
      }
      continue;
    }

    if (tag.tag === "h1" || tag.tag === "h2" || tag.tag === "h3") {
      const inner = extractElementInnerHtml(file.markupView, tag).replace(/<[^>]+>/g, " ");
      if (PHYSICS_JARGON_RE.test(inner)) {
        recordFinding(
          findings,
          "UX-SLOP-04",
          "error",
          "anti-slop",
          file.displayPath,
          tag.line,
          `User-facing <${tag.tag}> exposes rendering/physics jargon.`,
          "Use plain user-domain headings instead of optical/architecture terminology.",
        );
      }
      continue;
    }

    if ((tag.tag === "input" || tag.tag === "textarea") && profile === "mobile") {
      const isNonText = /\btype\s*=\s*["']?(?:checkbox|radio|range|hidden|submit|button)["']?/i.test(
        tag.attrs,
      );
      if (!isNonText && /\btext-(?:xs|sm|\[1[0-5]px\])\b/.test(tag.attrs)) {
        recordFinding(
          findings,
          "UX-L0-03",
          "error",
          "mobile-l0",
          file.displayPath,
          tag.line,
          `Mobile <${tag.tag}> sets font-size below 16px (triggers iOS Safari auto-zoom).`,
          "Use text-base (>= 16px) on mobile text inputs and textareas.",
        );
      }
    }
  }
}

/** Collects all literal `id="..."` values defined inside a standalone HTML document. */
function collectStaticHtmlIds(markup: string): Set<string> {
  const ids = new Set<string>();
  const idRe = /\bid\s*=\s*["']([^"'\s]+)["']/gi;
  let match = idRe.exec(markup);
  while (match !== null) {
    ids.add(match[1]);
    match = idRe.exec(markup);
  }
  return ids;
}

/** Checks static `aria-describedby`, `aria-labelledby`, and `aria-controls` IDREFs in HTML documents. */
function auditStaticAriaIdRefs(
  displayPath: string,
  tag: OpeningTag,
  htmlIds: Set<string>,
  findings: Finding[],
): void {
  const refRe = /\b(aria-(?:describedby|labelledby|controls))\s*=\s*["']([^"']+)["']/gi;
  let match = refRe.exec(tag.attrs);
  while (match !== null) {
    const attrName = match[1];
    const refs = match[2].trim().split(/\s+/);
    for (const refId of refs) {
      if (refId !== "" && !htmlIds.has(refId)) {
        recordFinding(
          findings,
          "UX-A11Y-09",
          "error",
          "accessibility",
          displayPath,
          tag.line,
          `${attrName}="${refId}" on <${tag.tag}> references a non-existent id.`,
          `Add id="${refId}" to the target element or update ${attrName} to point to a live DOM id.`,
        );
      }
    }
    match = refRe.exec(tag.attrs);
  }
}

/** Scans CSS in O(N) to find unlayered `:focus-visible` rules inside a Tailwind v4 stylesheet. */
function auditTailwindV4UnlayeredFocus(file: ParsedFile, findings: Finding[]): void {
  const css = file.cssView;
  if (!/@import\s+["']tailwindcss["']/.test(css)) return;

  let line = 1;
  let headerStart = 0;
  let headerLine = 1;
  let i = 0;
  let quote = "";
  const scopeStack: string[] = [];

  while (i < css.length) {
    const ch = css[i];
    if (ch === "\n") line += 1;

    if (quote !== "") {
      if (ch === "\\" && i + 1 < css.length) {
        if (css[i + 1] === "\n") line += 1;
        i += 2;
        continue;
      }
      if (ch === quote) quote = "";
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      i += 1;
      continue;
    }

    if (ch === ";") {
      headerStart = i + 1;
      headerLine = line;
      i += 1;
      continue;
    }

    if (ch === "{") {
      const header = css.slice(headerStart, i).trim();
      const inLayer = scopeStack.includes("layer");
      if (/^@layer\b/i.test(header)) {
        scopeStack.push("layer");
      } else if (/^@utility\b/i.test(header)) {
        scopeStack.push("utility");
      } else if (header.startsWith("@")) {
        scopeStack.push("at");
      } else {
        if (!inLayer && /:focus-visible\b/i.test(header)) {
          recordFinding(
            findings,
            "UX-TW4-01",
            "error",
            "tailwind-v4",
            file.displayPath,
            headerLine,
            `Unlayered \`${header}\` rule in Tailwind CSS v4 overrides @layer utilities (breaks outline-none and focus-visible:*).`,
            "Wrap global resets and default :focus-visible rules inside `@layer base { ... }`.",
          );
        }
        scopeStack.push("rule");
      }
      headerStart = i + 1;
      headerLine = line;
      i += 1;
      continue;
    }

    if (ch === "}") {
      scopeStack.pop();
      headerStart = i + 1;
      headerLine = line;
      i += 1;
      continue;
    }

    i += 1;
  }
}

/** Single parsed CSS rule block (`selector { body }`) with 1-based start line. */
interface CssBlock {
  selector: string;
  body: string;
  line: number;
}

/**
 * Linear O(N) CSS rule-block scanner that extracts leaf `{ selector, body, line }` entries
 * (descending into `@media` / `@supports` wrappers) without backtracking regexes.
 */
function scanCssBlocks(css: string): CssBlock[] {
  const blocks: CssBlock[] = [];
  let line = 1;
  let headerStart = 0;
  let headerLine = 1;
  let i = 0;
  let quote = "";

  while (i < css.length) {
    const ch = css[i];
    if (ch === "\n") line += 1;

    if (quote !== "") {
      if (ch === "\\" && i + 1 < css.length) {
        if (css[i + 1] === "\n") line += 1;
        i += 2;
        continue;
      }
      if (ch === quote) quote = "";
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      i += 1;
      continue;
    }

    if (ch === ";" || ch === "}") {
      headerStart = i + 1;
      headerLine = line;
      i += 1;
      continue;
    }

    if (ch === "{") {
      const selector = css.slice(headerStart, i).trim();
      const selectorLine = headerLine;

      // Descend into at-rule wrappers (`@media`, `@supports`, `@layer`, `@container`) so inner rules scan normally.
      if (selector.startsWith("@")) {
        headerStart = i + 1;
        headerLine = line;
        i += 1;
        continue;
      }

      const bodyStart = i + 1;
      let depth = 1;
      let bodyQuote = "";
      i += 1;
      while (i < css.length && depth > 0) {
        const c = css[i];
        if (c === "\n") line += 1;
        if (bodyQuote !== "") {
          if (c === "\\" && i + 1 < css.length) {
            if (css[i + 1] === "\n") line += 1;
            i += 2;
            continue;
          }
          if (c === bodyQuote) bodyQuote = "";
          i += 1;
          continue;
        }
        if (c === "'" || c === '"') {
          bodyQuote = c;
          i += 1;
          continue;
        }
        if (c === "{") depth += 1;
        else if (c === "}") depth -= 1;
        i += 1;
      }

      const bodyEnd = depth === 0 ? i - 1 : i;
      if (selector !== "") {
        blocks.push({
          selector,
          body: css.slice(bodyStart, bodyEnd),
          line: selectorLine,
        });
      }
      headerStart = i;
      headerLine = line;
      continue;
    }

    i += 1;
  }

  return blocks;
}

/** Runs CSS-block level checks: mobile input font-size, dark-mode white modal leak, task line-through. */
function auditCssBlocks(
  file: ParsedFile,
  profile: ResolvedProfile,
  signals: ProjectSignals,
  findings: Finding[],
): void {
  const css = file.cssView;
  if (!css || !/\S/.test(css)) return;

  const blocks = scanCssBlocks(css);
  auditTailwindV4UnlayeredFocus(file, findings);
  for (const block of blocks) {
    // Check CSS blocks for text input/textarea < 16px on mobile profile.
    if (
      profile === "mobile" &&
      /\b(?:input|textarea)\b/i.test(block.selector) &&
      !/range|checkbox|radio|hidden|button|submit/i.test(block.selector)
    ) {
      const sizeMatch = block.body.match(/font-size\s*:\s*(\d+(?:\.\d+)?)px/i);
      if (sizeMatch && Number.parseFloat(sizeMatch[1]) < 16) {
        recordFinding(
          findings,
          "UX-L0-03",
          "error",
          "mobile-l0",
          file.displayPath,
          block.line,
          `Mobile text input/textarea sets font-size: ${sizeMatch[1]}px (< 16px triggers iOS auto-zoom).`,
          "Set font-size >= 16px for mobile text inputs and textareas.",
        );
      }
    }

    // Check dark-mode projects for hardcoded pure-white overlay containers.
    if (
      signals.hasDarkTheme &&
      /\.(?:modal|dialog|drawer|sheet|app-sheet|popover|flyout)\b/i.test(block.selector) &&
      !/reduce-transparency/i.test(block.selector) &&
      /background(?:-color)?\s*:\s*(?:white|#fff\b|#ffffff\b)/i.test(block.body)
    ) {
      recordFinding(
        findings,
        "UX-MAT-01",
        "error",
        "materials",
        file.displayPath,
        block.line,
        "Overlay/modal hardcodes pure white background in a dark-theme project.",
        "Use semantic surface tokens (e.g. var(--surface-elevated) / var(--sheet-bg)) instead of literal white/#fff.",
      );
    }

    // Flag line-through specifically on completed task/todo selectors (keeps price/diff strikethrough valid).
    if (
      /(?:done|complete|task|todo)/i.test(block.selector) &&
      /text-decoration(?:-line)?\s*:\s*[^;]*line-through/i.test(block.body)
    ) {
      recordFinding(
        findings,
        "UX-TYP-02",
        "warn",
        "typography",
        file.displayPath,
        block.line,
        "Completed task rule uses text-decoration: line-through.",
        "Prefer muted opacity + subtle completion check/badge + timestamp instead of striking through task text.",
      );
    }
  }
}

/** Runs line-by-line deterministic checks across CSS/style lines of one file. */
function auditCssLines(
  file: ParsedFile,
  profile: ResolvedProfile,
  options: AuditOptions,
  signals: ProjectSignals,
  findings: Finding[],
): void {
  const cssLines = file.cssView.split(/\r?\n/);
  const highSatLines: number[] = [];

  for (let idx = 0; idx < cssLines.length; idx++) {
    const lineNo = idx + 1;
    const line = cssLines[idx];

    // UX-L0-01: 100vh without an immediate 100dvh progressive override.
    if (/\b100vh\b/i.test(line)) {
      const windowText = cssLines.slice(idx, idx + 3).join("\n");
      if (!/\b100dvh\b/i.test(windowText)) {
        recordFinding(
          findings,
          "UX-L0-01",
          "error",
          "mobile-l0",
          file.displayPath,
          lineNo,
          "Fragile 100vh detected without 100dvh override.",
          "Replace 100vh with 100dvh (or place 100dvh immediately after 100vh as a fallback).",
        );
      }
    }

    // UX-MAT-02: Thick white plastic pillow bevels when glass is active.
    if ((profile === "glass" || signals.hasBackdropFilter) && THICK_BEVEL_RE.test(line)) {
      recordFinding(
        findings,
        "UX-MAT-02",
        "error",
        "materials",
        file.displayPath,
        lineNo,
        "Wide thick white inset bevel detected (Frutiger Aero plastic pillow look).",
        "Replace wide white inset ramps with a crisp 1px edge highlight or 45-degree mask-composite rim.",
      );
    }

    // UX-MAT-03: Count high-saturation radial aurora blobs.
    if (HIGH_SAT_RADIAL_RE.test(line)) {
      highSatLines.push(lineNo);
    }

    // UX-MOT-01: Sluggish modal/drawer/detail/clip-path transitions (> 350ms).
    const isInteractiveSurface = /(?:modal|dialog|drawer|sheet|detail|popover|overlay|clip-path)/i.test(
      line,
    );
    const isAmbientLoop = /(?:splash|breath|pulse|spin|shimmer|skeleton|wave)/i.test(line);
    if (isInteractiveSurface && !isAmbientLoop) {
      const msMatch = line.match(/\b(\d{3,4})ms\b/i);
      const secMatch = line.match(/\b(?:0\.([4-9]\d?)|([1-9](?:\.\d+)?))s\b/i);
      const isSlowMs = msMatch !== null && Number.parseInt(msMatch[1], 10) > 350;
      if (isSlowMs || secMatch !== null) {
        recordFinding(
          findings,
          "UX-MOT-01",
          "warn",
          "motion",
          file.displayPath,
          lineNo,
          "Modal/detail/overlay transition exceeds 350ms (feels sluggish).",
          "Keep UI surface transitions within 180-240ms (Doherty threshold).",
        );
      }
    }

    // UX-MOT-02: scale(0) UI entrance check (warn, as tiny SVG dot blooms can be intentional).
    if (/transform\s*:\s*[^;]*\bscale\(\s*0\s*\)/i.test(line)) {
      recordFinding(
        findings,
        "UX-MOT-02",
        "warn",
        "motion",
        file.displayPath,
        lineNo,
        "Element animates from scale(0).",
        "Start UI card/popover entrances from scale(0.93-0.97) + opacity: 0 (ignore if tiny decorative SVG dot).",
      );
    }

    // UX-MOT-04: transition: all or layout property transition.
    if (
      /\btransition\s*:\s*all\b/i.test(line) ||
      /\btransition(?:-property)?\s*:[^;]*\b(?:width|height|top|left|right|bottom|margin|padding)\b/i.test(
        line,
      )
    ) {
      recordFinding(
        findings,
        "UX-MOT-04",
        "warn",
        "motion",
        file.displayPath,
        lineNo,
        "CSS transitions `all` or layout properties (width/height/top/left/margin/padding).",
        "Transition compositor-only properties (transform, opacity, clip-path) or explicit visual properties.",
      );
    }

    // UX-SHD-01: Zero-blur solid spread shadow acting as a disguised hard border.
    if (FAKE_BORDER_SHADOW_RE.test(line) && !/:focus-visible|focus-ring|forced-colors/i.test(line)) {
      recordFinding(
        findings,
        "UX-SHD-01",
        "warn",
        "materials",
        file.displayPath,
        lineNo,
        "Zero-blur spread shadow (`0 0 0 1px/1.5px`) behaves visually like a hard border disguised as Shadow-First.",
        "Replace zero-blur spread outlines with multi-layer diffused shadows (blur > 0) and tonal surface lightness steps.",
      );
    }

    // UX-SLOP-01: AI purple-pink cliché palette (warn by default; error under glass profile).
    if (AI_PURPLE_RE.test(line)) {
      recordFinding(
        findings,
        "UX-SLOP-01",
        profile === "glass" ? "error" : "warn",
        "anti-slop",
        file.displayPath,
        lineNo,
        "High-frequency AI purple-pink gradient/color cliché detected.",
        "Use intentional brand/domain colors or calm skylight neutrals (ignore if explicitly mandated by brand).",
      );
    }

    // UX-TYP-03: Opt-in closed-source font license check.
    if (options.licenseStrict && CLOSED_SOURCE_FONT_RE.test(line)) {
      recordFinding(
        findings,
        "UX-TYP-03",
        "warn",
        "typography",
        file.displayPath,
        lineNo,
        "Closed-source OS font name detected under --license-strict.",
        'Use open-source font families (e.g. "Noto Sans SC", "Source Han Sans SC", sans-serif).',
      );
    }
  }

  if (highSatLines.length >= 3) {
    recordFinding(
      findings,
      "UX-MAT-03",
      "warn",
      "materials",
      file.displayPath,
      highSatLines[0],
      `Found ${highSatLines.length} high-saturation radial gradients (alpha >= 0.50).`,
      "Lower ambient skylight opacity to 0.16-0.34 to avoid neon aurora soup.",
    );
  }
}

/** Runs line-by-line deterministic checks across markup, script, and offline CDN lines of one file. */
function auditMarkupAndScriptLines(
  file: ParsedFile,
  options: AuditOptions,
  findings: Finding[],
): void {
  const markupLines = file.markupView.split(/\r?\n/);
  const scriptLines = file.scriptView.split(/\r?\n/);

  // Inspect visible markup lines for Emoji icons, fabricated copy, and Tailwind h-screen.
  for (let idx = 0; idx < markupLines.length; idx++) {
    const lineNo = idx + 1;
    const line = markupLines[idx];

    if (RAW_EMOJI_RE.test(line)) {
      recordFinding(
        findings,
        "UX-SLOP-03",
        "warn",
        "anti-slop",
        file.displayPath,
        lineNo,
        "Raw Emoji detected in visible UI markup.",
        "Replace Emoji icons with consistent-stroke vector SVGs or the project icon library.",
      );
    }
    if (FABRICATED_OR_FAKE_ISLAND_RE.test(line)) {
      recordFinding(
        findings,
        "UX-SLOP-02",
        "error",
        "anti-slop",
        file.displayPath,
        lineNo,
        "Fabricated placeholder metric/copy or fake Dynamic Island toast detected.",
        "Use real domain copy/data and standard snackbars/toasts instead of fake hardware cutouts.",
      );
    }
    if (/\b(?:min-)?h-screen\b/.test(line) && !/\b(?:min-)?h-dvh\b/.test(line)) {
      recordFinding(
        findings,
        "UX-L0-01",
        "warn",
        "mobile-l0",
        file.displayPath,
        lineNo,
        "Tailwind h-screen/min-h-screen maps to 100vh.",
        "Prefer h-dvh / min-h-dvh so mobile browser chrome does not clip bottom controls.",
      );
    }
    if (DATA_BOOL_FALSE_RE.test(line)) {
      recordFinding(
        findings,
        "UX-DATA-01",
        "warn",
        "dataset",
        file.displayPath,
        lineNo,
        'Boolean data-* attribute assigned literal "false" (still matches CSS [data-*] selectors).',
        "Use presence-only boolean data attributes: pass undefined in JSX or `delete el.dataset.*` when false.",
      );
    }
    if (META_SPEC_COPY_RE.test(line) && !/data-|className=|class=|--shadow/i.test(line)) {
      recordFinding(
        findings,
        "UX-SLOP-04",
        "warn",
        "anti-slop",
        file.displayPath,
        lineNo,
        "Internal design-spec/rubric jargon leaked into user-facing UI copy.",
        "Write calm, authentic product copy in the end user's language without announcing design rules.",
      );
    }
  }

  // Inspect script lines for XSS-unsafe HTML injection and fake Dynamic Island identifiers.
  for (let idx = 0; idx < scriptLines.length; idx++) {
    const lineNo = idx + 1;
    const line = scriptLines[idx];

    if (UNSAFE_HTML_RE.test(line)) {
      recordFinding(
        findings,
        "UX-SEC-01",
        "error",
        "security",
        file.displayPath,
        lineNo,
        "Potential unescaped interpolation or user input into innerHTML / dangerouslySetInnerHTML.",
        "Use textContent / createElement / JSX text nodes, or sanitize explicitly before HTML insertion.",
      );
    }
    if (/\b(?:fake-island|dynamic-island-(?:toast|alert|popup)|showIslandToast)\b/i.test(line)) {
      recordFinding(
        findings,
        "UX-SLOP-02",
        "error",
        "anti-slop",
        file.displayPath,
        lineNo,
        "Fake Dynamic Island toast pattern detected in script.",
        "Use a standard thumb-zone snackbar or status pill instead of simulating OS hardware cutouts.",
      );
    }
  }

  // Opt-in offline CDN check across entire comment-stripped file.
  if (options.offline) {
    const allLines = file.codeOnly.split(/\r?\n/);
    for (let idx = 0; idx < allLines.length; idx++) {
      if (EXTERNAL_CDN_RE.test(allLines[idx])) {
        recordFinding(
          findings,
          "UX-OFF-01",
          "warn",
          "offline",
          file.displayPath,
          idx + 1,
          "External font or CDN URL detected under --offline.",
          "Self-host assets or rely on local system fallback fonts for offline resilience.",
        );
      }
    }
  }
}

/** Runs Pass 2 cross-file completeness rules against aggregated ProjectSignals. */
function auditProjectSignals(
  files: ParsedFile[],
  profile: ResolvedProfile,
  signals: ProjectSignals,
  findings: Finding[],
): void {
  const scopeLabel = files.length === 1 ? files[0].displayPath : "<project>";

  if (signals.hasCssMotion && !signals.hasCssReducedMotion) {
    recordFinding(
      findings,
      "UX-A11Y-01",
      "error",
      "accessibility",
      scopeLabel,
      null,
      "CSS animations/transitions detected without @media (prefers-reduced-motion: reduce) or motion-reduce:.",
      "Add @media (prefers-reduced-motion: reduce) fallback disabling non-essential motion.",
    );
  }

  if (signals.hasRafLoop && !signals.hasJsReducedMotion) {
    recordFinding(
      findings,
      "UX-A11Y-01B",
      "warn",
      "accessibility",
      scopeLabel,
      null,
      "requestAnimationFrame loop detected without JS prefers-reduced-motion check.",
      "Short-circuit JS spring/Canvas animations via window.matchMedia('(prefers-reduced-motion: reduce)').matches.",
    );
  }

  if (signals.hasOutlineNone && !signals.hasFocusVisible) {
    recordFinding(
      findings,
      "UX-A11Y-05",
      "warn",
      "accessibility",
      scopeLabel,
      null,
      "outline: none / outline-none used without a visible :focus-visible replacement.",
      "Provide a >= 2px, >= 3:1 contrast :focus-visible outline for keyboard users (WCAG 2.2 SC 2.4.13).",
    );
  }

  if (signals.hasBackdropFilter && !signals.hasReducedTransparencyMedia) {
    const extraHint = signals.hasReducedTransparencyAttr
      ? " (manual data-reduce-transparency toggle exists, but OS media query is missing)"
      : "";
    recordFinding(
      findings,
      "UX-A11Y-06",
      profile === "glass" ? "error" : "warn",
      "accessibility",
      scopeLabel,
      null,
      `backdrop-filter blur used without @media (prefers-reduced-transparency: reduce)${extraHint}.`,
      "Add @media (prefers-reduced-transparency: reduce) clearing backdrop-filter and restoring solid surfaces.",
    );
  }

  if (profile === "mobile" && signals.hasHtml && (!signals.hasViewportCover || !signals.hasSafeArea)) {
    const missing: string[] = [];
    if (!signals.hasViewportCover) missing.push("viewport-fit=cover");
    if (!signals.hasSafeArea) missing.push("env(safe-area-inset-*)");
    recordFinding(
      findings,
      "UX-L0-02",
      "warn",
      "mobile-l0",
      scopeLabel,
      null,
      `Mobile profile is missing ${missing.join(" and ")}.`,
      "Add viewport-fit=cover to the viewport meta tag and pad fixed top/bottom bars with env(safe-area-inset-*).",
    );
  }

  if (profile === "mobile" && signals.hasStyle) {
    const missingDetox: string[] = [];
    if (!signals.hasOverscroll) missingDetox.push("overscroll-behavior");
    if (!signals.hasTapHighlight) missingDetox.push("-webkit-tap-highlight-color: transparent");
    if (!signals.hasTouchAction) missingDetox.push("touch-action");
    if (missingDetox.length > 0) {
      recordFinding(
        findings,
        "UX-L0-04",
        "warn",
        "mobile-l0",
        scopeLabel,
        null,
        `Mobile L0 wrapper detox incomplete: missing ${missingDetox.join(", ")}.`,
        "Add overscroll-behavior: contain, -webkit-tap-highlight-color: transparent, and touch-action: manipulation.",
      );
    }
  }

  if (signals.hasStyle && signals.hasButtonElement && signals.hasHoverRule && !signals.hasActiveFeedback) {
    recordFinding(
      findings,
      "UX-MOT-03",
      "warn",
      "motion",
      scopeLabel,
      null,
      "Interactive buttons define :hover styles without :active tactile press feedback.",
      "Add subtle :active { transform: scale(0.97); } press feedback.",
    );
  }

  if (profile === "glass" && signals.hasBackdropFilter) {
    if (!signals.hasMicroGrain) {
      recordFinding(
        findings,
        "UX-MAT-04",
        "warn",
        "materials",
        scopeLabel,
        null,
        "Glass profile uses backdrop-filter without subtle micro-grain texture.",
        "Overlay 1.8%-2.8% inline SVG feTurbulence noise on frosted acrylic layers to avoid flat plastic blur.",
      );
    }
    if (!signals.hasRazorRim) {
      recordFinding(
        findings,
        "UX-MAT-04B",
        "warn",
        "materials",
        scopeLabel,
        null,
        "Glass profile lacks 1px mask-composite: exclude specular razor rim on top-level controls.",
        "Use a ::before 1px 45-degree specular rim with mask-composite: exclude on interactive glass controls.",
      );
    }
  }

  if (signals.hasStyle && signals.hasNumericUi && !signals.hasTabularNums) {
    recordFinding(
      findings,
      "UX-TYP-01",
      "warn",
      "typography",
      scopeLabel,
      null,
      "Numeric metrics/timers detected without font-variant-numeric: tabular-nums.",
      "Apply font-variant-numeric: tabular-nums (or Tailwind tabular-nums) to prevent horizontal digit jitter.",
    );
  }

  // UX-TW4-02: Tailwind v4 variant prefix applied to a plain custom CSS class not registered via @utility.
  if (signals.hasTailwindV4 && signals.tw4PlainClasses.size > 0) {
    auditTailwindV4VariantClasses(files, signals, findings);
  }
}

/** Detects Tailwind v4 variant prefixes (e.g. `data-[state=active]:foo`) targeting unregistered plain CSS classes. */
function auditTailwindV4VariantClasses(
  files: ParsedFile[],
  signals: ProjectSignals,
  findings: Finding[],
): void {
  for (const file of files) {
    if (!file.isMarkupCapable) continue;
    const lines = file.markupView.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      TW_VARIANT_CLASS_RE.lastIndex = 0;
      let match = TW_VARIANT_CLASS_RE.exec(lines[idx]);
      while (match !== null) {
        const clsName = match[1];
        if (signals.tw4PlainClasses.has(clsName) && !signals.tw4Utilities.has(clsName)) {
          recordFinding(
            findings,
            "UX-TW4-02",
            "error",
            "tailwind-v4",
            file.displayPath,
            idx + 1,
            `Tailwind v4 variant \`${match[0]}\` targets plain CSS class \`.${clsName}\` not registered with \`@utility ${clsName}\` (silently dropped).`,
            `Declare \`@utility ${clsName} { ... }\` in your Tailwind v4 CSS or style directly via attribute selectors like \`[data-state="active"]\`.`,
          );
        }
        match = TW_VARIANT_CLASS_RE.exec(lines[idx]);
      }
    }
  }
}

/** Formats the completed AuditReport as terse human-readable `file:line` lines. */
function formatTextReport(report: AuditReport): string {
  const lines: string[] = [];
  lines.push(
    `UX Craft Static Audit — profile=${report.profile} | files=${report.filesScanned} | errors=${report.errors} | warnings=${report.warnings} | verdict=${report.verdict}`,
  );

  if (report.findings.length === 0) {
    lines.push("✓ pass (0 static issues)");
  } else {
    for (const item of report.findings) {
      const loc = item.line === null ? item.file : `${item.file}:${item.line}`;
      const tag = item.severity === "error" ? "ERROR" : "WARN ";
      lines.push(`[${tag}] ${loc} [${item.ruleId}] ${item.message}`);
      lines.push(`        fix: ${item.fix}`);
    }
  }

  lines.push("");
  lines.push("Not checked statically (verify manually or in browser):");
  for (const blindSpot of report.notChecked) {
    lines.push(`- ${blindSpot}`);
  }

  return lines.join("\n");
}

/** Runs the full two-pass static audit pipeline and prints the chosen output format. */
function main(): number {
  let options: AuditOptions;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[ERROR] ${msg}`);
    return 2;
  }

  if (options.help) {
    printHelp();
    return 0;
  }

  let filePaths: string[];
  try {
    filePaths = collectTargetFiles(options.targets);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[ERROR] ${msg}`);
    return 2;
  }

  if (filePaths.length === 0) {
    console.error("[ERROR] No supported UI source files found in the given targets.");
    return 2;
  }

  const parsedFiles: ParsedFile[] = [];
  const signals = createInitialSignals();
  for (const filePath of filePaths) {
    const parsed = parseSourceFile(filePath);
    parsedFiles.push(parsed);
    collectFileSignals(parsed, signals);
  }

  const resolvedProfile = resolveProfile(options.profile, signals);
  const findings: Finding[] = [];

  for (const file of parsedFiles) {
    if (file.isMarkupCapable) {
      auditMarkupTags(file, resolvedProfile, findings);
    }
    if (file.isStyleCapable) {
      auditCssBlocks(file, resolvedProfile, signals, findings);
    }
    auditCssLines(file, resolvedProfile, options, signals, findings);
    auditMarkupAndScriptLines(file, options, findings);
  }

  auditProjectSignals(parsedFiles, resolvedProfile, signals, findings);

  let errorCount = 0;
  let warnCount = 0;
  for (const item of findings) {
    if (item.severity === "error") errorCount += 1;
    else warnCount += 1;
  }

  const failed = errorCount > 0 || (options.strict && warnCount > 0);
  const report: AuditReport = {
    profile: resolvedProfile,
    filesScanned: parsedFiles.length,
    errors: errorCount,
    warnings: warnCount,
    verdict: failed ? "FAIL" : "PASS",
    findings,
    notChecked: STATIC_BLIND_SPOTS,
  };

  if (options.format === "json") {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatTextReport(report));
  }

  return failed ? 1 : 0;
}

process.exit(main());
