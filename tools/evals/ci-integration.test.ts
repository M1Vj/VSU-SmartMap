import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const { load: parseYaml } = createRequire(import.meta.url)("js-yaml");
const packageJsonUrl = new URL("../../package.json", import.meta.url);
const evalScriptPath = fileURLToPath(new URL("./run-chat-evals.mjs", import.meta.url));
const qualityWorkflowUrl = new URL(
  "../../.github/workflows/quality.yml",
  import.meta.url,
);

test("quality test lane runs the deterministic chat eval after tests", async () => {
  const packageJson = JSON.parse(await readFile(packageJsonUrl, "utf8"));
  const { jobs } = parseYaml(await readFile(qualityWorkflowUrl, "utf8"));

  assert.equal(
    packageJson.scripts["eval:chat"],
    "node tools/evals/run-chat-evals.mjs",
  );

  assert.ok(jobs.app_tasks, "quality workflow must define the app task matrix");
  assert.ok(jobs.app_tasks.strategy.matrix.task.includes("test"));
  assert.ok(jobs.app_tasks.steps.some(
    (step: { if?: string; run?: string }) =>
      step.if === "matrix.task == 'test'" && step.run === "npm test && npm run eval:chat",
  ), "test lane must run the chat eval after tests pass");
});

test("run-chat-evals executes both Stage 1 golden dataset and Stage 2 production pipeline checks", async () => {
  const { stdout } = await execFileAsync(process.execPath, [evalScriptPath], {
    cwd: fileURLToPath(new URL("../..", import.meta.url)),
  });
  const report = JSON.parse(stdout);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.summary.p0Failures, 0);
  assert.ok(report.summary.total >= 12);
  assert.equal(report.pipelineStage?.name, "production_pipeline");
  assert.equal(report.pipelineStage?.summary.p0Failures, 0);
  assert.ok(report.pipelineStage?.summary.passed >= 8);
});
