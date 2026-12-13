import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { selftestInput } from "../selftest.mjs";

const draft = readFileSync(new URL("../../drafts/ASE-0.2.md", import.meta.url), "utf8").replaceAll("\r\n", "\n");
const example = JSON.parse(draft.match(/\*\*R-4\.1\*\*[\s\S]*?```json\n([\s\S]+?)\n```/)[1]);
const checker = fileURLToPath(new URL("../check.mjs", import.meta.url));
const sample = {
  tier: "t1", t_mono_ns: 200000000, session_id: "example", seq: 0,
  feature_space: example.t1.feature_space, values: example.selftest.expected,
  quality: Array(example.signal.channels).fill(1),
};

function run(capability, record, actual) {
  const dir = mkdtempSync(join(tmpdir(), "ase02-example-"));
  try {
    const files = ["capability.json", "frames.jsonl", "selftest.json"].map(name => join(dir, name));
    writeFileSync(files[0], JSON.stringify(capability));
    writeFileSync(files[1], record + "\n");
    writeFileSync(files[2], JSON.stringify(actual));
    const result = spawnSync(process.execPath, [checker, "--version", "0.2", ...files], { encoding: "utf8" });
    if (result.error) throw result.error;
    return result;
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test("R-4.1 worked descriptor and independently recomputed MAV vector pass", () => {
  const input = selftestInput(example.signal.channels, example.signal.sample_rate_hz);
  const actual = input.map(samples => samples.slice(-400).reduce((sum, v) => sum + Math.abs(v), 0) / 400);
  const result = run(example, JSON.stringify(sample), actual);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /PASS\s+R-5\.7\s+device self-test output matches/);
});

// 0.2 mode judges by the 0.2 text: R-4.3 accepts null drift and R-4.2 accepts
// an unknown reference, each with a warning. The 0.1 counterparts fail
// (vectors bad-drift-null, bad-reference).
test("R-4.3 under 0.2: null drift warns, absent drift fails", () => {
  const input = selftestInput(example.signal.channels, example.signal.sample_rate_hz);
  const actual = input.map(samples => samples.slice(-400).reduce((sum, v) => sum + Math.abs(v), 0) / 400);
  const cap = structuredClone(example);
  cap.clock.drift_ppm_max = null;
  const withNull = run(cap, JSON.stringify(sample), actual);
  assert.equal(withNull.status, 0, withNull.stdout + withNull.stderr);
  assert.match(withNull.stdout, /WARN\s+R-4\.3\s+clock\.drift_ppm_max is null/);
  delete cap.clock.drift_ppm_max;
  const absent = run(cap, JSON.stringify(sample), actual);
  assert.equal(absent.status, 1, absent.stdout + absent.stderr);
  assert.match(absent.stdout, /FAIL\s+R-4\.3\s+clock\.drift_ppm_max absent/);
});

test("R-4.2 under 0.2: an unknown reference warns and passes", () => {
  const input = selftestInput(example.signal.channels, example.signal.sample_rate_hz);
  const actual = input.map(samples => samples.slice(-400).reduce((sum, v) => sum + Math.abs(v), 0) / 400);
  const cap = structuredClone(example);
  cap.signal.montage.reference = "unknown";
  const result = run(cap, JSON.stringify(sample), actual);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /WARN\s+R-4\.2\s+effective reference unknown/);
  assert.doesNotMatch(result.stdout, /FAIL\s+R-4\.2\b/);
});

test("R-3.3.3 validates a badged T3 sample block against its channel count", () => {
  const cap = structuredClone(example);
  cap.tiers.push("t3");
  cap.profiles.push("ase.t3");
  cap.t3 = {
    channels: 16, sample_rate_hz: cap.signal.sample_rate_hz, unit: "count",
    layout: "sample-major", adc_bits: 12, lsb_per_unit: 1,
  };
  const block = { tier: "t3", session_id: sample.session_id, seq: 0,
    t_mono_ns: 0, sample_count: 2, samples: Array(32).fill(0) };
  const check = () => run(cap, [block, sample].map(record => JSON.stringify(record)).join("\n"),
    cap.selftest.expected);
  const valid = check();
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  assert.match(valid.stdout, /PASS\s+R-3\.3\.3\s+1 t3 sample blocks/);
  block.samples.pop();
  const malformed = check();
  assert.equal(malformed.status, 1, malformed.stdout + malformed.stderr);
  assert.match(malformed.stdout, /FAIL\s+R-3\.3\.3\b/);
});

for (const [bytes, abf, fails, warns] of [
  [375, false, false, false], [376, false, false, true],
  [437, false, false, true], [438, false, true, true], [438, true, false, true],
  [875, false, true, true], [875, true, false, true],
]) {
  test(`R-9.6 handles ${bytes} UTF-8 bytes per frame at ${bytes === 875 ? 5 : 10} Hz, ABF ${abf}`, () => {
    const cap = structuredClone(example);
    cap.t1.stride_ms = bytes === 875 ? 200 : 100;
    cap.transport = [{
      uri: "ws://localhost:8765", encodings: abf ? ["json", "abf"] : ["json"],
      max_sustained_kbps: 1000, live_encoding: "json", serialization: "UTF-8 JSON",
    }];
    const record = JSON.stringify({ ...sample, values: Array(cap.t1.dim).fill(0), pad: "é" });
    const payload = record.replace(/"é"/, `"é${"x".repeat(bytes - Buffer.byteLength(record))}"`);
    assert.equal(Buffer.byteLength(payload), bytes);
    const result = run(cap, payload, example.selftest.expected);
    assert.equal(result.status, fails ? 1 : 0, result.stdout + result.stderr);
    assert.equal(/FAIL\s+R-9\.6\b/.test(result.stdout), fails);
    assert.equal(/WARN\s+R-9\.6\b/.test(result.stdout), warns);
  });
}
