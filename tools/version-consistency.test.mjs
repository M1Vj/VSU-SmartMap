import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const rootUrl = new URL("../", import.meta.url);

function latestReleaseVersion(changelog) {
  // Skip fenced examples, then validate the first version-like heading.
  // A malformed new release must not hide drift behind an older heading.
  let fence = null;

  for (const line of changelog.split(/\r?\n/)) {
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence !== null) {
      if (fenceMatch && fenceMatch[1][0] === fence[0]
        && fenceMatch[1].length >= fence.length && /^[ \t]*$/.test(fenceMatch[2])) {
        fence = null;
      }
      continue;
    }
    if (fenceMatch && (fenceMatch[1][0] === "~" || !fenceMatch[2].includes("`"))) {
      fence = fenceMatch[1];
      continue;
    }

    const heading = line.match(/^ {0,3}##[ \t]+(.+)$/)?.[1];
    if (heading !== undefined
      && /^(?:[vV](?=[ \t]*\d|[ \t#]*$)|\d+\.\d)/.test(heading)) {
      return heading.match(/^v([^\s#]+)(?:[ \t]+#+)?[ \t]*$/)?.[1];
    }
  }

  return undefined;
}

test("version headings inside fenced examples do not become releases", () => {
  assert.equal(latestReleaseVersion("```md\n## v2.0.0\n```\n## v2.0.1\n"), "2.0.1");
  assert.equal(latestReleaseVersion("~~~~\n~~~\n## v2.0.0\n~~~~~\n## v2.0.1\n"), "2.0.1");
  assert.equal(latestReleaseVersion("```md\n## v2.0.0\n"), undefined);
  assert.equal(latestReleaseVersion("```not`a-fence\n## v2.0.1\n"), "2.0.1");
});

test("the latest changelog release still wins with Markdown heading whitespace", () => {
  assert.equal(latestReleaseVersion("## v2.0.1 \n## v2.0.0\n"), "2.0.1");
  assert.equal(latestReleaseVersion("  ##\tv2.0.1 ##  \r\n## v2.0.0\r\n"), "2.0.1");
});

test("a malformed new release heading does not fall back to an older version", () => {
  for (const heading of [
    "v2.0.1 published",
    "2.0.1",
    "V2.0.1",
    "v 2.0.1",
  ]) {
    assert.equal(latestReleaseVersion(`## ${heading}\n## v2.0.0\n`), undefined);
  }
  assert.equal(
    latestReleaseVersion("## Unreleased\n## version notes\n## v2.0.0\n"),
    "2.0.0",
  );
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
  const latestChangelogVersion = latestReleaseVersion(changelog);

  assert.equal(lockfile.version, packageJson.version);
  assert.equal(lockfile.packages[""].version, packageJson.version);
  assert.equal(citation.match(/^version:\s*([^\s]+)$/m)?.[1], packageJson.version);
  assert.equal(latestChangelogVersion, packageJson.version);
});

test("a release tag matches the package version", async () => {
  if (process.env.GITHUB_REF_TYPE !== "tag") return;

  const packageJson = JSON.parse(
    await readFile(new URL("package.json", rootUrl), "utf8"),
  );
  assert.equal(process.env.GITHUB_REF_NAME, `v${packageJson.version}`);
});
