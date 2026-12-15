export type CommitCompliance = "conventional" | "non_conventional";

export type ConventionalCommitParseStatus = "valid" | "malformed" | "non_conventional";

export type ConventionalCommitParseReason =
  "empty_message" | "malformed_header" | "not_conventional";

export interface ConventionalCommitParseResult {
  readonly message: string;
  readonly header: string;
  readonly compliance: CommitCompliance;
  readonly parseStatus: ConventionalCommitParseStatus;
  readonly type: string | null;
  readonly scope: string | null;
  readonly description: string | null;
  readonly isBreaking: boolean;
  readonly breakingChangeDescriptions: readonly string[];
  readonly reason: ConventionalCommitParseReason | null;
}

const HEADER_PATTERN = /^([a-z][a-z0-9-]*)(?:\(([^()\r\n]+)\))?(!)?:[ \t]+(.+)$/;

const CONVENTIONAL_LOOKING_HEADER_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*(?:\([^)]*\))?!?[ \t]*:/;

const KNOWN_TYPES = new Set([
  "build",
  "chore",
  "ci",
  "docs",
  "feat",
  "fix",
  "perf",
  "refactor",
  "revert",
  "style",
  "test",
]);

const BREAKING_FOOTER_PATTERN = /^BREAKING(?:[ -])CHANGE:[ \t]*(.*)$/;

const FOOTER_LINE_PATTERN = /^[A-Za-z][A-Za-z0-9-]*(?:[ \t]+[A-Z][A-Z0-9 -]*)?:[ \t]*/;

interface BreakingFooterResult {
  readonly found: boolean;
  readonly descriptions: readonly string[];
}

/**
 * Finds breaking-change footers in the complete commit message.
 *
 * Continuation lines belong to the preceding footer until another
 * footer token is encountered. Repeated identical descriptions are
 * included only once.
 */
function findBreakingChangeFooters(lines: readonly string[]): BreakingFooterResult {
  let found = false;
  const descriptions: string[] = [];

  for (let index = 1; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const match = BREAKING_FOOTER_PATTERN.exec(line);

    if (match === null) {
      continue;
    }

    found = true;

    const continuation: string[] = [match[1] ?? ""];
    let nextIndex = index + 1;

    while (nextIndex < lines.length) {
      const nextLine = lines[nextIndex] ?? "";

      if (FOOTER_LINE_PATTERN.test(nextLine)) {
        break;
      }

      continuation.push(nextLine);
      nextIndex += 1;
    }

    const description = continuation.join("\n").trim();

    if (description && !descriptions.includes(description)) {
      descriptions.push(description);
    }

    index = nextIndex - 1;
  }

  return { found, descriptions };
}

/**
 * Determines whether an invalid header resembles an attempted
 * Conventional Commit rather than an ordinary free-form message.
 */
function looksLikeConventionalHeader(header: string): boolean {
  if (CONVENTIONAL_LOOKING_HEADER_PATTERN.test(header)) {
    return true;
  }

  const prefix = /^([A-Za-z][A-Za-z0-9-]*)/.exec(header)?.[1];

  if (prefix === undefined || !KNOWN_TYPES.has(prefix.toLowerCase())) {
    return false;
  }

  const remainder = header.slice(prefix.length);

  return remainder.length === 0 || /^[ \t(!]/.test(remainder);
}

function nonConventionalResult(
  message: string,
  header: string,
  breakingFooter: BreakingFooterResult,
  reason: ConventionalCommitParseReason,
  parseStatus: "malformed" | "non_conventional",
): ConventionalCommitParseResult {
  return {
    message,
    header,
    compliance: "non_conventional",
    parseStatus,
    type: null,
    scope: null,
    description: null,
    isBreaking:
      breakingFooter.found || /(?:^|[ \t])(?:[a-z][a-z0-9-]*)(?:\([^()\r\n]+\))?!:/.test(header),
    breakingChangeDescriptions: breakingFooter.descriptions,
    reason,
  };
}

/**
 * Parses a commit message using the Conventional Commits header format:
 *
 *   <type>[optional scope][!]: <description>
 *
 * Supports custom lowercase types, optional scopes, breaking-change
 * markers, and BREAKING CHANGE / BREAKING-CHANGE footers.
 *
 * Invalid user-authored messages never throw. They are classified
 * as malformed or non-conventional and remain report-only warnings.
 */
export function parseConventionalCommit(message: string): ConventionalCommitParseResult {
  const normalizedMessage = message
    .replace(/\r\n?/g, "\n")
    .replace(/^\uFEFF/, "")
    .trim();

  const lines = normalizedMessage.length > 0 ? normalizedMessage.split("\n") : [];

  const header = lines[0] ?? "";
  const breakingFooter = findBreakingChangeFooters(lines);

  if (normalizedMessage.length === 0) {
    return nonConventionalResult(message, header, breakingFooter, "empty_message", "malformed");
  }

  const match = HEADER_PATTERN.exec(header);

  if (match === null) {
    const looksConventional = looksLikeConventionalHeader(header);

    return nonConventionalResult(
      message,
      header,
      breakingFooter,
      looksConventional ? "malformed_header" : "not_conventional",
      looksConventional ? "malformed" : "non_conventional",
    );
  }

  const type = match[1] ?? "";
  const rawScope = match[2];
  const marker = match[3];
  const description = (match[4] ?? "").trim();
  const scope = rawScope === undefined ? null : rawScope.trim();

  if (type.length === 0 || description.length === 0 || (scope !== null && scope.length === 0)) {
    return nonConventionalResult(message, header, breakingFooter, "malformed_header", "malformed");
  }

  return {
    message,
    header,
    compliance: "conventional",
    parseStatus: "valid",
    type,
    scope,
    description,
    isBreaking: marker === "!" || breakingFooter.found,
    breakingChangeDescriptions: breakingFooter.descriptions,
    reason: null,
  };
}
