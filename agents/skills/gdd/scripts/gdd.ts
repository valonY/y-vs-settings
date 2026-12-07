#!/usr/bin/env bun
/**
 * L3 read-only CLI entrypoint for GDD v1 (`check` and `close`).
 * Performs no file writes, temp files, locks, or subprocess calls.
 *
 * Exit codes:
 *   0 -> compliant (single-line summary on stdout)
 *   1 -> document violation (`<file>:<line>: <fixed message>` on stdout, no raw line echo)
 *   2 -> invocation error (bad args, unknown subcommand, unreadable file, non-.gdd.md suffix, on stderr)
 */

import fs from "node:fs";
import path from "node:path";
import { verifyDocument } from "./verify.ts";

const GDD_SUFFIX = ".gdd.md";
const USAGE_MESSAGE =
  'usage: bun ~/.claude/skills/gdd/scripts/gdd.ts <check|close> "<file.gdd.md>"\n';

type Subcommand = "check" | "close";

interface ParsedArgs {
  readonly subcommand: Subcommand;
  readonly filePath: string;
}

/** Validate CLI argument count and subcommand name. */
function parseCliArgs(argv: readonly string[]): ParsedArgs | null {
  if (argv.length !== 2) {
    return null;
  }
  const [subcommand, filePath] = argv;
  if (subcommand !== "check" && subcommand !== "close") {
    return null;
  }
  if (filePath.length === 0) {
    return null;
  }
  return { subcommand, filePath };
}

/** Require target filename to end with `.gdd.md` with a non-empty stem. */
function isGddMarkdownPath(filePath: string): boolean {
  if (!filePath.endsWith(GDD_SUFFIX)) {
    return false;
  }
  return path.basename(filePath).length > GDD_SUFFIX.length;
}

/** Read UTF-8 target file synchronously; return `null` on any read/stat failure. */
function readTargetFile(filePath: string): string | null {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      return null;
    }
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return null;
  }
}

/** Run the read-only GDD CLI and return its process exit code. */
function main(argv: readonly string[]): number {
  const parsed = parseCliArgs(argv);
  if (parsed === null) {
    process.stderr.write(USAGE_MESSAGE);
    return 2;
  }

  if (!isGddMarkdownPath(parsed.filePath)) {
    process.stderr.write("error: target file must end with .gdd.md\n");
    return 2;
  }

  const content = readTargetFile(parsed.filePath);
  if (content === null) {
    process.stderr.write("error: cannot read target file\n");
    return 2;
  }

  const result = verifyDocument(content, parsed.subcommand);
  if (result.ok) {
    process.stdout.write(`${result.summaryLine ?? ""}\n`);
    return 0;
  }

  for (const diag of result.diagnostics) {
    process.stdout.write(`${parsed.filePath}:${diag.line}: ${diag.message}\n`);
  }
  return 1;
}

process.exitCode = main(process.argv.slice(2));
