/** Shared by vectors.test.mjs and coverage.mjs: the manifest, one suite run, the ICS rows. */

import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const CONF = join(here, "..");
export const VECTORS = join(CONF, "vectors");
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

