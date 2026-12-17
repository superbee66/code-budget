// test/is-main-module.test.mjs — branch coverage for the main-module guard.

import { pass, fail, finish } from "./helpers.mjs";
import { isMainModule } from "../is-main-module.mjs";
import { pathToFileURL, fileURLToPath } from "url";
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

// ── 1. This file IS the process entry (fast path) ─────────────────────
if (isMainModule(import.meta.url) === true) pass("the running entry module reports true");
else fail("the running entry module did not report true");

// ── 2. Non-file: URL schemes are not programmer errors → false ────────
if (isMainModule("data:text/javascript,") === false) pass("non-file scheme returns false");
else fail("non-file scheme did not return false");

// ── 3. Malformed file: URL → false ────────────────────────────────────
if (isMainModule("file:bad url") === false) pass("malformed file: URL returns false");
else fail("malformed file: URL did not return false");

// ── 4. Filesystem paths and bad types throw loudly ────────────────────
for (const bad of [42, "", "/tmp/x.mjs", "C:\\x.mjs", "C:repo\\x.mjs"]) {
  let threw = false;
  try {
    isMainModule(bad);
  } catch (e) {
    threw = e instanceof TypeError;
  }
  if (threw) pass(`isMainModule(${JSON.stringify(bad)}) throws TypeError`);
  else fail(`isMainModule(${JSON.stringify(bad)}) did not throw TypeError`);
}

// ── 5. A different file is not main ───────────────────────────────────
const other = pathToFileURL(fileURLToPath(new URL("./helpers.mjs", import.meta.url))).href;
if (isMainModule(other) === false) pass("a different file reports false");
else fail("a different file reported true");

// ── 6. No argv[1] (node -e / REPL / worker) → false ───────────────────
{
  const saved = process.argv[1];
  process.argv[1] = undefined;
  const r = isMainModule(import.meta.url);
  process.argv[1] = saved;
  if (r === false) pass("no argv[1] returns false");
  else fail("no argv[1] did not return false");
}

// ── 7. Unresolvable argv[1] → false ───────────────────────────────────
{
  const saved = process.argv[1];
  process.argv[1] = path.join(os.tmpdir(), "cb-does-not-exist-xyz.mjs");
  const r = isMainModule(import.meta.url);
  process.argv[1] = saved;
  if (r === false) pass("unresolvable argv[1] returns false");
  else fail("unresolvable argv[1] did not return false");
}

// ── 8. Symlinked entry: argv[1] is the link, import.meta.url the target ─
{
  const td = fs.mkdtempSync(path.join(os.tmpdir(), "cb-main-"));
  const real = path.join(td, "real.mjs");
  const helper = pathToFileURL(fileURLToPath(new URL("../is-main-module.mjs", import.meta.url))).href;
  fs.writeFileSync(real, `import { isMainModule } from "${helper}";\nconsole.log(isMainModule(import.meta.url));`);
  const link = path.join(td, "link.mjs");
  fs.symlinkSync(real, link);
  const out = execFileSync(process.execPath, [link], { encoding: "utf8" }).trim();
  if (out === "true") pass("an entry reached through a symlink reports true");
  else fail(`symlinked entry reported ${out}`);
  fs.rmSync(td, { recursive: true, force: true });
}

finish();
