/**
 * Every vector turns the suite exactly the colour it claims to.
 *
 * Run:  node --test spec/conformance/test/*.test.mjs
 *
 * Zero dependencies. For each entry in vectors/manifest.json this runs
 * check.mjs and compares two things: the exit code, and the EXACT set of clause
 * ids reported as FAIL. An extra failure is as much a test failure as a missing
 * one — a bad vector that trips three clauses proves nothing about any of them.
 *
 * The second half is the point of the file: every row the ICS marks as decided
 * (wholly or partly) by the suite must have at least one vector that fails that
 * clause and nothing else. A check with no such vector has never been seen to
 * turn red, and a green run over it is not evidence of anything.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const CONF = join(here, "..");
const VECTORS = join(CONF, "vectors");
const CHECK = join(CONF, "check.mjs");
const ICS = join(CONF, "..", "ICS.md");

export const manifest = JSON.parse(readFileSync(join(VECTORS, "manifest.json"), "utf8"));

/** Run the suite on one manifest entry; return exit code and the FAIL id set. */
export function runVector(v) {
  const args = v.args.map((a) => (a.startsWith("--") ? a : join(VECTORS, a)));
  const r = spawnSync(process.execPath, [CHECK, ...args], { encoding: "utf8" });
  const lines = (r.stdout + r.stderr).split("\n");
  const ids = (mark) => [...new Set(lines
    .map((l) => l.match(new RegExp(`^\\s+${mark}\\s+(\\S+)`)))
    .filter(Boolean)
    .map((m) => m[1]))].sort();
  return { code: r.status, fails: ids("FAIL"), passes: ids("PASS"), warns: ids("WARN"), out: r.stdout + r.stderr };
}

/** ICS rows: id, status, checked-by. */
export function icsRows() {
  return readFileSync(ICS, "utf8").split("\n")
    .map((l) => l.match(/^\|\s*(R-[0-9.]+|A)\s*\|\s*([^|]*)\|[^|]*\|\s*([^|]*)\|/))
    .filter(Boolean)
    .map((m) => ({ id: m[1], status: m[2].trim(), checkedBy: m[3].trim() }));
}

const sorted = (a) => [...a].sort();

for (const v of manifest.vectors) {
  test(`${v.id}: exit ${v.exit}, fails exactly [${v.fails.join(", ")}]`, () => {
    const r = runVector(v);
    assert.equal(r.code, v.exit, `exit code\n${r.out}`);
    assert.deepEqual(r.fails, sorted(v.fails), `failing clause set\n${r.out}`);
  });
}

test("every file in vectors/ is accounted for in the manifest", () => {
  const used = new Set(manifest.vectors.flatMap((v) => v.args.filter((a) => !a.startsWith("--"))));
  const orphans = readdirSync(VECTORS)
    .filter((f) => f !== "manifest.json" && !used.has(f));
  assert.deepEqual(orphans, [], "a vector nobody runs is a claim nobody checks");
});

test("a vector marked single-clause breaks that clause and only that clause", () => {
  for (const v of manifest.vectors.filter((x) => x.single)) {
    assert.equal(v.violates.length, 1, `${v.id}: single-clause vector names ${v.violates.length} clauses`);
    assert.deepEqual(v.fails, v.violates, `${v.id}: expected failures differ from what it was built to break`);
  }
});

test("every ICS row the suite decides, wholly or in part, has a vector that fails it alone", () => {
  const suiteRows = icsRows().filter((r) => r.checkedBy.startsWith("suite"));
  assert.ok(suiteRows.length > 0, "no suite rows parsed out of ICS.md");
  const missing = suiteRows
    // R-11.1 is the verdict itself ("the reference suite passes"): it has no
    // check of its own, so no vector can fail it alone. Every bad vector's
    // exit code is its red vector, asserted below.
    .filter((r) => r.id !== "R-11.1")
    .filter((r) => !manifest.vectors.some((v) => v.fails.length === 1 && v.fails[0] === r.id));
  assert.deepEqual(missing.map((r) => r.id), [], "suite rows with no single-clause red vector");
});

test("R-11.1: every vector with a failing clause exits 1, and only those", () => {
  for (const v of manifest.vectors) {
    assert.equal(v.exit, v.fails.length ? 1 : 0, `${v.id}: exit code and failing set disagree`);
  }
});
