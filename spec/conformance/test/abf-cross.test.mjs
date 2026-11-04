/**
 * ABF in two languages: spec/conformance/abf.mjs against apps/replay/abf.py.
 *
 * Run:  node --test spec/conformance/test/*.test.mjs     (needs python3)
 *
 * Every frame is encoded by both codecs and the bytes compared, then each
 * side decodes the other's bytes. Where the spec defines the bytes (R-9.4,
 * R-9.5, the §9.2 layout) any difference is a failure. Where the codecs
 * disagree, the test is a `todo`: it asserts the equality that ought to hold,
 * is reported as failing, and does not fail the run. Its name says which side
 * deviates and whether the spec fixes the answer at all. See REPORT.md.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { crc32 } from "node:zlib";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as abf from "../abf.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const REPLAY = join(here, "..", "..", "..", "apps", "replay");
const BRIDGE = join(here, "abf_bridge.py");

function py(reqs) {
  const r = spawnSync("python3", ["-I", BRIDGE, REPLAY], {
    input: JSON.stringify(reqs), encoding: "utf8", maxBuffer: 1 << 30,
  });
  if (r.status !== 0) throw new Error(`python bridge failed: ${r.stderr}`);
  return JSON.parse(r.stdout);
}
const hex = (b) => Buffer.from(b).toString("hex");

const FRAME = {
  tier: "t1", t_mono_ns: 1234567890123, t_wall_ms: 1785000000000,
  session_id: "s-1", seq: 42, feature_space: "x.v1",
  values: [0.5, -0.25, 0.125, 1.0, -1.0, 0, 3.5, -0.0078125],
  quality: [0.9, 0.8, 0.7, 1.0], adapt_state: "fit-1",
  anchor: { schedule_id: "a", item: "b", t_stim_mono_ns: 1234567000000, timing_err_ms: 3.25 },
};
const OPTS = { sessionOrd: 3, adaptOrd: 7, scheduleOrd: 11, itemOrd: 13 };
const EVENT = {
  tier: "t0", t_mono_ns: 1234567890123, t_wall_ms: 1785000000000, session_id: "s-1",
  seq: 7, event_space: "r.v1", code: 300, confidence: 0.875, t1_seq: 412,
  duration_ms: 640, quality: 0.5,
};

/** Encode with both; return the pair of hex strings (python may be an error). */
function bothT1(frames, opts) {
  const r = py(frames.map((frame) => ({ op: "enc_t1", frame, opts })));
  return frames.map((f, i) => ({ js: hex(abf.encodeT1(f, opts)), py: r[i].ok ? r[i].hex : r[i].error, f }));
}

// ------------------------------------------------------------ §9.2 T1, exact

test("T1 f32 with every trailer: byte-identical, both directions", () => {
  for (const variant of [FRAME, { ...FRAME, t_wall_ms: undefined, anchor: undefined, adapt_state: undefined, quality: 0.75 }]) {
    const [{ js, py: p }] = bothT1([variant], { ...OPTS, venc: "f32" });
    assert.equal(p, js, "JS and Python bytes differ");
    const channels = Array.isArray(variant.quality) ? variant.quality.length : 0;
    const [d] = py([{ op: "dec_t1", hex: js, channels }]);
    const j = abf.decodeT1(Buffer.from(p, "hex"), channels);
    assert.ok(d.ok, d.error);
    for (const k of ["seq", "session_ord", "t_mono_ns", "quality", "values", "t_wall_ms", "adapt_ord", "anchor", "_bytes"]) {
      assert.deepEqual(d.value[k] ?? null, j[k] ?? null, `field ${k} decodes differently`);
    }
  }
});

test("T1 f16 and i16 on values neither side has to round: byte-identical", () => {
  // f16: every value exactly representable. i16: peak 32767, integers only.
  const f16 = [0, 1, -1, 65504, 6.103515625e-5, 0.0009765625, 0.5, -2.5, 1024];
  const i16 = [32767, -32767, 1, 0, 123, -4567];
  for (const [venc, values] of [["f16", f16], ["i16", i16]]) {
    const [{ js, py: p }] = bothT1([{ ...FRAME, values }], { ...OPTS, venc });
    assert.equal(p, js, `${venc} bytes differ`);
  }
});

// ------------------------------------------------------------ R-9.4

test("R-9.4: quality_q identical on all 65535 exact halves, and equal to floor(v x 65535 + 0.5)", () => {
  const frames = [];
  for (let k = 0; k < 65535; k++) {
    const v = (k + 0.5) / 65535;
    frames.push({ ...FRAME, quality: v, t_wall_ms: undefined, anchor: undefined, adapt_state: undefined, values: [0] });
  }
  const pairs = bothT1(frames, { venc: "f32" });
  const bad = pairs.filter((x) => x.js.slice(12, 16) !== x.py.slice(12, 16));
  assert.equal(bad.length, 0, `${bad.length} quality_q bytes differ, first at ${bad[0]?.f.quality}`);
  // and every byte is floor(v*65535 + 0.5), the clause's formula
  for (const x of pairs.slice(0, 2000)) {
    const q = Buffer.from(x.js, "hex").readUInt16LE(6);
    assert.equal(q, Math.floor(x.f.quality * 65535 + 0.5));
  }
});

test("R-9.4: per-channel quality trailer identical on all 255 exact halves", () => {
  const frames = [];
  for (let k = 0; k < 255; k++) {
    const v = (k + 0.5) / 255;
    frames.push({ ...FRAME, quality: [v, v, 1 - v, 0], t_wall_ms: undefined, anchor: undefined, adapt_state: undefined, values: [0] });
  }
  const bad = bothT1(frames, { venc: "f32" }).filter((x) => x.js !== x.py);
  assert.equal(bad.length, 0, `${bad.length} per-channel trailers differ`);
});

test("R-9.4: confidence_q identical on exact halves", () => {
  const evs = [];
  for (let k = 0; k < 65535; k += 7) evs.push({ ...EVENT, t_wall_ms: undefined, confidence: (k + 0.5) / 65535 });
  const r = py(evs.map((ev) => ({ op: "enc_t0", ev })));
  const bad = evs.filter((ev, i) => hex(abf.encodeT0(ev)) !== r[i].hex);
  assert.equal(bad.length, 0, `${bad.length} confidence_q bytes differ`);
});

// ------------------------------------------------------------ §9.5 T0

test("R-9.5: T0 message byte-identical, decoded the same both ways, absent t1_seq stays absent", () => {
  for (const ev of [EVENT, { ...EVENT, t_wall_ms: undefined, t1_seq: undefined, duration_ms: 0 },
                    { ...EVENT, anchor: { t_stim_mono_ns: 1234567000000, timing_err_ms: 1.5 } }]) {
    const js = hex(abf.encodeT0(ev, { sessionOrd: 2, scheduleOrd: 5, itemOrd: 6 }));
    const [e, ] = py([{ op: "enc_t0", ev, opts: { sessionOrd: 2, scheduleOrd: 5, itemOrd: 6 } }]);
    assert.equal(e.hex, js);
    const [d] = py([{ op: "dec_t0", hex: js }]);
    const j = abf.decodeT0(Buffer.from(e.hex, "hex"));
    for (const k of ["seq", "session_ord", "t_mono_ns", "quality", "code", "confidence", "duration_ms", "t1_seq", "t_wall_ms", "anchor", "_bytes"]) {
      assert.deepEqual(d.value[k] ?? null, j[k] ?? null, `field ${k}`);
    }
    if (ev.t1_seq === undefined) assert.ok(!("t1_seq" in d.value) && !("t1_seq" in j));
  }
});

test("R-9.5: both codecs refuse the two events the payload cannot carry", () => {
  for (const [why, ev] of [["no confidence", { ...EVENT, confidence: undefined }],
                           ["t1_seq equal to the 0xFFFFFFFF sentinel", { ...EVENT, t1_seq: 0xffffffff }]]) {
    assert.throws(() => abf.encodeT0(ev), /R-9\.5/, `JS encoded an event with ${why}`);
    const [r] = py([{ op: "enc_t0", ev: JSON.parse(JSON.stringify(ev)) }]);
    assert.equal(r.ok, false, `Python encoded an event with ${why}`);
    assert.match(r.error, /R-9\.5/);
  }
});

test("R-9.5: both decoders reject a forged T0 header the same way", () => {
  const good = abf.encodeT0({ ...EVENT, t_wall_ms: undefined });
  const forge = (fn) => { const b = Buffer.from(good); fn(b); return b; };
  const forged = {
    "flag bit0": forge((b) => b.writeUInt8(1, 1)),
    "flag bit1": forge((b) => b.writeUInt8(2, 1)),
    "venc 0x01": forge((b) => b.writeUInt8(1, 2)),
    "dim 1": forge((b) => b.writeUInt16LE(1, 4)),
    "reserved byte": forge((b) => b.writeUInt8(1, 3)),
    "reserved word": forge((b) => b.writeUInt32LE(1, 36)),
  };
  const r = py(Object.values(forged).map((b) => ({ op: "dec_t0", hex: hex(b) })));
  Object.entries(forged).forEach(([name, b], i) => {
    assert.throws(() => abf.decodeT0(b), undefined, `JS accepted ${name}`);
    assert.equal(r[i].ok, false, `Python accepted ${name}`);
  });
});

// ------------------------------------------------------------ R-9.3

test("R-9.3: CRC-32 (ISO-HDLC) of every payload here agrees between Python zlib and Node zlib", () => {
  const payloads = [Buffer.from("123456789"), abf.encodeT1(FRAME, OPTS), abf.encodeT0(EVENT)];
  for (const venc of ["f16", "i16"]) payloads.push(abf.encodeT1(FRAME, { ...OPTS, venc }));
  const r = py(payloads.map((p) => ({ op: "crc32", hex: hex(p) })));
  assert.equal(r[0].value, 0xcbf43926, "Python CRC-32 check value");
  assert.equal(crc32(payloads[0]), 0xcbf43926, "Node CRC-32 check value");
  payloads.forEach((p, i) => assert.equal(r[i].value, crc32(p)));
});

test.todo("R-9.3: the .ase container (length, payload, crc32; ASEEND trailer, SHA-256) is implemented by NEITHER codec, so no reader in this repo verifies a CRC or reports truncation");

// ------------------------------------------------------------ divergences

test("f16 ties: abf.mjs rounds half-up, abf.py rounds half-to-even (IEEE 754 default). abf.mjs deviates from binary16; §9.2 does not state the rounding",
  { todo: "abf.mjs f32ToF16 adds 0x1000 before truncating; spec says only 'float16'" }, () => {
    const vals = [1 + 2 ** -11, 2 ** -25, 0.011432647705078125];
    const [{ js, py: p }] = bothT1([{ ...FRAME, values: vals }], { venc: "f16" });
    assert.equal(js, p);
  });

test("f16 double rounding: abf.mjs goes float64 -> float32 -> float16 and rounds a value BELOW the midpoint up. abf.mjs deviates under any tie rule",
  { todo: "1 + 2^-11 - 2^-40 is below the midpoint; correct binary16 is 0x3c00, abf.mjs writes 0x3c01" }, () => {
    const [{ js, py: p }] = bothT1([{ ...FRAME, values: [1 + 2 ** -11 - 2 ** -40] }], { venc: "f16" });
    assert.equal(js, p);
  });

test("i16 ties: abf.mjs Math.round (half up) vs abf.py round() (half to even). The spec does not define the quantiser, so neither side deviates from the text",
  { todo: "spec defect: §9.2 gives values[i] x scale for decode only" }, () => {
    const [{ js, py: p }] = bothT1([{ ...FRAME, values: [32767, 0.5, 2.5, 10.5] }], { venc: "i16" });
    assert.equal(js, p);
  });

test("T0 duration_ms ties: abf.mjs Math.round vs abf.py round(). JSON allows a fractional duration (schema: number >= 0); §9.5 carries uint32 and states no rounding",
  { todo: "spec defect: duration_ms rounding into the uint32 field is undefined" }, () => {
    const ev = { ...EVENT, duration_ms: 200.5 };
    const [r] = py([{ op: "enc_t0", ev }]);
    assert.equal(hex(abf.encodeT0(ev)), r.hex);
  });
