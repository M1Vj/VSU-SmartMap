import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const packageJsonUrl = new URL("../../package.json", import.meta.url);
const evalScriptPath = fileURLToPath(new URL("./run-chat-evals.mjs", import.meta.url));
const qualityWorkflowUrl = new URL(
  "../../.github/workflows/quality.yml",
  import.meta.url,
);

test("quality app job runs the deterministic chat eval after tests and before build", async () => {
  const packageJson = JSON.parse(await readFile(packageJsonUrl, "utf8"));
  const workflow = await readFile(qualityWorkflowUrl, "utf8");

  assert.equal(
    packageJson.scripts["eval:chat"],
    "node tools/evals/run-chat-evals.mjs",
  );

  const testStep = workflow.indexOf("- run: npm test");
  const evalStep = workflow.indexOf("- run: npm run eval:chat");
  const buildStep = workflow.indexOf("- run: npm run build");

  assert.ok(testStep >= 0, "quality workflow must run tests");
  assert.ok(evalStep > testStep, "chat eval must run after tests");
  assert.ok(buildStep > evalStep, "chat eval must run before build");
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
