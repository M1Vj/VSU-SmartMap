import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  collectTestFiles,
  toNodeTestArgument,
} from "./test-file-discovery.mjs";

const TEST_ROOTS = ["app", "components", "hooks", "lib", "tools"];
const EXPLICIT_APP_TESTS = ["proxy.test.ts", "public/sw.test.ts"];
const TOOL_MJS_TESTS = [
  "tools/map-attribution.test.mjs",
  "tools/version-consistency.test.mjs",
  "tools/visca-ci.test.mjs",
];
const VISCA_TEST_DIR = "visca/visca-play";
const VISCA_TEST_FILE_PATTERN = /\.test\.mjs$/;
const MAX_VISCA_TEST_CONCURRENCY = 2;
const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const VALUE_FLAGS = new Set([
  "-C",
  "--conditions",
  "--env-file",
  "--env-file-if-exists",
  "--experimental-loader",
  "--experimental-test-isolation",
  "--experimental-test-tag-filter",
  "--import",
  "--inspect-port",
  "--loader",
  "-r",
  "--redirect-warnings",
  "--require",
  "--test-concurrency",
  "--test-coverage-branches",
  "--test-coverage-exclude",
  "--test-coverage-functions",
  "--test-coverage-include",
  "--test-coverage-lines",
  "--test-global-setup",
  "--test-isolation",
  "--test-name-pattern",
  "--test-random-seed",
  "--test-reporter",
  "--test-reporter-destination",
  "--test-rerun-failures",
  "--test-shard",
  "--test-skip-pattern",
  "--test-timeout",
  "--watch-kill-signal",
  "--watch-path",
]);

export function resolveViscaTestConcurrency(
  parallelism = availableParallelism(),
) {
  return Math.max(1, Math.min(MAX_VISCA_TEST_CONCURRENCY, parallelism));
}

export async function collectViscaTestFiles(directory = VISCA_TEST_DIR) {
  const entries = await readdir(directory, { withFileTypes: true });
  return entries
    .filter(
      (entry) => entry.isFile() && VISCA_TEST_FILE_PATTERN.test(entry.name),
    )
    .map((entry) => path.join(directory, entry.name))
    .sort();
}

export function parseExtraArgs(extraArgs = []) {
  const nodeFlags = [];
  const explicitFiles = [];
  let hasExplicitConcurrency = false;
  let onlyFiles = false;

  for (let i = 0; i < extraArgs.length; i += 1) {
    const arg = extraArgs[i];
    if (onlyFiles) {
      explicitFiles.push(arg);
      continue;
    }
    if (arg === "--") {
      onlyFiles = true;
      continue;
    }
    if (arg.startsWith("-") && arg !== "-") {
      if (
        arg === "--test-concurrency" ||
        arg.startsWith("--test-concurrency=")
      ) {
        hasExplicitConcurrency = true;
      }
      nodeFlags.push(arg);
      if (
        !arg.includes("=") &&
        VALUE_FLAGS.has(arg) &&
        i + 1 < extraArgs.length
      ) {
        i += 1;
        nodeFlags.push(extraArgs[i]);
      }
      continue;
    }
    explicitFiles.push(arg);
  }

  return { nodeFlags, explicitFiles, hasExplicitConcurrency };
}

function isViscaTestTarget(target, repoRoot = REPO_ROOT) {
  if (/\.tsx?$/i.test(target)) {
    return false;
  }
  const viscaDir = path.resolve(repoRoot, VISCA_TEST_DIR);
  const resolved = path.resolve(repoRoot, target);
  const relative = path.relative(viscaDir, resolved);
  return (
    relative === "" ||
    (!relative.startsWith("..") && !path.isAbsolute(relative))
  );
}

function appendTestTargets(args, targets, nodeMajorVersion) {
  const escaped = targets.map((filePath) =>
    toNodeTestArgument(filePath, nodeMajorVersion),
  );
  if (escaped.some((target) => target.startsWith("-"))) {
    return [...args, "--", ...escaped];
  }
  return [...args, ...escaped];
}

export function buildTestPhases({
  appTestFiles = [],
  viscaTestFiles = [],
  nodeMajorVersion,
  extraArgs = [],
  repoRoot = REPO_ROOT,
  viscaConcurrency = resolveViscaTestConcurrency(),
}) {
  const { nodeFlags, explicitFiles, hasExplicitConcurrency } =
    parseExtraArgs(extraArgs);

  const buildAppPhase = (targets) => ({
    name: "app",
    args: appendTestTargets(
      [
        "--experimental-test-module-mocks",
        "--import",
        "tsx",
        "--test",
        ...nodeFlags,
      ],
      targets,
      nodeMajorVersion,
    ),
  });

  const buildViscaPhase = (targets) => ({
    name: "visca-play",
    args: appendTestTargets(
      [
        "--test",
        ...(hasExplicitConcurrency
          ? []
          : [`--test-concurrency=${viscaConcurrency}`]),
        ...nodeFlags,
      ],
      targets,
      nodeMajorVersion,
    ),
  });

  if (explicitFiles.length > 0) {
    const explicitAppFiles = [];
    const explicitViscaFiles = [];
    for (const target of explicitFiles) {
      if (isViscaTestTarget(target, repoRoot)) {
        explicitViscaFiles.push(target);
      } else {
        explicitAppFiles.push(target);
      }
    }

    const phases = [];
    if (explicitAppFiles.length > 0) {
      phases.push(buildAppPhase(explicitAppFiles));
    }
    if (explicitViscaFiles.length > 0) {
      phases.push(buildViscaPhase(explicitViscaFiles));
    }
    return phases;
  }

  return [
    buildAppPhase([
      ...new Set([...appTestFiles, ...EXPLICIT_APP_TESTS, ...TOOL_MJS_TESTS]),
    ]),
    buildViscaPhase(viscaTestFiles),
    {
      name: "visca-play-bundle",
      args: [
        path.join(repoRoot, "visca", "visca-play", "bundle-smartmap.mjs"),
        "--check",
        repoRoot,
      ],
    },
  ];
}

function runNodePhase(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code, signal) => resolve({ code, signal }));
  });
}

async function main() {
  const nodeMajorVersion = Number.parseInt(process.versions.node, 10);
  const extraArgs = process.argv.slice(2);
  const { explicitFiles } = parseExtraArgs(extraArgs);

  let appTestFiles = [];
  let viscaTestFiles = [];
  if (explicitFiles.length === 0) {
    const [appTestLists, discoveredViscaTests] = await Promise.all([
      Promise.all(TEST_ROOTS.map(collectTestFiles)),
      collectViscaTestFiles(),
    ]);
    appTestFiles = appTestLists.flat().sort();
    viscaTestFiles = discoveredViscaTests;

    if (appTestFiles.length === 0) {
      console.error("No test files found.");
      process.exit(1);
    }
    if (viscaTestFiles.length === 0) {
      console.error("No Visca Play test files found.");
      process.exit(1);
    }
  }

  const phases = buildTestPhases({
    appTestFiles,
    viscaTestFiles,
    nodeMajorVersion,
    extraArgs,
  });

  for (const phase of phases) {
    let result;
    try {
      result = await runNodePhase(phase.args);
    } catch (error) {
      console.error(`Unable to start the ${phase.name} test runner:`, error);
      process.exit(1);
    }
    if (result.signal) {
      process.kill(process.pid, result.signal);
      return;
    }
    if ((result.code ?? 1) !== 0) {
      process.exit(result.code ?? 1);
    }
  }
}

const isDirectExecution =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  await main();
}
