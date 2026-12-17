// test/gate.test.mjs — e2e tests for the gate CLI: run code-budget.mjs in a
// scratch git repo and assert on exit code + stderr. Covers the CLI tail,
// the file filters, the parse-failure semantics, and the ensureHook
// branches the unit test does not reach.

import { pass, fail, finish } from "./helpers.mjs";
import { execFileSync, spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { ensureHook } from "../code-budget.mjs";

const cli = fileURLToPath(new URL("../code-budget.mjs", import.meta.url));

const repo = () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), "cb-gate-"));
  execFileSync("git", ["init", "-q"], { cwd: td });
  execFileSync("git", ["config", "user.email", "t@t"], { cwd: td });
  execFileSync("git", ["config", "user.name", "t"], { cwd: td });
  return td;
};
const write = (td, p, s) => {
  fs.mkdirSync(path.dirname(path.join(td, p)), { recursive: true });
  fs.writeFileSync(path.join(td, p), s);
};
const commit = (td, ...files) => {
  for (const f of files) execFileSync("git", ["add", f], { cwd: td });
  execFileSync("git", ["commit", "-qm", "x"], { cwd: td });
};
const stage = (td, ...files) => {
  for (const f of files) execFileSync("git", ["add", f], { cwd: td });
};
const run = (td) => {
  const r = spawnSync(process.execPath, [cli], { cwd: td, encoding: "utf8" });
  return { code: r.status, err: r.stderr };
};

// ── 1. Growth is rejected with exit 1 ─────────────────────────────────
{
  const td = repo();
  write(td, "a.js", "const a = 1;");
  commit(td, "a.js");
  write(td, "a.js", "const a = 1;\nconst b = 2;");
  stage(td, "a.js");
  const r = run(td);
  if (r.code === 1 && r.err.includes("COMMIT REJECTED: +1"))
    pass("growth is rejected with exit 1 and the overage");
  else fail(`growth: expected exit 1 + "+1", got exit ${r.code}: ${r.err}`);
  fs.rmSync(td, { recursive: true, force: true });
}

// ── 2. Shrink passes ──────────────────────────────────────────────────
{
  const td = repo();
  write(td, "a.js", "const a = 1;\nconst b = 2;");
  commit(td, "a.js");
  write(td, "a.js", "const a = 1;");
  stage(td, "a.js");
  const r = run(td);
  if (r.code === 0) pass("shrink passes");
  else fail(`shrink: expected exit 0, got ${r.code}: ${r.err}`);
  fs.rmSync(td, { recursive: true, force: true });
}

// ── 3. Staged syntax error is rejected with exit 2 ────────────────────
{
  const td = repo();
  write(td, "a.js", "const a = 1;");
  commit(td, "a.js");
  write(td, "a.js", "if (");
  stage(td, "a.js");
  const r = run(td);
  if (r.code === 2 && r.err.includes("parses at HEAD but the staged version fails"))
    pass("staged syntax error is rejected with exit 2");
  else fail(`syntax: expected exit 2, got ${r.code}: ${r.err}`);
  fs.rmSync(td, { recursive: true, force: true });
}

// ── 4. One side unparseable: raw counting with a warning ──────────────
{
  const td = repo();
  write(td, "a.js", "const a = (\n"); // unparseable at HEAD
  commit(td, "a.js");
  write(td, "a.js", "const a = 1"); // parseable, raw count 0 = HEAD raw 0
  stage(td, "a.js");
  const r = run(td);
  if (r.code === 0 && r.err.includes("WARNING") && r.err.includes("raw counting"))
    pass("unparseable HEAD falls back to raw counting with a warning");
  else fail(`raw fallback: expected exit 0 + WARNING, got ${r.code}: ${r.err}`);
  fs.rmSync(td, { recursive: true, force: true });
}

// ── 5. Both sides unparseable: raw counting on both ───────────────────
{
  const td = repo();
  write(td, "a.js", "const a = (\n");
  commit(td, "a.js");
  write(td, "a.js", "const b = (\n");
  stage(td, "a.js");
  const r = run(td);
  if (r.code === 0 && r.err.includes("WARNING"))
    pass("both sides unparseable falls back to raw counting");
  else fail(`both unparseable: expected exit 0 + WARNING, got ${r.code}: ${r.err}`);
  fs.rmSync(td, { recursive: true, force: true });
}

// ── 6. Excluded files do not count: tests, generated, .d.ts, non-JS ───
{
  const td = repo();
  write(td, "a.js", "const a = 1;");
  commit(td, "a.js");
  write(td, "test/x.js", "const a = 1;\nconst b = 2;\nconst c = 3;");
  write(td, "generated/y.js", "const a = 1;\nconst b = 2;");
  write(td, "types.d.ts", "declare const a: number;\ndeclare const b: number;");
  write(td, "notes.md", "# not code");
  write(td, "p.py", "x = 1\ny = 2\n");
  stage(td, "test/x.js", "generated/y.js", "types.d.ts", "notes.md", "p.py");
  const r = run(td);
  if (r.code === 0) pass("test/, generated/, .d.ts, and non-JS files are excluded");
  else fail(`exclusions: expected exit 0, got ${r.code}: ${r.err}`);
  fs.rmSync(td, { recursive: true, force: true });
}

// ── 7. .ts files ARE counted ──────────────────────────────────────────
{
  const td = repo();
  write(td, "a.ts", "const a = 1;");
  commit(td, "a.ts");
  write(td, "a.ts", "const a = 1;\nconst b = 2;");
  stage(td, "a.ts");
  const r = run(td);
  if (r.code === 1) pass(".ts files are counted");
  else fail(`.ts: expected exit 1, got ${r.code}: ${r.err}`);
  fs.rmSync(td, { recursive: true, force: true });
}

// ── 8. ensureHook appends the gate line to an existing hook ───────────
{
  const td = repo();
  fs.mkdirSync(path.join(td, ".githooks"), { recursive: true });
  fs.writeFileSync(path.join(td, ".githooks", "pre-commit"), "#!/bin/sh\necho hi\n");
  ensureHook(td);
  const hk = fs.readFileSync(path.join(td, ".githooks", "pre-commit"), "utf8");
  if (hk.includes("echo hi") && hk.includes("npx code-budget"))
    pass("ensureHook appends the gate line to an existing hook");
  else fail(`ensureHook append: ${JSON.stringify(hk)}`);
  fs.rmSync(td, { recursive: true, force: true });
}

// ── 9. ensureHook respects an already-set core.hooksPath ──────────────
{
  const td = repo();
  execFileSync("git", ["config", "core.hooksPath", ".customhooks"], { cwd: td });
  ensureHook(td);
  const hk = path.join(td, ".customhooks", "pre-commit");
  if (
    fs.existsSync(hk) &&
    execFileSync("git", ["config", "core.hooksPath"], { cwd: td, encoding: "utf8" }).trim() === ".customhooks"
  )
    pass("ensureHook uses the existing core.hooksPath and does not reset it");
  else fail("ensureHook overwrote an existing core.hooksPath");
  fs.rmSync(td, { recursive: true, force: true });
}

finish();
