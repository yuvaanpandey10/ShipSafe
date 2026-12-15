import { describe, expect, it } from "vitest";
import { parseConventionalCommit } from "./conventional-commit.js";

describe("parseConventionalCommit", () => {
  it("parses a simple feature commit", () => {
    expect(parseConventionalCommit("feat: add authentication")).toEqual({
      message: "feat: add authentication",
      header: "feat: add authentication",
      compliance: "conventional",
      parseStatus: "valid",
      type: "feat",
      scope: null,
      description: "add authentication",
      isBreaking: false,
      breakingChangeDescriptions: [],
      reason: null,
    });
  });

  it("parses a scoped fix commit", () => {
    const result = parseConventionalCommit("fix(api): handle missing access tokens");

    expect(result).toMatchObject({
      compliance: "conventional",
      parseStatus: "valid",
      type: "fix",
      scope: "api",
      description: "handle missing access tokens",
      isBreaking: false,
    });
  });

  it("supports other valid conventional types", () => {
    const result = parseConventionalCommit("security(auth): rotate session identifiers");

    expect(result).toMatchObject({
      compliance: "conventional",
      type: "security",
      scope: "auth",
      description: "rotate session identifiers",
    });
  });

  it("supports hyphenated custom types", () => {
    const result = parseConventionalCommit("release-notes: improve generated descriptions");

    expect(result).toMatchObject({
      compliance: "conventional",
      type: "release-notes",
    });
  });

  it("supports a breaking marker without a scope", () => {
    expect(parseConventionalCommit("feat!: remove legacy API")).toMatchObject({
      compliance: "conventional",
      type: "feat",
      scope: null,
      isBreaking: true,
    });
  });

  it("supports a breaking marker with a scope", () => {
    expect(parseConventionalCommit("feat(api)!: change response format")).toMatchObject({
      compliance: "conventional",
      type: "feat",
      scope: "api",
      isBreaking: true,
    });
  });

  it("detects a BREAKING CHANGE footer", () => {
    const result = parseConventionalCommit(
      "fix: remove deprecated option\n\nBREAKING CHANGE: The option is no longer supported.",
    );

    expect(result).toMatchObject({
      compliance: "conventional",
      isBreaking: true,
      breakingChangeDescriptions: ["The option is no longer supported."],
    });
  });

  it("recognizes the BREAKING-CHANGE footer spelling", () => {
    const result = parseConventionalCommit(
      "feat: update the authentication flow\n\nBREAKING-CHANGE: Existing tokens must be renewed.",
    );

    expect(result).toMatchObject({
      isBreaking: true,
      breakingChangeDescriptions: ["Existing tokens must be renewed."],
    });
  });

  it("detects both header markers and breaking footers", () => {
    const result = parseConventionalCommit(
      "feat(api)!: replace the response contract\n\nBREAKING CHANGE: Update all API consumers.",
    );

    expect(result.isBreaking).toBe(true);
    expect(result.breakingChangeDescriptions).toEqual(["Update all API consumers."]);
  });

  it("retains multiline breaking-change descriptions", () => {
    const result = parseConventionalCommit(
      [
        "feat: redesign authentication",
        "",
        "This changes how access tokens are handled.",
        "",
        "BREAKING CHANGE: Old tokens are no longer accepted.",
        "All clients must sign in again.",
        "The migration requires no manual database changes.",
        "Reviewed-by: octocat",
      ].join("\n"),
    );

    expect(result.isBreaking).toBe(true);
    expect(result.breakingChangeDescriptions).toEqual([
      [
        "Old tokens are no longer accepted.",
        "All clients must sign in again.",
        "The migration requires no manual database changes.",
      ].join("\n"),
    ]);
  });

  it("detects a breaking footer even when the header is malformed", () => {
    const result = parseConventionalCommit(
      "feat(api) missing colon\n\nBREAKING CHANGE: Old API removed.",
    );

    expect(result).toMatchObject({
      compliance: "non_conventional",
      parseStatus: "malformed",
      type: null,
      isBreaking: true,
      breakingChangeDescriptions: ["Old API removed."],
    });
  });

  it("recognizes an empty breaking footer as a breaking marker", () => {
    const result = parseConventionalCommit("feat: change authentication\n\nBREAKING CHANGE:");

    expect(result.isBreaking).toBe(true);
    expect(result.breakingChangeDescriptions).toEqual([]);
  });

  it("does not duplicate identical breaking footer descriptions", () => {
    const result = parseConventionalCommit(
      [
        "feat: change the API",
        "",
        "BREAKING CHANGE: Update client integrations.",
        "",
        "BREAKING CHANGE: Update client integrations.",
      ].join("\n"),
    );

    expect(result.isBreaking).toBe(true);
    expect(result.breakingChangeDescriptions).toEqual(["Update client integrations."]);
  });

  it.each([
    "feat:missing required space",
    "feat:",
    "feat(scope):",
    "feat(   ): empty scope",
    "feat(scope) missing colon",
    "feat(api))!: invalid nested scope",
    "FEAT: uppercase type",
    "feat!!: duplicated marker",
  ])("classifies malformed conventional-looking messages: %s", (message) => {
    const result = parseConventionalCommit(message);

    expect(result).toMatchObject({
      compliance: "non_conventional",
      parseStatus: "malformed",
      type: null,
      scope: null,
      reason: "malformed_header",
    });
  });

  it.each([
    "Update the README",
    "Merge pull request #123 from example/feature",
    "This commit improves performance",
    "Implemented authentication changes",
  ])("classifies ordinary messages as non-conventional: %s", (message) => {
    const result = parseConventionalCommit(message);

    expect(result).toMatchObject({
      compliance: "non_conventional",
      parseStatus: "non_conventional",
      type: null,
      scope: null,
      reason: "not_conventional",
      isBreaking: false,
    });
  });

  it.each(["", " ", "\n\n", "\t  \r\n"])("handles an empty message safely: %j", (message) => {
    const result = parseConventionalCommit(message);

    expect(result).toMatchObject({
      compliance: "non_conventional",
      parseStatus: "malformed",
      type: null,
      reason: "empty_message",
      isBreaking: false,
    });
  });

  it("normalizes CRLF line endings before inspecting footers", () => {
    const result = parseConventionalCommit(
      "feat(api): improve authentication\r\n\r\nBREAKING CHANGE: Renew existing tokens.",
    );

    expect(result).toMatchObject({
      compliance: "conventional",
      isBreaking: true,
      breakingChangeDescriptions: ["Renew existing tokens."],
    });
  });

  it("handles a UTF-8 BOM and surrounding whitespace", () => {
    const result = parseConventionalCommit("\uFEFF  feat(api):   normalize the response   \n");

    expect(result).toMatchObject({
      compliance: "conventional",
      type: "feat",
      scope: "api",
      description: "normalize the response",
    });
  });

  it("stops a breaking footer at the next footer token", () => {
    const result = parseConventionalCommit(
      [
        "fix: remove old configuration",
        "",
        "BREAKING CHANGE: Existing configuration files must be updated.",
        "Reviewed-by: octocat",
        "Signed-off-by: developer",
      ].join("\n"),
    );

    expect(result.breakingChangeDescriptions).toEqual([
      "Existing configuration files must be updated.",
    ]);
  });

  it("does not mistake a breaking phrase in the header for a footer", () => {
    const result = parseConventionalCommit("docs: explain the BREAKING CHANGE process");

    expect(result.isBreaking).toBe(false);
  });

  it("preserves the original message in the parse result", () => {
    const message = "feat: add feature\r\n\r\nAdditional context.";

    expect(parseConventionalCommit(message).message).toBe(message);
  });
});

describe("malformed breaking-change headers", () => {
  it.each(["feat!:", "feat(api)!:", "feat!: "])(
    "preserves the breaking marker in %s",
    (message) => {
      const result = parseConventionalCommit(message);

      expect(result.parseStatus).toBe("malformed");
      expect(result.compliance).toBe("non_conventional");
      expect(result.isBreaking).toBe(true);
    },
  );

  it("preserves both malformed header marker and breaking footer", () => {
    const result = parseConventionalCommit("feat!:\n\nBREAKING CHANGE: API compatibility removed.");

    expect(result.parseStatus).toBe("malformed");
    expect(result.isBreaking).toBe(true);
    expect(result.breakingChangeDescriptions).toEqual(["API compatibility removed."]);
  });
});
