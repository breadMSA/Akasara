#!/usr/bin/env node
/**
 * Writes spec/conformance/COVERAGE.md: one row per requirement identifier in
 * ASE-0.1.md, saying who decides it and what evidence exists that the decision
 * can go both ways.
 *
 * Usage:  node spec/conformance/test/coverage.mjs [--check]
 *
 * Every column is derived, none typed by hand:
 *   clause ids      every **R-x.y** in ASE-0.1.md (the §10 threat table included)
 *   level           the ICS Status column
 *   checked by      the ICS "Checked by" column
 *   check.mjs       pass/fail/warn calls in check.mjs naming the id, by function and line
 *   good / bad      vectors/manifest.json, each vector re-run now: good = exit 0 with a
 *                   PASS for the id; bad = the id is in the failing set ("alone" when it is
 *                   the only one)
 *   implementations implementations.json (test/run-implementations.mjs), as observed
 *   app tests       test titles in apps/ that name the id
 * --check exits 1 if the file on disk differs from what would be written.
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { manifest, runVector, icsRows } from "./lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CONF = join(here, "..");
const SPEC = join(CONF, "..");
const ROOT = join(SPEC, "..");
const OUT = join(CONF, "COVERAGE.md");

// ------------------------------------------------------------------ clauses
const specText = readFileSync(join(SPEC, "ASE-0.1.md"), "utf8");
const byNum = (a, b) => {
  const pa = a.slice(2).split(".").map(Number), pb = b.slice(2).split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? -1) - (pb[i] ?? -1);
    if (d) return d;
  }
  return 0;
};
const clauses = [...new Set([...specText.matchAll(/\*\*(R-\d+(?:\.\d+)+)/g)].map((m) => m[1]))].sort(byNum);

const ics = new Map(icsRows().map((r) => [r.id, r]));

// ------------------------------------------------------------------ check.mjs
const checkSrc = readFileSync(join(CONF, "check.mjs"), "utf8").split("\n");
const calls = new Map(); // id -> [{kind, line, fn}]
let fn = "(top level)";
checkSrc.forEach((line, i) => {
  const f = line.match(/^function (\w+)\(/);
  if (f) fn = f[1];
  for (const m of line.matchAll(/\b(pass|fail|warn)\("(R-[0-9.]+)"/g)) {
    if (!calls.has(m[2])) calls.set(m[2], []);
    calls.get(m[2]).push({ kind: m[1], line: i + 1, fn });
  }
});

function checkCell(id) {
  const c = calls.get(id);
  if (!c) return null;
  const fns = [...new Set(c.map((x) => x.fn))];
  const kinds = ["fail", "warn", "pass"].map((k) => {
    const lines = c.filter((x) => x.kind === k).map((x) => x.line);
    return lines.length ? `${k} L${lines.join(",")}` : null;
  }).filter(Boolean).join("; ");
  const failable = c.some((x) => x.kind === "fail");
  return `${failable ? "yes" : "**warn only**"} — \`${fns.join("`, `")}\` (${kinds})`;
}

// ------------------------------------------------------------------ vectors
const runs = manifest.vectors.map((v) => ({ v, r: runVector(v) }));
for (const { v, r } of runs) {
  if (r.code !== v.exit || r.fails.join() !== [...v.fails].sort().join()) {
    console.error(`vector ${v.id} does not match its manifest entry; run test/vectors.test.mjs first`);
    process.exit(1);
  }
}
const goodFor = (id) => runs.filter(({ v, r }) => v.exit === 0 && r.passes.includes(id)).map(({ v }) => v.id);
const badFor = (id) => runs.filter(({ v }) => v.fails.includes(id))
  .map(({ v }) => (v.fails.length === 1 ? `**${v.id}** (alone)` : v.id));

// ------------------------------------------------------------------ implementations
const implPath = join(CONF, "implementations.json");
const impl = existsSync(implPath) ? JSON.parse(readFileSync(implPath, "utf8")) : { runs: [] };
const shortName = (n) => n.replace(/\s*\(.*\)$/, "").replace(/^(\w+).*/, "$1");
function implCell(id) {
  const hits = [];
  for (const r of impl.runs.filter((x) => x.ran)) {
    const k = r.fail.includes(id) ? "FAIL" : r.warn.includes(id) ? "WARN" : r.pass.includes(id) ? "PASS" : null;
    if (k) hits.push(`${r.name.replace(/ \(/, ": ").replace(/\)$/, "")} ${k}`);
  }
  return hits.length ? hits.join("<br>") : null;
}

// ------------------------------------------------------------------ app tests
const appTests = [
  ["gate", "apps/gate/test/artifacts.test.mjs", /test\("([^"]+)"/g],
  ["gate", "apps/gate/test/bridge.test.mjs", /test\("([^"]+)"/g],
  ["gate", "apps/gate/test/cue.test.mjs", /test\("([^"]+)"/g],
  ["replay", "apps/replay/test_replay.py", /@test\("([^"]+)"\)/g],
  ["brainflow", "apps/brainflow/test_producer.py", /@test\("([^"]+)"\)/g],
  ["conformance", "spec/conformance/test/abf-cross.test.mjs", /test(?:\.todo)?\("([^"]+)"/g],
];
const named = new Map();
for (const [app, path, re] of appTests) {
  if (!existsSync(join(ROOT, path))) continue;
  for (const m of readFileSync(join(ROOT, path), "utf8").matchAll(re)) {
    const title = m[1];
    for (const id of title.match(/R-\d+(?:\.\d+)+|\b10\.[347]\b/g) ?? []) {
      const rid = id.startsWith("R-") ? id : `R-${id}`;
      // "10.3:" in replay titles is a §10.x section, not R-10.x; keep only R- ids.
      if (!id.startsWith("R-")) continue;
      if (!named.has(rid)) named.set(rid, new Set());
      named.get(rid).add(app);
    }
  }
}

// ------------------------------------------------------------------ rows
function na(row) {
  const by = row?.checkedBy ?? "";
  if (by === "—") return "n/a — informative";
  if (by.startsWith("declaration")) return "n/a — declaration";
  if (by.startsWith("inspection")) return "n/a — inspection";
  return "none";
}

const SPECIAL = {
  "R-11.1": {
    check: "yes — the verdict itself: exit 0 iff no FAIL; 1 on a Core FAIL; 3 on a profile FAIL alone",
    good: "every vector with no FAIL exits 0 (asserted)",
    bad: "every vector with a Core FAIL exits 1, a profile FAIL alone exits 3 (asserted); no check of its own to fail alone",
    impl: () => impl.runs.filter((x) => x.ran).map((x) => `${x.name.replace(/ \(/, ": ").replace(/\)$/, "")}: ${x.verdict.split(" —")[0]}`).join("<br>"),
  },
  "R-8.1": {
    check: "n/a — binds the editor. The suite honours it: a failing akasara.align.v1 is reported beside the Core verdict (exit 3), never inside it",
  },
  "R-10.6": {
    check: "n/a — inspection. The BLE-only warning that used to carry this id is the non-normative §10 bandwidth note and is now reported as §10",
  },
};

const rows = clauses.map((id) => {
  const r = ics.get(id);
  const sp = SPECIAL[id] ?? {};
  const good = goodFor(id);
  const bad = badFor(id);
  const fallback = na(r);
  const suiteRow = (r?.checkedBy ?? "").startsWith("suite");
  return {
    id,
    level: r?.status || "not in ICS",
    by: r?.checkedBy || "not in ICS",
    check: (sp.check?.replace("{L}", (calls.get(id) ?? []).map((x) => x.line).join(","))) ?? checkCell(id) ?? (suiteRow ? "**NOT CHECKED** although ICS says suite" : `not checked — ${fallback.replace("n/a — ", "")}`),
    good: good.length ? good.join(", ") : (sp.good ?? (calls.has(id) ? "none passes it" : fallback)),
    bad: sp.bad ?? (bad.length ? bad.join(", ") : (calls.get(id)?.some((x) => x.kind === "fail") ? "**none**" : fallback)),
    impl: (sp.impl ? sp.impl() : implCell(id)) ?? (calls.has(id) ? "not reported by any run" : fallback),
    tests: named.has(id) ? [...named.get(id)].join(", ") : "—",
  };
});

// ------------------------------------------------------------------ write
const esc = (s) => String(s).replace(/\|/g, "\\|");
const suiteRows = rows.filter((x) => x.by.startsWith("suite"));
const red = suiteRows.filter((x) => x.bad.includes("(alone)") || x.id === "R-11.1");
const notRun = impl.runs.filter((x) => !x.ran);

const md = `# ASE-0.1 conformance coverage

Generated by \`test/coverage.mjs\` — do not edit by hand. Re-run after changing
\`check.mjs\`, the vectors, or \`implementations.json\`.

A green suite run is only as meaningful as the checks that could have turned it
red. This table shows, for each of the **${clauses.length}** requirement identifiers in
\`ASE-0.1.md\`, whether the suite looks at it at all, which vector proves the
check fires, and what the reference implementations reported. Rows the ICS
marks *declaration* or *inspection* are undecidable from a descriptor and a
capture by construction (R-11.2); "n/a" there is the correct answer, not a gap.

- ICS rows decided wholly or partly by the suite: **${suiteRows.length}**. With a vector that
  fails that clause and nothing else (or, for R-11.1, the verdict itself): **${red.length}**.
- Vectors: ${manifest.vectors.length} in \`vectors/manifest.json\`, each re-run to build this file.
- Implementations: ${impl.runs.filter((x) => x.ran).length} runs observed against ASE-${impl.ase_version ?? "0.1"} on ${impl.date ?? "—"} (${impl.node ?? "—"}).
${notRun.map((x) => `  Not run: ${x.name} — ${x.reason}.`).join("\n")}

**Bold** bad vectors fail that clause alone. "warn only" means the check can
never turn the run red. Implementation entries are what \`check.mjs\` printed
for that run; an implementation not listed for a row produced no line for it.

| Clause | Level | ICS checked by | check.mjs | Good vector(s) | Bad vector(s) | Implementations (observed) | App tests naming it |
| --- | --- | --- | --- | --- | --- | --- | --- |
${rows.map((x) => `| ${x.id} | ${esc(x.level)} | ${esc(x.by)} | ${esc(x.check)} | ${esc(x.good)} | ${esc(x.bad)} | ${x.impl} | ${esc(x.tests)} |`).join("\n")}

Appendix A (\`quality\` per kind) has an ICS row of its own, checked by
${esc(ics.get("A")?.checkedBy ?? "—")}; the suite checks only the shape of \`quality\` (R-5.6).
`;

if (process.argv.includes("--check")) {
  const now = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
  if (now !== md) { console.error("COVERAGE.md is stale; run node spec/conformance/test/coverage.mjs"); process.exit(1); }
  console.log("COVERAGE.md is current");
} else {
  writeFileSync(OUT, md);
  console.log(`wrote ${OUT}: ${clauses.length} clauses, ${suiteRows.length} suite rows, ${red.length} with a red vector`);
}
