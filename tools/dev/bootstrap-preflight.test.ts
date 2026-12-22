import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

const key = "NEXT_PUBLIC_SUPABASE_URL=";
const local = key + "http://localhost:57321";
const hosted = key + "https://example.invalid:57321";
const script = JSON.parse(readFileSync("package.json", "utf8")).scripts["dev:bootstrap"];
const envDirectory = Symbol("directory");
const dotenvRoot = dirname(createRequire(import.meta.url).resolve("dotenv/package.json"));
const refusal = "Cannot bootstrap: check that .env.local is readable and NEXT_PUBLIC_SUPABASE_URL " +
  "points to local Supabase on port 57321. This command did not start or reset the local database.";

// Use the actual entry point, never the real database commands or seeder.
function runFixture(envFile: string | null | typeof envDirectory, fail = "") {
  const safeSteps = new Set([
    "node tools/dev/bootstrap-preflight.mjs", "npm run db:start",
    "npm run db:reset", "node tools/dev/bootstrap-local.mjs",
  ]);
  for (const step of script.split(" && ")) assert.ok(safeSteps.has(step));
  const root = mkdtempSync(join(tmpdir(), "smartmap-preflight-"));
  try {
    const tools = join(root, "tools/dev");
    mkdirSync(tools, { recursive: true });
    cpSync(dotenvRoot, join(root, "node_modules/dotenv"), { recursive: true });
    for (const file of ["bootstrap-preflight.mjs", "bootstrap-env.mjs", "local-supabase.mjs"]) {
      copyFileSync(join("tools/dev", file), join(tools, file));
    }
    writeFileSync(join(root, "package.json"), JSON.stringify({
      private: true,
      scripts: {
        "dev:bootstrap": script,
        "db:start": "node mark.mjs start",
        "db:reset": "node mark.mjs reset",
      },
    }));
    writeFileSync(join(root, "mark.mjs"), [
      'import { appendFileSync } from "node:fs";',
      'const step = process.argv[2] || "seed";',
      'appendFileSync("steps", step + "\\n");',
      'if (step === process.env.FAIL_STEP) process.exitCode = 1;',
    ].join("\n"));
    copyFileSync(join(root, "mark.mjs"), join(tools, "bootstrap-local.mjs"));
    const envPath = join(root, ".env.local");
    if (envFile === envDirectory) mkdirSync(envPath);
    else if (envFile !== null) writeFileSync(envPath, envFile);
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "test", HOME: root, USERPROFILE: root, npm_config_offline: "true",
      npm_config_update_notifier: "false", FAIL_STEP: fail,
    };
    for (const name of ["PATH", "SystemRoot"]) {
      const value = process.env[name];
      if (value !== undefined) env[name] = value;
    }
    const result = spawnSync("npm run dev:bootstrap", [], {
      shell: true, cwd: root, encoding: "utf8", timeout: 30_000, env,
    });
    assert.ifError(result.error);
    assert.doesNotMatch(result.stdout + result.stderr, /example\.invalid/);
    if (envFile === envDirectory) assert.deepEqual(readdirSync(envPath), []);
    else assert.equal(existsSync(envPath) ? readFileSync(envPath, "utf8") : null, envFile);
    const steps = join(root, "steps");
    return {
      status: result.status,
      diagnostic: result.stderr.split(/\r?\n/).find((line) => line.startsWith("Cannot bootstrap:")) ?? null,
      markers: existsSync(steps) ? readFileSync(steps, "utf8").trim().split("\n") : [],
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("an unusable .env.local stops bootstrap before any stack command", () => {
  const inputs: Array<string | typeof envDirectory> = [hosted, "OTHER=fixture", key + "bad-url",
    key + "http://127.0.0.1:54321", local + "\n" + hosted];
  const urlName = key.slice(0, -1);
  // Treat every supported spelling as the same setting and refuse indirection.
  inputs.push(
    local + "\nexport " + hosted,
    local + "\n  " + urlName + " = https://example.invalid:57321",
    local + "\r" + urlName + ": https://example.invalid:57321",
    key + "$OTHER_URL\nOTHER_URL=http://localhost:57321",
    key + '"http://localhost:57321/${SYNTHETIC_SUFFIX}"',
    key + "`https://example.invalid:57321`",
    'UNRELATED="first line\n' + local + '\nlast line"\n' + hosted,
  );
  if (process.platform === "linux") inputs.push(envDirectory);
  for (const input of inputs) {
    assert.deepEqual(runFixture(input), { status: 1, diagnostic: refusal, markers: [] });
  }
});

test("absent and accepted files keep the launch order and last-key-wins parsing", () => {
  for (const input of [null, local, key + '"http://127.0.0.1:57321"',
    hosted + "\r\n" + key + "'http://[::1]:57321'\r\n",
    "UNRELATED=\nDISPLAY_NAME=\"Dev work\"\nexport " + key + "\"http://localhost:57321\" # loopback",
    hosted + "\n  " + key.slice(0, -1) + " = http://127.0.0.1:57321",
    hosted + "\r" + key.slice(0, -1) + ": http://127.0.0.1:57321",
    "DISPLAY_NAME=\x22multi\nline\x22\n" + key + "`http://localhost:57321`"]) {
    assert.deepEqual(runFixture(input), { status: 0, diagnostic: null, markers: ["start", "reset", "seed"] });
  }
});

test("a failed lifecycle step still stops the remaining commands", () => {
  assert.deepEqual(runFixture(local, "start"), { status: 1, diagnostic: null, markers: ["start"] });
  assert.deepEqual(runFixture(local, "reset"), { status: 1, diagnostic: null, markers: ["start", "reset"] });
});
