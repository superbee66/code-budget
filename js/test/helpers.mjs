// Minimal assertion counters — no framework, runs on a bare Node install.
let passed = 0;
let failed = 0;

export function pass(msg) {
  console.log(`  ✅ ${msg}`);
  passed++;
}

export function fail(msg) {
  console.log(`  ❌ ${msg}`);
  failed++;
}

export function finish() {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
