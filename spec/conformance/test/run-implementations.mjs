#!/usr/bin/env node
/**
 * Runs the three reference implementations through check.mjs and records what
 * the suite said, clause by clause, in implementations.json. COVERAGE.md reads
 * that file for its "exercised by" column, so the column says what was
 * observed on this run and nothing else.
 *
 * Usage:
 *   node spec/conformance/test/run-implementations.mjs \
 *        [--pdeeg-root <ds007822>] [--db5-root <ninapro db5>] [--te2-root <things-eeg2>]
 *
 * gate       index.html's pure module lifted and executed (as its own tests do):
 *            a T1-only capture and a mixed T1+T0 capture, both with the
 *            loopback bridge declared.
 * brainflow  producer.py on BrainFlow's SYNTHETIC_BOARD, --kind eeg and semg.
 *            Skipped, with the reason recorded, if brainflow will not import.
 * replay     replay.py on the public datasets supplied, falling back to the matching
 *            synthetic loader fixtures under --synthetic-root when omitted.
 */

import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { selftestInput } from "../selftest.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CONF = join(here, "..");
const ROOT = join(CONF, "..", "..");
const CHECK = join(CONF, "check.mjs");
const OUT = join(CONF, "implementations.json");

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };

function suite(capPath, framesPath, stPath) {
  const r = spawnSync(process.execPath, [CHECK, "--version", "0.2", capPath, framesPath, ...(stPath ? [stPath] : [])], { encoding: "utf8" });
  if (r.error) throw r.error;
  const lines = r.stdout.split("\n");
  const ids = (mark) => [...new Set(lines.map((l) => l.match(new RegExp(`^\\s+${mark}\\s+(\\S+)`))).filter(Boolean).map((m) => m[1]))].sort();
  return {
    exit: r.status,
    verdict: (lines.find((l) => /CONFORMANT —/.test(l)) ?? r.stderr.trim()).trim(),
    pass: ids("PASS"), fail: ids("FAIL"), warn: ids("WARN"),
    ...(lines.find(l => /kbps of captured T1 JSON/.test(l)) && {
      json_kbps: Number(lines.find(l => /kbps of captured T1 JSON/.test(l)).match(/([\d.]+) kbps/)[1]),
    }),
    ...(lines.find(l => /live ABF .* fits/.test(l)) && {
      abf_kbps: Number(lines.find(l => /live ABF .* fits/.test(l)).match(/([\d.]+) kbps/)[1]),
    }),
  };
}

function write(dir, cap, frames, selftest) {
  writeFileSync(join(dir, "capability.json"), JSON.stringify(cap, null, 2));
  writeFileSync(join(dir, "frames.jsonl"), frames.map((f) => JSON.stringify(f)).join("\n") + "\n");
  writeFileSync(join(dir, "selftest.json"), JSON.stringify(selftest));
  return [join(dir, "capability.json"), join(dir, "frames.jsonl"), join(dir, "selftest.json")];
}

// ------------------------------------------------------------------ gate
function gate() {
  const html = readFileSync(join(ROOT, "apps", "gate", "index.html"), "utf8");
  const START = "const DURATION_S = 2.0;", END = 'const BUILD = "0.1.0";';
  const a = html.indexOf(START), b = html.indexOf(END);
  if (a < 0 || b < a) return [{ name: "gate", ran: false, reason: "pure region of index.html not found" }];
  const app = new Function(`${html.slice(a, b + END.length)}\nreturn {selftestInput,t1Transform,runSelftest,buildCapability,recognise};`)();
  const state = { sourceKind: "sim", donCount: 3, measuredRate: 99.4, bridgeUri: "ws://127.0.0.1:8765" };
  const cap = app.buildCapability(state);
  const st = app.runSelftest(cap.signal.sample_rate_hz);
  const runs = [];

  // T1 only: the self-test input, windowed, through the production transform.
  {
    const input = selftestInput(cap.signal.channels, cap.signal.sample_rate_hz);
    const n = 40, per = Math.floor(input[0].length / n), frames = [];
    for (let i = 0; i < n; i++) {
      frames.push({
        tier: "t1", t_mono_ns: (i + 1) * cap.t1.stride_ms * 1e6,
        t_wall_ms: 1785000000000 + i * cap.t1.stride_ms, session_id: "s-impl0001", seq: i,
        feature_space: cap.t1.feature_space,
        values: app.t1Transform(input.map((row) => row.slice(i * per, (i + 1) * per))).map((v) => Number(v.toFixed(6))),
        quality: new Array(cap.signal.channels).fill(0.97),
      });
    }
    const dir = mkdtempSync(join(tmpdir(), "impl-gate-"));
    runs.push({ name: "gate (simulated IMU, T1, bridge declared)", ran: true, source: "synthetic: ase.selftest.v1 input through t1Transform", ...suite(...write(dir, cap, frames, st)) });
  }
  // T1 + T0: still -> move -> still, through the app's own recogniser.
  {
    const rec = { seq: 0, moving: false, startNs: 0, shortRuns: 0 };
    const records = [];
    [...Array(6).fill(0.005), ...Array(10).fill(0.35), ...Array(6).fill(0.005)].forEach((rms, i) => {
      const values = [];
      for (let c = 0; c < cap.signal.channels; c++) values.push(rms, rms / 2);
      const frame = {
        tier: "t1", t_mono_ns: (i + 1) * cap.t1.stride_ms * 1e6, t_wall_ms: 1785000000000 + i * cap.t1.stride_ms,
        session_id: "s-impl0002", seq: i, feature_space: cap.t1.feature_space, values,
        quality: new Array(cap.signal.channels).fill(0.97),
      };
      records.push(frame, ...app.recognise(rec, frame));
    });
    const dir = mkdtempSync(join(tmpdir(), "impl-gate-t0-"));
    runs.push({ name: "gate (simulated IMU, T1+T0, bridge declared)", ran: true, source: "synthetic still/move/still trace through recognise()", ...suite(...write(dir, cap, records, st)) });
  }
  return runs;
}

// ------------------------------------------------------------------ python
function python(args, cwd) {
  return spawnSync(process.env.PYTHON ?? (process.platform === "win32" ? "python" : "python3"), args, { cwd, encoding: "utf8", timeout: 900_000 });
}

function brainflow() {
  const probe = python(["-c", "import brainflow, numpy, scipy; print(brainflow.__version__ if hasattr(brainflow,'__version__') else 'unknown')"]);
  if (probe.status !== 0) {
    return [{ name: "brainflow", ran: false, reason: `brainflow/numpy/scipy not importable: ${probe.stderr.trim().split("\n").pop()}` }];
  }
  const runs = [];
  for (const kind of ["eeg", "semg"]) {
    const dir = mkdtempSync(join(tmpdir(), `impl-bf-${kind}-`));
    const r = python(["producer.py", "--board", "SYNTHETIC_BOARD", "--kind", kind, "--seconds", "20", "--out", dir], join(ROOT, "apps", "brainflow"));
    if (r.status !== 0) { runs.push({ name: `brainflow ${kind}`, ran: false, reason: r.stderr.trim().split("\n").pop() }); continue; }
    runs.push({ name: `brainflow (SYNTHETIC_BOARD, ${kind})`, ran: true, source: "BrainFlow synthetic board, no hardware",
                ...suite(join(dir, "capability.json"), join(dir, "frames.jsonl"), join(dir, "selftest.json")) });
  }
  return runs;
}

function replay() {
  const fixtures = opt("--synthetic-root");
  const db5Archive = opt("--db5-recovered-root");
  const sets = [
    ["pdeeg", opt("--pdeeg-root"), "sub-G01S01", "sub-synthetic", "ds007822 (OpenNeuro)"],
    ["db5", opt("--db5-root") ?? db5Archive, "s1", "s1", "Ninapro DB5"],
    ["thingseeg2", opt("--te2-root"), "sub-01", "sub-synthetic", "THINGS-EEG2", "bandpower"],
    ["thingseeg2", opt("--te2-root"), "sub-01", "sub-synthetic", "THINGS-EEG2", "evoked"],
  ];
  return sets.map(([ds, realRoot, realSubject, fixtureSubject, label, space]) => {
    const root = realRoot ?? fixtures;
    const subject = realRoot ? realSubject : fixtureSubject;
    const name = `replay (${ds} ${subject}${space ? " " + space : ""})`;
    if (!root) return { name, ran: false, reason: "no dataset root or synthetic root supplied" };
    const dir = mkdtempSync(join(tmpdir(), `impl-replay-${ds}-`));
    const source = ds === "db5" && realRoot && realRoot === db5Archive
      ? "Ninapro DB5, real sEMG counts recovered from the saved s1 T3 export; cue labels unavailable"
      : realRoot ? `${label}, real ${ds === "db5" ? "sEMG" : "EEG"}` : `synthetic ${label} loader fixture`;
    const r = python(["replay.py", "--dataset", ds, "--root", root,
      "--subject", subject, "--out", dir, ...(space ? ["--space", space] : [])],
      join(ROOT, "apps", "replay"));
    if (r.status !== 0) return { name, ran: false, reason: r.error?.message ?? r.stderr.trim().split("\n").pop() };
    return { name, ran: true,
      source,
      ...suite(join(dir, "capability.json"), join(dir, "frames.jsonl"), join(dir, "selftest.json")) };
  });
}

const result = {
  about: "What check.mjs reported for each implementation on the run that wrote this file. Written by test/run-implementations.mjs; read by test/coverage.mjs.",
  date: new Date().toISOString().slice(0, 10),
  node: process.version,
  ase_version: "0.2",
  runs: [...gate(), ...brainflow(), ...replay()],
};
writeFileSync(OUT, JSON.stringify(result, null, 2) + "\n");
for (const r of result.runs) console.log(`${r.ran ? r.verdict : "NOT RUN — " + r.reason}  [${r.name}]`);

if (result.runs.some(r => !r.ran || r.exit !== 0)) process.exitCode = 1;
