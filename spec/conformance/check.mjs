#!/usr/bin/env node
/**
 * ASE reference conformance suite for 0.1 and 0.2.
 *
 * Usage:  node check.mjs [--version 0.1|0.2] <capability.json> <frames.jsonl> [selftest.json]
 *
 * Zero dependencies, Node >= 18. Checks are keyed to the clause numbers in
 * the corresponding draft so a failure names the requirement it violates. Every check is
 * decidable from the two artefacts a vendor already has; nothing here needs
 * the device present, an account, or our permission.
 *
 * Exit 0 = Core conformant and every declared profile passed,
 *      1 = not Core conformant,
 *      2 = could not run,
 *      3 = Core conformant, but a declared profile failed (section 8: profiles
 *          do not change Sections 3-7, and R-8.1 keeps Core unconditional, so a
 *          profile failure is reported beside the Core verdict, not inside it).
 */

import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { compareSelftest } from "./selftest.mjs";
import { frameBytes, encodeT0, decodeT0 } from "./abf.mjs";

const results = [];
const pass = (id, msg) => results.push({ ok: true, id, msg });
const fail = (id, msg) => results.push({ ok: false, id, msg });
const warn = (id, msg) => results.push({ ok: null, id, msg });

function loadCapability(path) {
  const cap = JSON.parse(readFileSync(path, "utf8"));
  if (!["0.1", "0.2"].includes(cap.ase_version) || (suiteVersion && cap.ase_version !== suiteVersion)) {
    console.error(`capability declares ase_version ${cap.ase_version}; expected ${suiteVersion ?? "0.1 or 0.2"}`);
    process.exit(2);
  }
  return cap;
}

function checkArchive(cap, capPath, framesPath, recordCount) {
  const path = join(dirname(capPath), "manifest.json");
  if (!cap.archive && !existsSync(path)) return;
  try {
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    const matches = [capPath, framesPath].every(file => {
      const digest = createHash("sha256").update(readFileSync(file)).digest("hex");
      return manifest.sha256?.[basename(file)] === digest;
    });
    if (matches && manifest.record_count === recordCount && typeof manifest.complete === "boolean" &&
        manifest.complete === cap.capture_complete) {
      pass("R-9.7", "JSON archive members, record count and completeness match the manifest");
    } else fail("R-9.7", "JSON archive members, record count or completeness disagree with the manifest");
  } catch (error) {
    fail("R-9.7", `cannot read JSON archive manifest: ${error.message}`);
  }
}

function loadFrames(path) {
  let t1Bytes = 0;
  const records = readFileSync(path, "utf8")
    .split(/\r?\n/)
    .filter(l => l.trim())
    .map((l, i) => {
      try {
        const record = JSON.parse(l);
        if (record?.tier === "t1") t1Bytes += Buffer.byteLength(l, "utf8");
        return record;
      } catch {
        console.error(`frames line ${i + 1}: not valid JSON`);
        process.exit(2);
      }
    });
  return { records, t1Bytes };
}

// ---------------------------------------------------------------- §4.2 montage
const SYSTEMS = ["ase.eeg.1020.v1", "ase.limb.v1", "ase.face.v1", "ase.opaque.v1"];
const REGIONS = {
  "ase.eeg.1020.v1": "frontal central temporal parietal occipital parieto-occipital scalp whole-head",
  "ase.limb.v1": "forearm-proximal forearm-mid forearm-distal upper-arm wrist thigh shank neck-anterior neck-posterior",
  "ase.face.v1": "brow eye cheek mouth jaw whole-face",
  "ase.opaque.v1": "device body handheld wrist forearm head face unknown",
};
const LABELS = {
  label: "Fp1 Fp2 Fpz AF3 AF4 AF7 AF8 AFz F7 F5 F3 F1 Fz F2 F4 F6 F8 FT7 FC5 FC3 FC1 FCz FC2 FC4 FC6 FT8 T7 C5 C3 C1 Cz C2 C4 C6 T8 TP7 CP5 CP3 CP1 CPz CP2 CP4 CP6 TP8 P7 P5 P3 P1 Pz P2 P4 P6 P8 PO7 PO5 PO3 POz PO4 PO6 PO8 O1 Oz O2 Iz A1 A2 M1 M2 T3 T4 T5 T6",
  muscle: "frontalis corrugator-supercilii orbicularis-oculi orbicularis-oris zygomaticus-major zygomaticus-minor buccinator masseter mentalis depressor-anguli-oris levator-labii-superioris",
};

function inVocabulary(token, vocabulary, allowExtension = true) {
  return typeof token === "string" && (vocabulary.split(" ").includes(token) ||
    (allowExtension && /^[a-z][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*){2,}$/.test(token)));
}

const SIDES = ["left", "right", "midline", "bilateral", "n/a"];
const ARRANGEMENTS = ["circumferential", "linear", "grid", "scattered", "single"];
// axial_mm is deliberately not here: R-4.2.3 names it, so its absence is
// reported under R-4.2.3 rather than folded into the generic R-4.2 check.
const POS_KEYS = {
  "ase.eeg.1020.v1": ["label"],
  "ase.limb.v1": ["angle_deg"],
  "ase.face.v1": ["muscle"],
};

function checkMontage(sig, current) {
  const m = sig.montage;
  if (typeof m === "string") {
    return fail("R-4.2", "signal.montage is a free string; 0.1 requires a structured descriptor");
  }
  if (!m || typeof m !== "object") {
    return fail("R-4.2", "signal.montage missing; devices are not montage-comparable without it");
  }
  if (!SYSTEMS.includes(m.system)) {
    return fail("R-4.2", `montage.system "${m.system}" is not a registered coordinate system`);
  }
  for (const [field, allowed] of [["side", SIDES], ["arrangement", ARRANGEMENTS]]) {
    if (!allowed.includes(m[field])) fail("R-4.2", `montage.${field} "${m[field]}" not in vocabulary`);
  }
  if (!m.site) fail("R-4.2", "montage.site missing");
  const reference = m.reference;
  const registered = typeof reference === "string" &&
    /^(?:monopolar-\S+|differential-adjacent|differential-pair|average|laplacian)$/.test(reference);
  const inertial = reference === "device-body-frame" && sig.kind === "imu" && m.system === "ase.opaque.v1";
  if (!registered && !(current && (reference === "unknown" || inertial))) {
    fail("R-4.2", `montage.reference "${m.reference}" outside the R-4.2 reference vocabulary`);
  }
  if ((current || m.system === "ase.limb.v1") &&
      !inVocabulary(m.site, REGIONS[m.system], current)) {
    fail("R-4.2", `montage.site "${m.site}" outside the ${m.system} vocabulary`);
  }
  if (current && reference === "unknown") warn("R-4.2", "effective reference unknown; reference-based montage comparison is unassessed");

  if (m.system === "ase.opaque.v1") {
    if (!m.geometry_id) {
      fail("R-4.2.1", "ase.opaque.v1 without geometry_id: not comparable even with another unit of the same model");
    } else {
      pass("R-4.2.1", `opaque montage carries geometry_id "${m.geometry_id}" — comparable within model, not across`);
    }
    return warn("R-4.2", "montage system is ase.opaque.v1: not montage-comparable across models");
  }
  const need = POS_KEYS[m.system];
  const pos = m.positions;
  if (!Array.isArray(pos) || pos.length !== sig.channels) {
    return fail("R-4.2", `montage.positions has ${pos?.length ?? 0} entries for ${sig.channels} channels`);
  }
  if (current && need.some(key => LABELS[key] &&
      pos.some(position => !inVocabulary(position[key], LABELS[key])))) {
    fail("R-4.2", "montage position uses a label or muscle outside its system's vocabulary");
  }
  const chans = new Set(pos.map((p) => p.ch));
  if (chans.size !== pos.length) fail("R-4.2", "montage.positions contains duplicate ch indices");
  const bad = pos.find((p) => need.some((k) => p[k] === undefined));
  if (bad) {
    return fail("R-4.2", `montage.positions ch ${bad.ch} missing ${need.join("/")} required by ${m.system}`);
  }
  pass("R-4.2", `montage ${m.system} ${m.site}/${m.side}, ${pos.length} positions checked for coordinate fields`);

  // R-4.2.3: axial placement is not permutation-like, so it must be real.
  if (m.system === "ase.limb.v1") {
    const axial = pos.map((p) => p.axial_mm);
    const undeclared = pos.filter((p) => !Number.isFinite(p.axial_mm));
    if (undeclared.length) {
      fail("R-4.2.3", `axial_mm missing or non-numeric on ch ${undeclared.map((p) => p.ch).join(", ")}; ase.limb.v1 requires it for every channel`);
    } else if (axial.every((v) => v === axial[0]) && m.arrangement !== "circumferential") {
      warn("R-4.2.3", "every channel declares the same axial_mm on a non-circumferential array — check this is real and not a placeholder");
    } else {
      pass("R-4.2.3", `axial extent ${Math.min(...axial)}–${Math.max(...axial)} mm declared`);
    }
  }
}

// ---------------------------------------------------------------- §4.3 clock
function checkClock(cap) {
  const c = cap.clock;
  if (!c) return fail("R-4.3", "no clock block; a host cannot tell whether t_wall_ms is meaningful");
  if (typeof c.rtc !== "boolean") fail("R-4.3", "clock.rtc must be stated true or false");
  if (!["boot", "session"].includes(c.mono_epoch)) {
    fail("R-4.3", `clock.mono_epoch "${c.mono_epoch}" invalid; a Unix-epoch ns clock exceeds JSON's exact integer range`);
  }
  // ASE-0.1 R-4.3: the clock block MUST state the worst-case drift in ppm, so
  // under 0.1 only a number passes. ASE-0.2 R-4.3 also accepts null.
  const v01 = cap.ase_version === "0.1";
  if (c.drift_ppm_max === undefined) {
    fail("R-4.3", v01 ? "clock.drift_ppm_max absent; ASE-0.1 requires the worst-case drift in ppm"
      : "clock.drift_ppm_max absent; state a number, or null if none was stated or measured");
  } else if (c.drift_ppm_max === null) {
    if (v01) fail("R-4.3", "clock.drift_ppm_max is null; ASE-0.1 requires a numeric drift bound (null is ASE-0.2)");
    else warn("R-4.3", "clock.drift_ppm_max is null; hosts must treat drift as unbounded");
  } else if (typeof c.drift_ppm_max !== "number" || c.drift_ppm_max < 0) {
    fail("R-4.3", `clock.drift_ppm_max ${JSON.stringify(c.drift_ppm_max)} is not a non-negative number${v01 ? "" : " or null"}`);
  }
  if (typeof c.rtc === "boolean" && ["boot", "session"].includes(c.mono_epoch)) {
    pass("R-4.3", `clock declared: rtc=${c.rtc}, mono epoch ${c.mono_epoch}`);
  }
}

// ------------------------------------------------- §4.4 / §7.2 transport feasibility
function isLocalBinding(uri) {
  if (typeof uri !== "string") return false;
  if (/^(?:usb-cdc|(?:usb|usb-cdc|serial|ble):\/\/[^\s]+)$/i.test(uri)) return true;
  if (isUdpLoopback(uri)) return true;
  try {
    const url = new URL(uri);
    return ["ws:", "wss:"].includes(url.protocol) &&
      (url.hostname === "localhost" || url.hostname === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(url.hostname));
  } catch {
    return false;
  }
}

// §7.1 allows "a loopback socket" without naming the protocol, so a UDP socket
// on 127.0.0.0/8 is local. §10 defines no UDP binding, which R-7.1 reports.
function isUdpLoopback(uri) {
  if (typeof uri !== "string") return false;
  try {
    const url = new URL(uri);
    return url.protocol === "udp:" && /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
  } catch {
    return false;
  }
}

function checkTransports(cap, t1, records, t1Bytes) {
  const list = cap.transport ?? [];
  const current = cap.ase_version === "0.2";
  if (list.some((t) => typeof t === "string")) {
    return fail("R-4.4", "transport[] entries are bare strings; 0.1 requires {uri, encodings, max_sustained_kbps}");
  }
  let complete = list.length > 0;
  for (const t of list) {
    for (const field of ["uri", "encodings", "max_sustained_kbps"]) {
      if (t[field] === undefined) { fail("R-4.4", `transport ${t.uri ?? "?"} missing ${field}`); complete = false; }
    }
  }
  if (complete) pass("R-4.4", `${list.length} transport(s), each with uri, encodings and max_sustained_kbps`);
  if (!t1 || !t1.dim || !t1.stride_ms) return;

  const lossless = t1.lossless_encodings;
  if (lossless !== undefined || list.some(t => t.encodings?.includes("abf"))) {
    if (!Array.isArray(lossless) || !lossless.every(e => ["f32", "f16", "i16"].includes(e))) {
      fail("R-9.1", "missing or invalid t1.lossless_encodings declaration");
    } else pass("R-9.1", `declared within tolerance: ${lossless.join(", ")}`);
  }
  const frames = records.filter(f => f.tier === "t1");
  if (!frames.length) return;
  const kbps = bytes => 8 * bytes / (frames.length * t1.stride_ms);
  const jsonRate = kbps(t1Bytes);
  const local = list.filter(t => isLocalBinding(t.uri));
  const fits = (t, enc, rate) => t.encodings?.includes(enc) && rate <= t.max_sustained_kbps;
  const declaredWidths = Array.isArray(lossless) ? lossless : [];
  const widths = current ? declaredWidths.filter(e => ["f32", "f16", "i16"].includes(e))
    : ["f32", ...declaredWidths.filter(e => ["f16", "i16"].includes(e))];
  let abfRoute;
  for (const venc of widths) {
    const size = frames.reduce((n, f) => n + frameBytes({
      dim: t1.dim, venc, channels: cap.signal?.channels ?? 0, perChannelQuality: Array.isArray(f.quality),
      wall: f.t_wall_ms !== undefined, adapt: f.adapt_state !== undefined, anchor: f.anchor !== undefined,
    }), 0);
    const route = local.find(t => fits(t, "abf", kbps(size)));
    if (route) {
      abfRoute = `live ABF ${venc} fits ${route.uri} (${kbps(size).toFixed(2)} kbps)`;
      break;
    }
  }
  if (current) {
    const modes = local.filter(t => t.encodings?.includes("json") || t.encodings?.includes("abf"));
    const formats = modes.map(t => `${t.uri}: ${t.live_encoding} (${t.serialization})`).join(", ");
    const rateText = `${jsonRate.toFixed(2)} kbps of captured T1 JSON at the declared stride` +
      (formats ? `; declared live modes: ${formats}` : "");
    for (const t of modes) {
      if (!t.encodings.includes(t.live_encoding) || !t.serialization?.trim()) {
        fail("R-9.6", `${t.uri} must declare live_encoding and serialization`);
      }
    }
    if (jsonRate > 30) warn("R-9.6", rateText);
    else pass("R-9.6", rateText);
    if (jsonRate >= 35 && !abfRoute) fail("R-9.6", `${rateText} and no feasible local ABF path`);
    const json = local.find(t => !/^ble:/i.test(t.uri) && fits(t, "json", jsonRate));
    if (abfRoute) pass("R-7.2", abfRoute);
    else if (json) pass("R-7.2", `${rateText} fits ${json.uri}`);
    else if (local.length) fail("R-7.2", "no local transport has the encoding and capacity for live T1");
    return;
  }
  if (abfRoute) return pass("R-7.2", abfRoute);
  // §9.1 gives one significant digit. Flag a marginal excess for review
  // until A05 defines the boundary. An archival JSONL may represent live ABF.
  const jsonTooFast = Math.round(jsonRate / 10) > 3;
  const rateText = `${jsonRate.toFixed(2)} kbps of captured T1 JSON at the declared stride`;
  if ((local.length ? local : list).some(t => t.encodings?.includes("json") && !/^file:/i.test(t.uri))) {
    if (jsonTooFast) fail("§9.1", `${rateText} exceeds ~30 kbps and no feasible local ABF route is declared`);
    else if (jsonRate > 30) warn("§9.1", `${rateText} is near the approximate 30 kbps limit`);
    else pass("§9.1", rateText);
  }
  if (!local.length) return; // R-7.1 reports the missing binding.
  const json = local.find(t => !/^ble:/i.test(t.uri) && fits(t, "json", jsonRate));
  if (!json) fail("R-7.2", "no local transport has the encoding and capacity for live T1");
  else if (!jsonTooFast) pass("R-7.2", `${rateText} fits ${json.uri}`);
}

// ---------------------------------------------------------------- §5.7 self-test
function checkSelftest(cap, actual) {
  const st = cap.selftest;
  if (cap.ase_version === "0.2" && st) {
    if (!st.input_mapping?.trim() || !st.injection_point?.trim()) {
      fail("R-5.7.2", "declare the production input mapping and injection point");
    }
    const evidence = st.repeatability;
    if (!evidence?.builds?.length || !Number.isFinite(evidence.max_error) ||
        evidence.max_error < 0 || evidence.max_error > st.tolerance) {
      fail("R-5.7.2", "declare tested builds and repeatability error within tolerance");
    }
    if (actual === null) warn("R-5.7.2", "No runtime self-test result was compared");
  }
  if (!st) {
    return fail("R-5.7", "no selftest block; R-5.4 cannot be verified across a firmware update without one");
  }
  if (st.input !== "ase.selftest.v1") return fail("R-5.7", `selftest.input "${st.input}" unrecognised`);
  if (!Array.isArray(st.expected) || st.expected.length === 0) {
    return fail("R-5.7", "selftest.expected missing or empty");
  }
  if (cap.t1?.dim !== undefined && st.expected.length !== cap.t1.dim) {
    fail("R-5.7", `selftest.expected has ${st.expected.length} values, declared t1.dim is ${cap.t1.dim}`);
  }
  if (!(st.tolerance > 0)) fail("R-5.7", "selftest.tolerance must be positive");
  if (!st.expected.every((v) => Number.isFinite(v))) fail("R-5.7", "selftest.expected contains non-finite values");

  if (actual) {
    const r = compareSelftest(actual, st.expected, st.tolerance);
    r.ok
      ? pass("R-5.7", `device self-test output matches descriptor (worst |Δ| ${r.worst.toExponential(2)})`)
      : fail("R-5.7", `device self-test output does not match its own descriptor: ${r.reason}`);
  } else {
    pass("R-5.7", `selftest declared, ${st.expected.length} dims, tol ${st.tolerance}`);
  }
}

// ---------------------------------------------------- §5.4 across firmware versions
function compareVersions(a, b) {
  const version = a.ase_version === b.ase_version ? a.ase_version : `${a.ase_version} → ${b.ase_version}`;
  console.log(`ASE-${version} cross-version check — ${a.vendor} ${a.model}: fw ${a.firmware} vs fw ${b.firmware}\n`);
  if (a.vendor !== b.vendor || a.model !== b.model) {
    console.error("refusing to compare two different models");
    process.exit(2);
  }
  if (a.firmware === b.firmware) warn("R-5.4", "both captures report the same firmware version");

  const spaceSame = a.t1?.feature_space === b.t1?.feature_space;
  const stA = a.selftest, stB = b.selftest;
  if (!stA || !stB) {
    fail("R-5.7", "both descriptors need a selftest block for a cross-version verdict");
  } else {
    const tol = Math.max(stA.tolerance, stB.tolerance);
    const r = compareSelftest(stB.expected, stA.expected, tol);
    if (spaceSame && !r.ok) {
      fail("R-5.4", `feature_space "${a.t1.feature_space}" unchanged but the transform moved: ${r.reason} — every encoder fitted against it is now silently wrong`);
    } else if (spaceSame && r.ok) {
      pass("R-5.4", "feature_space unchanged and published self-test vectors match within tolerance");
    } else if (!spaceSame && !r.ok) {
      pass("R-5.4", `transform changed and feature_space was re-pinned ("${a.t1?.feature_space}" -> "${b.t1?.feature_space}")`);
    } else {
      warn("R-5.4", "feature_space changed and the published self-test vectors still match within tolerance");
    }
  }
  const uris = cap => (cap.transport ?? []).map(t => typeof t === "string" ? t : t.uri);
  const lostTiers = (a.tiers ?? []).filter(t => !(b.tiers ?? []).includes(t));
  const remaining = new Set(uris(b));
  const lostUris = uris(a).filter(uri => !remaining.has(uri));
  if (lostTiers.length || lostUris.length || !spaceSame) {
    const changes = [...lostTiers, ...lostUris, ...(spaceSame ? [] : ["feature_space changed"])];
    warn("R-7.5", `install notice required (${changes.join(", ")}); verify against the install flow`);
  }
  if (!spaceSame) {
    if (b.previous_feature_space !== a.t1?.feature_space) {
      fail("R-7.5.1", "new firmware does not declare previous_feature_space; the refit window is unverifiable");
    } else pass("R-7.5.1", `previous feature space "${b.previous_feature_space}" declared for the refit window`);
  }
}

// ---------------------------------------------------------------- §4, §7
function checkCapability(cap, records, t1Bytes) {
  const current = cap.ase_version === "0.2";
  const tiers = cap.tiers ?? [];
  if (current) {
    if (typeof cap.capture_complete !== "boolean") fail("R-11.6", "capture_complete must be declared");
    for (const field of ["requires_account", "requires_network", "developer_gate"]) {
      if (typeof cap[field] !== "boolean") fail("R-11.7", `${field} must be declared as a boolean`);
    }
  }
  if (tiers.includes("t1")) pass("R-3.1", "T1 declared");
  else fail("R-3.1", "T1 is not in tiers[]; T0-only export is not ASE-Core conformant");

  for (const field of ["vendor", "model", "firmware"]) {
    if (!cap[field]) fail("R-4.1", `capability missing ${field}`);
  }
  if (!Array.isArray(cap.transport) || cap.transport.length === 0) {
    fail("R-4.1", "capability declares no transport");
  }
  checkClock(cap);

  const sig = cap.signal ?? {};
  if (sig.kind && sig.channels > 0 && sig.sample_rate_hz > 0) {
    pass("R-4.1", `signal ${sig.kind}, ${sig.channels}ch @ ${sig.sample_rate_hz}Hz`);
  } else {
    fail("R-4.1", "signal.kind / channels / sample_rate_hz incomplete");
  }
  checkMontage(sig, current);

  const t1 = cap.t1 ?? null;
  if (!t1) {
    fail("R-4.1", "no t1 block describes the exported feature space");
  } else {
    for (const field of ["feature_space", "dim", "window_ms", "stride_ms", "producer", "documentation"]) {
      if (t1[field] === undefined) fail("R-4.1", `t1.${field} missing`);
    }
    if (t1.producer === "model" && !/[.:@\-_]v?\d/.test(String(t1.feature_space))) {
      warn("R-5.4", `feature_space "${t1.feature_space}" carries no version token; a model update will silently invalidate every fitted encoder`);
    }
    if (current) {
      if (cap.archive && t1.acquisition_latency_unavailable_reason?.trim()) {
        warn("R-5.3", `Live acquisition latency unassessed: ${t1.acquisition_latency_unavailable_reason}`);
      } else if (![t1.latency_typ_ms, t1.latency_max_ms].every(n => Number.isFinite(n) && n >= 0) ||
                 t1.latency_max_ms < t1.latency_typ_ms || !t1.latency_conditions?.trim()) {
        fail("R-5.3", "supply ordered, nonnegative typical and maximum latency with measurement conditions");
      } else pass("R-5.3", "latency and its measurement conditions declared");
      if (t1.adaptive && !["adapted", "non-adaptive"].includes(t1.active_mode)) {
        fail("R-5.5", "adaptation support requires a declared initial active_mode");
      }
      if (sig.kind === "eeg" && t1.impedance_unavailable_reason?.trim()) {
        warn("R-5.6", `Full EEG quality unassessed: ${t1.impedance_unavailable_reason}`);
      }
    } else if (t1.latency_max_ms === undefined) fail("R-5.3", "t1.latency_max_ms not documented");
    else pass("R-5.3", `worst-case latency documented (${t1.latency_max_ms} ms)`);

    // R-5.4.1 — the identifier pins which transform ran, not the order of the
    // answer. A consumer that guesses wrong reduces amplitude together with
    // waveform length and never fails anything.
    const LAYOUTS = ["feature-major", "channel-major", "opaque"];
    if (t1.layout === undefined) {
      fail("R-5.4.1", `t1.layout missing; a consumer cannot tell whether values[] runs channels-within-features or the other way round (one of ${LAYOUTS.join(", ")})`);
    } else if (!LAYOUTS.includes(t1.layout)) {
      fail("R-5.4.1", `t1.layout "${t1.layout}" is not one of ${LAYOUTS.join(", ")}`);
    } else if (t1.layout !== "opaque" && sig.channels > 0 && t1.dim % sig.channels !== 0) {
      fail("R-5.4.1", `t1.layout "${t1.layout}" claims values[] factors into channels x features, but dim ${t1.dim} is not a multiple of signal.channels ${sig.channels}`);
    } else if (t1.layout === "opaque" && t1.cross_user_margin !== undefined) {
      fail("R-5.4.1", "t1.layout is opaque, so no consumer can compute the channel-mean reduction the stated cross_user_margin is measured against");
    } else {
      pass("R-5.4.1", t1.layout === "opaque"
        ? "values[] declared opaque; no per-channel reduction is offered"
        : `values[] declared ${t1.layout}, ${t1.dim / sig.channels} features x ${sig.channels} channels`);
    }

    if (t1.adaptive === true && t1.non_adaptive_mode !== true) {
      // R-5.5.1 — an adaptation fitted upstream and frozen has no switch to
      // offer. That is conformant only if the descriptor says so in full;
      // otherwise "no non-adaptive mode" is indistinguishable from "we did not
      // build one", which is the case R-5.5 was written against.
      if (t1.adapt_scope === "frozen") {
        const missing = ["adapt_fitted_on"].filter((f) => t1[f] === undefined);
        if (t1.non_adaptive_mode !== false) {
          fail("R-5.5.1", "adapt_scope is frozen but non_adaptive_mode is not declared false");
        } else if (missing.length) {
          fail("R-5.5.1", `adapt_scope is frozen but omits ${missing.join(", ")} — a frozen adaptation a consumer cannot read about is an undeclared one`);
        } else {
          pass("R-5.5.1", "per-user adaptation declared frozen upstream, with no non-adaptive mode and what was fitted stated");
        }
      } else {
        fail("R-5.5", "exported T1 is per-user adaptive with no non-adaptive mode offered");
      }
    } else if (t1.adapt_scope !== undefined) {
      fail("R-5.5.1", "adapt_scope is declared on a device that is not adaptive without a non-adaptive mode");
    }

    // R-11.5 — the margin itself is measured on the vendor's own data, which the
    // suite never sees. What the suite can decide is whether a stated margin was
    // stated readably: an interval with no task, no subject count and no
    // resampling unit is not a claim anyone can weigh.
    const m = t1.cross_user_margin;
    if (m !== undefined) {
      const missing = ["margin", "ci_low", "ci_high", "task", "subjects", "bootstrap_unit"]
        .filter((f) => m[f] === undefined);
      if (missing.length) {
        fail("R-11.5", `t1.cross_user_margin states a margin but omits ${missing.join(", ")}`);
      } else if (!(m.ci_low > 0)) {
        warn("R-11.5", `declared margin CI [${m.ci_low}, ${m.ci_high}] does not exclude zero; the feature space is not shown to beat its own channel-mean reduction`);
      } else if (m.bootstrap_unit !== "subject") {
        warn("R-11.5", `margin resampled over ${m.bootstrap_unit}, not subject; if subjects recur across ${m.bootstrap_unit}s the interval is narrower than a subject-level one`);
      } else {
        pass("R-11.5", `cross-user margin ${m.margin} CI [${m.ci_low}, ${m.ci_high}] over ${m.subjects} subjects on "${m.task}"`);
      }

      // R-11.5.1 — the same space measured on CEMHSEY reports +0.093 at one
      // donning and +0.177 at ten, so a margin without its enrollment is not
      // comparable with anyone else's.
      const e = ["enrollment_samples", "enrollment_donnings"].filter((f) => m[f] === undefined);
      if (e.length) {
        fail("R-11.5.1", `a stated margin must carry the enrollment it was measured at; missing ${e.join(", ")}`);
      } else if (m.enrollment_is_shipped === false) {
        warn("R-11.5.1", `margin measured at ${m.enrollment_donnings} donnings, which is not the enrollment the product ships with; it describes a regime the user is not in`);
      } else {
        pass("R-11.5.1", `margin measured at ${m.enrollment_samples} samples over ${m.enrollment_donnings} donning session(s)`);
      }

      // R-11.5.2 — identical pipelines in both arms is necessary and not
      // sufficient. A fitted step with one free parameter per feature inverted
      // the sign of this margin on CEMHSEY (+0.422 -> -0.126 at one donning),
      // because the richer space must estimate more of them from the same rows.
      if (m.pipeline === undefined) {
        fail("R-11.5.2", "a stated margin must describe the transform from exported frames to retrieval score");
      } else if (m.pipeline_scales_with_dim === undefined) {
        fail("R-11.5.2", "pipeline stated without saying whether any fitted step's parameter count scales with the feature dimension");
      } else if (m.pipeline_scales_with_dim && m.margin_without_dim_scaled_step === undefined) {
        fail("R-11.5.2", "pipeline contains a fitted step whose parameters scale with dim; the margin must also be reported under a pipeline without one");
      } else if (m.pipeline_scales_with_dim) {
        pass("R-11.5.2", `pipeline "${m.pipeline}" scales with dim; second margin ${m.margin_without_dim_scaled_step} reported without that step`);
      } else {
        pass("R-11.5.2", `pipeline "${m.pipeline}", no fitted step scaling with dim`);
      }

      // R-11.5.3 — on THINGS-EEG2 the same space and pipeline yield -0.017 at a
      // 2-way decision and +0.003 at 100-way, and fail at 1 averaged repetition
      // while clearing at 80. A task named only in prose hides both knobs.
      const t = ["task_cardinality", "task_trial_depth", "task_cue_selection"]
        .filter((f) => m[f] === undefined);
      if (t.length) {
        fail("R-11.5.3", `a stated task must say how it was set up; missing ${t.join(", ")}`);
      } else if (!Number.isInteger(m.task_cardinality) || m.task_cardinality < 2) {
        fail("R-11.5.3", `task_cardinality ${m.task_cardinality} is not a decision among two or more candidates`);
      } else if (!Number.isInteger(m.task_trial_depth) || m.task_trial_depth < 1) {
        fail("R-11.5.3", `task_trial_depth ${m.task_trial_depth} is not a count of repetitions averaged per exported frame`);
      } else {
        // Both remaining checks are reported, not chained: a task can be at the
        // wrong operating point AND have a selected cue set, and each costs the
        // margin its own amount.
        let clean = true;
        if (m.task_matches_product === false) {
          warn("R-11.5.3", `margin measured at ${m.task_cardinality}-way over ${m.task_trial_depth} averaged repetition(s), which is not what the product operates at`);
          clean = false;
        }
        if (m.task_cue_selection !== "none") {
          warn("R-11.5.3", `cue set selected by "${m.task_cue_selection}"; selection on any data can double a margin without changing the space`);
          clean = false;
        }
        if (clean) {
          pass("R-11.5.3", `task is ${m.task_cardinality}-way over ${m.task_trial_depth} averaged repetition(s), cue set unselected`);
        }
      }
    }
  }

  // R-6.2 is a MUST, and a property of the descriptor, so it is checked here
  // rather than after the frames (which return early on a T1-less capture).
  // It used to be a warning, which meant the clause had no way to fail.
  if (cap.don_count === undefined) {
    fail("R-6.2", "capability does not expose don_count; a host cannot see where donnings break");
  } else if (current && cap.don_count === null && cap.archive?.don_count_unavailable_reason?.trim()) {
    warn("R-6.2", `Historical don count unassessed: ${cap.archive.don_count_unavailable_reason}`);
  } else if (!Number.isInteger(cap.don_count) || cap.don_count < 0) {
    fail("R-6.2", `don_count ${JSON.stringify(cap.don_count)} is not a non-negative integer count`);
  } else pass("R-6.2", `don_count exposed (${cap.don_count})`);

  checkTransports(cap, t1, records, t1Bytes);

  // §7 — access, locality, rights. Checked for every device, including one that
  // fails §3: a T0-only device's terms are exactly what needs to be on record.
  if (cap.requires_network === true) fail("R-7.1", "T1 export requires network; local interface is mandatory");
  else pass("R-7.1", "no network required for export");
  if (cap.requires_account === true) fail("R-7.1", "T1 export requires an account");
  const local = (cap.transport ?? []).some((t) => {
    const uri = typeof t === "string" ? t : t.uri ?? "";
    return isLocalBinding(uri);
  });
  if (local) pass("R-7.1", "at least one local transport");
  else fail("R-7.1", "no local transport (USB / BLE / loopback) among transports");
  for (const t of cap.transport ?? []) {
    const uri = typeof t === "string" ? t : t.uri ?? "";
    if (isUdpLoopback(uri)) warn("R-7.1", `${uri} is a UDP loopback socket, not a binding defined in §10`);
  }

  if (cap.developer_gate === true) {
    fail("R-7.3", "T1 access gated behind an approved-developer programme; must be user-grantable");
  } else pass("R-7.3", "access is user-grantable");

  const cross = cap.terms?.cross_user_processing_permitted;
  if (cross === true) pass("R-7.4", "terms permit joint processing across consenting users");
  else if (cross === false) fail("R-7.4", "terms prohibit joint processing across consenting users");
  else fail("R-7.4", "terms.cross_user_processing_permitted not stated; silence here is where interop dies");

  return { t1 };
}

// ---------------------------------------------------------------- §5, §6
function checkFrames(cap, allFrames, t1) {
  if (allFrames.length === 0) return fail("R-5.1", "no frames supplied");

  // T0 records are examined by checkEvents(), so they are not "unexamined" any
  // more; only a tier this suite genuinely does not read gets the warning.
  const supportedTiers = cap.ase_version === "0.2" ? ["t0", "t1", "t2", "t3"] : ["t0", "t1"];
  const unread = allFrames.filter((f) => !supportedTiers.includes(f.tier));
  if (unread.length > 0) {
    const kinds = [...new Set(unread.map((f) => String(f.tier)))].join(", ");
    warn("R-5.1", `${unread.length} record(s) of tier ${kinds} not examined by this check`);
  }
  const frames = allFrames.filter((f) => f.tier === "t1");
  if (frames.length === 0) {
    return fail("R-5.1", "capture contains no T1 frames; there is nothing for a third party to build on");
  }

  const dim = t1?.dim;
  const channels = cap.signal?.channels;
  const hasRtc = cap.clock?.rtc;
  const declaredSpace = t1?.feature_space;
  const spaces = new Set();
  const sessions = new Map();
  let monoOk = true, seqOk = true, dimOk = true, qualityOk = true, finiteOk = true;
  let adaptMissing = false, wallMissing = false, wallInvented = false, monoRange = true;
  const adaptSeen = new Map();
  let adaptDrifted = false;
  let qualityLenOk = true;
  const v02 = cap.ase_version === "0.2";
  const requiresChannelQuality = v02 && ["semg", "eeg", "imu", "eye", "face"].includes(cap.signal?.kind);
  const modeBySession = new Map();
  let gaps = 0;

  frames.forEach((f, i) => {
    const at = `frame ${i}`;
    for (const field of ["t_mono_ns", "session_id", "seq", "feature_space", "values", "quality"]) {
      if (f[field] === undefined) {
        fail("R-5.1", `${at}: required field ${field} missing`);
      }
    }
    if (hasRtc === true && f.t_wall_ms === undefined) wallMissing = true;
    if (hasRtc === false && f.t_wall_ms !== undefined) wallInvented = true;
    if (f.t_mono_ns > Number.MAX_SAFE_INTEGER) monoRange = false;
    spaces.add(f.feature_space);

    if (!Array.isArray(f.values) || (dim && f.values.length !== dim)) dimOk = false;
    if (Array.isArray(f.values) && !f.values.every((v) => Number.isFinite(v))) finiteOk = false;

    const q = f.quality;
    const inUnit = (v) => typeof v === "number" && v >= 0 && v <= 1;
    if (!(inUnit(q) || (Array.isArray(q) && q.every(inUnit)))) qualityOk = false;
    if (Array.isArray(q) && channels !== undefined && q.length !== channels) qualityLenOk = false;

    if (requiresChannelQuality && !Array.isArray(q)) qualityLenOk = false;
    if (v02 && f.rail_fraction !== undefined &&
        (!Array.isArray(f.rail_fraction) || f.rail_fraction.length !== channels || !f.rail_fraction.every(inUnit))) {
      qualityOk = false;
    }
    if (v02 && f.t1_mode !== undefined) {
      if (!t1?.adaptive || !["adapted", "non-adaptive"].includes(f.t1_mode) ||
          (t1.adapt_scope === "frozen" && f.t1_mode !== "adapted")) {
        fail("R-5.5", `${at}: invalid adaptation announcement`);
      } else modeBySession.set(f.session_id, f.t1_mode);
    }
    const adapted = v02 ? (modeBySession.get(f.session_id) ?? t1?.active_mode) === "adapted" : t1?.adaptive === true;
    if (adapted && f.adapt_state === undefined) adaptMissing = true;
    if (f.adapt_state !== undefined) {
      const was = adaptSeen.get(f.session_id);
      if (was === undefined) adaptSeen.set(f.session_id, f.adapt_state);
      else if (was !== f.adapt_state) adaptDrifted = true;
    }

    // R-5.2 monotonicity is per SESSION, not per capture. R-4.3 lets the epoch
    // be session start, so a capture holding several sessions restarts
    // t_mono_ns at every one of them; a capture-wide comparison would fail a
    // conformant multi-session export. (Found by the Python producer in
    // apps/replay, whose DB5 captures carry one session per exercise file.)
    const prev = sessions.get(f.session_id);
    if (!Number.isInteger(f.t_mono_ns)) monoOk = false;
    if (prev !== undefined) {
      if (f.t_mono_ns < prev.mono) monoOk = false;
      if (f.seq <= prev.seq) seqOk = false;
      if (f.seq > prev.seq + 1) gaps++;
    }
    sessions.set(f.session_id, { seq: f.seq, mono: f.t_mono_ns });
  });

  monoOk ? pass("R-5.2", "t_mono_ns present, integral, non-decreasing")
         : fail("R-5.2", "t_mono_ns missing, non-integral, or goes backwards");
  dimOk ? pass("R-5.1", `all values[] match declared dim ${dim}`)
        : fail("R-5.1", `values[] length disagrees with declared t1.dim ${dim}`);
  if (!finiteOk) fail("R-5.1", "values[] contains NaN or Infinity");
  qualityOk ? pass("R-5.6", "quality present and in 0..1")
            : fail("R-5.6", "quality missing or out of range");
  if (!qualityLenOk) {
    fail("R-5.6", `per-channel quality array length disagrees with signal.channels (${channels}) — quality is per channel, not per feature dimension`);
  }
  if (!monoRange) fail("R-5.2", "t_mono_ns exceeds 2^53 — a Unix-epoch nanosecond clock, which JSON cannot represent exactly");
  if (wallMissing) fail("R-5.1", "clock.rtc is true but frames carry no t_wall_ms");
  if (wallInvented) fail("R-5.1", "clock.rtc is false but frames carry t_wall_ms — a device without an RTC must omit it, not invent one");
  if (hasRtc === false && !wallInvented) pass("R-5.1", "no RTC declared and no invented wall clock in frames");
  seqOk ? pass("R-5.3", `seq strictly increasing per session (${gaps} visible gap(s))`)
        : fail("R-5.3", "seq repeats or decreases within a session — reordering or renumbering");
  if (adaptMissing) fail("R-5.5", "adaptive T1 declared but frames carry no adapt_state");
  if (t1?.adapt_scope === "frozen") {
    adaptDrifted
      ? fail("R-5.5.1", "adapt_scope is frozen but adapt_state changes within a session — a frozen adaptation is one that does not move while a session is open")
      : pass("R-5.5.1", `adapt_state constant within each of ${adaptSeen.size} session(s)`);
  }

  if (spaces.size === 1) {
    const [only] = [...spaces];
    if (declaredSpace && only !== declaredSpace) {
      fail("R-5.4", `frames report feature_space "${only}" but capability declares "${declaredSpace}"`);
    } else pass("R-5.4", `single pinned feature_space "${only}"`);
  } else {
    fail("R-5.4", `frames mix ${spaces.size} feature spaces (${[...spaces].join(", ")}) — an unpinned or silently updated transform`);
  }

  // R-6.1. "sessions.size > 0" could never be false once a T1 frame existed
  // (a missing id is keyed as undefined), so the clause could not fail. What a
  // capture can show: every frame names its session, and no session resumes
  // after a different one has begun. A new session_id is issued at every don,
  // re-seat and power cycle, so an id that recurs after another one was
  // continued across exactly the removal the clause forbids.
  const unnamed = frames.filter((f) => typeof f.session_id !== "string" || f.session_id === "").length;
  const closed = new Set();
  const resumed = new Set();
  let current;
  for (const f of frames) {
    if (f.session_id === current) continue;
    if (closed.has(f.session_id)) resumed.add(f.session_id);
    if (current !== undefined) closed.add(current);
    current = f.session_id;
  }
  if (unnamed) fail("R-6.1", `${unnamed} T1 frame(s) carry no usable session_id`);
  if (resumed.size) {
    fail("R-6.1", `session(s) ${[...resumed].join(", ")} resume after a different session began — a session id continued across a re-don`);
  }
  if (!unnamed && !resumed.size) {
    pass("R-6.1", `${sessions.size} session id(s), each one contiguous run, none resumed`);
  }
}

function checkSampleBlocks(cap, records) {
  for (const tier of ["t2", "t3"]) {
    const blocks = records.filter(record => record.tier === tier);
    const descriptor = cap[tier];
    if (!descriptor && blocks.length) {
      fail("R-3.3.3", `${tier} samples supplied without a descriptor block`);
    } else if (descriptor && !blocks.length) {
      warn("R-3.3.3", `${tier} sample blocks were not exercised by this capture`);
    } else if (blocks.length) {
      const previous = new Map();
      for (const block of blocks) {
        const prior = previous.get(block.session_id);
        if (typeof block.session_id !== "string" || !block.session_id ||
            !Number.isSafeInteger(block.seq) || block.seq < 0 ||
            !Number.isSafeInteger(block.t_mono_ns) || block.t_mono_ns < 0 ||
            !Number.isSafeInteger(block.sample_count) || block.sample_count <= 0 ||
            !Array.isArray(block.samples) || block.samples.length !== block.sample_count * descriptor.channels ||
            !block.samples.every(Number.isFinite) ||
            (prior && (block.seq <= prior.seq || block.t_mono_ns <= prior.t_mono_ns))) {
          fail("R-3.3.3", `${tier} has an invalid, out-of-order or mis-sized sample block`);
          break;
        }
        previous.set(block.session_id, block);
      }
      if (!results.some(result => result.id === "R-3.3.3" && result.ok === false)) {
        pass("R-3.3.3", `${blocks.length} ${tier} sample blocks match the declared layout`);
      }
    }
  }
}

// ---------------------------------------------------------------- §3 T0 events
/**
 * R-3.2 / R-3.2.1 / R-3.2.2. The interesting check is the last one: where the
 * descriptor says the recogniser runs on the exported feature space, every event
 * must name the T1 frame it decided on, and that frame must be in the capture.
 * That is what makes a T0 event checkable against evidence rather than taken on
 * faith — and it is decidable from the two files a vendor already ships.
 */
function checkEvents(cap, allFrames) {
  const tiers = cap.tiers ?? [];
  const events = allFrames.filter((f) => f.tier === "t0");
  const t0 = cap.t0 ?? null;

  if (!tiers.includes("t0")) {
    if (!events.length) return;
    fail("R-3.2", `capture carries ${events.length} T0 event(s) but tiers[] does not include t0`);
    if (!t0) return;
  }

  if (!t0) {
    return fail("R-3.2.1", "tiers[] includes t0 but there is no t0 block describing the recogniser");
  }
  for (const field of ["event_space", "events", "documentation"]) {
    if (t0[field] === undefined) fail("R-3.2.1", `t0.${field} missing`);
  }
  if (t0.producer === "model" || /model/i.test(String(t0.documentation))) {
    if (!/[.:@\-_]v?\d/.test(String(t0.event_space))) {
      warn("R-3.2.1", `event_space "${t0.event_space}" carries no version token; a recogniser update will silently change what the codes mean`);
    }
  }

  const registry = new Map((t0.events ?? []).map((e) => [e.code, e.label]));
  if (registry.size !== (t0.events ?? []).length) {
    fail("R-3.2.1", "t0.events[] contains duplicate codes");
  }

  if (events.length === 0) {
    // Not a failure: a session in which the recogniser fired nothing is a real
    // session. It is a warning because the tier is then untested by this run.
    return warn("R-3.2", `t0 declared with ${registry.size} registered code(s), but the capture contains no events — the tier is unexercised here`);
  }

  const t1Seqs = new Map();
  for (const f of allFrames) {
    if (f.tier === "t1") t1Seqs.set(`${f.session_id}#${f.seq}`, f);
  }

  const spaces = new Set();
  const bySession = new Map();
  let unregistered = 0, confBad = 0, seqOk = true, gaps = 0;
  let derivMissing = 0, derivDangling = 0, derivLate = 0, derivClaimed = 0, derivNoDuration = 0;
  let wallMissing = false, wallInvented = false;
  const hasRtc = cap.clock?.rtc;

  events.forEach((e, i) => {
    for (const field of ["t_mono_ns", "session_id", "seq", "event_space", "code"]) {
      if (e[field] === undefined) fail("R-3.2.1", `event ${i}: required field ${field} missing`);
    }
    spaces.add(e.event_space);
    if (!registry.has(e.code)) unregistered++;
    if (e.confidence !== undefined && !(e.confidence >= 0 && e.confidence <= 1)) confBad++;
    if (hasRtc === true && e.t_wall_ms === undefined) wallMissing = true;
    if (hasRtc === false && e.t_wall_ms !== undefined) wallInvented = true;

    // R-3.2.1 — the T0 counter is its own, per session, same rule as R-5.3.
    const prev = bySession.get(e.session_id);
    if (prev !== undefined) {
      if (e.seq <= prev) seqOk = false;
      if (e.seq > prev + 1) gaps++;
    }
    bySession.set(e.session_id, e.seq);

    // R-3.2.2
    if (t0.derived_from_t1 === true) {
      // R-3.2.2 asks for duration_ms alongside t1_seq: the span the decision
      // covers, 0 for an instantaneous event. Counted apart from t1_seq so an
      // event missing both is reported for both.
      if (!(Number.isFinite(e.duration_ms) && e.duration_ms >= 0)) derivNoDuration++;
      if (e.t1_seq === undefined) { derivMissing++; return; }
      derivClaimed++;
      const src = t1Seqs.get(`${e.session_id}#${e.t1_seq}`);
      if (!src) derivDangling++;
      else if (src.t_mono_ns > e.t_mono_ns) derivLate++;
    } else if (e.t1_seq !== undefined) {
      derivClaimed++;
    }
  });

  unregistered === 0
    ? pass("R-3.2.1", `${events.length} event(s), every code in the t0.events[] registry`)
    : fail("R-3.2.1", `${unregistered} event(s) carry a code absent from t0.events[]; the label is unresolvable`);
  if (confBad) fail("R-3.2.1", `${confBad} event(s) carry confidence outside 0..1`);
  if (t0.confidence !== false && events.some((e) => e.confidence === undefined)) {
    fail("R-3.2.1", "t0.confidence is not declared false, but events omit confidence");
  }
  // R-3.2.1: "A device that does not produce one MUST omit the field rather
  // than emit 1.0." This was a warning, so the sentence could not fail. Any
  // value is reported, not only 1.0: the descriptor says there is no posterior,
  // so whatever number is there is not the recogniser's own.
  if (t0.confidence === false) {
    const carried = events.filter((e) => e.confidence !== undefined);
    if (carried.length) {
      const sat = carried.filter((e) => e.confidence === 1).length;
      fail("R-3.2.1", `t0.confidence is false yet ${carried.length} event(s) carry confidence${sat ? ` (${sat} at exactly 1.0)` : ""} — a recogniser with no posterior must omit the field`);
    }
  }
  seqOk ? pass("R-3.2.1", `T0 seq strictly increasing per session (${gaps} visible gap(s))`)
        : fail("R-3.2.1", "T0 seq repeats or decreases within a session");
  if (spaces.size === 1 && spaces.has(t0.event_space)) pass("R-3.2.1", `events match declared event_space "${t0.event_space}"`);
  else fail("R-3.2.1", `event spaces [${[...spaces].join(", ")}] disagree with declared "${t0.event_space}"`);
  if (wallMissing) fail("R-3.2.1", "clock.rtc is true but events carry no t_wall_ms");
  if (wallInvented) fail("R-3.2.1", "clock.rtc is false but events carry t_wall_ms");

  if (t0.derived_from_t1 === true) {
    if (derivMissing) {
      fail("R-3.2.2", `t0.derived_from_t1 is true but ${derivMissing} event(s) carry no t1_seq; the decision names no evidence`);
    } else if (derivLate) {
      fail("R-3.2.2", `${derivLate} event(s) cite a T1 frame whose window ends after the event`);
    } else if (derivDangling && cap.ase_version === "0.2" && cap.capture_complete === false) {
      warn("R-11.6", `${derivDangling} citations unassessed in excerpt; submit the referenced T1 frames`);
    } else if (derivDangling) {
      fail("R-3.2.2", `${derivDangling} event(s) cite a t1_seq absent from this capture's T1 stream for the same session`);
    } else {
      pass("R-3.2.2", `all ${derivClaimed} event(s) cite a T1 frame present in this capture and ending at or before the event`);
    }
    if (derivNoDuration) {
      fail("R-3.2.2", `${derivNoDuration} derived event(s) carry no duration_ms (or a negative one); the span the decision covers is part of its evidence`);
    }
  } else if (derivClaimed > 0) {
    fail("R-3.2.2", `t0.derived_from_t1 is not true, yet ${derivClaimed} event(s) carry t1_seq — a derivation is implied that the descriptor denies`);
  } else {
    warn("R-3.2.2", "recogniser does not run on the exported feature space, so its decisions cannot be checked against the vectors — T0 here is a claim, not a measurement");
  }

  checkEventEncoding(cap, events);

  if (!tiers.includes("t1") || !tiers.includes("t0")) return;
  pass("R-3.2", `T0 exported alongside T1, not instead of it (${events.length} event(s), ${allFrames.filter((f) => f.tier === "t1").length} frame(s))`);
}

/**
 * R-9.5. The ICS lists this row as decided by the suite, but nothing on the
 * check.mjs path reached it: only abf.mjs's own encoder refused the two
 * illegal cases, and check.mjs never called the encoder. What the two
 * artefacts can decide is whether every event in the capture has a conformant
 * route off the device. An event the §9.5 payload cannot represent (no
 * confidence, a t1_seq equal to the absent sentinel, a code past uint16) is
 * conformant only as JSON; on a device whose every transport is ABF-only it
 * has no conformant route at all. Representability is decided by the
 * reference encoder itself, so this check and abf.mjs cannot disagree about it.
 */
function checkEventEncoding(cap, events) {
  const transports = (cap.transport ?? []).filter((t) => typeof t === "object");
  const encs = (t) => t.encodings ?? [];
  if (!transports.some((t) => encs(t).includes("abf"))) return; // R-9.5 n/a
  const json = transports.some((t) => encs(t).includes("json"));

  const REQUIRED = ["t_mono_ns", "session_id", "seq", "event_space", "code"];
  const refused = new Map();
  let carried = 0;
  for (const e of events) {
    if (REQUIRED.some((f) => e[f] === undefined)) continue; // R-3.2.1 owns that
    try {
      decodeT0(encodeT0(e));
    } catch (err) {
      const why = String(err.message).replace(/^R-9\.5: /, "");
      refused.set(why, (refused.get(why) ?? 0) + 1);
      continue;
    }
    carried++;
  }
  const n = [...refused.values()].reduce((a, b) => a + b, 0);
  const reasons = [...refused].map(([why, k]) => `${k} x ${why}`).join("; ");
  if (n && !json) {
    fail("R-9.5", `${n} event(s) cannot be carried in the §9.5 payload (${reasons}) and no declared transport carries JSON, so they have no conformant route off the device`);
  }
  if (!n || json) {
    pass("R-9.5", n
      ? `${carried} event(s) fit the §9.5 payload; ${n} cannot (${reasons}) and go as JSON, which a declared transport carries`
      : `all ${carried} event(s) fit the §9.5 payload on the declared ABF transport(s)`);
  }
}

// ---------------------------------------------------------------- §3 T2 / T3
/**
 * R-3.3.1. "Raw" and "filtered" are not descriptions; the suite refuses a badge
 * that does not say what the numbers are in.
 */
function checkRawTiers(cap) {
  const profiles = cap.profiles ?? [];
  const tiers = cap.tiers ?? [];
  const current = cap.ase_version === "0.2";
  const physical = ["uV", "mV", "V", "g", "m/s^2", "deg/s", "T", "fT"];
  const UNITS_T2 = [...physical, ...(current ? ["nV", "rad/s"] : ["a.u."])];
  const UNITS_T3 = [...physical, ...(current ? ["nV", "rad/s"] : []), "count"];
  const LAYOUTS = ["channel-major", "sample-major"];

  for (const [tier, badge, block, required, units] of [
    ["t2", "ase.t2", cap.t2, ["channels", "sample_rate_hz", "unit", "layout", "filters"], UNITS_T2],
    ["t3", "ase.t3", cap.t3, ["channels", "sample_rate_hz", "unit", "layout", "adc_bits", "lsb_per_unit"], UNITS_T3],
  ]) {
    const declared = profiles.includes(badge) || tiers.includes(tier);
    if (current && (declared || block) && !(tiers.includes(tier) && profiles.includes(badge) && block)) {
      fail("R-3.3", `${tier} requires agreement between tiers, profiles and its descriptor block`);
    }
    if (!declared) {
      if (block) warn("R-3.3", `capability carries a ${tier} block but neither tiers[] nor the ${badge} badge declares it`);
      continue;
    }
    if (!profiles.includes(badge)) {
      fail("R-3.3", `tiers[] includes ${tier} but the ${badge} badge is not in profiles[]; the badge is how a host discovers it`);
    } else pass("R-3.3", `${tier} declared as the ${badge} badge`);
    if (!block) {
      fail("R-3.3.1", `${badge} declared with no ${tier} block; an undescribed stream is a number of unknown scale`);
      continue;
    }
    const missing = required.filter((f) => block[f] === undefined);
    if (missing.length) {
      fail("R-3.3.1", `${tier} missing ${missing.join(", ")}`);
      continue;
    }
    if (!units.includes(block.unit)) {
      fail("R-3.3.1", `${tier}.unit "${block.unit}" is not an SI unit with its prefix stated (${units.join(", ")})`);
      continue;
    }
    if (!LAYOUTS.includes(block.layout)) {
      fail("R-3.3.1", `${tier}.layout "${block.layout}" is not one of ${LAYOUTS.join(", ")}`);
      continue;
    }
    if (tier === "t2") {
      if (!Array.isArray(block.filters)) {
        fail("R-3.3.1", "t2.filters must be an array; an empty array is the claim that no stage is applied");
        continue;
      }
      const KINDS = ["highpass", "lowpass", "bandpass", "bandstop", "notch", "decimate", "detrend", "car", "none"];
      if (current) KINDS.push("coefficients");
      const badKind = block.filters.find((f) => !KINDS.includes(f?.kind));
      if (badKind) {
        fail("R-3.3.1", `t2.filters contains kind "${badKind.kind}" outside the vocabulary`);
        continue;
      }
      if (current) {
        const positive = n => Number.isFinite(n) && n > 0;
        const valid = f => ({
          highpass: () => positive(f.hz),
          lowpass: () => positive(f.hz),
          bandpass: () => positive(f.hz_low) && f.hz_high > f.hz_low && positive(f.hz_high),
          bandstop: () => positive(f.hz_low) && f.hz_high > f.hz_low && positive(f.hz_high),
          notch: () => positive(f.hz) && (positive(f.q) || positive(f.bandwidth_hz)),
          decimate: () => Number.isInteger(f.factor) && f.factor >= 2,
          detrend: () => Number.isInteger(f.order) && f.order >= 0,
          coefficients: () => [f.a, f.b].every(a => Array.isArray(a) && a.length && a.every(Number.isFinite)) && f.a[0] !== 0,
          car: () => Object.keys(f).length === 1,
          none: () => Object.keys(f).length === 1,
        })[f.kind]();
        if (!block.filters.every(valid)) fail("R-3.3.2", "filter parameters do not match the declared kind");
      }
      // A T2 stream is "after fixed, documented filtering" (§3). An empty chain
      // makes it indistinguishable from T3 minus the ADC scale, which is a
      // declaration error more often than it is a design.
      if (block.filters.length === 0) {
        warn("R-3.3.1", "t2.filters is empty: the stream is declared as filtered with no stage applied, which is T3 without the ADC scale");
      }
      const chain = block.filters.map((f) =>
        f.kind === "bandpass" || f.kind === "bandstop" ? `${f.kind} ${f.hz_low}-${f.hz_high}Hz` :
        f.hz !== undefined ? `${f.kind} ${f.hz}Hz` : f.kind).join(" -> ");
      pass("R-3.3.1", `t2: ${block.channels}ch @ ${block.sample_rate_hz}Hz in ${block.unit}, ${block.layout}, chain [${chain || "none"}]`);
    } else {
      if (!(block.adc_bits >= 1 && block.adc_bits <= 32)) {
        fail("R-3.3.1", `t3.adc_bits ${block.adc_bits} out of range`);
        continue;
      }
      if (!(block.lsb_per_unit > 0)) {
        fail("R-3.3.1", "t3.lsb_per_unit must be positive; it is the number that makes the samples interpretable");
        continue;
      }
      if (block.unit === "count" && block.lsb_per_unit !== 1) {
        warn("R-3.3.1", `t3.unit is "count" with lsb_per_unit ${block.lsb_per_unit}; counts per count should be 1, so state the physical unit instead`);
      }
      if (cap.signal?.sample_rate_hz && block.sample_rate_hz < cap.signal.sample_rate_hz) {
        fail("R-3.3.1", `t3.sample_rate_hz ${block.sample_rate_hz} is below signal.sample_rate_hz ${cap.signal.sample_rate_hz}; T3 is the native rate by definition`);
        continue;
      }
      pass("R-3.3.1", `t3: ${block.channels}ch @ ${block.sample_rate_hz}Hz, ${block.adc_bits}-bit, ${block.lsb_per_unit} LSB per ${block.unit}, ${block.layout}`);
    }

    // Not R-10.6. When BLE is the only transport, T1 and T2/T3 share one
    // protection, which R-10.6 allows; R-10.6 itself is inspection. What is
    // worth saying here is the non-normative bandwidth note in §10.
    const weak = (cap.transport ?? []).filter((t) => {
      const uri = typeof t === "string" ? t : t.uri ?? "";
      return /^ble/i.test(uri);
    });
    if (weak.length && (cap.transport ?? []).length === weak.length) {
      warn("§10", `${badge} declared and BLE is the only transport; §10 (non-normative) puts T2/T3 on USB for bandwidth`);
    }
  }
}

// ---------------------------------------------------------------- profiles §8
/**
 * Reported under the profile's own id, not a clause number. ASE-0.1 has no
 * clause "R-8": the only numbered requirement in §8 is R-8.1, which binds the
 * editor (Core never conditioned on a profile licence) and is not what this
 * checks. The 10 ms target comes from the §8 profile table.
 */
const ALIGN = "akasara.align.v1";
function checkAlignProfile(cap, frames) {
  if (!(cap.profiles ?? []).includes(ALIGN)) return;
  const anchored = frames.filter((f) => f.anchor);
  if (anchored.length === 0) {
    return fail(ALIGN, "profile declared but no frame carries an anchor block");
  }
  const worst = Math.max(...anchored.map((f) => f.anchor.timing_err_ms ?? Infinity));
  worst <= 10
    ? pass(ALIGN, `anchored frames within ${worst} ms stimulus-lock`)
    : fail(ALIGN, `stimulus-lock error ${worst} ms exceeds the 10 ms profile target`);
}

// ---------------------------------------------------------------- main
const argv = process.argv.slice(2);
const suiteVersion = argv[0] === "--version" ? argv.splice(0, 2)[1] : undefined;
const USAGE = `usage:
  node check.mjs <capability.json> <frames.jsonl> [selftest-output.json]
  node check.mjs --compare <before.capability.json> <after.capability.json>`;

if (argv[0] === "--compare") {
  const [, beforePath, afterPath] = argv;
  if (!beforePath || !afterPath) {
    console.error(USAGE);
    process.exit(2);
  }
  compareVersions(loadCapability(beforePath), loadCapability(afterPath));
} else {
  const [capPath, framesPath, selftestPath] = argv;
  if (!capPath || !framesPath) {
    console.error(USAGE);
    process.exit(2);
  }
  const cap = loadCapability(capPath);
  const { records: frames, t1Bytes } = loadFrames(framesPath);
  const actual = selftestPath ? JSON.parse(readFileSync(selftestPath, "utf8")) : null;
  const { t1 } = checkCapability(cap, frames, t1Bytes);
  checkRawTiers(cap);
  checkFrames(cap, frames, t1);
  checkEvents(cap, frames);
  checkSelftest(cap, actual);
  checkAlignProfile(cap, frames);
  if (cap.ase_version === "0.2") {
    checkSampleBlocks(cap, frames);
    checkArchive(cap, capPath, framesPath, frames.length);
  }
  console.log(`ASE-${cap.ase_version} conformance — ${cap.vendor} ${cap.model} fw ${cap.firmware}\n`);
}

const PROFILE_IDS = new Set([ALIGN]);
const failures = results.filter((r) => r.ok === false);
const coreFailures = failures.filter((r) => !PROFILE_IDS.has(r.id));
const profileFailures = failures.filter((r) => PROFILE_IDS.has(r.id));
for (const r of results) {
  const mark = r.ok === true ? "PASS" : r.ok === false ? "FAIL" : "WARN";
  console.log(`  ${mark}  ${r.id.padEnd(7)} ${r.msg}`);
}
console.log(
  `\n${coreFailures.length === 0 ? "CONFORMANT" : "NOT CONFORMANT"} — ` +
    `${results.filter((r) => r.ok === true).length} pass, ${failures.length} fail, ` +
    `${results.filter((r) => r.ok === null).length} warn`
);
for (const id of new Set(profileFailures.map((r) => r.id))) {
  console.log(`PROFILE ${id}: NOT MET — reported beside Core, not counted against it (§8, R-8.1)`);
}
process.exit(coreFailures.length ? 1 : profileFailures.length ? 3 : 0);
