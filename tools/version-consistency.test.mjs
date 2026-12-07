import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CORE_SCHEMA, load as parseYaml } from "js-yaml";

const rootUrl = new URL("../", import.meta.url);

function latestChangelogVersion(changelog) {
  // The repository puts the newest release directly below the title.
  // Treat unexpected preamble or heading syntax as a format error.
  const [title, release] = changelog.split(/\r?\n/).filter((line) => line.trim());
  if (title?.trimEnd() !== "# Changelog") return undefined;
  return release?.match(/^##[ \t]+v(\d[^\s#]*)(?:[ \t]+#+)?[ \t]*$/)?.[1];
}

test("the first release heading is authoritative despite harmless whitespace", () => {
  assert.equal(latestChangelogVersion("# Changelog\r\n\r\n##\tv2.0.1 ##  \r\n## v2.0.0\r\n"), "2.0.1");
  assert.equal(latestChangelogVersion("# Changelog\n\n## v2.0.1 \n## v2.0.0\n"), "2.0.1");
  assert.equal(latestChangelogVersion("# Changelog\n## v2.0.0\n```md\n## v9.0.0\n```\n"), "2.0.0");
});

test("invalid leading content cannot make a later matching release pass", () => {
  for (const firstEntry of [
    "## 2.0.1", "## V2.0.1", "## v.2.0.1", "## Version 2.0.1", "## v-2.0.1",
    "## [v2.0.1]", "## v2.0.1 published", "## Unreleased",
    "- Notes\n\n  ## v2.0.0\n\n## v2.0.1",
    "```md\n## v2.0.0\n```\n## v2.0.1",
  ]) {
    assert.equal(latestChangelogVersion(`# Changelog\n\n${firstEntry}\n## v2.0.0\n`), undefined);
  }
  assert.equal(latestChangelogVersion("## v2.0.0\n"), undefined);
});

function checkReleaseMetadata(packageJson, lockfile, citation, changelog) {
  const version = packageJson.version;
  assert.ok(typeof version === "string" && version.trim().length > 0, "package.json must declare a version");
  assert.equal(lockfile.version, version);
  assert.equal(lockfile.packages?.[""]?.version, version);

  const citationMetadata = parseYaml(citation, { schema: CORE_SCHEMA, json: false });
  assert.ok(
    citationMetadata !== null && typeof citationMetadata === "object"
      && !Array.isArray(citationMetadata) && Object.hasOwn(citationMetadata, "version")
      && typeof citationMetadata.version === "string",
    "CITATION.cff must have one top-level string version",
  );
  assert.equal(citationMetadata.version, version);
  assert.equal(latestChangelogVersion(changelog), version, "expected # Changelog followed by the newest ## v<version> heading");
}

test("missing package version or duplicate citation versions cannot pass", () => {
  assert.throws(
    () => checkReleaseMetadata({}, { packages: { "": {} } }, "title: Example", "# Changelog\n## Unreleased"),
    /package.json must declare a version/,
  );
  for (const citation of [
    'version: 2.0.0\n"version": 2.0.1',
    'version: 2.0.0\n? version\n: 2.0.1',
    'version: 2.0.0\n"ver\\u0073ion": 2.0.1',
  ]) {
    assert.throws(
      () => checkReleaseMetadata(
        { version: "2.0.0" },
        { version: "2.0.0", packages: { "": { version: "2.0.0" } } },
        citation,
        "# Changelog\n## v2.0.0",
      ),
      /duplicated mapping key/,
    );
  }
});

test("package metadata, lockfile, citation, and latest changelog release stay aligned", async () => {
  const [packageText, lockText, citation, changelog] = await Promise.all([
    readFile(new URL("package.json", rootUrl), "utf8"),
    readFile(new URL("package-lock.json", rootUrl), "utf8"),
    readFile(new URL("CITATION.cff", rootUrl), "utf8"),
    readFile(new URL("CHANGELOG.md", rootUrl), "utf8"),
  ]);
  const packageJson = JSON.parse(packageText);
  const lockfile = JSON.parse(lockText);
  checkReleaseMetadata(packageJson, lockfile, citation, changelog);
});

test("a release tag matches the package version", async () => {
  if (process.env.GITHUB_REF_TYPE !== "tag") return;

  const packageJson = JSON.parse(
    await readFile(new URL("package.json", rootUrl), "utf8"),
  );
  assert.equal(process.env.GITHUB_REF_NAME, `v${packageJson.version}`);
});
