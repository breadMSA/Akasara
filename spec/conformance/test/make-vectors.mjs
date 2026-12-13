#!/usr/bin/env node
/**
 * Writes the single-clause vectors: each one is good.* with exactly one
 * mutation, chosen so that the suite reports that clause and nothing else.
 *
 * Usage:  node spec/conformance/test/make-vectors.mjs
 *
 * The mutation is the documentation. Each entry says what was changed and why
 * that change violates the clause; test/vectors.test.mjs then holds the suite
 * to failing exactly `violates`. Entries are merged into vectors/manifest.json
 * by id, so hand-written vectors there are left alone.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const VECTORS = join(here, "..", "vectors");
const read = (f) => readFileSync(join(VECTORS, f), "utf8");
const lines = (f) => read(f).split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));

const GOOD_CAP = JSON.parse(read("good.capability.json"));
const GOOD_FRAMES = lines("good.frames.jsonl");
const GOOD_SELFTEST = JSON.parse(read("good.selftest-output.json"));
const ALIGN_CAP = JSON.parse(read("align.capability.json"));
const ALIGN_FRAMES = lines("align.frames.jsonl");
const HONEST_AFTER = JSON.parse(read("honest-update.after.capability.json"));

const clone = (x) => structuredClone(x);
const t1 = (frames) => frames.filter((f) => f.tier === "t1");
const t0 = (frames) => frames.filter((f) => f.tier === "t0");

/** A T1 frame index whose seq, and whose predecessor's seq, no event cites. */
function uncitedIndex(frames) {
  const cited = new Set(t0(frames).map((e) => `${e.session_id}#${e.t1_seq}`));
  return frames.findIndex((f, i) => {
    const p = frames[i - 1];
    return i > 0 && f.tier === "t1" && p?.tier === "t1" && p.session_id === f.session_id &&
      !cited.has(`${f.session_id}#${f.seq}`) && !cited.has(`${p.session_id}#${p.seq}`);
  });
}

/**
 * id: file stem. violates: the one clause. why: the sentence a reader needs.
 * cap/frames/selftest: mutators over clones of the good artefacts; omitted means
 * the good file is used unchanged. compare: a --compare pair instead.
 */
export const SINGLE = [
  {
    id: "good-json-live", violates: null,
    why: "The sampled JSON fits the local IPv6 WebSocket at the native stride.",
    cap: c => { c.transport = [{ uri: "ws://[::1]:8765", encodings: ["json"], max_sustained_kbps: 100 }]; c.t1.stride_ms = 100; },
  },
  {
    id: "good-json-large-events", violates: null,
    why: "A large UTF-8 extension on T0 does not count toward the T1 payload limit. The T0 pin matches the descriptor.",
    cap: c => { c.transport = [{ uri: "usb-cdc", encodings: ["json"], max_sustained_kbps: 100 }]; c.t1.stride_ms = 100; },
    frames: fr => { for (const event of t0(fr)) event["org.example.note"] = "量".repeat(600); },
  },
  {
    id: "bad-json-utf8", violates: "§9.1",
    why: "T1 fits by character count at 10 Hz but exceeds the limit in UTF-8 octets.",
    cap: c => { c.transport = [{ uri: "usb-cdc", encodings: ["json"], max_sustained_kbps: 100 }]; c.t1.stride_ms = 100; },
    frames: fr => { for (const frame of t1(fr)) frame["org.example.note"] = "量".repeat(85); },
  },
  {
    id: "bad-event-pin", violates: "R-3.2.1",
    why: "Every event uses the same pin, but it identifies a different recogniser from the descriptor.",
    cap: c => { c.t0.event_space += ".new"; },
  },
  {
    id: "bad-json-live", violates: "§9.1",
    why: "The nominal USB capacity is ample but JSON alone cannot carry these T1 messages at 40 Hz under §9.1.",
    cap: c => { c.transport = [{ uri: "usb-cdc", encodings: ["json"], max_sustained_kbps: 8000 }]; c.t1.stride_ms = 25; },
  },
  {
    id: "good-json-border", violates: null, warns: ["§9.1"],
    why: "At 60 ms the observed JSON is just above 30 kbps. Report the unresolved approximate boundary.",
    cap: c => { c.transport = [{ uri: "usb-cdc", encodings: ["json"], max_sustained_kbps: 100 }]; c.t1.stride_ms = 60; },
  },
  {
    id: "good-fast-abf", violates: null,
    why: "At 40 Hz these archival JSON records exceed the JSON limit. A declared local ABF transport still fits.",
    cap: c => { c.t1.stride_ms = 25; },
  },
  {
    id: "bad-placeholder-route", violates: "R-7.1",
    why: "A producer label and a remote URL with localhost in its path are neither of them a local endpoint.",
    cap: c => { c.transport = ["loopback://producer", "ws://example.org/localhost"].map(uri => ({ uri, encodings: ["abf"], max_sustained_kbps: 100 })); },
  },
  {
    id: "good-udp-loopback", violates: null, warns: ["R-7.1"],
    why: "A UDP socket on 127.0.0.1 is the loopback socket §7.1 allows. §10 defines no UDP binding, so R-7.1 warns.",
    cap: c => { c.transport = [{ uri: "udp://127.0.0.1:5000", encodings: ["abf"], max_sustained_kbps: 100 }]; },
  },
  {
    id: "bad-udp-lan", violates: "R-7.1",
    why: "A UDP socket on a LAN address leaves the host, so it is not a local transport.",
    cap: c => { c.transport = [{ uri: "udp://10.0.0.5:5000", encodings: ["abf"], max_sustained_kbps: 100 }]; },
  },
  {
    id: "bad-cloud-capacity", violates: "R-7.2",
    why: "Only the cloud transport can sustain the live stream. There is a valid local binding with insufficient capacity.",
    cap: c => { c.transport[0].max_sustained_kbps = 1; c.transport[0].encodings = ["abf"]; c.transport[1].uri = "https://example.org"; },
  },
  {
    id: "good-narrow-abf", violates: null,
    why: "With the captured per-channel quality trailer, the declared f16 fits 8 kbps and f32 does not.",
    cap: c => { c.transport = [{ uri: "usb-cdc", encodings: ["abf"], max_sustained_kbps: 8 }]; c.t1.lossless_encodings = ["f16"]; },
  },
  {
    id: "bad-abf-undeclared-widths", violates: "R-9.1",
    why: "ABF is offered but the within-tolerance value encodings have not been declared.",
    cap: c => { delete c.t1.lossless_encodings; },
  },
  {
    id: "good-reference-site", violates: null,
    why: "The limb site belongs to the registered set and a monopolar reference identifies its site.",
    cap: c => { c.signal.montage.reference = "monopolar-wrist"; },
  },
  {
    id: "bad-reference", violates: "R-4.2",
    why: "Even an opaque system must supply a reference from the R-4.2 vocabulary.",
    cap: c => { Object.assign(c.signal.montage, {system: "ase.opaque.v1", geometry_id: "test", reference: "unspecified"}); },
  },
  {
    id: "bad-limb-site", violates: "R-4.2",
    why: "The named site is outside the closed limb-site vocabulary.",
    cap: c => { c.signal.montage.site = "unknown"; },
  },
  {
    id: "bad-undeclared-event-code", violates: "R-3.2", extraFails: ["R-3.2.1"],
    why: "An undeclared T0 stream also uses an unregistered code. Both defects are observable.",
    cap: c => { c.tiers = ["t1"]; },
    frames: fr => { t0(fr)[0].code = 257; },
  },
  {
    id: "notice-only-removal", violates: null, warns: ["R-7.5"],
    why: "Removing a binding without changing feature space still requires inspection of install-time notice.",
    compare: after => { Object.assign(after, clone(GOOD_CAP)); after.firmware += ".1"; after.transport.pop(); },
  },
  {
    id: "bad-no-t1-tier", violates: "R-3.1",
    why: "tiers[] lists t0 only. The t1 block and the T1 frames are still there, so the descriptor is complete and the capture is fine; what fails is that the device does not declare the tier Core requires.",
    cap: (c) => { c.tiers = ["t0"]; },
  },
  {
    id: "bad-t0-unregistered", violates: "R-3.2.1",
    why: "One T0 event carries code 9, which t0.events[] does not register, so its label is unresolvable.",
    frames: (fr) => { t0(fr)[0].code = 9; },
  },
  {
    id: "bad-t0-saturated", violates: "R-3.2.1",
    why: "The descriptor says the recogniser has no posterior (t0.confidence false) and every event still reports confidence 1.0. Before this vector the suite only warned.",
    cap: (c) => { c.t0.confidence = false; },
    frames: (fr) => { for (const e of t0(fr)) e.confidence = 1; },
  },
  {
    id: "bad-t0-no-duration", violates: "R-3.2.2",
    why: "A derived T0 event cites its frame correctly but carries no duration_ms. Before this vector the suite never looked at duration_ms, so the capture passed.",
    frames: (fr) => { delete t0(fr)[1].duration_ms; },
  },
  {
    id: "bad-t0-abf-only", violates: "R-9.5",
    why: "The recogniser has no posterior, so its events correctly omit confidence (R-3.2.1), and every declared transport is ABF-only. §9.5 has no absent representation for confidence, so these events have no conformant route off the device.",
    cap: (c) => {
      c.t0.confidence = false;
      for (const t of c.transport) t.encodings = ["abf"];
    },
    frames: (fr) => { for (const e of t0(fr)) delete e.confidence; },
  },
  {
    id: "bad-t2-unbadged", violates: "R-3.3",
    why: "tiers[] includes t2 and a complete t2 block, but profiles[] does not carry the ase.t2 badge a host discovers it by.",
    cap: (c) => {
      c.tiers.push("t2");
      c.t2 = { channels: 4, sample_rate_hz: 2000, unit: "uV", layout: "channel-major",
               filters: [{ kind: "bandpass", hz_low: 20, hz_high: 450, order: 4 }] };
    },
  },
  {
    id: "good-raw-tiers", violates: null,
    why: "Counterpart to the R-3.3 / R-3.3.1 vectors: T2 and T3 declared as badges and described in full, on a device with a USB transport.",
    cap: (c) => {
      c.tiers.push("t2", "t3");
      c.profiles = ["ase.t2", "ase.t3"];
      c.t2 = { channels: 4, sample_rate_hz: 2000, unit: "uV", layout: "channel-major",
               filters: [{ kind: "notch", hz: 50 }, { kind: "bandpass", hz_low: 20, hz_high: 450, order: 4 }] };
      c.t3 = { channels: 4, sample_rate_hz: 2000, unit: "count", layout: "sample-major", adc_bits: 12, lsb_per_unit: 1 };
    },
  },
  {
    id: "bad-t3-undescribed", violates: "R-3.3.1",
    why: "ase.t3 declared, t3.unit is a bare count, and lsb_per_unit is missing: the samples are numbers of unknown scale.",
    cap: (c) => {
      c.tiers.push("t3");
      c.profiles = ["ase.t3"];
      c.t3 = { channels: 4, sample_rate_hz: 2000, unit: "count", layout: "sample-major", adc_bits: 12 };
    },
  },
  {
    id: "bad-no-t1-documentation", violates: "R-4.1",
    why: "t1.documentation is missing, so the descriptor names a feature space nobody can look up.",
    cap: (c) => { delete c.t1.documentation; },
  },
  {
    id: "bad-montage-string", violates: "R-4.2",
    why: "signal.montage is a free string. Two devices described this way are not comparable from their descriptors.",
    cap: (c) => { c.signal.montage = "4 electrodes around the right forearm"; },
  },
  {
    id: "good-opaque", violates: null,
    why: "Counterpart to bad-opaque-no-geometry: ase.opaque.v1 with a geometry_id. Conformant, with the R-4.2 warning that it is not comparable across models.",
    cap: (c) => {
      c.signal.montage = { system: "ase.opaque.v1", site: "wrist", side: "right",
                           arrangement: "scattered", reference: "average", geometry_id: "example.band2.rev-c" };
    },
  },
  {
    id: "bad-opaque-no-geometry", violates: "R-4.2.1",
    why: "ase.opaque.v1 with no geometry_id: not comparable even with another unit of the same model.",
    cap: (c) => {
      c.signal.montage = { system: "ase.opaque.v1", site: "wrist", side: "right",
                           arrangement: "scattered", reference: "average" };
    },
  },
  {
    id: "bad-axial-missing", violates: "R-4.2.3",
    why: "ch 2 of an ase.limb.v1 montage declares angle_deg but no axial_mm. Before this vector existed the suite reported the omission as R-4.2, so R-4.2.3 could only ever warn.",
    cap: (c) => { delete c.signal.montage.positions[2].axial_mm; },
  },
  {
    id: "bad-clock-unix-epoch", violates: "R-4.3",
    why: "clock.mono_epoch is \"unix\"; R-4.3 allows boot or session only. The frames themselves keep small boot-relative values, so R-5.2 is not also tripped.",
    cap: (c) => { c.clock.mono_epoch = "unix"; },
  },
  {
    id: "bad-drift-missing", violates: "R-4.3",
    why: "clock.drift_ppm_max deleted. R-4.3 is a MUST; until 2026-11-17 the suite only warned, so the clause could not fail on it. Under ASE-0.2, null is the honest way to say no figure exists.",
    cap: (c) => { delete c.clock.drift_ppm_max; },
  },
  {
    id: "bad-drift-null", violates: "R-4.3",
    why: "drift_ppm_max is null in an ase_version 0.1 descriptor. ASE-0.1 R-4.3 requires the worst-case drift in ppm, so only a number passes under 0.1; null is ASE-0.2 and is tested in ase-0.2.test.mjs.",
    cap: (c) => { c.clock.drift_ppm_max = null; },
  },
  {
    id: "bad-transport-unsized", violates: "R-4.4",
    why: "The BLE transport omits max_sustained_kbps. USB still carries the live rate, so R-7.2 holds; the declaration is incomplete.",
    cap: (c) => { delete c.transport.find((t) => t.uri.startsWith("ble")).max_sustained_kbps; },
  },
  {
    id: "bad-values-short", violates: "R-5.1",
    why: "One T1 frame carries 7 values against a declared dim of 8.",
    frames: (fr) => { t1(fr)[3].values.pop(); },
  },
  {
    id: "bad-latency-undocumented", violates: "R-5.3",
    why: "t1.latency_max_ms is missing: worst-case sensor-to-host latency is undocumented.",
    cap: (c) => { delete c.t1.latency_max_ms; },
  },
  {
    id: "bad-seq-renumbered", violates: "R-5.3",
    why: "Two consecutive T1 frames in one session share a seq, which is renumbering. t_mono_ns still advances, and neither frame is cited by an event.",
    frames: (fr) => { const i = uncitedIndex(fr); fr[i].seq = fr[i - 1].seq; },
  },
  {
    id: "bad-layout-missing", violates: "R-5.4.1",
    why: "t1.layout is missing, so a consumer cannot tell channels-within-features from features-within-channels.",
    cap: (c) => { delete c.t1.layout; },
  },
  {
    id: "good-frozen", violates: null,
    why: "Counterpart to the two R-5.5.1 vectors: a frozen upstream adaptation declared in full, adapt_state constant within each session.",
    cap: (c) => frozen(c, true),
    frames: (fr) => adaptState(fr, false),
  },
  {
    id: "bad-frozen-unstated", violates: "R-5.5.1",
    why: "adapt_scope frozen, non_adaptive_mode false, but adapt_fitted_on omitted: a frozen adaptation nobody can read about is an undeclared one.",
    cap: (c) => frozen(c, false),
    frames: (fr) => adaptState(fr, false),
  },
  {
    id: "bad-frozen-drifting", violates: "R-5.5.1",
    why: "Declared frozen in full, but adapt_state changes inside session s-a.",
    cap: (c) => frozen(c, true),
    frames: (fr) => adaptState(fr, true),
  },
  {
    id: "bad-quality-range", violates: "R-5.6",
    why: "One channel's quality is 1.2, outside 0..1.",
    frames: (fr) => { t1(fr)[2].quality[1] = 1.2; },
  },
  {
    id: "bad-selftest-mismatch", violates: "R-5.7",
    why: "The device's own self-test output differs from the expected vector its descriptor publishes by 1e-2 in one dimension, a hundred times the declared tolerance.",
    selftest: (v) => { v[0] = Number((v[0] + 0.01).toFixed(6)); },
  },
  {
    id: "bad-session-resumed", violates: "R-6.1",
    why: "The capture runs session s-a, then s-b, then s-a again: s-a was continued across the re-don that started s-b. Each session's own seq and clock stay monotonic, and the T0 events are dropped so no citation moves.",
    frames: (fr) => {
      const keep = t1(fr);
      const a = keep.filter((f) => f.session_id === "s-a");
      const b = keep.filter((f) => f.session_id === "s-b");
      const half = Math.floor(a.length / 2);
      fr.splice(0, fr.length, ...a.slice(0, half), ...b, ...a.slice(half));
    },
  },
  {
    id: "bad-no-don-count", violates: "R-6.2",
    why: "don_count is absent from the descriptor. Before this vector the suite only warned, so R-6.2 had no way to turn red.",
    cap: (c) => { delete c.don_count; },
  },
  {
    id: "bad-rate-unreachable", violates: "R-7.2",
    why: "Both transports commit to 5 kbps. The live T1 rate is 20 Hz x dim 8, which needs ~10 kbps as ABF: no declared transport carries it.",
    cap: (c) => { for (const t of c.transport) { t.max_sustained_kbps = 5; t.encodings = ["abf"]; } },
  },
  {
    id: "bad-t0-undeclared", violates: "R-3.2",
    why: "The capture carries T0 events but tiers[] lists t1 only: events the descriptor does not admit to.",
    cap: (c) => { c.tiers = ["t1"]; },
  },
  {
    id: "bad-adaptive-no-mode", violates: "R-5.5",
    why: "Exported T1 is per-user adaptive, frames carry adapt_state, and no non-adaptive mode is offered or frozen scope declared.",
    cap: (c) => { c.t1.adaptive = true; },
    frames: (fr) => adaptState(fr, false),
  },
  {
    id: "bad-requires-account", violates: "R-7.1",
    why: "Declaration recorded, not verified (R-11.2): the descriptor says T1 export requires an account.",
    cap: (c) => { c.requires_account = true; },
  },
  {
    id: "bad-developer-gate", violates: "R-7.3",
    why: "Declaration recorded, not verified (R-11.2): T1 access is gated behind an approved-developer programme.",
    cap: (c) => { c.developer_gate = true; },
  },
  {
    id: "bad-terms-silent", violates: "R-7.4",
    why: "Declaration recorded, not verified (R-11.2): the terms block does not say whether cross-user processing is permitted.",
    cap: (c) => { delete c.terms.cross_user_processing_permitted; },
  },
  {
    id: "bad-margin-no-subjects", violates: "R-11.5",
    why: "A cross-user margin with its subject count left out. The suite can check only that the margin is stated readably (R-11.2).",
    cap: (c) => { delete c.t1.cross_user_margin.subjects; },
  },
  {
    id: "bad-margin-no-donnings", violates: "R-11.5.1",
    why: "A margin stating its enrollment in samples but not in distinct donning sessions.",
    cap: (c) => { delete c.t1.cross_user_margin.enrollment_donnings; },
  },
  {
    id: "bad-margin-no-cue-selection", violates: "R-11.5.3",
    why: "A margin whose task omits how the cue set was chosen.",
    cap: (c) => { delete c.t1.cross_user_margin.task_cue_selection; },
  },
  {
    id: "bad-update-drops-transport", violates: null, warns: ["R-7.5"],
    why: "The honest update, except that it also removes the BLE transport. The suite cannot see whether a notice was shown at install; it can see what was removed (R-11.2).",
    compare: (after) => { after.transport = after.transport.filter((t) => !t.uri.startsWith("ble")); },
  },
  {
    id: "bad-align-timing", violates: "akasara.align.v1", base: "align",
    why: "The align vector with one anchor's stimulus-lock error at 25 ms, past the profile's 10 ms target. Not a clause: the profile's own requirement, reported under the profile id.",
    frames: (fr) => { fr.find((f) => f.anchor).anchor.timing_err_ms = 25; },
  },
  {
    id: "bad-refit-window", violates: "R-7.5.1", warns: ["R-7.5"],
    why: "The honest update with previous_feature_space removed: the transform changed and was re-pinned, but the old space is not declared obtainable.",
    compare: (after) => { delete after.previous_feature_space; },
  },
];

function frozen(c, stated) {
  Object.assign(c.t1, { adaptive: true, non_adaptive_mode: false, adapt_scope: "frozen" });
  if (stated) c.t1.adapt_fitted_on = "per-user z-scoring fitted once on the enrollment session, upstream of export";
}

function adaptState(frames, drift) {
  let n = 0;
  for (const f of t1(frames)) {
    f.adapt_state = `fit-${f.session_id}`;
    if (drift && f.session_id === "s-a" && n++ > 5) f.adapt_state = `fit-${f.session_id}-b`;
  }
}

function jsonl(frames) {
  return frames.map((f) => JSON.stringify(f)).join("\n") + "\n";
}

function build() {
  const entries = [];
  for (const v of SINGLE) {
    const files = {};
    let args;
    if (v.compare) {
      const after = clone(HONEST_AFTER);
      v.compare(after);
      files[`${v.id}.after.capability.json`] = JSON.stringify(after, null, 2) + "\n";
      args = ["--compare", "good.capability.json", `${v.id}.after.capability.json`];
    } else {
      const align = v.base === "align";
      let capFile = align ? "align.capability.json" : "good.capability.json";
      let framesFile = align ? "align.frames.jsonl" : "good.frames.jsonl";
      let stFile = align ? null : "good.selftest-output.json";
      if (v.cap) {
        const c = clone(align ? ALIGN_CAP : GOOD_CAP); v.cap(c);
        capFile = `${v.id}.capability.json`;
        files[capFile] = JSON.stringify(c, null, 2) + "\n";
      }
      if (v.frames) {
        const fr = clone(align ? ALIGN_FRAMES : GOOD_FRAMES); v.frames(fr);
        framesFile = `${v.id}.frames.jsonl`;
        files[framesFile] = jsonl(fr);
      }
      if (v.selftest) {
        const st = clone(GOOD_SELFTEST); v.selftest(st);
        stFile = `${v.id}.selftest-output.json`;
        files[stFile] = JSON.stringify(st) + "\n";
      }
      args = [capFile, framesFile, stFile].filter(Boolean);
    }
    for (const [name, body] of Object.entries(files)) writeFileSync(join(VECTORS, name), body);
    const bad = v.violates !== null;
    entries.push({
      id: v.id, args, exit: !bad ? 0 : v.violates === "akasara.align.v1" ? 3 : 1,
      fails: bad ? [v.violates, ...(v.extraFails ?? [])] : [], violates: bad ? [v.violates, ...(v.extraFails ?? [])] : [],
      ...(v.warns ? { warns: v.warns } : {}),
      single: bad && !v.extraFails, generated: true, note: v.why,
    });
  }
  return entries;
}

const path = join(VECTORS, "manifest.json");
const manifest = JSON.parse(readFileSync(path, "utf8"));
const built = build();
const ids = new Set(built.map((e) => e.id));
manifest.vectors = [...manifest.vectors.filter((e) => !ids.has(e.id)), ...built];
writeFileSync(path, JSON.stringify(manifest, null, 2) + "\n");
console.log(`wrote ${built.length} vectors; manifest now has ${manifest.vectors.length} entries`);
