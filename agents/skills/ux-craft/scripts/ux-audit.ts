#!/usr/bin/env bun
// Static UI/UX hygiene auditor for the ux-craft skill.
// Scans one or more files or directories (.html, .htm, .css, .scss, .tsx, .jsx, .vue, .svelte,
// .ts, .js, .mjs, .cjs) in two passes: per-file line-accurate checks and cross-file project checks.
// It also reads the package.json that owns each target, for the Pro stack check (UX-STACK-01).
// Read-only: writes no files and uses zero third-party dependencies.
// Written in TypeScript; runs on Bun only.
//
// Usage:
//   bun ux-audit.ts <file-or-dir...> [--profile auto|web|mobile|desktop|glass]
//                   [-f|--format text|json] [--strict] [--license-strict] [--offline]

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";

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
  /** Tag name as written: lowercase is an intrinsic element, PascalCase a component. */
  tag: string;
  line: number;
  openStart: number;
  openEnd: number;
  /** Index where the matching closing tag starts; -1 when self-closing, void, or never closed. */
  innerEnd: number;
  attrs: string;
  selfClosing: boolean;
}

/** Closing `</tag>` found by the scanner, used to pair elements and to mask markup. */
interface ClosingTag {
  tag: string;
  start: number;
  end: number;
}

/** Result of one markup scan: opening tags (paired with their closers) and closing tags. */
interface TagScan {
  tags: OpeningTag[];
  closes: ClosingTag[];
}

/** One CSS block (`header { body }`), nested rules and at-rules included. */
interface CssRule {
  /** Selector or at-rule prelude, trimmed. */
  header: string;
  /** 1-based line of the header's first character. */
  line: number;
  /** 1-based line of the closing brace. */
  endLine: number;
  /** Text between the braces, nested blocks included. */
  body: string;
  /** Headers of the enclosing blocks, outermost first. */
  ancestors: string[];
}

/** A CSS block whose closing brace the scanner has not reached yet. */
interface OpenCssRule {
  rule: CssRule;
  bodyStart: number;
}

/** Pre-processed views of a single source file preserving 1-based line numbers. */
interface ParsedFile {
  fullPath: string;
  displayPath: string;
  ext: string;
  isHtmlLike: boolean;
  isStyleOnly: boolean;
  isMarkupCapable: boolean;
  isStyleCapable: boolean;
  codeOnly: string;
  cssView: string;
  markupView: string;
  /** markupView with every opening and closing tag masked: visible text (and, in JSX files, script code). */
  textView: string;
  scriptView: string;
  tags: OpeningTag[];
  cssRules: CssRule[];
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
  /** A requestAnimationFrame callback schedules itself again (an animation loop); one-shot calls do not count. */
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
  /** Literal `id="..."` values across every scanned markup file. */
  staticIds: Set<string>;
  /** True when any scanned markup builds ids at runtime, so a missing literal id proves nothing. */
  hasDynamicIds: boolean;
  /** The first `createRouter(` call in a scanned file that imports the TanStack router, or null when the scan holds none. */
  routerSetup: { file: string; line: number } | null;
  /** True when any scanned file names `defaultViewTransition`. */
  hasDefaultViewTransition: boolean;
}

/** The two dependency maps of a package.json that the Pro stack check reads. */
interface PackageManifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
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

/** Intrinsic elements that take keyboard focus by default (`a` only with `href`, `input` unless hidden). */
const NATIVE_FOCUSABLE_TAGS = new Set(["button", "input", "select", "textarea", "summary", "a"]);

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
  /(?:Snell|斯涅尔|菲涅尔|IOR\s*1\.|3D\s*液态玻璃|3D\s*Liquid\s*Glass|日光\s*Mica|恒容拉伸比|光枢)/i;

/**
 * Internal design-spec / rubric terms that should never appear in user-facing UI copy (SKILL.md pillar 6).
 * Latin terms must stand alone, so `--shadow-first` tokens and identifiers like `WCAG_MIN` do not match.
 */
const META_SPEC_COPY_RE =
  /(?<![\w-])(?:Shadow-First|WCAG|IOR|Snell|Mica|3D\s*Liquid\s*Glass|Archetype\s+\d)(?![\w-])|无彩色渐变背景|不预禁用|防抖校验|零\s*CLS/i;

/** Zero-offset, zero-blur 1/1.5/2px spread shadow and its colour token: a hard border disguised as a shadow. */
const ZERO_BLUR_SPREAD_RE =
  /(?<![\d.])0(?:px)?\s+0(?:px)?\s+0(?:px)?\s+(?:1(?:\.5)?|2)px\s+([a-z-]+\((?:[^()]|\([^()]*\))*\)|#[0-9a-f]{3,8}\b|[a-z]+)/gi;

/** Rule headers in which a zero-blur ring is a legitimate focus indicator or forced-colors border. */
const FOCUS_CONTEXT_RE = /:focus(?:-visible|-within)?\b|focus-ring|forced-colors/i;

/** Boolean data-* attribute assigned literal `"false"` in markup (pitfall: CSS `[data-*]` still matches). */
const DATA_BOOL_FALSE_RE =
  /\bdata-(?:invalid|disabled|open|checked|active|selected|loading|error)\s*=\s*(?:["']false["']|\{\s*false\s*\})/i;

/** Boolean data-* attribute set to `"false"` from script (`el.dataset.x = "false"` or `setAttribute("data-x", "false")`). */
const DATASET_FALSE_RE =
  /\.dataset\.(?:invalid|disabled|open|checked|active|selected|loading|error)\s*=(?!=)\s*(?:["']false["']|false\b)|setAttribute\(\s*["']data-(?:invalid|disabled|open|checked|active|selected|loading|error)["']\s*,\s*(?:["']false["']|false\b)/i;

/**
 * Tailwind v4 variant chain (`hover:`, `md:`, `data-[state=active]:`, `aria-selected:`, `group-data-[x]:`,
 * `[&_p]:`, `@md:`, ...) applied to one class token. Group 2 is the class the variant targets.
 */
const TW_VARIANT_CLASS_RE =
  /(?<![^\s"'`{(,])((?:(?:[a-z0-9@*-]+(?:\[[^\]\s]*\])?|\[[^\]\s]+\])(?:\/[\w-]+)?:)+)!?([a-z][a-z0-9-]*)(?![\w-])/g;

/** Literal `id="..."` attribute (not `data-id`, `:id`, or `v-bind:id`). */
const STATIC_ID_RE = /(?<![\w:.-])id\s*=\s*["']([^"'\s{}$]+)["']/g;

/** Runtime-built ids in markup: Vue/Svelte bindings, JSX expressions, or interpolated values. */
const DYNAMIC_ID_RE = /(?<![\w-])(?::id|v-bind:id)\s*=|(?<![\w:.-])id\s*=\s*(?:\{|["'][^"']*[{$])/;

/** Ids assigned from inline `<script>` in an HTML-like document. */
const DYNAMIC_ID_SCRIPT_RE = /\.id\s*=(?!=)|setAttribute\(\s*["']id["']/;

/** Closed-source OS font names checked only under `--license-strict`. */
const CLOSED_SOURCE_FONT_RE =
  /\b(?:Microsoft YaHei|Segoe UI|PingFang|Hiragino|SF Pro|SF Mono|Helvetica Neue|Consolas|SimHei|SimSun|Arial|Times New Roman|Menlo)\b|微软雅黑/i;

/** External font/CSS CDNs checked only under `--offline`. */
const EXTERNAL_CDN_RE = /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\.jsdelivr\.net|unpkg\.com/i;

/** An import from the TanStack router package: only such a file's `createRouter(` creates the app's router. */
const TANSTACK_ROUTER_IMPORT_RE = /from\s+["']@tanstack\/react-router["']/;

/** The call that creates the app's router; its options carry `defaultViewTransition` (UX-ROUTE-01). */
const CREATE_ROUTER_CALL_RE = /\bcreateRouter\s*\(/;

/** Raw Emoji codepoint ranges used to catch Emoji-as-UI-icon clutter (keeps monochrome ✓/✕). */
const RAW_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2728}-\u{27BF}]/u;

/** Wide thick white inset ramps typical of Frutiger Aero plastic pillow bevels. */
const THICK_BEVEL_RE = /inset\s+0\s+1[2-9]px\s+2\dpx|inset\s+0\s+[2-9]\dpx/i;

/** High-saturation radial gradient alpha (>= 0.50). */
const HIGH_SAT_RADIAL_RE =
  /radial-gradient\([^;\n]*rgba\(\s*(?:[0-9]{1,3}\s*,\s*){3}0?\.(?:[5-9]\d?)\s*\)/i;

/**
 * Raw user input or unescaped template interpolation assigned to innerHTML / dangerouslySetInnerHTML.
 * Matched over the whole script view, so a formatter-wrapped `dangerouslySetInnerHTML={{\n __html: x }}` is caught.
 */
const UNSAFE_HTML_RE =
  /\.innerHTML\s*\+?=(?!=)\s*(?:[^;\n]*(?:\bvalue\b|\bquery\b|\binput\b|\braw\b|\bprompt\b|location\.)|`[^`]*\$\{(?!\s*(?:escHtml|escapeHtml|sanitize|DOMPurify\.sanitize|Number|parseInt)\s*\())|dangerouslySetInnerHTML\s*=\s*\{\{\s*__html\s*:\s*(?!\s*(?:escHtml|escapeHtml|sanitize|DOMPurify\.sanitize)\s*\()/gi;

/** A requestAnimationFrame call whose first argument is a name or member path (`tick`, `this.tick.bind(this)`). */
const RAF_NAMED_CALL_RE = /\brequestAnimationFrame\s*\(\s*([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)/g;

/**
 * True when a requestAnimationFrame callback schedules itself again: a function or method named N
 * whose body calls requestAnimationFrame(N), `this.N` or `this.N.bind(this)`. Calls with an inline
 * callback that never re-schedules (one-shot, or a double rAF to reach the next paint) are not loops.
 */
function hasSelfSchedulingRaf(script: string): boolean {
  for (const match of script.matchAll(RAF_NAMED_CALL_RE)) {
    const name = rafCallbackName(match[1]);
    if (!name) continue;
    const callsItself = new RegExp(`\\brequestAnimationFrame\\s*\\(\\s*(?:this\\.)?${escapeRegExp(name)}\\b`);
    for (const body of functionBodiesNamed(script, name)) {
      if (callsItself.test(body)) return true;
    }
  }
  return false;
}

/** Callback name from a call argument path: `this.tick.bind` gives `tick`; `function` and `async` give null. */
function rafCallbackName(path: string): string | null {
  const parts = path.split(".").filter((part) => part !== "this" && part !== "bind");
  const name = parts[parts.length - 1];
  return name && name !== "function" && name !== "async" ? name : null;
}

/** Escapes regular-expression metacharacters (identifiers may contain `$`). */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Bodies of every function or method named `name`: `function name(...) {`, `name = (...) => {`,
 * `name = function (...) {`, and method shorthand `name(...) {`.
 */
function functionBodiesNamed(script: string, name: string): string[] {
  const id = escapeRegExp(name);
  const declaration = new RegExp(
    `\\bfunction\\s+${id}\\s*\\([^)]*\\)\\s*\\{` +
      `|\\b${id}\\s*=\\s*(?:async\\s+)?(?:function\\b[^(]*\\([^)]*\\)|\\([^)]*\\)\\s*=>|[A-Za-z_$][\\w$]*\\s*=>)\\s*\\{` +
      `|(?:^|[\\s;{},])(?:async\\s+)?${id}\\s*\\([^)]*\\)\\s*\\{`,
    "g",
  );
  const bodies: string[] = [];
  for (const match of script.matchAll(declaration)) {
    bodies.push(blockAt(script, (match.index ?? 0) + match[0].length - 1));
  }
  return bodies;
}

/** Text inside the brace block whose `{` sits at `open`, or "" when the braces do not balance. */
function blockAt(script: string, open: number): string {
  let depth = 0;
  for (let i = open; i < script.length; i++) {
    if (script[i] === "{") depth++;
    else if (script[i] === "}" && --depth === 0) return script.slice(open + 1, i);
  }
  return "";
}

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

/** 1-based line number of a character index. */
function lineAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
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

/** Reads a tag name (`[A-Za-z][A-Za-z0-9-]*`) starting at `start`; returns its end index (equal to start when none). */
function readTagNameEnd(markup: string, start: number): number {
  if (start >= markup.length || !/[a-zA-Z]/.test(markup[start])) return start;
  let end = start + 1;
  while (end < markup.length && /[a-zA-Z0-9-]/.test(markup[end])) {
    end += 1;
  }
  return end;
}

/**
 * Finds the `>` that closes an opening tag whose name ends at `from`, skipping quoted strings and
 * `{ ... }` JSX expressions so arrow functions (`=>`) inside attributes never close the tag early.
 * Returns -1 when no closer appears within 4000 characters.
 */
function findOpeningTagEnd(markup: string, from: number): number {
  const limit = Math.min(markup.length, from + 4000);
  let quote = "";
  let braceDepth = 0;
  let cursor = from;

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
    } else if (c === "{") {
      braceDepth += 1;
    } else if (c === "}" && braceDepth > 0) {
      braceDepth -= 1;
    } else if (c === ">" && braceDepth === 0) {
      return cursor;
    }
    cursor += 1;
  }
  return -1;
}

/**
 * Character-level scanner for HTML/JSX opening and closing tags of every element and component.
 * Opening tags are then paired with their closers so element extents (`innerEnd`) are known.
 */
function scanTags(markup: string): TagScan {
  const tags: OpeningTag[] = [];
  const closes: ClosingTag[] = [];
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

    if (markup[i + 1] === "/") {
      const closeNameEnd = readTagNameEnd(markup, i + 2);
      const closer = /^\s*>/.exec(markup.slice(closeNameEnd, closeNameEnd + 64));
      if (closeNameEnd > i + 2 && closer) {
        const end = closeNameEnd + closer[0].length;
        closes.push({ tag: markup.slice(i + 2, closeNameEnd), start: i, end });
        i = end;
        continue;
      }
      i += 1;
      continue;
    }

    const nameEnd = readTagNameEnd(markup, i + 1);
    const afterName = nameEnd < markup.length ? markup[nameEnd] : "";
    if (nameEnd === i + 1 || !(afterName === "" || /[\s/>]/.test(afterName))) {
      i += 1;
      continue;
    }

    const closedAt = findOpeningTagEnd(markup, nameEnd);
    if (closedAt === -1) {
      i += 1;
      continue;
    }

    const trimmedAttrs = markup.slice(nameEnd, closedAt).trim();
    const selfClosing = trimmedAttrs.endsWith("/");
    tags.push({
      tag: markup.slice(i + 1, nameEnd),
      line,
      openStart: i,
      openEnd: closedAt + 1,
      innerEnd: -1,
      attrs: selfClosing ? trimmedAttrs.slice(0, -1).trim() : trimmedAttrs,
      selfClosing,
    });

    // Advance only past `<tag` so tags nested inside JSX attribute expressions still scan.
    i = nameEnd;
  }

  pairClosingTags(tags, closes);
  return { tags, closes };
}

/** Sets `innerEnd` on every opening tag that a later closing tag of the same name closes (nesting aware). */
function pairClosingTags(tags: OpeningTag[], closes: ClosingTag[]): void {
  const stack: OpeningTag[] = [];
  let c = 0;
  for (let t = 0; t <= tags.length; t++) {
    const nextOpen = t < tags.length ? tags[t].openStart : Number.POSITIVE_INFINITY;
    while (c < closes.length && closes[c].start < nextOpen) {
      closeInnermost(stack, closes[c]);
      c += 1;
    }
    if (t < tags.length && !tags[t].selfClosing) stack.push(tags[t]);
  }
}

/** Closes the innermost open element named like `close`, dropping unclosed (void) elements above it. */
function closeInnermost(stack: OpeningTag[], close: ClosingTag): void {
  for (let s = stack.length - 1; s >= 0; s--) {
    if (stack[s].tag !== close.tag) continue;
    if (stack[s].openEnd <= close.start) stack[s].innerEnd = close.start;
    stack.length = s;
    return;
  }
}

/** Masks every opening and closing tag so only text content (and script code in JSX files) remains. */
function maskTagMarkup(markup: string, scan: TagScan): string {
  const chars = markup.split("");
  for (const tag of scan.tags) maskRange(chars, tag.openStart, tag.openEnd);
  for (const close of scan.closes) maskRange(chars, close.start, close.end);
  return chars.join("");
}

/** Replaces the characters in [start, end) with spaces, keeping line breaks. */
function maskRange(chars: string[], start: number, end: number): void {
  for (let i = start; i < end && i < chars.length; i++) {
    if (chars[i] !== "\n" && chars[i] !== "\r") chars[i] = " ";
  }
}

/**
 * Linear CSS block scanner: returns every `{ ... }` block in source order with its header, the line of
 * the header's first character, and the headers enclosing it (for `@layer` / `@utility` / focus context).
 */
function scanCssRules(css: string): CssRule[] {
  const rules: CssRule[] = [];
  const open: OpenCssRule[] = [];
  let line = 1;
  let headerStart = 0;
  // 0 until the current header's first non-whitespace character is seen.
  let headerLine = 0;
  let quote = "";

  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === "\n") line += 1;

    if (quote !== "") {
      if (ch === "\\" && i + 1 < css.length) {
        if (css[i + 1] === "\n") line += 1;
        i += 1;
        continue;
      }
      if (ch === quote) quote = "";
      continue;
    }

    if (ch === ";") {
      headerStart = i + 1;
      headerLine = 0;
      continue;
    }
    if (ch === "{") {
      const rule: CssRule = {
        header: css.slice(headerStart, i).trim(),
        line: headerLine === 0 ? line : headerLine,
        endLine: line,
        body: "",
        ancestors: open.map((entry) => entry.rule.header),
      };
      rules.push(rule);
      open.push({ rule, bodyStart: i + 1 });
      headerStart = i + 1;
      headerLine = 0;
      continue;
    }
    if (ch === "}") {
      const closed = open.pop();
      if (closed) {
        closed.rule.body = css.slice(closed.bodyStart, i);
        closed.rule.endLine = line;
      }
      headerStart = i + 1;
      headerLine = 0;
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    if (headerLine === 0 && ch !== " " && ch !== "\t" && ch !== "\n" && ch !== "\r") headerLine = line;
  }

  for (const unclosed of open) {
    unclosed.rule.body = css.slice(unclosed.bodyStart);
    unclosed.rule.endLine = line;
  }
  return rules;
}

/** Reads and pre-processes a file into comment-stripped style/markup/text/script views, tags, and CSS blocks. */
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

  const scan: TagScan = isMarkupCapable ? scanTags(markupView) : { tags: [], closes: [] };

  return {
    fullPath,
    displayPath,
    ext,
    isHtmlLike,
    isStyleOnly,
    isMarkupCapable,
    isStyleCapable,
    codeOnly,
    cssView,
    markupView,
    textView: isMarkupCapable ? maskTagMarkup(markupView, scan) : "",
    scriptView,
    tags: scan.tags,
    cssRules: isStyleCapable && /\S/.test(cssView) ? scanCssRules(cssView) : [],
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
    staticIds: new Set<string>(),
    hasDynamicIds: false,
    routerSetup: null,
    hasDefaultViewTransition: false,
  };
}

/** Aggregates cross-file signals from a single parsed file into ProjectSignals. */
function collectFileSignals(file: ParsedFile, signals: ProjectSignals): void {
  signals.fileCount += 1;
  if (file.isHtmlLike) signals.hasHtml = true;
  if (file.isStyleOnly || (file.isHtmlLike && /\S/.test(file.cssView))) {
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
  // `motion-safe:` gates motion behind prefers-reduced-motion: no-preference, so it counts as handling it.
  if (
    /prefers-reduced-motion|motion-reduce:|motion-safe:/i.test(css) ||
    /motion-reduce:|motion-safe:/i.test(file.markupView)
  ) {
    signals.hasCssReducedMotion = true;
  }
  if (hasSelfSchedulingRaf(script)) {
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
  // Whole words only: `stat` must not match `useState`, `status`, or `data-[state=...]`.
  if (/\b(?:kpis?|metrics?|timers?|countdown|clock|prices?|stats?|hero-num|h-num|hrsR)\b/i.test(all)) {
    signals.hasNumericUi = true;
  }
  if (/tabular-nums|font-feature-settings\s*:[^;]*["']tnum["']/i.test(all)) {
    signals.hasTabularNums = true;
  }
  if (/@import\s+["']tailwindcss["']/.test(css)) {
    signals.hasTailwindV4 = true;
  }
  collectCssClassInventory(file.cssRules, signals.tw4PlainClasses, signals.tw4Utilities);
  if (file.isMarkupCapable) {
    collectStaticIds(file.markupView, signals.staticIds);
    if (DYNAMIC_ID_RE.test(file.markupView) || (file.isHtmlLike && DYNAMIC_ID_SCRIPT_RE.test(script))) {
      signals.hasDynamicIds = true;
    }
  }
  if (/\bdefaultViewTransition\b/.test(all)) signals.hasDefaultViewTransition = true;
  if (signals.routerSetup === null && TANSTACK_ROUTER_IMPORT_RE.test(all)) {
    const call = CREATE_ROUTER_CALL_RE.exec(all);
    if (call !== null) {
      signals.routerSetup = { file: file.displayPath, line: lineAt(all, call.index) };
    }
  }
}

/** Collects plain `.class-name` selectors and `@utility name` declarations for Tailwind v4 variant verification. */
function collectCssClassInventory(
  rules: CssRule[],
  plainClasses: Set<string>,
  utilities: Set<string>,
): void {
  for (const rule of rules) {
    const utility = /^@utility\s+([a-z][a-z0-9-]*)/i.exec(rule.header);
    if (utility) {
      utilities.add(utility[1]);
      continue;
    }
    if (rule.header.startsWith("@")) continue;
    const classRe = /(?:^|[\s,+~>(])\.([a-z][a-z0-9-]*)(?=[\s.:#[,>+~)]|$)/gi;
    for (const clsMatch of rule.header.matchAll(classRe)) {
      plainClasses.add(clsMatch[1]);
    }
  }
}

/** Collects every literal `id="..."` value from one markup view. */
function collectStaticIds(markup: string, ids: Set<string>): void {
  for (const match of markup.matchAll(STATIC_ID_RE)) {
    ids.add(match[1]);
  }
}

/** Resolves `auto` into a concrete platform/surface profile using collected project signals. */
function resolveProfile(requested: AuditProfile, signals: ProjectSignals): ResolvedProfile {
  if (requested !== "auto") return requested;
  if (signals.hasDesktopHints) return "desktop";
  if (signals.hasMobileHints) return "mobile";
  return "web";
}

/** Returns the attribute text with every quoted value emptied, so only attribute names and JSX expressions remain. */
function attrNameText(attrs: string): string {
  return attrs.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, '""');
}

/** True when a boolean attribute such as `disabled` or `inert` is present and not bound to `{false}`. */
function hasBooleanAttr(attrs: string, name: string): boolean {
  const re = new RegExp(`(?:^|\\s)${name}(?![\\w-])(?!\\s*=\\s*\\{\\s*false\\s*\\})`, "i");
  return re.test(attrNameText(attrs));
}

/** True when the tag sets `aria-hidden="true"`, `aria-hidden={true}`, or bare JSX `aria-hidden`. */
function isAriaHidden(attrs: string): boolean {
  return /(?:^|\s)aria-hidden(?:\s*=\s*(?:["']true["']|\{\s*true\s*\})|(?=\s|$))/i.test(attrs);
}

/** Literal `tabindex` / `tabIndex` value of a tag, or null when absent or computed. */
function readTabIndex(attrs: string): number | null {
  const match = /(?:^|\s)tabindex\s*=\s*(?:["']\s*(-?\d+)\s*["']|\{\s*(-?\d+)\s*\})/i.exec(attrs);
  if (!match) return null;
  return Number.parseInt(match[1] ?? match[2], 10);
}

/** True when a tag takes keyboard focus: a native focusable element or `tabindex >= 0`, unless disabled or inert. */
function isKeyboardFocusable(tag: OpeningTag): boolean {
  if (hasBooleanAttr(tag.attrs, "disabled") || hasBooleanAttr(tag.attrs, "inert")) return false;
  const tabIndex = readTabIndex(tag.attrs);
  if (tabIndex !== null) return tabIndex >= 0;
  if (!NATIVE_FOCUSABLE_TAGS.has(tag.tag)) return false;
  if (tag.tag === "a") return /(?:^|\s)href\s*=/i.test(tag.attrs);
  if (tag.tag === "input") return !/(?:^|\s)type\s*=\s*["']?hidden\b/i.test(tag.attrs);
  return true;
}

/** Extracts the text between an opening tag and its paired closing tag, or an empty string. */
function extractElementInnerHtml(markup: string, tag: OpeningTag): string {
  if (tag.selfClosing || tag.innerEnd < 0) return "";
  return markup.slice(tag.openEnd, tag.innerEnd);
}

/** Runs the per-tag checks of one markup file: the ARIA/tabIndex contract and element semantics. */
function auditMarkupTags(
  file: ParsedFile,
  profile: ResolvedProfile,
  signals: ProjectSignals,
  findings: Finding[],
): void {
  const hiddenScopes = file.tags.filter(
    (tag) => tag.innerEnd >= 0 && isAriaHidden(tag.attrs) && !hasBooleanAttr(tag.attrs, "inert"),
  );
  for (const tag of file.tags) {
    auditTagAriaContract(file, tag, hiddenScopes, signals, findings);
    auditTagSemantics(file, tag, profile, findings);
  }
}

/** UX-A11Y-07 / 08 / 09: positive tabIndex, focusable elements under aria-hidden, and dangling ARIA IDREFs. */
function auditTagAriaContract(
  file: ParsedFile,
  tag: OpeningTag,
  hiddenScopes: OpeningTag[],
  signals: ProjectSignals,
  findings: Finding[],
): void {
  // UX-A11Y-07: Positive tabIndex scrambles natural DOM focus order (WAI-ARIA APG / WCAG 2.4.3).
  const tabIndex = readTabIndex(tag.attrs);
  if (tabIndex !== null && tabIndex > 0) {
    findings.push({
      ruleId: "UX-A11Y-07",
      severity: "error",
      category: "accessibility",
      file: file.displayPath,
      line: tag.line,
      message: `Positive tabIndex="${tabIndex}" on <${tag.tag}> disrupts natural keyboard navigation order.`,
      fix: 'Use only tabIndex="0" (natural order) or tabIndex="-1" (programmatic/roving focus); never positive integers.',
    });
  }

  // UX-A11Y-08: aria-hidden="true" on a focusable element or on one of its ancestors.
  if (isKeyboardFocusable(tag)) {
    const hiddenAncestor = hiddenScopes.find(
      (scope) => scope !== tag && scope.openEnd <= tag.openStart && tag.openStart < scope.innerEnd,
    );
    if (isAriaHidden(tag.attrs) || hiddenAncestor) {
      findings.push({
        ruleId: "UX-A11Y-08",
        severity: "error",
        category: "accessibility",
        file: file.displayPath,
        line: tag.line,
        message: hiddenAncestor
          ? `Focusable <${tag.tag}> sits inside aria-hidden="true" <${hiddenAncestor.tag}> (line ${hiddenAncestor.line}); keyboard focus lands on an element screen readers cannot see.`
          : `Focusable <${tag.tag}> has aria-hidden="true" (creates silent keyboard focus trap).`,
        fix: "Remove aria-hidden from focusable elements and their ancestors, or use the native HTML `inert` attribute to disable both focus and AT exposure.",
      });
    }
  }

  // UX-A11Y-09: literal ARIA IDREF with no matching literal id anywhere in the scanned files.
  if (!signals.hasDynamicIds) {
    auditStaticAriaIdRefs(file, tag, signals.staticIds, findings);
  }
}

/** Checks literal `aria-describedby`, `aria-labelledby`, and `aria-controls` IDREFs against the project's literal ids. */
function auditStaticAriaIdRefs(
  file: ParsedFile,
  tag: OpeningTag,
  ids: Set<string>,
  findings: Finding[],
): void {
  const refRe = /(?:^|\s)(aria-(?:describedby|labelledby|controls))\s*=\s*["']([^"']+)["']/gi;
  for (const match of tag.attrs.matchAll(refRe)) {
    const attrName = match[1];
    if (/[{$]/.test(match[2])) continue;
    for (const refId of match[2].trim().split(/\s+/)) {
      if (refId === "" || ids.has(refId)) continue;
      // A standalone HTML/Vue/Svelte document must hold its own targets; a JSX target may live in a component outside the scan.
      findings.push({
        ruleId: "UX-A11Y-09",
        severity: file.isHtmlLike ? "error" : "warn",
        category: "accessibility",
        file: file.displayPath,
        line: tag.line,
        message: `${attrName}="${refId}" on <${tag.tag}> references an id that no scanned file defines.`,
        fix: `Add id="${refId}" to the target element or update ${attrName} to point to a live DOM id.`,
      });
    }
  }
}

/** Element semantics of intrinsic tags: img alt, clickable div/span, buttons, headings, mobile input size. */
function auditTagSemantics(
  file: ParsedFile,
  tag: OpeningTag,
  profile: ResolvedProfile,
  findings: Finding[],
): void {
  if (tag.tag === "img") {
    if (!/\balt\s*=|\{\s*\.\.\./i.test(tag.attrs)) {
      findings.push({
        ruleId: "UX-A11Y-04",
        severity: "error",
        category: "accessibility",
        file: file.displayPath,
        line: tag.line,
        message: "<img> is missing an alt attribute.",
        fix: 'Add descriptive alt="..." text, or alt="" when strictly decorative.',
      });
    }
    return;
  }

  if (tag.tag === "div" || tag.tag === "span") {
    const hasClick = /\bonclick\s*=/i.test(tag.attrs);
    // A handler that only stops propagation is not a click target; it may sit anywhere among the attributes.
    const isStopOnly = STOP_ONLY_CLICK_RE.test(tag.attrs);
    const hasRole = /\brole\s*=/i.test(tag.attrs);
    const hasKeyboard = /\b(?:onkeydown|onkeyup|onkeypress|tabindex)\s*=/i.test(tag.attrs);
    if (hasClick && !isStopOnly && (!hasRole || !hasKeyboard)) {
      findings.push({
        ruleId: "UX-A11Y-02",
        severity: "error",
        category: "accessibility",
        file: file.displayPath,
        line: tag.line,
        message: `Clickable <${tag.tag}> lacks semantic role or keyboard handler.`,
        fix: "Use native <button> for actions or <a> for navigation; otherwise add role, tabIndex, and key handler.",
      });
    }
    return;
  }

  if (tag.tag === "button") {
    auditButtonTag(file, tag, findings);
    return;
  }

  if (tag.tag === "h1" || tag.tag === "h2" || tag.tag === "h3") {
    const inner = extractElementInnerHtml(file.markupView, tag).replace(/<[^>]+>/g, " ");
    if (PHYSICS_JARGON_RE.test(inner)) {
      findings.push({
        ruleId: "UX-SLOP-04",
        severity: "error",
        category: "anti-slop",
        file: file.displayPath,
        line: tag.line,
        message: `User-facing <${tag.tag}> exposes rendering/physics jargon.`,
        fix: "Use plain user-domain headings instead of optical/architecture terminology.",
      });
    }
    return;
  }

  if ((tag.tag === "input" || tag.tag === "textarea") && profile === "mobile") {
    const isNonText = /\btype\s*=\s*["']?(?:checkbox|radio|range|hidden|submit|button)["']?/i.test(
      tag.attrs,
    );
    if (!isNonText && /\btext-(?:xs|sm|\[1[0-5]px\])(?![\w-])/.test(tag.attrs)) {
      findings.push({
        ruleId: "UX-L0-03",
        severity: "error",
        category: "mobile-l0",
        file: file.displayPath,
        line: tag.line,
        message: `Mobile <${tag.tag}> sets font-size below 16px (triggers iOS Safari auto-zoom).`,
        fix: "Use text-base (>= 16px) on mobile text inputs and textareas.",
      });
    }
  }
}

/** UX-A11Y-03 (icon-only button without a name) and UX-SLOP-04 (physics jargon on a button). */
function auditButtonTag(file: ParsedFile, tag: OpeningTag, findings: Finding[]): void {
  const inner = extractElementInnerHtml(file.markupView, tag);
  const hasSvgOrIcon = /<svg\b|<[A-Z][A-Za-z0-9]*Icon\b/.test(inner);
  const hasLabelAttr = /\b(?:aria-label|aria-labelledby|title)\s*=|\{\s*\.\.\./i.test(tag.attrs);
  const hasSrOnly = /\b(?:sr-only|visually-hidden)\b/i.test(inner);
  const strippedVisible = inner
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<[^>]+>/g, "")
    .trim();

  if (hasSvgOrIcon && strippedVisible === "" && !hasLabelAttr && !hasSrOnly) {
    findings.push({
      ruleId: "UX-A11Y-03",
      severity: "error",
      category: "accessibility",
      file: file.displayPath,
      line: tag.line,
      message: "Icon-only <button> has no accessible name.",
      fix: 'Add aria-label="..." (or an sr-only text span) describing the action.',
    });
  }

  if (PHYSICS_JARGON_RE.test(strippedVisible)) {
    findings.push({
      ruleId: "UX-SLOP-04",
      severity: "error",
      category: "anti-slop",
      file: file.displayPath,
      line: tag.line,
      message: "User-facing <button> exposes rendering/physics jargon.",
      fix: "Replace technical terms with plain user language; move material/debug controls into a settings menu.",
    });
  }
}

/** Runs CSS-block checks: slow surface transitions, Tailwind v4 unlayered focus, mobile input font-size, dark white overlay, task line-through. */
function auditCssBlocks(
  file: ParsedFile,
  profile: ResolvedProfile,
  signals: ProjectSignals,
  findings: Finding[],
): void {
  // Only a stylesheet or a `<style>` block holds CSS rules. In a JSX file the scanner takes every `{}` for a
  // rule body and the code before it (a function signature) for its selector, so no check below applies.
  if (!file.isStyleOnly && !file.isHtmlLike) return;
  for (const rule of file.cssRules) {
    if (rule.header.startsWith("@")) continue;

    auditSlowSurfaceRule(file, rule, findings);

    // UX-TW4-01: unlayered :focus-visible anywhere in a Tailwind v4 project beats every @layer utilities rule.
    if (
      signals.hasTailwindV4 &&
      /:focus-visible\b/i.test(rule.header) &&
      !rule.ancestors.some((header) => /^@(?:layer|utility)\b/i.test(header))
    ) {
      findings.push({
        ruleId: "UX-TW4-01",
        severity: "error",
        category: "tailwind-v4",
        file: file.displayPath,
        line: rule.line,
        message: `Unlayered \`${rule.header}\` rule in Tailwind CSS v4 overrides @layer utilities (breaks outline-none and focus-visible:*).`,
        fix: "Wrap global resets and default :focus-visible rules inside `@layer base { ... }`.",
      });
    }

    // UX-L0-03: text input/textarea < 16px on the mobile profile.
    if (
      profile === "mobile" &&
      /\b(?:input|textarea)\b/i.test(rule.header) &&
      !/range|checkbox|radio|hidden|button|submit/i.test(rule.header)
    ) {
      const sizeMatch = rule.body.match(/font-size\s*:\s*(\d+(?:\.\d+)?)px/i);
      if (sizeMatch && Number.parseFloat(sizeMatch[1]) < 16) {
        findings.push({
          ruleId: "UX-L0-03",
          severity: "error",
          category: "mobile-l0",
          file: file.displayPath,
          line: rule.line,
          message: `Mobile text input/textarea sets font-size: ${sizeMatch[1]}px (< 16px triggers iOS auto-zoom).`,
          fix: "Set font-size >= 16px for mobile text inputs and textareas.",
        });
      }
    }

    // UX-MAT-01: dark-mode projects with hardcoded pure-white overlay containers.
    if (
      signals.hasDarkTheme &&
      /\.(?:modal|dialog|drawer|sheet|app-sheet|popover|flyout)\b/i.test(rule.header) &&
      !/reduce-transparency/i.test(rule.header) &&
      /background(?:-color)?\s*:\s*(?:white|#fff\b|#ffffff\b)/i.test(rule.body)
    ) {
      findings.push({
        ruleId: "UX-MAT-01",
        severity: "error",
        category: "materials",
        file: file.displayPath,
        line: rule.line,
        message: "Overlay/modal hardcodes pure white background in a dark-theme project.",
        fix: "Use semantic surface tokens (e.g. var(--surface-elevated) / var(--sheet-bg)) instead of literal white/#fff.",
      });
    }

    // UX-TYP-02: line-through on completed task/todo selectors (price/diff strikethrough stays valid).
    if (
      /(?:done|complete|task|todo)/i.test(rule.header) &&
      /text-decoration(?:-line)?\s*:\s*[^;]*line-through/i.test(rule.body)
    ) {
      findings.push({
        ruleId: "UX-TYP-02",
        severity: "warn",
        category: "typography",
        file: file.displayPath,
        line: rule.line,
        message: "Completed task rule uses text-decoration: line-through.",
        fix: "Prefer muted opacity + subtle completion check/badge + timestamp instead of striking through task text.",
      });
    }
  }
}

/** Runs line-by-line CSS checks of one file, one rule family per helper, then the per-file aurora count. */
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
    auditViewportHeightLine(file, cssLines, idx, findings);
    auditMotionLine(file, line, lineNo, findings);
    auditSurfaceLine(file, line, lineNo, profile, signals, findings);
    if (HIGH_SAT_RADIAL_RE.test(line)) highSatLines.push(lineNo);

    // UX-TYP-03: Opt-in closed-source font license check.
    if (options.licenseStrict && CLOSED_SOURCE_FONT_RE.test(line)) {
      findings.push({
        ruleId: "UX-TYP-03",
        severity: "warn",
        category: "typography",
        file: file.displayPath,
        line: lineNo,
        message: "Closed-source OS font name detected under --license-strict.",
        fix: 'Use open-source font families (e.g. "Noto Sans SC", "Source Han Sans SC", sans-serif).',
      });
    }
  }

  // UX-MAT-03: three or more high-saturation radial aurora blobs.
  if (highSatLines.length >= 3) {
    findings.push({
      ruleId: "UX-MAT-03",
      severity: "warn",
      category: "materials",
      file: file.displayPath,
      line: highSatLines[0],
      message: `Found ${highSatLines.length} high-saturation radial gradients (alpha >= 0.50).`,
      fix: "Lower ambient skylight opacity to 0.16-0.34 to avoid neon aurora soup.",
    });
  }
}

/** UX-L0-01: 100vh without an immediate 100dvh progressive override. */
function auditViewportHeightLine(file: ParsedFile, cssLines: string[], idx: number, findings: Finding[]): void {
  if (!/\b100vh\b/i.test(cssLines[idx])) return;
  if (/\b100dvh\b/i.test(cssLines.slice(idx, idx + 3).join("\n"))) return;
  findings.push({
    ruleId: "UX-L0-01",
    severity: "error",
    category: "mobile-l0",
    file: file.displayPath,
    line: idx + 1,
    message: "Fragile 100vh detected without 100dvh override.",
    fix: "Replace 100vh with 100dvh (or place 100dvh immediately after 100vh as a fallback).",
  });
}

/** An `onClick` (JSX) or `onclick` (HTML) whose whole handler is one `stopPropagation()` call. */
const STOP_ONLY_CLICK_RE =
  /\bonclick\s*=\s*(?:\{\s*\(?[^)=]*\)?\s*=>\s*\{?\s*[\w$.]*stopPropagation\s*\(\s*\)\s*;?\s*\}?\s*\}|["'][\w$.]*stopPropagation\s*\(\s*\)\s*;?["'])/i;

/** Selector words of an interactive surface, whose transition UX-MOT-01 times. */
const INTERACTIVE_SURFACE_RE = /(?:modal|dialog|drawer|sheet|detail|popover|overlay)/i;

/** Names of ambient loops (a loading shimmer, a spinner), which may run longer than a surface transition. */
const AMBIENT_LOOP_RE = /(?:splash|breath|pulse|spin|shimmer|skeleton|wave)/i;

/** A CSS time read whole (`480ms`, `0.4s`, `.2s`): the lookbehind keeps `2s` from matching inside `0.2s`. */
const CSS_TIME_RE = /(?<![\w.])(\d*\.?\d+)(ms|s)\b/i;

/**
 * True when a duration in the text is above 350ms. A `transition` or `animation` value lists one item
 * per comma; in each item the first time is the duration and a second one is the delay, which is not read.
 */
function hasSlowDuration(text: string): boolean {
  if (/^\s*(?:transition|animation)-delay\b/i.test(text)) return false;
  // Easing functions hold commas of their own (`cubic-bezier(0.4, 0, 0.2, 1)`): drop them before splitting.
  for (const item of text.replace(/\([^()]*\)/g, "").split(",")) {
    const match = item.match(CSS_TIME_RE);
    if (match === null) continue;
    const value = Number.parseFloat(match[1]);
    const ms = match[2].toLowerCase() === "ms" ? value : value * 1000;
    if (ms > 350) return true;
  }
  return false;
}

/** The UX-MOT-01 finding at one line of a file. */
function slowSurfaceFinding(file: ParsedFile, line: number): Finding {
  return {
    ruleId: "UX-MOT-01",
    severity: "warn",
    category: "motion",
    file: file.displayPath,
    line,
    message: "Modal/detail/overlay transition exceeds 350ms (feels sluggish).",
    fix: "Keep UI surface transitions within 180-240ms (Doherty threshold).",
  };
}

/** A rule body without its nested `{ ... }` blocks: the rule's own declarations. */
function ownDeclarations(body: string): string {
  let text = body;
  let previous = "";
  while (text !== previous) {
    previous = text;
    text = text.replace(/[^;{}]*\{[^{}]*\}/g, "");
  }
  return text;
}

/**
 * UX-MOT-01 for parsed CSS: a surface rule, or a `clip-path` transition, whose own transition or animation
 * runs longer than 350ms, whichever lines of the rule the selector and the duration sit on.
 */
function auditSlowSurfaceRule(file: ParsedFile, rule: CssRule, findings: Finding[]): void {
  if (AMBIENT_LOOP_RE.test(rule.header)) return;
  const isSurfaceRule = INTERACTIVE_SURFACE_RE.test(rule.header);
  for (const declaration of ownDeclarations(rule.body).split(";")) {
    if (!/^\s*(?:transition|animation)\b/i.test(declaration)) continue;
    if (!isSurfaceRule && !/clip-path/i.test(declaration)) continue;
    if (AMBIENT_LOOP_RE.test(declaration) || !hasSlowDuration(declaration)) continue;
    findings.push(slowSurfaceFinding(file, rule.line));
    return;
  }
}

/** UX-MOT-01 / 02 / 04: sluggish surface transitions, scale(0) entrances, and `all`/layout-property transitions. */
function auditMotionLine(file: ParsedFile, line: string, lineNo: number, findings: Finding[]): void {
  // A stylesheet or a <style> block is timed per rule (auditSlowSurfaceRule); other files have no parsed CSS rules.
  const isTimedPerLine = !file.isStyleOnly && !file.isHtmlLike;
  const isInteractiveSurface = INTERACTIVE_SURFACE_RE.test(line) || /clip-path/i.test(line);
  if (isTimedPerLine && isInteractiveSurface && !AMBIENT_LOOP_RE.test(line) && hasSlowDuration(line)) {
    findings.push(slowSurfaceFinding(file, lineNo));
  }

  // scale(0) is a warn: tiny SVG dot blooms can be intentional.
  if (/transform\s*:\s*[^;]*\bscale\(\s*0\s*\)/i.test(line)) {
    findings.push({
      ruleId: "UX-MOT-02",
      severity: "warn",
      category: "motion",
      file: file.displayPath,
      line: lineNo,
      message: "Element animates from scale(0).",
      fix: "Start UI card/popover entrances from scale(0.93-0.97) + opacity: 0 (ignore if tiny decorative SVG dot).",
    });
  }

  if (
    /\btransition\s*:\s*all\b/i.test(line) ||
    /\btransition(?:-property)?\s*:[^;]*\b(?:width|height|top|left|right|bottom|margin|padding|grid-template-columns)\b/i.test(
      line,
    )
  ) {
    findings.push({
      ruleId: "UX-MOT-04",
      severity: "warn",
      category: "motion",
      file: file.displayPath,
      line: lineNo,
      message: "CSS transitions `all` or layout properties (width/height/top/left/margin/padding/grid-template-columns).",
      fix: "Transition compositor-only properties (transform, opacity, clip-path) or explicit visual properties.",
    });
  }
}

/** UX-MAT-02 / UX-SHD-01 / UX-SLOP-01: plastic bevels, zero-blur fake borders, and purple-pink cliché colours. */
function auditSurfaceLine(
  file: ParsedFile,
  line: string,
  lineNo: number,
  profile: ResolvedProfile,
  signals: ProjectSignals,
  findings: Finding[],
): void {
  if ((profile === "glass" || signals.hasBackdropFilter) && THICK_BEVEL_RE.test(line)) {
    findings.push({
      ruleId: "UX-MAT-02",
      severity: "error",
      category: "materials",
      file: file.displayPath,
      line: lineNo,
      message: "Wide thick white inset bevel detected (Frutiger Aero plastic pillow look).",
      fix: "Replace wide white inset ramps with a crisp 1px edge highlight or 45-degree mask-composite rim.",
    });
  }

  if (hasVisibleZeroBlurSpread(line) && !isFocusOrForcedColorsContext(file.cssRules, lineNo, line)) {
    findings.push({
      ruleId: "UX-SHD-01",
      severity: "warn",
      category: "materials",
      file: file.displayPath,
      line: lineNo,
      message: "Zero-blur spread shadow (`0 0 0 1px/1.5px/2px`) behaves visually like a hard border disguised as Shadow-First.",
      fix: "Replace zero-blur spread outlines with multi-layer diffused shadows (blur > 0) and tonal surface lightness steps.",
    });
  }

  // Warn by default; error under the glass profile.
  if (AI_PURPLE_RE.test(line)) {
    findings.push({
      ruleId: "UX-SLOP-01",
      severity: profile === "glass" ? "error" : "warn",
      category: "anti-slop",
      file: file.displayPath,
      line: lineNo,
      message: "High-frequency AI purple-pink gradient/color cliché detected.",
      fix: "Use intentional brand/domain colors or calm skylight neutrals (ignore if explicitly mandated by brand).",
    });
  }
}

/** True when the line holds a zero-blur spread shadow whose colour is visible (alpha >= 0.1, not transparent). */
function hasVisibleZeroBlurSpread(line: string): boolean {
  for (const match of line.matchAll(ZERO_BLUR_SPREAD_RE)) {
    if (colorTokenAlpha(match[1]) >= 0.1) return true;
  }
  return false;
}

/** Alpha (0..1) of a CSS colour token as written; forms whose alpha cannot be read count as opaque. */
function colorTokenAlpha(token: string): number {
  const lower = token.toLowerCase();
  if (lower === "transparent") return 0;
  const hex = /^#([0-9a-f]{3,8})$/.exec(lower);
  if (hex) {
    const digits = hex[1];
    if (digits.length === 4) return Number.parseInt(digits[3] + digits[3], 16) / 255;
    if (digits.length === 8) return Number.parseInt(digits.slice(6), 16) / 255;
    return 1;
  }
  const alpha =
    /\/\s*([\d.]+)(%?)\s*\)$/.exec(lower) ??
    /^(?:rgba|hsla)\(\s*[^,]+,[^,]+,[^,]+,\s*([\d.]+)(%?)\s*\)$/.exec(lower);
  if (!alpha) return 1;
  const value = Number.parseFloat(alpha[1]);
  return alpha[2] === "%" ? value / 100 : value;
}

/** True when the line, or any CSS block enclosing it, is a focus or forced-colors context. */
function isFocusOrForcedColorsContext(rules: CssRule[], lineNo: number, line: string): boolean {
  if (FOCUS_CONTEXT_RE.test(line)) return true;
  return rules.some((rule) => rule.line <= lineNo && lineNo <= rule.endLine && FOCUS_CONTEXT_RE.test(rule.header));
}

/** Runs line-by-line deterministic checks across markup, visible text, script, and offline CDN lines of one file. */
function auditMarkupAndScriptLines(
  file: ParsedFile,
  options: AuditOptions,
  findings: Finding[],
): void {
  const markupLines = file.markupView.split(/\r?\n/);
  const textLines = file.textView.split(/\r?\n/);
  const scriptLines = file.scriptView.split(/\r?\n/);

  for (let idx = 0; idx < markupLines.length; idx++) {
    const lineNo = idx + 1;
    const line = markupLines[idx];

    if (RAW_EMOJI_RE.test(line)) {
      findings.push({
        ruleId: "UX-SLOP-03",
        severity: "warn",
        category: "anti-slop",
        file: file.displayPath,
        line: lineNo,
        message: "Raw Emoji detected in visible UI markup.",
        fix: "Replace Emoji icons with consistent-stroke vector SVGs or the project icon library.",
      });
    }
    if (FABRICATED_OR_FAKE_ISLAND_RE.test(line)) {
      findings.push({
        ruleId: "UX-SLOP-02",
        severity: "error",
        category: "anti-slop",
        file: file.displayPath,
        line: lineNo,
        message: "Fabricated placeholder metric/copy or fake Dynamic Island toast detected.",
        fix: "Use real domain copy/data and standard snackbars/toasts instead of fake hardware cutouts.",
      });
    }
    if (/\b(?:min-)?h-screen\b/.test(line) && !/\b(?:min-)?h-dvh\b/.test(line)) {
      findings.push({
        ruleId: "UX-L0-01",
        severity: "warn",
        category: "mobile-l0",
        file: file.displayPath,
        line: lineNo,
        message: "Tailwind h-screen/min-h-screen maps to 100vh.",
        fix: "Prefer h-dvh / min-h-dvh so mobile browser chrome does not clip bottom controls.",
      });
    }
    if (DATA_BOOL_FALSE_RE.test(line)) {
      findings.push(dataFalseFinding(file, lineNo));
    }
  }

  // Visible text only (tags masked), so class names and attribute values neither hide nor fake a leak.
  for (let idx = 0; idx < textLines.length; idx++) {
    if (!META_SPEC_COPY_RE.test(textLines[idx])) continue;
    findings.push({
      ruleId: "UX-SLOP-04",
      severity: "warn",
      category: "anti-slop",
      file: file.displayPath,
      line: idx + 1,
      message: "Internal design-spec/rubric jargon leaked into user-facing UI copy.",
      fix: "Write calm, authentic product copy in the end user's language without announcing design rules.",
    });
  }

  for (const match of file.scriptView.matchAll(UNSAFE_HTML_RE)) {
    findings.push({
      ruleId: "UX-SEC-01",
      severity: "error",
      category: "security",
      file: file.displayPath,
      line: lineAt(file.scriptView, match.index ?? 0),
      message: "Potential unescaped interpolation or user input into innerHTML / dangerouslySetInnerHTML.",
      fix: "Use textContent / createElement / JSX text nodes, or sanitize explicitly before HTML insertion.",
    });
  }

  for (let idx = 0; idx < scriptLines.length; idx++) {
    const lineNo = idx + 1;
    const line = scriptLines[idx];
    if (/\b(?:fake-island|dynamic-island-(?:toast|alert|popup)|showIslandToast)\b/i.test(line)) {
      findings.push({
        ruleId: "UX-SLOP-02",
        severity: "error",
        category: "anti-slop",
        file: file.displayPath,
        line: lineNo,
        message: "Fake Dynamic Island toast pattern detected in script.",
        fix: "Use a standard thumb-zone snackbar or status pill instead of simulating OS hardware cutouts.",
      });
    }
    if (DATASET_FALSE_RE.test(line)) {
      findings.push(dataFalseFinding(file, lineNo));
    }
  }

  // Opt-in offline CDN check across entire comment-stripped file.
  if (options.offline) {
    const allLines = file.codeOnly.split(/\r?\n/);
    for (let idx = 0; idx < allLines.length; idx++) {
      if (EXTERNAL_CDN_RE.test(allLines[idx])) {
        findings.push({
          ruleId: "UX-OFF-01",
          severity: "warn",
          category: "offline",
          file: file.displayPath,
          line: idx + 1,
          message: "External font or CDN URL detected under --offline.",
          fix: "Self-host assets or rely on local system fallback fonts for offline resilience.",
        });
      }
    }
  }
}

/** UX-DATA-01 finding for a boolean data-* attribute set to "false" in markup or script. */
function dataFalseFinding(file: ParsedFile, lineNo: number): Finding {
  return {
    ruleId: "UX-DATA-01",
    severity: "warn",
    category: "dataset",
    file: file.displayPath,
    line: lineNo,
    message: 'Boolean data-* attribute set to "false" (still matches CSS [data-*] selectors).',
    fix: "Use presence-only boolean data attributes: pass undefined in JSX or `delete el.dataset.*` when false.",
  };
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
    findings.push({
      ruleId: "UX-A11Y-01",
      severity: "error",
      category: "accessibility",
      file: scopeLabel,
      line: null,
      message: "CSS animations/transitions detected without @media (prefers-reduced-motion: reduce), motion-reduce:, or motion-safe:.",
      fix: "Add @media (prefers-reduced-motion: reduce) fallback disabling non-essential motion.",
    });
  }

  if (signals.hasRafLoop && !signals.hasJsReducedMotion) {
    findings.push({
      ruleId: "UX-A11Y-01B",
      severity: "warn",
      category: "accessibility",
      file: scopeLabel,
      line: null,
      message: "requestAnimationFrame loop detected without JS prefers-reduced-motion check.",
      fix: "Short-circuit JS spring/Canvas animations via window.matchMedia('(prefers-reduced-motion: reduce)').matches.",
    });
  }

  if (signals.hasOutlineNone && !signals.hasFocusVisible) {
    findings.push({
      ruleId: "UX-A11Y-05",
      severity: "warn",
      category: "accessibility",
      file: scopeLabel,
      line: null,
      message: "outline: none / outline-none used without a visible :focus-visible replacement.",
      fix: "Provide a >= 2px, >= 3:1 contrast :focus-visible outline for keyboard users (WCAG 2.2 SC 2.4.13).",
    });
  }

  if (signals.hasBackdropFilter && !signals.hasReducedTransparencyMedia) {
    const extraHint = signals.hasReducedTransparencyAttr
      ? " (manual data-reduce-transparency toggle exists, but OS media query is missing)"
      : "";
    findings.push({
      ruleId: "UX-A11Y-06",
      severity: profile === "glass" ? "error" : "warn",
      category: "accessibility",
      file: scopeLabel,
      line: null,
      message: `backdrop-filter blur used without @media (prefers-reduced-transparency: reduce)${extraHint}.`,
      fix: "Add @media (prefers-reduced-transparency: reduce) clearing backdrop-filter and restoring solid surfaces.",
    });
  }

  if (profile === "mobile" && signals.hasHtml && (!signals.hasViewportCover || !signals.hasSafeArea)) {
    const missing: string[] = [];
    if (!signals.hasViewportCover) missing.push("viewport-fit=cover");
    if (!signals.hasSafeArea) missing.push("env(safe-area-inset-*)");
    findings.push({
      ruleId: "UX-L0-02",
      severity: "warn",
      category: "mobile-l0",
      file: scopeLabel,
      line: null,
      message: `Mobile profile is missing ${missing.join(" and ")}.`,
      fix: "Add viewport-fit=cover to the viewport meta tag and pad fixed top/bottom bars with env(safe-area-inset-*).",
    });
  }

  if (profile === "mobile" && signals.hasStyle) {
    const missingDetox: string[] = [];
    if (!signals.hasOverscroll) missingDetox.push("overscroll-behavior");
    if (!signals.hasTapHighlight) missingDetox.push("-webkit-tap-highlight-color: transparent");
    if (!signals.hasTouchAction) missingDetox.push("touch-action");
    if (missingDetox.length > 0) {
      findings.push({
        ruleId: "UX-L0-04",
        severity: "warn",
        category: "mobile-l0",
        file: scopeLabel,
        line: null,
        message: `Mobile L0 wrapper detox incomplete: missing ${missingDetox.join(", ")}.`,
        fix: "Add overscroll-behavior: contain, -webkit-tap-highlight-color: transparent, and touch-action: manipulation.",
      });
    }
  }

  if (signals.hasStyle && signals.hasButtonElement && signals.hasHoverRule && !signals.hasActiveFeedback) {
    findings.push({
      ruleId: "UX-MOT-03",
      severity: "warn",
      category: "motion",
      file: scopeLabel,
      line: null,
      message: "Interactive buttons define :hover styles without :active tactile press feedback.",
      fix: "Add subtle :active { transform: scale(0.97); } press feedback.",
    });
  }

  if (profile === "glass" && signals.hasBackdropFilter) {
    if (!signals.hasMicroGrain) {
      findings.push({
        ruleId: "UX-MAT-04",
        severity: "warn",
        category: "materials",
        file: scopeLabel,
        line: null,
        message: "Glass profile uses backdrop-filter without subtle micro-grain texture.",
        fix: "Overlay 1.8%-2.8% inline SVG feTurbulence noise on frosted acrylic layers to avoid flat plastic blur.",
      });
    }
    if (!signals.hasRazorRim) {
      findings.push({
        ruleId: "UX-MAT-04B",
        severity: "warn",
        category: "materials",
        file: scopeLabel,
        line: null,
        message: "Glass profile lacks 1px mask-composite: exclude specular razor rim on top-level controls.",
        fix: "Use a ::before 1px 45-degree specular rim with mask-composite: exclude on interactive glass controls.",
      });
    }
  }

  if (signals.hasStyle && signals.hasNumericUi && !signals.hasTabularNums) {
    findings.push({
      ruleId: "UX-TYP-01",
      severity: "warn",
      category: "typography",
      file: scopeLabel,
      line: null,
      message: "Numeric metrics/timers detected without font-variant-numeric: tabular-nums.",
      fix: "Apply font-variant-numeric: tabular-nums (or Tailwind tabular-nums) to prevent horizontal digit jitter.",
    });
  }

  // UX-ROUTE-01: the scan holds the router's creation, and no scanned file sets a view transition for route changes.
  if (signals.routerSetup !== null && !signals.hasDefaultViewTransition) {
    findings.push({
      ruleId: "UX-ROUTE-01",
      severity: "error",
      category: "motion",
      file: signals.routerSetup.file,
      line: signals.routerSetup.line,
      message: "createRouter() without defaultViewTransition: a change of path swaps the page with no transition.",
      fix: "Give the router defaultViewTransition with a types function that returns false when pathChanged is false, and cap the cross-fade at 200ms (references/spa-architecture.md §3, Route changes).",
    });
  }

  // UX-TW4-02: Tailwind v4 variant prefix applied to a plain custom CSS class not registered via @utility.
  if (signals.hasTailwindV4 && signals.tw4PlainClasses.size > 0) {
    auditTailwindV4VariantClasses(files, signals, findings);
  }
}

/** Detects Tailwind v4 variant chains (e.g. `data-[state=active]:foo`, `aria-selected:foo`) targeting unregistered plain CSS classes. */
function auditTailwindV4VariantClasses(
  files: ParsedFile[],
  signals: ProjectSignals,
  findings: Finding[],
): void {
  for (const file of files) {
    if (!file.isMarkupCapable) continue;
    const lines = file.markupView.split(/\r?\n/);
    for (let idx = 0; idx < lines.length; idx++) {
      for (const match of lines[idx].matchAll(TW_VARIANT_CLASS_RE)) {
        const clsName = match[2];
        if (!signals.tw4PlainClasses.has(clsName) || signals.tw4Utilities.has(clsName)) continue;
        findings.push({
          ruleId: "UX-TW4-02",
          severity: "error",
          category: "tailwind-v4",
          file: file.displayPath,
          line: idx + 1,
          message: `Tailwind v4 variant \`${match[0]}\` targets plain CSS class \`.${clsName}\` not registered with \`@utility ${clsName}\` (silently dropped).`,
          fix: `Declare \`@utility ${clsName} { ... }\` in your Tailwind v4 CSS or style directly via attribute selectors like \`[data-state="active"]\`.`,
        });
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

/**
 * The package that marks an SPA as the Pro tier of `references/spa-architecture.md`:
 * Lite has no router, so a project without it is not checked.
 */
const PRO_TIER_MARKER = "@tanstack/react-router";

/**
 * Packages the Pro tier installs in every app, also when no code uses them yet
 * (`references/spa-architecture.md` §1, stack table). Keep this list in step with that table.
 */
const PRO_TIER_PACKAGES = ["i18next", "vitest", "@playwright/test", "motion"];

/** Returns the nearest package.json at or above `startDir`, or null when there is none. */
function findPackageJson(startDir: string): string | null {
  let dir = startDir;
  while (true) {
    const candidate = join(dir, "package.json");
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Lists the package.json that owns each audit target, each one once. */
function collectPackageJsonPaths(targets: string[]): string[] {
  const found = new Set<string>();
  for (const rawTarget of targets) {
    const full = resolve(rawTarget);
    const startDir = statSync(full).isDirectory() ? full : dirname(full);
    const packageJsonPath = findPackageJson(startDir);
    if (packageJsonPath !== null) found.add(packageJsonPath);
  }
  return [...found];
}

/** UX-STACK-01: an SPA with the Pro tier's router lists every package the Pro tier installs. */
function auditProStack(packageJsonPath: string, findings: Finding[]): void {
  const manifest = JSON.parse(readFileSync(packageJsonPath, "utf8")) as PackageManifest;
  const installed = { ...manifest.dependencies, ...manifest.devDependencies };
  if (!(PRO_TIER_MARKER in installed)) return;

  const missing = PRO_TIER_PACKAGES.filter((name) => !(name in installed));
  if (missing.length === 0) return;

  const rel = relative(process.cwd(), packageJsonPath);
  findings.push({
    ruleId: "UX-STACK-01",
    severity: "error",
    category: "stack",
    file: rel && !rel.startsWith("..") ? rel : packageJsonPath,
    line: null,
    message: `Pro SPA (it has ${PRO_TIER_MARKER}) without ${missing.join(", ")}: the Pro tier installs them in every app.`,
    fix: "Install them (references/spa-architecture.md §1). Keep one out only when the user's request says so or an existing project has its own stack, and report that reason.",
  });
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
      auditMarkupTags(file, resolvedProfile, signals, findings);
    }
    if (file.isStyleCapable) {
      auditCssBlocks(file, resolvedProfile, signals, findings);
    }
    auditCssLines(file, resolvedProfile, options, signals, findings);
    auditMarkupAndScriptLines(file, options, findings);
  }

  auditProjectSignals(parsedFiles, resolvedProfile, signals, findings);
  for (const packageJsonPath of collectPackageJsonPaths(options.targets)) {
    auditProStack(packageJsonPath, findings);
  }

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
