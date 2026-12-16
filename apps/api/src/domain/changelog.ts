export interface ChangelogCommit {
  readonly sha: string;
  readonly url: string;
  readonly header: string;
  readonly message: string;
  readonly type: string | null;
  readonly description: string | null;
  readonly compliance: string;
  readonly isBreaking: boolean;
  readonly breakingChangeDescriptions: readonly string[];
}

function clean(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function entry(commit: ChangelogCommit): string | null {
  const description =
    clean(commit.description ?? "") || clean(commit.header) || clean(commit.message);
  if (!description) return null;
  const breaking = commit.breakingChangeDescriptions.map(clean).filter(Boolean);
  const suffix = commit.url ? ` ([${commit.sha.slice(0, 7)}](${commit.url}))` : "";
  const breakingText = breaking.length ? ` — ${breaking.join("; ")}` : "";
  return `- ${description}${breakingText}${suffix}`;
}

/** Builds a stable Markdown draft. Each commit appears in exactly one section. */
export function buildChangelog(commits: readonly ChangelogCommit[]): string {
  const breaking: string[] = [];
  const features: string[] = [];
  const fixes: string[] = [];
  const other: string[] = [];

  for (const commit of commits) {
    const rendered = entry(commit);
    if (!rendered) continue;
    if (commit.isBreaking) breaking.push(rendered);
    else if (commit.compliance !== "conventional") other.push(rendered);
    else if (commit.type === "feat") features.push(rendered);
    else if (commit.type === "fix") fixes.push(rendered);
    else other.push(rendered);
  }

  const sections: string[] = [];
  if (breaking.length) sections.push(`## Breaking Changes\n\n${breaking.join("\n")}`);
  if (features.length) sections.push(`## Features\n\n${features.join("\n")}`);
  if (fixes.length) sections.push(`## Bug Fixes\n\n${fixes.join("\n")}`);
  if (other.length) sections.push(`## Other Changes\n\n${other.join("\n")}`);
  return sections.length ? sections.join("\n\n") : "## Changes\n\nNo changes to include.";
}
