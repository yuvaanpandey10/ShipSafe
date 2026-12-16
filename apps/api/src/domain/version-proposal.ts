export interface VersionCommit {
  readonly type: string | null;
  readonly isBreaking: boolean;
}

export type FirstReleaseBaseline = "0.1.0" | "1.0.0";
export type VersionBump = "major" | "minor" | "patch" | "first_release";

export interface VersionProposal {
  readonly version: string;
  readonly tag: string;
  readonly bump: VersionBump;
  readonly reason: string;
}

export interface VersionProposalInput {
  readonly latestVersion: string | null;
  readonly commits: readonly VersionCommit[];
  readonly firstReleaseBaseline?: FirstReleaseBaseline;
}

const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function parseStableVersion(value: string): readonly [bigint, bigint, bigint] | null {
  const match = SEMVER_PATTERN.exec(value);
  if (!match) return null;
  return [BigInt(match[1]!), BigInt(match[2]!), BigInt(match[3]!)];
}

export function compareStableVersions(left: string, right: string): number {
  const a = parseStableVersion(left);
  const b = parseStableVersion(right);
  if (!a || !b) throw new Error("Both versions must be valid stable semantic versions.");
  for (let index = 0; index < 3; index += 1) {
    if (a[index]! > b[index]!) return 1;
    if (a[index]! < b[index]!) return -1;
  }
  return 0;
}

export function validateVersionOverride(
  value: string,
  latestVersion: string | null,
): string | null {
  if (!parseStableVersion(value))
    return "Enter a valid stable semantic version (MAJOR.MINOR.PATCH).";
  if (latestVersion !== null) {
    if (!parseStableVersion(latestVersion)) return "The latest release version is invalid.";
    if (compareStableVersions(value, latestVersion) <= 0) {
      return "The version must be greater than the latest release version.";
    }
  }
  return null;
}

export function proposeVersion(input: VersionProposalInput): VersionProposal {
  if (input.latestVersion === null) {
    const version = input.firstReleaseBaseline ?? "0.1.0";
    return {
      version,
      tag: `v${version}`,
      bump: "first_release",
      reason: `First release baseline selected: ${version}.`,
    };
  }
  const current = parseStableVersion(input.latestVersion);
  if (!current) throw new Error("Latest release must be a valid stable semantic version.");
  const [major, minor, patch] = current;
  const hasBreaking = input.commits.some((commit) => commit.isBreaking);
  const hasFeature = input.commits.some((commit) => commit.type === "feat");
  let version: string;
  let bump: VersionBump;
  let reason: string;
  if (hasBreaking) {
    if (major === 0n) {
      version = `0.${minor + 1n}.0`;
      bump = "minor";
      reason = "Breaking changes were found; before 1.0.0 they increase the minor version.";
    } else {
      version = `${major + 1n}.0.0`;
      bump = "major";
      reason = "At least one breaking change was found, so the major version increases.";
    }
  } else if (hasFeature) {
    version = `${major}.${minor + 1n}.0`;
    bump = "minor";
    reason = "Feature commits were found, so the minor version increases.";
  } else {
    version = `${major}.${minor}.${patch + 1n}`;
    bump = "patch";
    reason = "No breaking change or feature commit was found, so the patch version increases.";
  }
  return { version, tag: `v${version}`, bump, reason };
}
