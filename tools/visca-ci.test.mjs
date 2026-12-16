import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  buildTestPhases,
  collectViscaTestFiles,
  parseExtraArgs,
  resolveViscaTestConcurrency,
} from "./run-tests.mjs";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const BUNDLE_SCRIPT = path.join(
  REPO_ROOT,
  "visca",
  "visca-play",
  "bundle-smartmap.mjs",
);

test("esbuild is declared as an exact direct devDependency aligned with lockfile", () => {
  const pkg = JSON.parse(
    readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"),
  );
  const lock = JSON.parse(
    readFileSync(path.join(REPO_ROOT, "package-lock.json"), "utf8"),
  );

  assert.equal(Object.hasOwn(pkg.dependencies ?? {}, "esbuild"), false);
  const version = pkg.devDependencies?.esbuild;
  assert.match(version ?? "", /^\d+\.\d+\.\d+$/);
  assert.equal(lock.packages?.[""]?.devDependencies?.esbuild, version);
  assert.equal(lock.packages?.["node_modules/esbuild"]?.version, version);
  assert.equal(lock.packages?.["node_modules/esbuild"]?.dev, true);
});

test("CI test runner schedules visca-play tests separately without tsx and checks the bundle", async () => {
  const viscaTests = await collectViscaTestFiles();
  assert.ok(viscaTests.length > 0);
  assert.ok(
    viscaTests.every(
      (filePath) =>
        filePath.startsWith(path.join("visca", "visca-play")) &&
        filePath.endsWith(".test.mjs"),
    ),
  );

  assert.equal(resolveViscaTestConcurrency(1), 1);
  assert.equal(resolveViscaTestConcurrency(2), 2);
  assert.equal(resolveViscaTestConcurrency(16), 2);

  const phases = buildTestPhases({
    appTestFiles: ["app/api/[id]/route.test.ts"],
    viscaTestFiles: viscaTests,
    nodeMajorVersion: 22,
    extraArgs: ["--test-reporter=spec"],
    repoRoot: REPO_ROOT,
    viscaConcurrency: 2,
  });

  assert.deepEqual(
    phases.map((phase) => phase.name),
    ["app", "visca-play", "visca-play-bundle"],
  );
  assert.ok(phases[0].args.includes("tsx"));
  assert.ok(phases[0].args.includes("proxy.test.ts"));
  assert.ok(phases[0].args.includes("public/sw.test.ts"));
  assert.ok(phases[0].args.includes("tools/visca-ci.test.mjs"));
  assert.ok(phases[0].args.includes("--test-reporter=spec"));
  assert.equal(phases[1].args.includes("proxy.test.ts"), false);
  assert.equal(phases[1].args.includes("public/sw.test.ts"), false);

  assert.equal(phases[1].args.includes("tsx"), false);
  assert.equal(phases[1].args.includes("--import"), false);
  assert.ok(phases[1].args.includes("--test"));
  assert.ok(phases[1].args.includes("--test-concurrency=2"));
  assert.ok(phases[1].args.includes("--test-reporter=spec"));
  for (const filePath of viscaTests) {
    assert.ok(phases[1].args.includes(filePath));
  }

  assert.deepEqual(phases[2].args, [BUNDLE_SCRIPT, "--check", REPO_ROOT]);

  const overridePhases = buildTestPhases({
    appTestFiles: ["tools/test-file-discovery.test.ts"],
    viscaTestFiles: ["visca/visca-play/activities.test.mjs"],
    nodeMajorVersion: 22,
    extraArgs: ["--test-concurrency=1"],
    repoRoot: REPO_ROOT,
    viscaConcurrency: 2,
  });
  assert.equal(
    overridePhases[1].args.filter((arg) =>
      arg.startsWith("--test-concurrency"),
    ).length,
    1,
  );
  assert.ok(
    phases[0].args.indexOf("--test-reporter=spec") <
      phases[0].args.indexOf("app/api/[[]id]/route.test.ts"),
  );
  assert.ok(
    phases[1].args.indexOf("--test-reporter=spec") <
      phases[1].args.indexOf(viscaTests[0]),
  );
});

test("CI test runner places Node flags before paths and routes explicit files to matching phases", () => {
  assert.deepEqual(
    parseExtraArgs([
      "--test-name-pattern",
      "sameSite",
      "--test-concurrency",
      "1",
      "lib/campus-photos.test.ts",
      "--test-reporter=spec",
    ]),
    {
      nodeFlags: [
        "--test-name-pattern",
        "sameSite",
        "--test-concurrency",
        "1",
        "--test-reporter=spec",
      ],
      explicitFiles: ["lib/campus-photos.test.ts"],
      hasExplicitConcurrency: true,
    },
  );

  // Explicit app .ts path runs only transpiled app phase and never hits untranspiled visca-play
  const appOnly = buildTestPhases({
    appTestFiles: ["tools/test-file-discovery.test.ts"],
    viscaTestFiles: ["visca/visca-play/campus.test.mjs"],
    nodeMajorVersion: 22,
    extraArgs: [
      "lib/campus-photos.test.ts",
      "--test-name-pattern",
      "sameSite",
      "--test-reporter=spec",
    ],
    repoRoot: REPO_ROOT,
    viscaConcurrency: 2,
  });
  assert.deepEqual(
    appOnly.map((phase) => phase.name),
    ["app"],
  );
  assert.deepEqual(appOnly[0].args, [
    "--experimental-test-module-mocks",
    "--import",
    "tsx",
    "--test",
    "--test-name-pattern",
    "sameSite",
    "--test-reporter=spec",
    "lib/campus-photos.test.ts",
  ]);

  // Explicit dynamic-route .ts path after -- escapes glob brackets on Node 22+
  const dynamicApp = buildTestPhases({
    appTestFiles: [],
    viscaTestFiles: [],
    nodeMajorVersion: 22,
    extraArgs: ["--", "app/api/[id]/route.test.ts"],
    repoRoot: REPO_ROOT,
  });
  assert.deepEqual(dynamicApp.map((phase) => phase.name), ["app"]);
  assert.equal(
    dynamicApp[0].args.at(-1),
    "app/api/[[]id]/route.test.ts",
  );

  // Explicit Visca .mjs path runs only visca-play without tsx, keeping concurrency cap before paths
  const viscaOnly = buildTestPhases({
    appTestFiles: ["lib/campus-photos.test.ts"],
    viscaTestFiles: ["visca/visca-play/campus.test.mjs"],
    nodeMajorVersion: 22,
    extraArgs: ["./visca/visca-play/campus.test.mjs", "--test-reporter", "dot"],
    repoRoot: REPO_ROOT,
    viscaConcurrency: 2,
  });
  assert.deepEqual(
    viscaOnly.map((phase) => phase.name),
    ["visca-play"],
  );
  assert.deepEqual(viscaOnly[0].args, [
    "--test",
    "--test-concurrency=2",
    "--test-reporter",
    "dot",
    "./visca/visca-play/campus.test.mjs",
  ]);

  // Mixed explicit app + Visca paths split cleanly with space-separated concurrency override
  const mixed = buildTestPhases({
    appTestFiles: ["tools/test-file-discovery.test.ts"],
    viscaTestFiles: ["visca/visca-play/motion.test.mjs"],
    nodeMajorVersion: 22,
    extraArgs: [
      "--test-concurrency",
      "1",
      "lib/campus-photos.test.ts",
      "visca/visca-play/campus.test.mjs",
      "visca/visca-play-extra/other.test.mjs",
    ],
    repoRoot: REPO_ROOT,
    viscaConcurrency: 2,
  });
  assert.deepEqual(
    mixed.map((phase) => phase.name),
    ["app", "visca-play"],
  );
  assert.deepEqual(mixed[0].args, [
    "--experimental-test-module-mocks",
    "--import",
    "tsx",
    "--test",
    "--test-concurrency",
    "1",
    "lib/campus-photos.test.ts",
    "visca/visca-play-extra/other.test.mjs",
  ]);
  assert.deepEqual(mixed[1].args, [
    "--test",
    "--test-concurrency",
    "1",
    "visca/visca-play/campus.test.mjs",
  ]);

  // Real Node execution honors flags positioned before paths by buildTestPhases
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "run-tests-flags-"));
  try {
    const sampleTest = path.join(tmpDir, "sample.test.mjs");
    writeFileSync(
      sampleTest,
      [
        'import test from "node:test";',
        'test("selected", () => {});',
        'test("skipped", () => { throw new Error("should not run"); });',
      ].join("\n"),
    );
    const phases = buildTestPhases({
      appTestFiles: ["lib/campus-photos.test.ts"],
      viscaTestFiles: [sampleTest],
      nodeMajorVersion: Number.parseInt(process.versions.node, 10),
      extraArgs: ["--test-reporter", "dot", "--test-name-pattern", "selected"],
      repoRoot: REPO_ROOT,
      viscaConcurrency: 2,
    });
    const childEnv = { ...process.env };
    delete childEnv.NODE_TEST_CONTEXT;
    delete childEnv.NODE_TEST_WORKER_ID;
    const run = spawnSync(process.execPath, phases[1].args, {
      encoding: "utf8",
      env: childEnv,
    });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout.trim(), ".");
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("bundle-smartmap --check is nonwriting, enforces byte-exact equality, and emits map-only bundle", () => {
  const tmpTarget = mkdtempSync(path.join(os.tmpdir(), "visca-bundle-check-"));
  try {
    mkdirSync(path.join(tmpTarget, "components", "map"), { recursive: true });
    writeFileSync(
      path.join(tmpTarget, "components", "map", "campus-3d-control.tsx"),
      "",
    );
    writeFileSync(path.join(tmpTarget, "package.json"), "{}");
    symlinkSync(
      path.join(REPO_ROOT, "node_modules"),
      path.join(tmpTarget, "node_modules"),
      "junction",
    );

    const bundlePath = path.join(tmpTarget, "public", "visca-play", "game.js");

    const missing = spawnSync(
      process.execPath,
      [BUNDLE_SCRIPT, "--check", tmpTarget],
      { encoding: "utf8" },
    );
    assert.notEqual(missing.status, 0);
    assert.equal(existsSync(path.join(tmpTarget, "public")), false);

    const unknown = spawnSync(
      process.execPath,
      [BUNDLE_SCRIPT, "--unknown-flag", tmpTarget],
      { encoding: "utf8" },
    );
    assert.notEqual(unknown.status, 0);
    assert.equal(existsSync(path.join(tmpTarget, "public")), false);

    const built = spawnSync(process.execPath, [BUNDLE_SCRIPT, tmpTarget], {
      encoding: "utf8",
    });
    assert.equal(built.status, 0, built.stderr);
    const expectedBytes = readFileSync(bundlePath);
    const bundleText = expectedBytes.toString("utf8");
    const mtimeBefore = statSync(bundlePath).mtimeMs;

    assert.match(bundleText, /"visca-map"/);
    assert.match(bundleText, /data-action="walk"/);
    assert.doesNotMatch(bundleText, /visca-game/);
    assert.doesNotMatch(bundleText, /Visca Play startup failed/);
    assert.doesNotMatch(bundleText, /visca-photos/);
    assert.doesNotMatch(bundleText, /visca-exit/);
    assert.doesNotMatch(bundleText, /id="hud"/);
    assert.doesNotMatch(bundleText, /Collected sun tokens/);

    for (const { args, cwd } of [
      { args: [BUNDLE_SCRIPT, "--check", tmpTarget] },
      { args: [BUNDLE_SCRIPT, tmpTarget, "--check"] },
      { args: [BUNDLE_SCRIPT, "--check"], cwd: tmpTarget },
    ]) {
      const ok = spawnSync(process.execPath, args, { encoding: "utf8", cwd });
      assert.equal(ok.status, 0, ok.stderr);
      assert.equal(statSync(bundlePath).mtimeMs, mtimeBefore);
      assert.equal(readFileSync(bundlePath).equals(expectedBytes), true);
    }

    const mutated = Buffer.from(expectedBytes);
    mutated[mutated.length - 1] ^= 0x01;
    writeFileSync(bundlePath, mutated);
    const mutatedMtime = statSync(bundlePath).mtimeMs;

    const mismatch = spawnSync(
      process.execPath,
      [BUNDLE_SCRIPT, "--check", tmpTarget],
      { encoding: "utf8" },
    );
    assert.notEqual(mismatch.status, 0);
    assert.match(mismatch.stderr, /mismatch/i);
    assert.equal(statSync(bundlePath).mtimeMs, mutatedMtime);
    assert.equal(readFileSync(bundlePath).equals(mutated), true);
  } finally {
    rmSync(tmpTarget, { recursive: true, force: true });
  }
});
