# ASE-0.2 — Akasara Signal Export

**Status:** Working draft.
**DOI:** https://doi.org/10.5281/zenodo.25142626
**Editor:** breadMSA.
**Applies to:** any body-signal input device — surface EMG bands, EEG headsets,
eye/face trackers, implanted or future neural interfaces.
**Licence:** spec text CC BY 4.0; reference code Apache-2.0; royalty-free patent
commitment in §12. Implementing this document requires no permission and no fee.

## 0. What this specifies, and what it does not

This document specifies **how a wearable makes the signal it already records
available to software the user chooses**, and the minimum fidelity at which it
must do so.

It is **not a design blueprint.** It does not specify electrodes, materials,
radios, connectors, enclosure, decoding algorithms, feature design, or what the
device is for. A vendor changes no hardware to conform; they add an output path
and a terms clause.

The one-line summary of the whole document:

> A device is ASE-conformant if a user can obtain **T1 feature frames** from it,
> on a local interface, in a documented and version-pinned feature space, with
> no contractual term forbidding the user from processing those frames together
> with another person's frames.

Everything else here is the detail needed to make that testable.

The **rationale** for the tier floor — why a recognised-event interface forecloses
cross-person, cross-vendor and evidentiary use rather than merely degrading them —
is stated separately and citably in:

> Lin, X.-J. (2026). *Export Tiers for Body-Signal Devices: Why a
> Recognised-Event Interface Cannot Support Cross-Person, Cross-Vendor, or
> Evidentiary Use.* Zenodo. https://doi.org/10.5281/zenodo.21869421

That paper is argument only and normative force rests entirely with this
document; §1 remains the non-normative summary for readers who want it inline.

### 0.1 Relationship to ISO/IEC TS 27571:2026

There is an international committee in this field — **ISO/IEC JTC 1/SC 43,
Brain-computer interfaces**, formed March 2022 — and it has published
**ISO/IEC TS 27571:2026, *BCI data format for non-invasive brain information
collection*** (2026-04, developed in SC 43/WG 5). It covers basic data elements,
technology-specific metadata, a modular file structure, and naming conventions,
for EEG, MEG, fNIRS, and fMRI.

**This document does not compete with it, and where they meet, it defers to it.**
The layers are different, and stating the difference precisely is more useful
than claiming novelty:

| | TS 27571:2026 | ASE-0.2 |
| --- | --- | --- |
| Layer | how a recording is written down | what a device must let a user obtain, and under what terms |
| Signals | brain only | signal-agnostic; the reference implementations run on sEMG, EEG, and IMU |
| Consent / grant | out of scope | §7 in full, plus a reference consent gate |
| Cross-user processing | out of scope | R-7.4 |
| Transport / self-test / conformance suite | out of scope | §10, R-5.7, `conformance/check.mjs` |
| Tier floor | out of scope | T1 mandatory (R-3.1), the load-bearing clause |

**R-0.1 (alignment obligation).** Where an ASE-conformant device exports a
recording of a signal within TS 27571's scope as a file rather than a stream, its
metadata field names and naming convention SHOULD follow TS 27571 rather than
inventing parallel names for the same elements. Where this document and TS 27571
name the same element differently, that is a defect in this document and will be
corrected in 0.2.

> Non-normative, and a correction to an earlier draft's framing. The sentence
> "nobody is standardising this" was never verified and is false. The accurate
> statement is narrower: **the rights layer is unclaimed.** SC 43's published work
> and its work items address format, reference architecture, ethics, and security
> and privacy *requirements*; none of them obliges a vendor to provide an export
> path at a stated fidelity, and none addresses whether two consenting people may
> have their signals processed together. That is the gap this document is in, and
> it is a gap next to a neighbour, not an empty field.
>
> The practical consequence is that a vendor implementing both should find them
> stacking rather than conflicting: TS 27571 tells them how to write the file,
> §7 tells them who is allowed to ask for it.

## 1. Why the tier matters (rationale, non-normative)

Every body-signal device internally passes through the same stages:

```
 sensor → filtered stream → feature/latent vector → recogniser → discrete event
   T3          T2                   T1                   │              T0
                                                         └───────────→ text
                                                                        T0
```

Current consumer practice is to export **T0 only**: raw signal stays on the
device, applications receive discrete recognised gestures or commands. This is
defensible on privacy grounds and it is where at least one major vendor's
developer toolkit lands as of mid-2026.

The consequence is rarely stated: **T0 is not a lossy version of the signal, it
is a different object.** A discrete event is a projection onto the vendor's
fixed label set. Any use that needs the *geometry* of the signal — mapping one
person's signal space onto another's, adapting to a user the vendor never
trained on, supporting a vocabulary the vendor did not ship, research on the
population the vendor excluded — is not merely degraded at T0. It is impossible
at T0, at any data volume.

Published cross-subject work is the existence proof: a linear map fitted on one
person's feature frames transfers to another person's with no per-user
calibration, and survives across recording days. That result is fitted on
T1-level frames. Re-run on T0 event streams it does not exist to be run.

So T1 is not "more data". T1 is the lowest tier at which anyone other than the
device vendor can build anything.

### 1.1 The T0 of a language interface is text

Non-normative. The diagram above ends at a label set, which is the right picture
for a device whose output vocabulary the vendor can enumerate: a few dozen
gestures, a cursor, a click. A device that decodes language cannot enumerate its
output vocabulary — and does not have to, because language enumerates it.
Published non-invasive work already terminates there rather than at a gesture
label: Meta's Brain2Qwerty decodes MEG and EEG to keystrokes, and the artefact
handed to the application is a string.

Text is therefore the T0 of a language interface, and it is a harder case than a
gesture label in three ways.

- **It looks like full fidelity.** A user who receives the sentence they were
  thinking does not experience a loss, and a regulator reading the export policy
  does not see one. The usual complaint that drives demand for a higher tier —
  "the device won't give me what I meant" — does not arise.
- **It is unbounded**, so the argument that a fixed label set cannot cover what
  the user needs, which is available against a gesture taxonomy, is not
  available here.
- **It is a projection onto a *public* alphabet.** A vendor's label set is at
  least idiosyncratic to that vendor. A shared human code whose entire function
  is to mean the same thing across speakers removes between-person structure
  more completely, not less. The geometry that distinguishes one person's
  representation of a meaning from another's is not attenuated in a text export.
  It is definitionally absent.

The tier stack is unchanged: text is a recogniser output and is T0. What changes
is how the reader should take §1's claim about current practice. A vendor can
satisfy every intuition about user access, publish a considered export policy,
and be praised for it, while exporting nothing above T0. R-3.2 applies to text
exactly as to a gesture event — offered alongside T1, never instead of it — and
R-3.2.2's `t1_seq` is what makes a decoded sentence falsifiable rather than
something the user must take on faith.

Exporting only text also does not take the output outside neural-data law. No
enacted statute names decoded text. But the Council of Europe guidelines on
neurosciences adopted in November 2026 (last public draft: "all personal data
derived from the brain or nervous system of an individual") and Chile's
constitution ("la información proveniente de ella") are worded broadly enough to
cover it, and the California and Montana definitions exclude only data inferred
from non-neural information.

### 1.2 What this costs a vendor, and the three real objections

Non-normative, and written for the person who has to approve this internally.

**Engineering cost.** Most of the document is free: T1 values already exist in
the pipeline, sequence numbers and session ids are bookkeeping, `quality` is
usually an impedance number the firmware already has. Two clauses cost real
work: **R-5.7** (a synthetic-input path through the production transform —
days, not weeks) and **R-7.5.1** (keeping the previous feature space obtainable
after a change, which §7 deliberately allows you to satisfy with a downgrade
image rather than two live pipelines).

**Objection 1 — "exporting features increases our privacy liability."** The
opposite is the more defensible reading, and it is worth putting in front of
counsel rather than assuming. ASE requires export to a **local** interface at
**user** request. The vendor does not collect, transmit, or store anything new;
the data leaves to the user's own machine on the user's instruction. Enacted
neural-data and data-portability law (CA, CO, CT, DE, MT, VT; EU Data Act) gives
the user rights of consent, access, a copy and deletion. Whether those rights
reach derived features or decoded text is not settled: recital 15 of the EU Data
Act excludes information inferred or derived from product data, and California's
bill to bar the sale of sensitive data (AB 1542) was vetoed in September 2026.
Local export at the user's request is consistent with all of them. A vendor that exports locally on request is
closer to compliant than one that keeps the signal and ships it to its own
cloud. §7.7 states explicitly that nothing here makes the vendor a controller or
processor of what the user does after export.

The tempting reply, exporting only conclusions (T0) because conclusions reveal
less, does not settle the privacy question; it moves it. Two preprints measured
it. In Padhya (arXiv:2612.08884, December 2026), a stream of discrete commands
identified 5.21% of wearers from a single trial, but 56.12% after 64 commands
(chance 8.1%), and 30.70% across sessions a median of 71 days apart; the
author's on-device equalisation left 43.60% and 23.78%. The leak came from each
wearer's pattern of decoder errors. Xu and Gong (arXiv:2612.16291, December
2026) found continuous decoder scores much harder to link across days than band
power (same-person pairing AUC 0.529 against 0.710 on OpenBMI). Lower tiers
link less per trial, but accumulation brings the linkage back. What protects the
user is where the data goes and on whose instruction, and that holds at every
tier.

**Objection 2 — "T1 lets a competitor clone our gesture recognition."** Partly
true, and it should be said plainly rather than waved off. T1 features do let a
third party train a classifier. What they do not give away is the classifier
itself, the label taxonomy, the training corpus, or the tuning that makes
recognition feel good — which is where the work actually is. The spec never asks
for the model, the labels, or the training data. Weigh that exposure against the
alternative: the closed platforms will not interoperate with you, and a device
whose data cannot leave it cannot participate in any layer above it.

That answer is written for a recogniser over a closed label set, and it does not
transfer unmodified to a device that decodes language. There the asset is not the
classifier — it is the paired corpus of signal against meaning, and the exposure
from T1 export is correspondingly larger, because a third party can accumulate
such a corpus on your hardware. A vendor in that position is right to say the
previous paragraph understates their case. Three things still bound it, and they
should be checked rather than assumed:

- **What leaves is one subject's stream, at that subject's request.** The moat in
  a paired corpus is population scale, and §7 exports nothing at population
  scale. A competitor building a corpus this way acquires subjects one at a time,
  each individually consenting, on the incumbent's hardware — a worse channel
  than the ones already open to them.
- **R-5.5 helps the vendor here**, which is not its stated purpose but is a real
  effect. It obliges a device applying per-user adaptation to declare it and to
  offer a mode in which exported T1 is non-adaptive. A vendor who does not want
  the fit to this subject leaving the device therefore has a conformant way to
  keep it: export the non-adaptive space. The generic feature space leaves; the
  personalisation need not. Note the limit — R-5.5 makes that mode *available*,
  it does not make it the default, and R-5.5.1 exists precisely because some
  pipelines cannot switch the adaptation off at all.
- **The labels do not leave at all.** A signal stream without the meaning it was
  paired with is not a corpus. Whoever receives the export must supply their own
  ground truth, per subject — the same cost the vendor paid, not a copy of it.

What remains after those three is a genuine residual exposure that this document
does not eliminate and does not pretend to.

**Objection 3 — "we want an SDK programme / app review."** R-7.3 forbids
*vendor* approval of the developer. It does not forbid a **user** consent
prompt, per-application authorisation, revocation, rate visibility, or an audit
log. Gate on the user's decision as much as you like; do not gate on yours.

## 2. Terminology

The key words MUST, MUST NOT, SHOULD, SHOULD NOT, MAY are to be interpreted as
described in BCP 14 (RFC 2119, RFC 8174) when, and only when, they appear in
capitals.

- **Device** — the hardware plus its firmware.
- **Vendor** — the party that places the device on the market and sets its
  terms.
- **Host** — software on a machine the user controls, receiving exported data.
- **Subject** — the person whose body produces the signal.
- **User** — the person operating the device and exercising the rights in §7.
  In this document the user is presumed to be the subject; where they differ
  (a carer operating a device for someone else, a research participant) the
  rights in §7 follow the **subject**, and the vendor MUST NOT treat the
  operator's authorisation as the subject's.
- **Feature space** — the (dimension, semantics, producing-transform) triple
  that a T1 vector lives in.
- **Session** — a continuous period of wear. Ends at doff, power loss, or
  re-seat.
- **Analysis window** — the span of samples a single T1 vector summarises.

## 3. Export tiers

| Tier | Content | Certified as |
| --- | --- | --- |
| **T0** | Discrete events: recognised gestures, keys, commands | not sufficient alone |
| **T1** | Fixed-dimension numeric feature or latent vector per analysis window | **required** |
| **T2** | Continuous per-channel stream after fixed, documented filtering | optional badge |
| **T3** | Raw samples at ADC resolution and native rate | optional badge |

**R-3.1** ASE-Core conformance requires T1.

**R-3.2** A device that emits recognised events MUST expose them as T0 alongside
T1, never instead of it.

**R-3.2.1 (T0 event object).** A T0 event MUST carry `t_mono_ns`, `session_id`,
`seq`, `event_space`, and `code`, and MUST carry `confidence` if and only if the
recogniser produces a posterior (see below). `t_wall_ms` MUST be present if and
only if the device has an RTC. Schema: `../schema/0.2/event.schema.json`.

- `event_space` pins the recogniser exactly as `feature_space` pins the
  transform in R-5.4: **any change to the recogniser — including a model update
  the vendor considers an improvement — MUST change the identifier.**
- `code` MUST appear in the descriptor's `t0.events[]`, which maps each code to
  a human-readable label once per session rather than repeating it per event.
- `confidence` MUST be in 0..1 and MUST be the recogniser's own posterior. A
  device that does not produce one MUST omit the field rather than emit 1.0.
- `seq` counts T0 events only. It MUST NOT be shared with, or derived from, the
  T1 counter; R-5.3's rule that gaps stay visible as `seq` gaps applies to it
  independently.

**R-3.2.2 (an event MUST name its evidence).** Where a T0 event was derived from
one or more T1 frames the device also exported in the same session, it MUST
carry `t1_seq` — the `seq` of the last T1 frame the recogniser consumed before
firing — and `duration_ms`, the span the event covers (0 for an instantaneous
event). Where the recogniser does not run on exported T1 frames, `t1_seq` MUST
be absent.

> Non-normative, and this is the clause worth arguing about. R-3.2 as written
> would be satisfied by a device that ships a T1 stream and, beside it, an event
> stream with no stated relationship to it — two feeds that a consumer has to
> take on faith line up. `t1_seq` is what makes a T0 event **falsifiable**: a
> host can hold the vector the device says it decided on, and check the decision
> against it. That is the difference between a vendor's claim and a measurement,
> it is the thing a T0-only architecture structurally cannot offer, and it costs
> a vendor one integer they already have in a register.
>
> The absence rule matters as much as the presence rule. A recogniser running on
> an internal representation that is *not* the exported feature space must say so
> by omitting the field, rather than attaching the nearest T1 `seq` and implying
> a derivation that did not happen.

**R-3.3** For each supported higher tier, tiers MUST include its tier name, profiles MUST include its ase.t2 or ase.t3 badge, and its descriptor block MUST be present. Require agreement in both directions.

**R-3.3.1 (T2/T3 must be self-describing).** A device declaring `ase.t2` MUST
populate `t2` with `channels`, `sample_rate_hz`, `unit`, `layout`, and `filters`,
an ordered list of fixed stages. A device declaring `ase.t3` MUST populate
`t3` with `channels`, `sample_rate_hz`, `unit`, `layout`, `adc_bits`, and
`lsb_per_unit`.

T2 MUST state a calibrated physical unit from the registry, which includes g and deg/s. Remove a.u. from the T2 enum. T3 MAY use count with the declared conversion. An uncalibrated stream MAY be exposed as a vendor extension.

**R-3.3.2 (filter parameters).** Each stage MUST state its `kind`.
For highpass/lowpass require cutoff in Hz, for bandpass/bandstop require ordered lower and upper cutoffs, for notch require center and bandwidth or Q, and for decimate require an integer factor. Document detrend order. car and none take no parameters. Define a coefficient representation for equivalent filters.

Use `hz` for cutoff or center, `hz_low` and `hz_high` for band edges,
`bandwidth_hz` or `q` for a notch, and `factor` for decimation (at least
two). An equivalent digital filter MAY use `kind: "coefficients"` and
arrays `b` and `a` in ascending powers of z⁻¹, with nonzero `a[0]`.

**R-3.3.3 (higher-tier blocks).** For each T2/T3 block, transmit tier, session_id, per-tier seq, first-sample device time, sample count and samples in the declared layout. Derive sample times from sample_rate_hz. Publish the corresponding schema and assign ABF types before offering these blocks as ABF.
The [sample-block schema](../schema/0.2/samples.schema.json) uses
`t_mono_ns` for the first sample and a flat `samples` array of length
`sample_count × channels`. The descriptor supplies the layout. Higher-tier
ABF types are unassigned in this draft.

> Non-normative: "raw" and "filtered" are not descriptions. Every public
> biosignal dataset the reference implementations read had to be told, out of
> band, whether its numbers were microvolts or millivolts and whether a notch
> had already been applied — and getting either wrong changes an amplitude
> feature by three orders of magnitude or removes a band the consumer intended
> to keep, in both cases without failing anything. T2 and T3 are the tiers where
> that mistake is available, because T1's `feature_space` identifier already
> carries the answer implicitly. So the badges cost more to declare than they
> look like they should: an undescribed T3 stream is not a research-grade
> feature, it is a number of unknown scale.

## 4. Capability descriptor

**R-4.1** A conformant device MUST expose a machine-readable capability
descriptor over its local interface before any data flows. Schema:
`../schema/0.2/capability.schema.json`.

```json
{
  "ase_version": "0.2",
  "vendor": "example",
  "model": "band-2",
  "firmware": "3.4.1",
  "tiers": [
    "t1"
  ],
  "profiles": [],
  "signal": {
    "kind": "semg",
    "channels": 16,
    "sample_rate_hz": 2000,
    "montage": {
      "system": "ase.limb.v1",
      "site": "forearm-proximal",
      "side": "right",
      "arrangement": "circumferential",
      "reference": "differential-adjacent",
      "positions": [
        {
          "ch": 0,
          "angle_deg": 0.0,
          "axial_mm": 60
        },
        {
          "ch": 1,
          "angle_deg": 22.5,
          "axial_mm": 60
        },
        {
          "ch": 2,
          "angle_deg": 45.0,
          "axial_mm": 60
        },
        {
          "ch": 3,
          "angle_deg": 67.5,
          "axial_mm": 60
        },
        {
          "ch": 4,
          "angle_deg": 90.0,
          "axial_mm": 60
        },
        {
          "ch": 5,
          "angle_deg": 112.5,
          "axial_mm": 60
        },
        {
          "ch": 6,
          "angle_deg": 135.0,
          "axial_mm": 60
        },
        {
          "ch": 7,
          "angle_deg": 157.5,
          "axial_mm": 60
        },
        {
          "ch": 8,
          "angle_deg": 180.0,
          "axial_mm": 60
        },
        {
          "ch": 9,
          "angle_deg": 202.5,
          "axial_mm": 60
        },
        {
          "ch": 10,
          "angle_deg": 225.0,
          "axial_mm": 60
        },
        {
          "ch": 11,
          "angle_deg": 247.5,
          "axial_mm": 60
        },
        {
          "ch": 12,
          "angle_deg": 270.0,
          "axial_mm": 60
        },
        {
          "ch": 13,
          "angle_deg": 292.5,
          "axial_mm": 60
        },
        {
          "ch": 14,
          "angle_deg": 315.0,
          "axial_mm": 60
        },
        {
          "ch": 15,
          "angle_deg": 337.5,
          "axial_mm": 60
        }
      ]
    }
  },
  "t1": {
    "feature_space": "example.band2.mav.v1",
    "dim": 16,
    "window_ms": 200,
    "stride_ms": 50,
    "producer": "dsp",
    "documentation": "Mean absolute value per channel over the final 400 samples, in normalized full-scale units.",
    "latency_typ_ms": 12,
    "latency_max_ms": 28,
    "layout": "feature-major",
    "adaptive": false,
    "lossless_encodings": [
      "f32"
    ],
    "latency_conditions": "Synthetic example with a wired host.",
    "quality_method": "Impedance and relative 50/60 Hz contamination per Appendix A."
  },
  "clock": {
    "rtc": false,
    "mono_epoch": "boot",
    "drift_ppm_max": 40
  },
  "selftest": {
    "input": "ase.selftest.v1",
    "expected": [
      0.331829556996,
      0.334773761058,
      0.335030469673,
      0.330913359518,
      0.331560987274,
      0.330309108949,
      0.333585052455,
      0.331814970134,
      0.331947411148,
      0.361882919619,
      0.331937968471,
      0.331310593087,
      0.332561151058,
      0.331915082859,
      0.333756122491,
      0.331899049276
    ],
    "tolerance": 0.0001,
    "input_mapping": "Unitless identity from normalized full scale, zero maps to zero, endpoints ±1, clip to [-1,1], no integer rounding.",
    "injection_point": "Input samples of the production MAV transform.",
    "repeatability": {
      "builds": [
        "example-mav-v1"
      ],
      "max_error": 0
    }
  },
  "transport": [
    {
      "uri": "usb-cdc",
      "encodings": [
        "abf",
        "json"
      ],
      "max_sustained_kbps": 8000,
      "live_encoding": "abf",
      "serialization": "ABF f32"
    },
    {
      "uri": "ble://0001cd2c-3660-4e38-98ea-18dca6f5b514",
      "encodings": [
        "abf"
      ],
      "phy": "2M",
      "max_sustained_kbps": 250,
      "live_encoding": "abf",
      "serialization": "ABF f32"
    }
  ],
  "requires_account": false,
  "requires_network": false,
  "developer_gate": false,
  "terms": {
    "cross_user_processing_permitted": true,
    "url": "https://example.com/ase/terms"
  },
  "don_count": 1,
  "capture_complete": true
}
```

The reference suite MUST validate this descriptor and its complete self-test vector.

**R-4.2 (montage).** `signal.montage` MUST be a structured descriptor in a named
coordinate system, not a free string. Two montages are **comparable** if and
only if a third party can decide it from the descriptors alone, which requires:

| Field | Requirement |
| --- | --- |
| `system` | one of the registered systems (Appendix B) |
| `site` | region term from that system's vocabulary |
| `side` | `left` \| `right` \| `midline` \| `bilateral` \| `n/a` |
| `arrangement` | `circumferential` \| `linear` \| `grid` \| `scattered` \| `single` |
| `reference` | a reference token from Appendix B |
| `positions[]` | one entry per channel, in that system's coordinates |

Registered coordinate systems:

- **`ase.eeg.1020.v1`** — `positions[]` entries are `{ ch, label }` with `label`
  from the extended 10-20 set (`Fp1`, `AFz`, `T7`, …). `site` is the coverage
  region (`frontal`, `central`, `whole-head`, …).
- **`ase.limb.v1`** — for limb-worn surface arrays. `positions[]` entries are
  `{ ch, angle_deg, axial_mm }`: `angle_deg` is 0–360 clockwise around the limb
  viewed distally, origin at the anatomical landmark named by `site`;
  `axial_mm` is distance distal-positive from that landmark. `site` from
  `{forearm-proximal, forearm-mid, forearm-distal, upper-arm, wrist, thigh,
  shank, neck-anterior, neck-posterior}`.
- **`ase.face.v1`** — `positions[]` entries are `{ ch, muscle }` using FACS
  muscle names (`orbicularis-oris`, `zygomaticus-major`, …).
- **`ase.opaque.v1`** — escape hatch for arrangements the above cannot express
  (implanted arrays, novel geometries). `positions[]` MAY be omitted. A device
  declaring `ase.opaque.v1` is ASE-Core conformant but is not montage-comparable
  **across models**. The suite reports this rather than failing it.

montage.reference MUST identify the effective reference at the described signal interface. Document acquisition reference separately where known. Record re-referencing in the T2 filter chain. See Appendix B for reference vocabulary.

For a non-opaque montage include each channel index from zero through channels minus one exactly once. Verify completeness after schema validation.

**R-4.2.1 (opaque devices are still comparable to themselves).** A device using
`ase.opaque.v1` MUST declare `geometry_id`: an identifier that is identical
across units whose sensor arrangement is interchangeable, and different as soon
as it is not. Two captures carrying the same `geometry_id` are comparable; two
carrying different ones are not.

> Non-normative: the first draft let an opaque device be incomparable even with
> another unit of the same model, which is both useless and untrue — a
> production run is interchangeable by construction. `geometry_id` costs the
> vendor one string and recovers within-model comparability, which is the case
> that actually occurs. Cross-model comparability for opaque geometries stays
> genuinely unsolved (§14).

**R-4.2.2 (rotation, and how precise `angle_deg` has to be).** For a
`circumferential` array, two montages with the same electrode **count and
spacing** are comparable regardless of their absolute rotation. `angle_deg`
MUST be accurate to within half an electrode spacing; finer precision is not
required and MUST NOT be assumed by a consumer.

> Measured, not assumed (Ninapro DB5, 6 subjects, 30 ordered pairs, 52 shared
> movements, single-trial calibration-free direct transfer, chance 0.062):
>
> | B's band rotated | P@1 | vs aligned |
> | --- | --- | --- |
> | 0° | 0.285 | — |
> | 11.25° (¼ electrode) | 0.271 | −0.014, CI [−0.017, −0.011] |
> | 22.5° (½ electrode) | 0.260 | −0.025, CI [−0.030, −0.020] |
> | 45° (1 electrode) | 0.285 | 0.000 |
> | 90° (2 electrodes) | 0.285 | 0.000 |
>
> Two things fall out. Whole-electrode rotations are **exactly** free, because a
> fitted linear map absorbs a channel permutation — so requiring vendors to
> agree on absolute band orientation would buy nothing. Sub-electrode
> misalignment does cost, worst at the half-way point, but only ~9% of transfer,
> which is why the tolerance above is half a spacing and not a degree.
>
> The limit of the evidence: this holds for a map fitted per pair on that
> device's own data. A device shipping a fixed pre-trained decoder does not
> inherit the permutation invariance. The rotation is also modelled as a linear
> blend of neighbouring electrodes in the raw signal, which is first-order —
> real re-donning changes skin contact too, and that is the larger effect
> (see R-6.2).

**R-4.2.3 (axial placement).** Unlike rotation, displacement *along* the limb is
not permutation-like and nothing about it is free. `axial_mm` MUST be declared
for every channel in `ase.limb.v1`, and a consumer comparing two montages MUST
treat differing `axial_mm` as a real difference rather than a labelling detail.

> Measured (same setup; DB5 wears two Myo rings at different heights on the
> forearm, which is exactly an axial displacement of one ring): ring-to-ring at
> the **same** height transfers at P@1 0.245, at a **different** height 0.229 —
> −0.016, CI [−0.024, −0.008], retaining 93.4%. Smaller than one might expect,
> and unlike rotation it does not vanish. Note the baseline is lower than
> R-4.2.2's because a single 8-electrode ring carries less than both rings
> together; the comparison is like-for-like within this table.

Tolerance for comparability beyond the rotation and axial cases is not fixed by
this document; it belongs to the consumer of the data. The descriptor's job is
to make the question answerable.

**R-4.3 (clock declaration).** The descriptor MUST carry a `clock` block
with `rtc`, `mono_epoch` (`boot` or `session`) and `drift_ppm_max` (the
manufacturer's worst-case oscillator drift in ppm).

The 0.2 schemas are in `spec/schema/0.2/`. The reference suite selects the rules for the descriptor version. Use
`--version 0.1` to check against the published numeric drift rule and
`--version 0.2` to require a 0.2 descriptor. In 0.2 the drift key MUST be present and MAY be null when no bound is known. Consumers MUST treat null as unbounded. A 0.1-only verdict MUST use the published numeric rule.

For replay, clock and t_wall_ms MUST describe the acquisition. Preserve a known acquisition wall time. When acquisition UTC is unavailable, declare that fact and omit t_wall_ms. Playback time MAY be carried separately.

**R-4.4 (transport declaration).** Each entry in `transport[]` MUST state its
URI, the encodings it carries (§9), and `max_sustained_kbps` — the throughput
the vendor commits to sustaining on that transport under normal conditions. At
least one declared transport MUST sustain the device's own live T1 rate
(R-7.2); the suite computes this and fails a device that promises a frame rate
its only transport cannot carry.

## 5. T1 frames

**R-5.1** Each T1 frame MUST carry: `t_mono_ns`, `session_id`, `seq`,
`feature_space`, `values` (array of `dim` finite numbers), and `quality`.
`t_wall_ms` MUST be present if and only if the device has an RTC. Schema:
`../schema/0.2/frame.schema.json`.

**R-5.2 (clocks).** `t_mono_ns` MUST come from a monotonic device clock that
does not jump on wall-clock adjustment, and MUST refer to the **end of the
analysis window**, not the time of transmission. Its epoch MUST be device boot
or session start, as declared in R-4.3 — **never the Unix epoch**, because in
the JSON encoding a nanosecond value that large exceeds the 2^53 exactly
representable range and is silently corrupted. A device with no RTC MUST omit
`t_wall_ms` rather than emit 0, a build date, or an uninitialised value.

Treat a window starting at sample k and containing N samples as the half-open interval [k/fs, (k+N)/fs). Timestamp its exclusive end on the device timeline. Use the same endpoint in R-5.7.1.

**R-5.2.1 (host time sync).** The device SHOULD implement the `time_echo`
control command (§10.4): the host sends a token, the device returns it with the
`t_mono_ns` at which it was received. Two exchanges bracketing a capture let the
host place device time on its own clock and estimate drift.

> Why SHOULD and not MUST, measured (same setup as R-4.2.2): sliding one
> person's analysis window against the other's by a fixed offset costs almost
> nothing at gesture granularity — P@1 0.285 at 0 ms, 0.285 at 25 ms, 0.284 at
> 100 ms, 0.283 at 400 ms, i.e. **0.8% lost at 400 ms**. Cross-device clock
> error from the declared `drift_ppm_max` is two to three orders of magnitude
> smaller than that over a session. Making `time_echo` mandatory would impose
> firmware work to protect a tolerance the task does not appear to need.
>
> That first result used whole-repetition windows seconds long, so it was
> re-run at the window lengths this document actually uses. It did not invert:
>
> | window | offset 25 ms | 100 ms | 200 ms | 400 ms |
> | --- | --- | --- | --- | --- |
> | 200 ms | 102% | 103% | 100% | **89%**, CI [−0.032, −0.008] |
> | 100 ms | 103% | 103% | 98% | **87%**, CI [−0.030, −0.006] |
>
> The tolerance is ~200 ms and is set by the movement, not by the window
> length — shortening the window from 200 ms to 100 ms does not tighten it.
> Only at 400 ms does the window slide far enough off the movement to cost
> 11–13%. Small offsets score marginally *above* aligned because they skip the
> onset transient, which is a real effect and not noise.
>
> The residual limit: every measurement here pairs two people event-by-event.
> A workload that pairs them sample-by-sample is untested, and remains the case
> that would make this a MUST.

**R-5.3 (latency and sequence).** In t1, latency_typ_ms and latency_max_ms MUST be finite nonnegative milliseconds for the declared measurement conditions. The maximum MUST be at least the typical value. An archive without acquisition latency MUST disclose that limitation and cannot attest live latency.
If acquisition latency is unavailable in a retrospective export, set
`t1.acquisition_latency_unavailable_reason` and leave the live figures
absent. Live declarations MUST identify `t1.latency_conditions`.

Devices MUST NOT reorder frames. Assign seq when the scheduled analysis window completes, before export queuing. Dropping such a window MUST leave a gap. Document pauses in acquisition. A stride discrepancy alone MUST NOT fail sequencing.

**R-5.4 (feature-space pinning).** `feature_space` MUST be a stable identifier
for the exact transform producing `values`. **Any change to that transform —
including a firmware or model update that a vendor considers an improvement —
MUST change the identifier.**

> Non-normative: this is the clause most likely to be violated by accident and
> the most expensive when it is. Every encoder any third party has fitted
> against a feature space is invalidated by a silent change to it. A silently
> re-trained device-side model does not degrade downstream systems visibly; it
> makes them wrong.

**R-5.4.1 (vector layout).** `t1.layout` MUST be present and MUST be one of:

| value | meaning |
| --- | --- |
| `feature-major` | `values[f * channels + c]` — every channel of feature 0, then every channel of feature 1, … |
| `channel-major` | `values[c * n_features + f]` — every feature of channel 0, then every feature of channel 1, … |
| `opaque` | the vector does not factor into channels × features; a consumer MUST NOT attempt a per-channel reduction of it |

Where the layout is not `opaque`, `t1.dim` MUST be an exact multiple of
`signal.channels`.

The T1 capability schema requires `layout` with the three values above.

> Non-normative: the identifier pins *which* transform ran. It does not pin the
> order of the answer, and two conformant devices can produce byte-identical
> descriptors while disagreeing about it. That is not a theoretical gap — the two
> reference implementations disagreed, one feature-major and one channel-major,
> both correct in isolation. A consumer that reduces one as if it were the other
> averages amplitude together with waveform length and is wrong without ever
> failing anything, which is exactly the failure mode §11.5 asks a vendor to rule
> out. `opaque` is a real answer, not an escape hatch; it costs the device the
> ability to state an R-11.5 margin, which is the correct price for a vector
> whose axes mean nothing to anyone outside.

**R-5.5** The device MUST NOT apply per-user adaptation to exported T1 values
without declaring it. If adaptive normalisation is applied, the frame MUST carry
`adapt_state` identifying the current adaptation, and the device MUST offer a
mode in which exported T1 is non-adaptive.

The descriptor MUST distinguish support for adaptation from the active stream mode. Announce mode at capture start and when it changes, with the first affected T1 seq. Require adapt_state on every adapted frame. Keep the frozen-state rule for each session.

Use `t1.adaptive` for support. When adaptation is supported, use `t1.active_mode` for the initial
`adapted` or `non-adaptive` mode. In captured records announce changes
with `t1_mode` on the first affected T1 frame, scoped to its session and
sequence. At a new session, the initial descriptor mode applies until the
first announcement.

**R-5.5.1 (frozen adaptation).** Where the per-user adaptation was fitted once
and the device genuinely cannot switch it off — because it was applied upstream
of the values the device exports and the unadapted stream does not exist on the
device — the device MUST declare all of:

| field | value |
| --- | --- |
| `t1.adaptive` | `true` |
| `t1.non_adaptive_mode` | `false` |
| `t1.adapt_scope` | `"frozen"` |
| `t1.adapt_fitted_on` | a plain-language statement of what was fitted, and on whose data |

`adapt_state` MUST still be carried on every frame, and MUST NOT change within
a `session_id`. A device whose adaptation can change while a session is open
MUST NOT declare `frozen`; for it, R-5.5's non-adaptive mode remains the only
conformant answer.

> Non-normative: R-5.5 assumed the adaptation was the device's own and therefore
> the device's to switch off. That assumption fails for everything downstream of
> a fitted per-user step — an SDK exporting features computed after an enrollment
> calibration, a recording republished after per-subject normalisation — and it
> fails in the direction that punishes honesty. Declaring `adaptive: false`
> because the switch belongs to somebody else passed the suite; declaring the
> truth failed it, with no wording available that was both true and conformant.
>
> What a consumer loses is bounded, and naming it is the point of the extra
> fields. Two users' vectors from a frozen-adaptive device are related by an
> unknown per-user map even when `feature_space` matches, so a consumer that
> assumes a shared frame — a fixed threshold, a template, a distance compared
> across people — is wrong in a way nothing will flag. A consumer that fits a
> map per user is not affected, which is why R-11.5's margin is still
> answerable, and R-11.5's own warning about generic transferable structure
> applies to it with more force rather than less.

**R-5.6 (quality).** Values MUST be in 0..1 and produced by measurement.
A per-channel array MUST have exactly `signal.channels` values. For EEG, sEMG and IMU/eye/face, quality MUST contain one measured value per signal channel. Implanted/spike devices MAY use an aggregate for a single array. Other kinds MUST document the aggregation and its failure mode.
Per-kind definitions in Appendix A are normative.

**R-5.7 (feature-space self-test).** The device MUST expose a self-test that
runs the **exact production T1 transform** over a fixed synthetic input and
returns the resulting vector. The descriptor MUST publish the expected output:

```json
"selftest": {
  "input": "ase.selftest.v1",
  "expected": [0.1421, -0.0038, ...],
  "tolerance": 1e-4
}
```

`ase.selftest.v1` is the deterministic synthetic signal generated by
`../conformance/selftest.mjs` for the device's declared channel count and sample
rate: per channel *c*, sample *n*, at rate *fs*, over exactly 2.000 s —

```
x[c][n] = 0.5·sin(2π(20+7c)·n/fs) + 0.2·sin(2π(150+11c)·n/fs) + 0.05·r[c][n]
```

where `r` is the first 2·fs outputs of a xorshift32 PRNG seeded with `c+1`,
scaled to [-1, 1]. Values are in **normalised full scale**: ±1.0 corresponds to
the device's own ADC full-scale range, so the device applies its normal scaling
and any input outside its range clips exactly as a real signal would.

Declare the normalized-to-production-input mapping, including zero, endpoints, input units, clipping and any integer rounding. Apply that same conversion during self-test. A reader MUST use the declared mapping. Store the declaration in `selftest.input_mapping`.

**R-5.7.1 (which window).** The published vector MUST be the T1 output of the
**last analysis window ending at or before t = 2.000 s**. Devices MUST NOT
average windows, and MUST NOT return the first window (which is contaminated by
filter start-up transients that differ across implementations).

**R-5.7.2 (tolerance).** `tolerance` MUST be at least the vendor's own
build-to-build variation for the same transform — fixed-point pipelines and
compiler changes move the last bits. A vendor that states a tolerance tighter
than its own reproducibility will fail its own self-test after a routine
toolchain upgrade.

The self-test MUST bypass acquisition and switchable per-user adaptation.
Declare the production transform input domain and self-test injection point. For a frozen upstream fit, document the conversion of ase.selftest.v1 to that domain and inject there. Run the same downstream transform as for export. Store the production input domain in
`selftest.input_mapping` and the injection point in `selftest.injection_point`.

Compare equal-length vectors componentwise in the units of each emitted value. Pass when the maximum absolute difference is at most tolerance. Publish the builds and maximum observed repeatability error used to set tolerance. Use `selftest.repeatability.builds` and
`selftest.repeatability.max_error` for the evidence.

> Non-normative: this is what makes R-5.4 *decidable*. Without it, "did a
> firmware update silently change the transform?" can only be guessed at
> statistically, and the guess is confounded by electrode placement, the user,
> and the day. With it, the question is one array comparison, runnable by anyone
> holding the device, before and after any update. The clause costs a vendor a
> few hundred bytes in the descriptor. It is the single highest-leverage
> requirement in this document.

## 6. Session and wear state

**R-6.1** A new `session_id` MUST be issued at every don, re-seat, or power
cycle. Devices MUST NOT continue a session id across removal.

Replaying or reconnecting to a recording MUST preserve its recorded session identities. Mark inferred segment boundaries and unknown wear history explicitly. A playback connection MUST NOT increment the historical don count. Use `archive.session_history` to describe inference and wear history.

**R-6.2** The device MUST expose `don_count` and, where measurable, an
indication of placement shift within a session. Because the descriptor is
typically read once at connect, `don_count` MUST also be obtainable at any time
via the `status` control command (§10.4).

For live acquisition don_count MUST be an observed nonnegative integer available through status. In a retrospective export, allow null only with an explicit unavailable-history reason. Report the acquisition limits of the archive independently of live Core conformance. Use `archive.don_count_unavailable_reason` for the reason.

> Non-normative: cross-day and cross-donning drift is the dominant failure mode
> for any map fitted on this data. A host that cannot see where sessions break
> cannot compensate for drift it cannot see.

## 7. Access, locality, and rights

**R-7.1 (local interface).** T1 export MUST be reachable over a local interface
— USB, BLE GATT, or a loopback socket — with **no vendor cloud round-trip, no
network connectivity, and no account**. A vendor cloud API MAY exist in
addition. It does not satisfy this requirement.

**R-7.2 (live rate).** Exported T1 MUST be available at the device's native
frame rate on at least one declared transport (R-4.4). Deliberate rate
reduction, batching delays beyond documented latency, or quota-limiting the
local interface below live rate is non-conformant. A transport that is
physically incapable of the live rate is not a violation — declaring no
transport that can carry it is.

**R-7.3 (user authorisation, not vendor approval).** Access MUST be grantable by
the user to software of the user's choice. A conformant device MUST NOT restrict
T1 export to an approved-developer programme, a signed application list, or an
app store. Per-application consent, revocation, and audit logging under the
user's control are explicitly permitted (see §1.2, objection 3).

**R-7.4 (no cross-user restriction).** The device's terms MUST NOT prohibit the
user, or software acting for the user, from processing exported frames jointly
with frames exported by another person's device, where each person has
authorised it.

Minimum sufficient wording, which a vendor may paste into its terms:

> Data you export from the device under [export feature] is yours. We place no
> restriction on your combining it with data exported by other people who have
> likewise chosen to share theirs with you.

> Non-normative: R-7.4 is the clause that decides whether an interoperability
> layer between people can legally exist. Read the enacted neural-data statutes
> (CA, CO, CT, DE, MT, VT; EU Data Act portability): they give the user rights of
> consent, access, a copy and deletion, and none of them, as of this draft, addresses
> cross-user joint processing. That silence is currently filled by terms of
> service. R-7.4 fills it the other way.

**R-7.5 (no silent downgrade).** A firmware update MUST NOT remove a certified
tier, remove a transport, or change a `feature_space`, without explicit
user-visible notice at install time.

**R-7.5.1 (refit window).** After a `feature_space` change, the previous feature
space MUST remain **obtainable** by the user until re-enrollment under the new
one is complete, and in any case for no less than **90 days**. Firmware that
changed `t1.feature_space` MUST declare `previous_feature_space` in its
descriptor for the duration of the window.

Keep the previous transform obtainable for at least 90 days after installation and thereafter until the subject acknowledges completion. Expose the cutoff date and acknowledgment state locally and describe how the previous transform can be selected or restored.

"Obtainable" is satisfied by **any** of: a selectable mode in current firmware;
a published downgrade image the user can install without vendor approval; or a
documented device setting that restores the previous transform. Two concurrently
resident pipelines are **not** required — that would be the expensive reading,
and it is not the intent.

> Derivation, and its limits. The window exists for one purpose: to let a user
> re-fit whatever was built on the old feature space before it disappears. So it
> must cover a full re-enrollment, and re-enrollment is bounded by *donning
> sessions*, not by compute — cross-day and cross-donning variation is the
> dominant term, so sessions must be spread across distinct days.
>
> Wear frequency is now sourced rather than assumed: Rock Health's 2025
> Consumer Adoption Survey (N = 8,000, fielded December 2025) reports **83% of
> wearable owners wear their device five or more days per week**, 59% always or
> nearly always. A device removed nightly or for charging is donned at least
> once per worn day, so ≥5 donnings/week is the right figure for a typical
> owner — not the 3/week this document assumed in its first draft.
>
> Recomputing: ~20 donning sessions at ≥5/week is ~4 weeks of active wear, and
> doubling for interruption gives ~8 weeks ≈ 56 days. **That is shorter than the
> 90-day floor, and the floor is kept anyway** — deliberately, because a floor
> exists to protect the worst case, not the median. The same literature that
> gives the median gives the tail: adherence studies consistently find a
> substantial low-adherence group (~29% in the SafeHeart ICD cohort over six
> months), and consumer wearables are widely abandoned within about two months.
> 90 days covers the median with margin and still does not cover the deepest
> tail.
>
> The **20 donning sessions** figure was extrapolated rather than measured. It
> has now been measured, on the one open dataset that can carry it. CEMHSEY
> records 11 consecutive days per subject with the electrode grids taken down
> and re-applied each morning — the experimenter outlines each array with a
> marker before removal, so the re-donning is deliberate and imperfect in the way
> a user's is (10.5281/zenodo.14224328, 10.5281/zenodo.14272463). All six GESTURE
> subjects, 320 channels at 2048 Hz, one trial per day. The dataset ships no
> label files; labels come from its published fixed cue grid, which was checked
> against the recordings before it was trusted and holds on all 66 files to
> within 0.8 s. Enrolling on *k* of those days and recognising a held-out day's
> gestures (11-way, chance 0.091; MAV/RMS/WL/VAR per channel; nearest centroid;
> normalisation fitted on the enrollment rows only):
>
> | donnings *k* | 1 | 2 | 3 | 4 | 5 | 7 | 10 |
> | --- | --- | --- | --- | --- | --- | --- | --- |
> | accuracy | 0.440 | 0.491 | 0.520 | 0.539 | 0.548 | 0.565 | 0.585 |
>
> 90% of the ten-donning accuracy arrives by *k* = 4, 95% by *k* = 6, 99% by
> *k* = 9, and **the curve has flattened inside the range the dataset carries**:
> the tenth donning is worth +0.004, CI [−0.005, +0.011], against +0.145 for the
> first ten together. Bounding every further donning by that last step, everything
> between 10 and 20 could add at most +0.036, CI [−0.048, +0.106].
>
> **Donning diversity is a real term and not a restatement of data volume.** With
> one trial per day, *k* days is also *k* repetitions, which is the half Hyser
> already bounded. CEMHSEY records five trials per day, so the control is an arm
> that enrolls on *k* trials of a **single** day and is tested on the same
> held-out days: same row count, same pipeline, one donning. Because that arm
> always enrolls on day 1 it also sits farther from the test day, and at *k* = 1
> both arms are one donning and one trial, so the *k* = 1 gap is that distance
> offset with no diversity in it and is subtracted:
>
> | *k* | multi-donning | single-donning | diversity term (vs *k* = 1) |
> | --- | --- | --- | --- |
> | 2 | 0.491 | 0.385 | +0.039, CI [+0.016, +0.068] |
> | 3 | 0.520 | 0.401 | +0.052, CI [+0.029, +0.078] |
> | 4 | 0.539 | 0.407 | +0.064, CI [+0.040, +0.092] |
>
> Positive on 6 of 6 subjects at every *k*. Of the +0.099 that four enrollment
> sessions add over one, roughly two thirds is the sessions being separate
> donnings and one third is repetition. Two subjects make the point without any
> statistics: one's single-donning arm is flat outright (0.329 → 0.329 over four
> trials) and another's *declines* (0.295 → 0.269), while their multi-donning arms
> rise 0.395 → 0.474 and 0.341 → 0.423.
>
> So **~20 is not bounded from below by this, and is not contradicted.** What the
> figure stands for — that an enrollment must span many separate donnings rather
> than one long sitting — is now measured rather than asserted, and it is the
> part that matters for the window. Where the number itself lands is that the
> enrollment is finished well before 20. The 90-day floor is unchanged, for the
> reason above (it exists for the tail, not the median), and this makes it more
> conservative rather than less.
>
> Four limits, because this is one dataset. It is HD-sEMG, within one user across
> days, and read by a nearest-centroid classifier; a different modality, or a
> vendor's own adaptive pipeline, may saturate elsewhere. Six subjects is a thin
> cluster bootstrap — the shape of the curve is the same on all six, the height is
> not, and **one subject's curve is not even monotone**: it peaks at *k* = 7
> (0.426) and falls to 0.409 by *k* = 10, so the headroom bound above, which
> assumes decaying increments, has a counterexample inside its own sample. Eleven
> donnings is still not twenty. And the numbers depend on the reading pipeline as
> much as on the donning count: under a per-feature standardisation fitted on the
> enrollment — 1280 free parameters estimated from 11 rows, which is degenerate —
> the same data reports 0.230 at *k* = 1 instead of 0.440 and a total gain of
> +0.519 instead of +0.145. That is measurement apparatus, not donning, and §11.5
> records what the same sensitivity does to the feature-space criterion, where it
> is worse.
>
> The completion condition, not the day count, is the substantive requirement;
> the floor only stops a vendor from declaring re-enrollment "complete" the
> moment it ships.

**R-7.6 (export on demand).** Beyond live streaming, the user MUST be able to
export retained data in one of the encodings of §9. Proprietary-only export
containers are non-conformant.

**R-7.7 (no downstream responsibility).** Nothing in this document makes the
vendor a controller, processor, or joint controller of data after it has been
exported to the user's host, nor obliges the vendor to support, validate, or
warrant any downstream use. Conformance is about not *forbidding* the user; it
imposes no duty to assist.

## 8. Profiles

A profile is an optional capability declared in `profiles[]`, layering
additional requirements on ASE-Core. Profiles do not change Sections 3–7.

Registered:

| Profile id | Adds | Availability |
| --- | --- | --- |
| `ase.t2`, `ase.t3` | higher tiers per §3 | open, royalty-free, no permission needed |
| `akasara.align.v1` | **Anchored enrollment**: the device can lock exported frames to an externally presented stimulus schedule with bounded, reported timing error (target ≤ 10 ms), and can emit a signed enrollment record covering a full anchor run. This is what allows an encoder fitted on one person to be related to one fitted on another. | separate licence from the editor |

**R-8.1** ASE-Core conformance MUST NOT be conditioned on taking any profile
licence. A vendor may implement, ship, certify, and advertise full ASE-Core
conformance without ever contacting the editor, and the §12 grants apply to
Core unconditionally and irrevocably. `akasara.align.v1` is strictly additive:
declining it costs a device nothing in Core conformance.

The anchor material and the fitting procedure behind `akasara.align.v1` are not
part of this document and are not required to build a conformant device.

## 9. Encodings

Two encodings carry the same information model. A device MUST implement at
least one; the descriptor declares which per transport (R-4.4).

### 9.1 JSON

UTF-8 JSON objects exactly as shown in §4 and §5. Mandatory for the capability
descriptor and the self-test result on every transport, because both are read
once and human inspection matters more than bytes.

**R-9.6 (live JSON bitrate).** For a declared live JSON mode, divide the sum
of UTF-8 T1 message octets by the number of T1 messages and multiply by eight
and the declared frames per second. Exclude transport framing, T0 and
metadata. The suite MUST warn above **30 kbps (30,000 bit/s)**. It MUST fail
at or above **35 kbps (35,000 bit/s)** if no feasible local ABF path exists.
Assess link capacity independently under R-4.4 and R-7.2. Report the live
encoding and serialization used. Archival JSONL MAY transcribe a stream
sent as ABF.

**R-9.7 (JSON archives).** A JSON archive MUST contain a UTF-8 capability sidecar and a UTF-8 JSONL stream of ordered records. Bind the files in a manifest with record count, content digests and completeness declaration. Readers MUST report a missing or mismatched member.
Use `manifest.json` with `record_count`, boolean `complete`, and `sha256`,
an object mapping the capability and stream filenames to lower-case SHA-256
hex digests over the exact saved bytes.

### 9.2 ABF — ASE Binary Frame

Little-endian throughout. Header is 24 bytes, followed by the value block and
optional trailers.

| Offset | Size | Field |
| --- | --- | --- |
| 0 | 1 | `type` — `0x01` T1 frame, `0x02` T0 event, `0x03` session announce, `0x04` self-test result |
| 1 | 1 | `flags` — bit0 per-channel quality trailer, bit1 `adapt_state` trailer, bit2 anchor trailer, bit3 `t_wall_ms` trailer |
| 2 | 1 | `venc` — value encoding: `0x00` float32, `0x01` float16, `0x02` int16 + scale |
| 3 | 1 | reserved, MUST be 0 |
| 4 | 2 | `dim` |
| 6 | 2 | `quality_q` — aggregate quality, unsigned fixed point, 0 = 0.0, 65535 = 1.0 |
| 8 | 4 | `seq` |
| 12 | 4 | `session_ord` — ordinal of the current session; the string `session_id` is announced once per session by a `type = 0x03` message |
| 16 | 8 | `t_mono_ns` — unsigned, epoch per R-4.3 |
| 24 | `dim × w` | `values`, `w` = 4/2/2 by `venc` |

For `venc = 0x02`, a float32 `scale` immediately follows the value block;
element *i* of the feature vector is `values[i] × scale`.

Trailers appear in bit order after the value block (and after `scale` if
present): per-channel quality as `channels` bytes (0..255 mapped to 0..1);
`adapt_state` as a `uint16` id resolved via the descriptor; anchor as
`{ uint32 schedule_ord, uint32 item_ord, uint64 t_stim_mono_ns, float32
timing_err_ms }`; `t_wall_ms` as a `uint64`.

**R-9.4 (fixed-point rounding).** The two fixed-point quality fields —
`quality_q` in the header and the per-channel quality trailer — are produced by
multiplying the 0..1 value by the field's maximum (65535 and 255 respectively)
and rounding **half away from zero**: `floor(v × max + 0.5)` for the
non-negative values this field can hold. This is stated because it is not
inferable: a language whose default rounding is half-to-even and one whose
default is half-away-from-zero produce bytes that differ by one LSB whenever the
product lands exactly on a half, so two otherwise-conformant implementations of
this section will not agree byte-for-byte on the same frame. The difference is
below the field's own resolution and can never change a decision, but byte
equality is a thing implementers compare, and a specification that leaves it
undefined has invented a bug for them to find.

**R-9.4.1 (rounding of the other quantised fields, 0.2).** The same bug
exists one field over, and two reference codecs produced it. Therefore:
`venc = 0x01` values MUST be converted to IEEE 754 binary16 by rounding the
value to nearest, **ties to even**, in a single step from the value the device
holds (rounding first to binary32 and then to binary16 is a double rounding and
can round a value below a tie upward); the `venc = 0x02` integers MUST be
`values[i] / scale` rounded to nearest, **ties away from zero**, then clamped
to −32768..32767; and the T0 `duration_ms` of R-9.5 MUST be rounded to nearest,
ties away from zero. binary16 keeps the IEEE default because every hardware and
library conversion already implements it; the integer fields follow R-9.4 so
that the document has one integer rule, not two.

**R-9.1** A device MUST NOT use `venc = 0x01` (float16) or `0x02` (int16)
when the resulting quantisation exceeds its declared self-test tolerance.

A device offering live ABF MUST declare t1.lossless_encodings using the registry's descriptor tokens. JSON-only devices MAY omit it. An entry asserts that encoding stays within the published tolerance for this feature space.

**R-9.8 (fixed-point scale).** The encoder MAY choose a finite positive per-frame scale. After quantization, decode with the transmitted binary32 scale and require the maximum absolute error to be within tolerance on every emitted frame. Declare the input domain for which this is guaranteed.

**R-9.9 (identifier resolution).** Publish session-announce and self-test payload layouts. An announce MUST bind a session ordinal to its UTF-8 ID before first use. Publish session-scoped ordinal-to-identifier tables for adaptation states, schedules and items before referring to them. Reject unresolved ordinals.
For type 0x03 the header has zero flags, venc, dim and quality; its
`session_ord` binds the UTF-8 bytes in the payload. The payload is a
uint16 byte length, that many bytes of session ID, then three tables in
adaptation-state, schedule, item order. Each table begins with a uint16
entry count. Entries are ordinal (uint16 for adaptation state, uint32
otherwise), uint16 byte length, and UTF-8 identifier. Tables can be extended
with a subsequent announce before use; bindings MUST NOT be reassigned.
For type 0x04, flags and quality are zero, `dim` counts self-test values,
and the payload is `dim` float32 values (`venc = 0x00`).

> Why the narrow encodings exist, with the measurement that produced the number
> and the one that cut it down (non-normative). Payload width costs real time on
> a cellular uplink and costs nothing on a wired link, which is why it does not
> surface on a developer's desk. Measured 2026-07-28, consumer handsets, one
> location, comparing a 256-byte payload against a 4096-byte one — the sizes of
> an 8-bit and a float32 1024-dimension vector — to the nearest datacentre
> region:
>
> | link | 256 B | 4096 B | cost of the wider payload |
> | --- | --- | --- | --- |
> | wired reference | 46 ms | 46 ms | none |
> | tethered 4G (radio belonging to a second handset) | 167 ms | 457 ms | +290 ms |
> | **native 4G** | **122 ms** | **183 ms** | **+61 ms** |
>
> The first cellular run was tethered, and tethering — not the radio generation —
> turned out to be most of the penalty. The honest number is the native one:
> **+61 ms**, not the +290 ms the tethered run suggested. It is still an uplink
> effect (`time_starttransfer` tracks `time_total` to within a millisecond, so
> the time goes into getting the request out, not into the far side answering),
> and it is still worth having. It is not the difference between workable and
> unworkable that the first run implied.
>
> So: narrow encodings buy roughly 60 ms per exchange on a 4G uplink against a
> nearby region. Worth taking, not load-bearing. R-9.1 is what stops a vendor
> taking it past the point where the values still mean what the feature space
> says they mean.
>
> Two measurements are still two measurements: one location, one carrier, one
> time of day, and a p95 roughly 2–3× the p50 in every cell. The **shape** —
> uplink-bound, so payload width is the lever — is expected to travel. The
> milliseconds are not.

**R-9.5 (T0 event payload).** A type 0x02 message uses the 24-byte header. Set dim to 0 and venc to 0x00. The fixed 16-byte event payload follows the header.

| Offset | Size | Field |
| --- | --- | --- |
| 24 | 2 | `code` — the recognised event code, resolved via `t0.events[]` |
| 26 | 2 | `confidence_q` — unsigned fixed point, 0 = 0.0, 65535 = 1.0, rounded per R-9.4 |
| 28 | 4 | `t1_seq` — `seq` of the last T1 frame consumed; `0xFFFFFFFF` means absent per R-3.2.2 |
| 32 | 4 | `duration_ms` |
| 36 | 4 | reserved, MUST be 0 |

`seq` in the header is the T0 counter of R-3.2.1; `quality_q` is the aggregate
quality of the window the decision was made on, carried so a host can discount a
low-quality decision without holding the T1 stream. Of the header flags, only
bit2 (anchor) and bit3 (`t_wall_ms`) may be set on a T0 message; bit0 and bit1
MUST be 0, and their trailers MUST NOT be present. A device that omits
`confidence` per R-3.2.1 MUST NOT use the binary encoding for that event, since
the field has no absent representation — the JSON encoding of §9.1 is the path
for a recogniser with no posterior.

> Non-normative: this clause exists because `0x02` was allocated in the header
> table above and given a BLE characteristic in §10.1 while its payload was
> defined nowhere. R-3.2 could therefore be satisfied, and R-9.2 obeyed — a
> receiver could skip the message by its transport length without
> desynchronising — by two vendors whose event streams were mutually unreadable.
> It is the same defect as R-5.4.1 one tier down, found the same way: by
> implementing the tier rather than describing it. `0xFFFFFFFF` rather than a
> flag bit for absent `t1_seq` keeps the payload fixed-length, which is what lets
> a receiver skip it without consulting the descriptor.

**R-9.2** Unknown `type` values and unknown trailer bits MUST be skippable: a
receiver that does not understand a message MUST be able to discard it using
the length its transport provides, and MUST NOT desynchronise.

### 9.3 Export container (`.ase`)

Streaming is protected by its link layer; a file on disk is not, and R-7.6
exports are exactly the artifacts someone will still be fitting encoders
against in two years. The container therefore carries integrity checks.

An `.ase` file is: the capability descriptor as one UTF-8 JSON line terminated
by `\n`, then a sequence of records, then a trailer.

| Part | Layout |
| --- | --- |
| Record | `uint32 length` (of the payload), payload bytes (one ABF message), `uint32 crc32` of the payload |
| Trailer | ASCII `ASEEND\n`, then `uint64 record_count`, then the 32-byte SHA-256 of every payload byte in order |

**R-9.3** A reader MUST verify each record's CRC-32 (ISO-HDLC, the zlib
polynomial) and MUST reject a record that fails rather than silently passing
corrupted values downstream. A reader MUST verify the trailer digest when the
file is read in full, and MUST report a truncated file — a missing trailer —
as truncated rather than as a short but valid capture.

> Non-normative: per-record CRC rather than per-frame, and a whole-file digest
> rather than a signature. This detects the failure that actually happens — bit
> rot, a half-written file, a truncated copy — without pretending to
> authenticate the device, which a CRC cannot do and which needs the
> `akasara.align.v1` signed record or a platform attestation to do properly.

## 10. Transport bindings

At least one binding MUST be implemented.

**Bandwidth, computed, not assumed.** ABF payload including the 24-byte header:

| dim | rate | float32 | float16 |
| --- | --- | --- | --- |
| 16 | 20 Hz | 14 kbps | 9 kbps |
| 32 | 20 Hz | 24 kbps | 14 kbps |
| 64 | 20 Hz | 45 kbps | 24 kbps |
| 64 | 50 Hz | 112 kbps | 61 kbps |
| 128 | 50 Hz | 214 kbps | 112 kbps |

Against these: BLE 1M PHY delivers ~30–100 kbps of application throughput in
practice; 2M PHY with a 247-byte MTU and a short connection interval reaches a
few hundred kbps at real power cost; USB CDC exceeds all of it trivially.

The honest conclusion, which a vendor should reach before choosing a radio:
**JSON over BLE does not work.** A dim-64 JSON frame is 628 bytes; at 50 Hz that
is 251 kbps, over budget on 1M PHY before protocol overhead. ABF float16 at the
same dim and rate is 61 kbps and fits. Anything at T2/T3 belongs on USB.

### 10.1 BLE GATT

Service and characteristics — 128-bit UUIDs from a base allocated at random for
this specification, per normal Bluetooth practice for non-SIG-adopted services:

| Role | UUID | Properties |
| --- | --- | --- |
| ASE service | `0001cd2c-3660-4e38-98ea-18dca6f5b514` | — |
| Capability | `0002cd2c-3660-4e38-98ea-18dca6f5b514` | read |
| T1 frame | `0003cd2c-3660-4e38-98ea-18dca6f5b514` | notify |
| T0 event | `0004cd2c-3660-4e38-98ea-18dca6f5b514` | notify |
| Control | `0005cd2c-3660-4e38-98ea-18dca6f5b514` | write, notify |
| Self-test | `0006cd2c-3660-4e38-98ea-18dca6f5b514` | read |

Capability and self-test are read in ≤512-byte chunks, offset-addressed, UTF-8
JSON. T1 notifications carry ABF.

**R-10.1** The device MUST NOT require pairing with a vendor application, and
MUST NOT gate these characteristics behind a vendor-specific authentication
characteristic.

**R-10.2 (fragmentation).** Where an ABF message exceeds the negotiated ATT MTU,
each notification MUST begin with a 4-byte fragmentation header: `uint16
msg_id`, `uint8 frag_index`, `uint8 frag_flags` (bit0 = more fragments follow).
`msg_id` increments per message and wraps at 65536. A receiver MUST discard a
partially reassembled message if the next fragment does not arrive within 3× the
declared `latency_max_ms`, and MUST NOT merge fragments across differing
`msg_id`.

### 10.2 USB CDC / serial

ABF messages framed with **COBS** and delimited by a `0x00` byte, or
newline-delimited JSON where the rate table above permits it. Capability is
emitted once on connect, then frames.

> Note: over USB CDC the baud rate setting is a virtual parameter and does not
> limit throughput; on a real UART bridge it does. A device behind a UART bridge
> MUST report the achievable rate in `max_sustained_kbps` (R-4.4) rather than
> assume the host will infer it from a baud setting.

### 10.3 Loopback WebSocket

`ws://localhost:<port>`; JSON as text messages, ABF as binary messages.
Capability is sent as the first message on connect. The listener MUST bind to
loopback only.

### 10.4 Control plane

Available on every binding. Commands, as JSON objects:

| Command | Effect |
| --- | --- |
| `{"cmd":"status"}` | returns `don_count`, current `session_id`/`session_ord`, active tier and encoding |
| `{"cmd":"set_tier","tier":"t1"}` | selects the streaming tier |
| `{"cmd":"set_encoding","venc":"f32"}` | selects the value encoding |
| `{"cmd":"set_adaptive","on":false}` | enters the non-adaptive mode required by R-5.5 |
| `{"cmd":"selftest"}` | runs R-5.7 and returns the vector |
| `{"cmd":"time_echo","token":"…"}` | returns `{token, t_mono_ns}` for R-5.2.1 |

**R-10.8 (control replies).** Correlate each reply with the request ID. On success report the resulting selection and the first affected seq. On failure return a registered error code and preserve the selection. Let the host subscribe to T0 independently of the continuous tier.
The request and response carry the same `id`. Selection replies include
`tier`, `encoding`, `adaptive`, `t0_subscribed` and `first_seq`. Use
`subscribe_t0` with a boolean `on`. Errors use `error_code` of
`unknown-command`, `unsupported-selection`, `unavailable`, `invalid-request`
or `busy`.

**R-10.3 (multiple hosts).** A device MAY accept only one streaming host at a
time. If it does, it MUST report the rejection reason rather than failing
silently, and MUST NOT reserve the single slot for a vendor application.

### 10.5 Security model

What is being protected: a T1 stream is biometric-grade data about a person's
body, continuously. What is deliberately **not** in scope: this specification
defines no write path to the body, so nothing here can be abused to actuate a
device. That asymmetry is intentional and should survive into any successor.

| Threat | Position |
| --- | --- |
| Passive radio eavesdropper | **R-10.4**: BLE T1 and T0 characteristics MUST require an encrypted link (LE Secure Connections). Just Works pairing is permitted; unencrypted streaming is not. |
| Network attacker reaching the loopback socket | **R-10.5**: the WebSocket listener MUST bind to a loopback address only, MUST reject `Origin` headers it was not configured for, and MUST NOT be exposed on `0.0.0.0` even behind an option. |
| A malicious application on the user's own machine | **Out of scope, and stated rather than hidden.** Once the transport is up, any local process with the same privileges can read frames. Confining that is the host operating system's job — the same position taken for microphones and cameras — and a device-side attempt at it would collapse into the developer-gating that R-7.3 forbids. |
| A vendor exfiltrating the signal | Not addressed by this document. R-7.1 removes the *necessity* of a cloud path; it does not prove the absence of one. That takes network monitoring, not a spec. |
| A forged or replayed capture | Not addressed at Core. A CRC (R-9.3) detects damage, not forgery. Devices needing provenance implement the signed enrollment record of `akasara.align.v1`. |

**R-10.6** A device MUST NOT expose T2 or T3 on a transport with weaker
protection than it applies to T1. Higher tiers are strictly more sensitive.

**R-10.7** Loss of the encrypted link MUST end the session (R-6.1) rather than
resume silently onto a new one; a host MUST be able to see the discontinuity.

## 11. Conformance and claims

**R-11.1** A device is **ASE-0.2 Core conformant** if it satisfies every MUST in
§§3–10 and Appendix A, and passes the reference suite.

From the repository root, run the following commands. The reference suite is in spec/conformance/.

```
node spec/conformance/check.mjs <capability.json> <frames.jsonl> [selftest.json]
node spec/conformance/check.mjs --compare <before.json> <after.json>
```

**R-11.6 (submission completeness).** A conformance submission MUST identify whether it includes all cited evidence. Resolve each citation against (session_id, T1 seq) across the capture. A missing target in a complete submission fails. In an excerpt, report missing evidence as unassessed and request the referenced frames.
Use boolean `capture_complete` in the submitted descriptor and the archive
manifest’s `complete` when a JSON archive is supplied. The two MUST agree.

**R-11.2 (what the suite can and cannot decide).** The suite verifies the
**declarations and the data**: frame structure, clocks, sequencing, montage
completeness, self-test consistency, bandwidth feasibility. Every requirement in
§7 other than R-7.2 is a statement about the vendor's terms and product
behaviour, and the suite can only check that the vendor has *declared* it. A
false declaration is a false statement by the vendor, not a test failure. This
line is stated here so that no one mistakes a green run for an audit. R-11.5 is
likewise outside the suite: it is measured on the vendor's own data, which the
suite never sees, so the suite can check only that the required margin, task,
subject count and bootstrap unit have been published.

**R-11.7 (declarations and evidence).** A Core submission MUST declare requires_account, requires_network, developer_gate and terms.cross_user_processing_permitted as booleans. Missing declarations fail the submission. Report contract and product verification separately.

Record the declared access conditions, terms and prior feature-space identifier. Flag changes requiring notice for install-flow inspection. Verify subject consent, actual offline access, terms and refit availability from independent evidence.

Report registry membership, declared posterior presence and resolvable citations from the capture. Verify last-frame consumption, independent counters and posterior origin against a recogniser trace before attesting those properties.

A capture verdict MUST report only observed order, repeats and visible gaps. To attest loss visibility, compare acquisition-window counters from before the drop point with exported counters under induced loss.

Report whether a runtime result was compared and its maximum deviation. Attest production-path sharing only with implementation inspection or controlled injection into the production path.

Report shape and numeric range for captured quality. Verify each required measurement source by inspecting the acquisition path or observing a controlled contact, saturation or tracking failure.

Report the declared clock, coordinates and session grouping. Attesting physical wear boundaries, drift bounds, placement accuracy or geometry equivalence requires a wear/power log, a reference clock or measurements of the units as applicable.

Report presence and consistency of the R-11.5 disclosures. To attest the result, inspect subject grouping, splits, fitted parameters, cue selection and resampling, then reproduce both arms from the experimental records.

Compare frame and event pins with their descriptors. Across releases report whether the published vector changed beyond tolerance. Require transform and recogniser change records to attest identifier stability across all inputs.

**R-11.3 (claiming conformance).** A conformance claim MUST take the form
"ASE-0.2 Core conformant" optionally followed by badges, MUST name the exact
firmware version tested, and MUST be accompanied by the published capability
descriptor and suite output. Claims MUST NOT be made for a device family, a
roadmap, or an unreleased version. "ASE-compatible", "ASE-ready", and
"supports ASE" are not defined by this document and mean nothing.

**R-11.4 (self-certification, and its limits).** There is no fee, no gatekeeper,
and no approved-vendor list — a spec that gates its own conformance reproduces
the problem it exists to solve. There is also, therefore, no authority that can
revoke a claim. The remedy for a false claim is the same as for any other false
product statement: it is checkable by anyone in minutes, and consumer-protection
law already covers verifiably untrue advertising.

### 11.5 Feature-space floor

§14 records that ASE constrains the *form* of a T1 feature space and not its
information content, so a vendor could ship something conformant and useless.
That gap is now partly closed: a reference task does separate them.

Reference task, as run: Ninapro DB5, 6 subjects, 30 ordered subject pairs, 52
shared movements, features fitted per pair on training movements only,
single-trial calibration-free retrieval of held-out movements, chance 0.062.
Features are computed after removing each channel's DC pedestal, on both this
dataset and the next — see the retraction further down for why that is stated.

| Feature space | P@1 | × chance |
| --- | --- | --- |
| MAV only, 16 d | 0.300 | 4.8 |
| WL only, 16 d | 0.300 | 4.8 |
| full 64 d (MAV+RMS+WL+VAR) | 0.288 | 4.6 |
| full, 8-bit quantised | 0.288 | 4.6 |
| VAR only, 16 d | 0.256 | 4.1 |
| channel-mean, 4 d | 0.132 | 2.1 |
| total energy, 1 d | 0.110 | 1.8 |

Paired across pairs: full vs channel-mean **+0.156, CI [+0.141, +0.171]** — the
task separates a real feature space from a degenerate one decisively.

**An absolute threshold was drafted here and then withdrawn.** The first version
of this section proposed a floor of "≥ 3.5× chance". Replicating on a second
dataset killed it, and auditing that replication then killed one of the two
reasons first given for the withdrawal. Both are recorded below, because the
retracted one is the more useful warning.

Second dataset: Hyser HD-sEMG (256-channel grid, 2048 Hz, 6 subjects, 30 ordered
pairs — the same pair count as the DB5 leg — 32 shared gestures, chance 0.100).
Both columns are measured with the per-channel DC pedestal removed; see the
retraction below for why that matters:

| Feature space | DB5 (16-ch ring) | Hyser (256-ch grid) |
| --- | --- | --- |
| full (MAV+RMS+WL+VAR) | 0.288 (4.6×) | 0.198 (2.0×) |
| full, 8-bit quantised | 0.288 (4.6×) | 0.198 (2.0×) |
| WL only | 0.300 (4.8×) | **0.199 (2.0×)** |
| MAV only | **0.300 (4.8×)** | 0.161 (1.6×) |
| VAR only | 0.256 (4.1×) | 0.147 (1.5×) |
| channel-mean 4 d | 0.132 (2.1×) | 0.133 (1.3×) |
| total energy 1 d | 0.110 (1.8×) | 0.109 (1.1×) |

- **The absolute multiple of chance does not transfer.** Hyser's *best* feature
  space reaches 2.0× — below the 3.5× that was about to be written down. A vendor
  with a perfectly good HD-sEMG feature space would have been judged
  non-conformant by that floor. This is not an artefact of the two legs using
  different retrieval sizes (a multiple of chance is not comparable across *N*):
  re-running Hyser at DB5's exact settings, 16-way with k = 30, still gives a
  best of 2.4× (measured on the four subjects available when that check was run).
- **What holds on both is relative:** a real feature space beats its own
  degenerate reduction — DB5 +0.156, CI [+0.141, +0.171]; Hyser +0.065, CI
  [+0.049, +0.083]. And 8-bit quantisation is free in both (0.288 vs 0.288;
  0.198 vs 0.198), which is what makes §9.2's lossy encodings defensible.
- **Retracted: a claimed second failure, "the ranking of features does not
  transfer either."** The first Hyser run reported MAV-only as the best space on
  DB5 and near chance (1.1×) on Hyser, and this document quoted it. That was a
  defect in the loader used here, not a property of HD-sEMG. Hyser's WFDB header
  gives every channel its own `baseline`; the loader read the raw `.dat` without
  the header, so MAV = mean |x| and RMS were computed on a signal sitting on a
  per-electrode DC pedestal (|channel mean| = 0.365 of channel std), while WL (a
  difference) and VAR (mean-subtracted) are DC-immune by construction — which is
  exactly the ranking that was reported and mistaken for a finding. Removing the
  pedestal moves MAV from 1.1× to 1.6× (+0.049, positive on 27 of 30 pairs) and
  leaves WL and VAR bit-identical, which is the check that the correction changed
  only what it should. The corrected sets fall in one band, 1.5–2.0×, with no
  inversion left to explain. DB5 carries the same pedestal but a much smaller one
  (0.124 of std) and is unmoved by the correction (full +0.0015), so the
  cross-dataset comparison above is now on one footing rather than two pipelines.

**Third leg, on a different modality.** Both datasets above are sEMG, so the
criterion could still have been a fact about muscle. It was re-run on EEG:
ds007822 Prisoner's-Dilemma hyperscanning, 11 triads × 3 players, 19-channel
10-20 at 300 Hz. Different physics, different montage, and a different transfer
task — two players in a triad live the same game round, so an ordered pair is
scored by retrieving held-out rounds, and two players from *different* triads
never shared a round and give a real null rather than a shuffle. Feature space is
per-round log band-power, 19 channels × 5 bands; every reduction below is a
reduction of that same tensor. 66 within-triad ordered pairs, chance 0.083:

| Feature space | P@1 | × chance | vs channel-mean 5 d |
| --- | --- | --- | --- |
| full 95 d | 0.151 | 1.8× | **+0.040, CI [+0.031, +0.049]** |
| full, 8-bit quantised | 0.151 | 1.8× | +0.040, CI [+0.031, +0.049] |
| gamma only, 19 d | 0.157 | 1.9× | +0.046, CI [+0.033, +0.060] |
| beta only, 19 d | 0.148 | 1.8× | +0.038, CI [+0.026, +0.049] |
| band-mean, 19 d | 0.141 | 1.7× | +0.030, CI [+0.019, +0.041] |
| theta only, 19 d | 0.107 | 1.3× | −0.004, CI [−0.014, +0.006] |
| alpha only, 19 d | 0.104 | 1.2× | −0.007, CI [−0.018, +0.005] |
| channel-mean, 5 d | 0.111 | 1.3× | — |
| total power, 1 d | 0.097 | 1.2× | — |

Three things this settles, and one it does not:

- **The relative criterion holds on a third dataset and a second modality.** The
  full space beats its own channel-mean reduction on 55 of 66 pairs with a CI
  clear of zero. Repeating under a drift control — candidate rounds forced ≥ 3
  and ≥ 5 rounds apart, so nothing is winnable from slow within-session drift
  alone — gives +0.043 and +0.076, both still clear of zero.
- **The criterion is not vacuous: it fails things.** Alpha-only and theta-only
  are perfectly conformant T1 spaces and do *not* beat the channel-mean
  reduction, in every one of the three settings. A criterion that everything
  passes would be decoration; this one separates.
- **8-bit quantisation is free on a third modality too** (−0.0002, CI
  [−0.0008, +0.0004]), which is now three datasets supporting §9.2.
- **What it does not settle: the criterion does not certify that a space carries
  the *intended* information.** Most of the full-vs-channel-mean margin is also
  present between players who never shared a round (cross-triad 0.131 vs 0.098).
  The margin therefore says "this space carries more cross-user-transferable
  structure than its degenerate twin", not "this space carries shared state". The
  genuinely shared-state part is the within-minus-cross difference, +0.020 (CI
  [+0.006, +0.033]) for the full space, real but much smaller. A vendor could pass
  §11.5 on generic structure. That is a limit of what a *feature-space* floor can
  ever check, not a defect to be tuned away.
- **And what it does not ask at all: whether the space was worth choosing.** The
  criterion is relative to a space's own degenerate twin, so it is silent on how
  much of the recording that space threw away before the comparison began. On
  THINGS-EEG2 — 10 subjects, the same 200 images, 80 repetitions each, 100-way
  retrieval, chance 0.010 — two T1 spaces over the *same* samples, people, cues
  and splits:

  | T1 space | full P@1 | channel-mean | margin | 95% CI |
  | --- | --- | --- | --- | --- |
  | log band power, 5 bands × 17 ch | 0.020 (2.0×) | 0.019 (1.9×) | +0.000 | [−0.001, +0.002] |
  | the evoked window, 800 ms decimated ×4 | 0.069 (6.9×) | 0.029 (2.9×) | **+0.040** | [+0.036, +0.044] |

  10/10 subjects positive on the second, 6/10 on the first; both collapse to 1.0×
  chance with the cue correspondence permuted. A vendor exporting the first space
  passes nothing and has done nothing wrong by this clause; a vendor exporting the
  second clears it comfortably. The badge
  cannot tell a consumer which of those two products they are holding. It was
  never meant to, and a reader who takes a stated margin as a statement about the
  device's ceiling is reading more than is there.

  Two conditions on that second row, because they bound how far it generalises.
  It computes nothing — it keeps every fourth sample of the window — so what is
  shown is that a T1 preserving *time* resolution beats one trading all of it for
  spectral resolution on a phase-locked response, not that a cleverer transform
  beat a naive one. And the recording is epoched, so every window is exactly
  stimulus-aligned; a device streaming continuously has arbitrary phase against
  any stimulus, and a time-resolved space is the kind that loses most from that.
  Read +0.040 as an upper bound obtained under perfect alignment.

**Three probes of the criterion itself, rather than of any feature space.** None
of the numbers in this block is a fourth cross-user leg and none should be
compared with the three legs above; what they isolate is how far the
*measurement* moves when things R-11.5 does not constrain are varied. Probes 1
and 2 use CEMHSEY (§7's R-7.5.1 derivation, 6 subjects × 11 donnings), run with
the full 1280-d space against its own channel-mean 4-d reduction — identical
samples, splits, subjects and pipeline in both arms, the only change being the
reduction; its transfer axis is within-user across days. Probe 3 uses
THINGS-EEG2 and is cross-user, but varies the task rather than the space, so its
spread is a property of the criterion and its endpoints are not claims about EEG.

**1. The margin is a function of the enrollment, not of the space alone.**

| enrollment donnings | 1 | 3 | 5 | 7 | 10 |
| --- | --- | --- | --- | --- | --- |
| full 1280 d | 0.440 | 0.520 | 0.548 | 0.565 | 0.585 |
| channel-mean 4 d | 0.369 | 0.418 | 0.431 | 0.435 | 0.433 |
| margin | +0.071 | +0.102 | +0.117 | +0.130 | +0.152 |

The degenerate twin saturates almost at once while the real space keeps
improving, so the margin more than doubles across the range (5 of 6 subjects
positive throughout; the interval is a 6-cluster bootstrap and is thin). Two
vendors quoting +0.071 and +0.152 can be holding the same device — and the
+0.071 end does not clear the criterion's own bar, its CI being [−0.000, +0.136].

**2. The margin can be inverted by a pipeline step the clause does not mention.**
Both arms above share one enrollment-fitted normalisation. Change only *which*:

| normalisation | margin at *k* = 1 | margin at *k* = 10 |
| --- | --- | --- |
| log, centred | +0.071 | +0.152 |
| centred | +0.295 | +0.367 |
| none | +0.419 | +0.423 |
| per-feature standardised | **−0.095** | +0.361 |

The last row fails the criterion at one donning and passes it at ten, on one
device and one dataset. The mechanism is not exotic: a per-feature standard
deviation is one free parameter per dimension, so the 1280-d space must estimate
1280 of them from the same 11 rows the 4-d space uses for 4. **Any fitted step
whose parameter count scales with the feature dimension penalises the richer
space at small enrollment** — which is the floor-by-`dim` that R-11.5 already
refuses, arriving through the back door and with its sign reversed.

**3. The margin is a function of the task, and the task is the one thing R-11.5
hands to the vendor outright.** Enrollment and pipeline are at least nameable.
The task is not: ASE cannot name one without ceasing to be signal-agnostic. So
the third knob was measured directly, on THINGS-EEG2 — 10 subjects, cross-user,
200 shared cues, the same calibration-free ridge map and the same subject-level
bootstrap as the leg above. The space is held fixed and *only the task
definition* moves. Two spaces were run: `bandpower`, the vector
`apps/replay` exports, and the evoked-window space that earns the +0.040 leg.

| task knob | `bandpower` margin | evoked-window margin |
| --- | --- | --- |
| 1 repetition averaged per frame | −0.0001 *(fails)* | +0.0005 *(fails)* |
| 4 repetitions | +0.0000 *(fails)* | +0.0024 |
| 20 repetitions | −0.0005 *(fails)* | +0.0138 |
| 80 repetitions | +0.0029 | +0.0410 |
| 2-way decision | **−0.0169** *(fails, 1/10)* | +0.1148 |
| 5-way | −0.0125 *(fails)* | +0.1452 |
| 20-way | +0.0010 *(fails)* | +0.1002 |
| 100-way | +0.0029 | +0.0410 |
| cues chosen for accuracy on other subjects | +0.0075 | +0.0842 |
| cues chosen against it | +0.0071 | +0.0413 |
| cues drawn at random | +0.0126 | +0.0569 |

Same space, same ten subjects, same pipeline: the exported vector's margin ranges
−0.0169 to +0.0126 and **crosses zero**, and the evoked space's ranges +0.0005 to
+0.1452 — a factor of nearly 300, all of it from choices the clause leaves open.
Three things follow, and the third is not the one to expect.

- **Trial depth is a task choice, not a device property.** How many stimulus
  repetitions an exported frame averages is set by the protocol; the electrodes,
  the subject and the transform are untouched. It alone moves the exported
  vector from failing to clearing.
- **Cue selection is a magnitude knob, not a sign knob.** Selecting the cues on
  a donor half of the subjects and reporting on the held-out half — an honest,
  generalising selection, not circularity — roughly doubles the evoked margin
  (+0.084 against +0.041). On the exported vector it does not work at all: both
  selected sets land *below* two random draws, so the difficulty a donor subject
  sees is not the difficulty a stranger sees.
- **The exploitable direction is the hard task, not the easy one.** The
  intuition that a vendor games this by picking something easy is backwards. On
  the exported vector the 2-way task is where the criterion *fails* and the
  100-way task is where it passes. The mechanism is plain once seen: the
  channel-mean twin keeps the coarse global component, which is enough to win
  easy discriminations, so the richer space's extra dimensions only earn their
  keep where fine separation is required. A criterion of this shape rewards
  reporting the hardest task the device can survive — which is a strange
  incentive, but not a dishonest one.

Read the `bandpower` rows for their sign, not their size: 0.0253 against a 0.01
chance rate is near the floor this dataset can resolve, and a ±0.017 excursion
there is a qualitative result about the criterion, not a calibrated effect.

**This is the permanent reason R-11.5 stays SHOULD.** Knobs 1 and 2 were closed
by requiring disclosure, because enrollment and pipeline can be stated. A task
cannot be constrained by disclosure alone — every entry in the table above is
disclosable and honest — and it cannot be constrained by specification either,
without ASE naming a transfer task and thereby naming a signal. So the criterion
is bounded from below by what a conscientious vendor will report, and that is the
most a signal-agnostic floor can be.

**Criterion, now normative at SHOULD level (was provisional and non-normative):**

**R-11.5** A T1 feature space offered for cross-user use SHOULD beat the
channel-mean reduction of *itself*, on the vendor's own data and the vendor's own
transfer task, by a margin whose 95% confidence interval excludes zero; a vendor
publishing such a margin MUST also publish the task, the number of independent
subjects, and the unit over which the interval was bootstrapped. It remains
SHOULD and not MUST because the task is vendor-chosen and, per the bullet above,
the margin can be earned from structure other than the intended signal. A floor
MUST NOT be expressed as a minimum `dim` — dimension count is not merit, and on
DB5 the 16-d MAV set beat the 64-d full set (+0.016, CI [+0.009, +0.024]).

**R-11.5.1 (state the enrollment).** A published R-11.5 margin MUST state the
enrollment it was obtained under, in both samples and **distinct donning
sessions**, and that enrollment SHOULD be the one the product ships with. A
margin measured at an enrollment the user never has describes a regime the
device is never in.

**R-11.5.2 (state the pipeline, and do not let it scale with `dim`).** The
transform from exported frames to retrieval score MUST be stated, and MUST be
identical in both arms. Where it contains a fitted step whose free parameters
scale with the feature dimension, the margin MUST also be reported under a
pipeline containing no such step. Identical pipelines in both arms is necessary
and not sufficient: the inverted row in the table above had them.

**R-11.5.3 (state the task, in the three places it is a choice).** "The task",
which R-11.5 already obliges a vendor to publish, MUST include:

- the **decision cardinality** — how many candidates each decision is among;
- the **trial depth** — how many stimulus repetitions, trials or epochs are
  averaged into each exported frame the task scores; and
- **how the cue set was chosen**, and in particular whether it was selected using
  any data, including data from other subjects.

The cardinality and the trial depth SHOULD be the ones the product actually
operates at. A margin reported at 80 averaged repetitions describes a device
whose user repeats every intention eighty times.

Honest limits. The three legs are 6 subjects / 30 pairs (DB5), 6 subjects / 30
pairs (Hyser), and 33 subjects / 66 pairs (EEG). In none of them are the pairs
independent — each subject appears in several — so a bootstrap over pairs gives a
narrower interval than a subject-level test would, which is why R-11.5 obliges a
vendor to name the unit. No headline claim rests on the interval alone: the
Hyser retraction moves 27 of 30 pairs and the EEG margin 55 of 66. Three legs is
still three legs, and no absolute score is claimed for any of them — 4.6×, 2.0×
and 1.8× on the three datasets is the whole reason the floor is relative.

R-7.5.1's "~20 donning sessions" was recorded here as the next thing to run. It
has been run — CEMHSEY, above and in §7 — and it moved the parameter from
asserted to bounded: donning diversity is a real term separable from data volume
(+0.064 at four sessions, CI [+0.040, +0.092], 6 of 6 subjects), and the
enrollment is 95% finished by six donnings. Eleven donnings is still not twenty,
so "bounded" is the honest word and "measured" is not.

The general lesson, recorded because it is cheap and this document paid for it
twice: a number that reaches a spec must be replicated on a second dataset, and
the loader that produced it must be checked against the dataset's own header
before the result is described as a property of the signal.

## 12. Intellectual property

**12.1 Copyright.** This specification text is © 2026 breadMSA and licensed
**CC BY 4.0**. You may copy, quote, translate, and redistribute it, including
commercially, with attribution. Reference code in `conformance/` and `schema/`
is licensed **Apache-2.0**; see `LICENSE-CODE`.

**12.2 Patent commitment.** The editor makes a **royalty-free, irrevocable,
worldwide, non-exclusive** commitment not to assert any patent claim he owns or
controls that is *necessarily infringed* by implementing the required portions
of this specification, against any party implementing it. This commitment:

- covers ASE-Core and the open `ase.t2` / `ase.t3` badges;
- runs with the specification, binds successors, and survives transfer;
- is **not** conditioned on any licence, fee, membership, or contact; and
- may be **suspended, as to a specific party only**, if that party asserts a
  patent claim against any ASE implementation — the standard defensive
  termination, and the only carve-out.

The editor holds no issued patents relevant to this document as of the draft
date. This clause exists so that a vendor's counsel does not have to take that
on trust, and so that it remains true if that changes.

**12.3 Trademark, stated honestly.** "ASE" and "Akasara Signal Export" are not
registered marks as of this draft, and no certification mark exists yet. The
practical position: anyone may state an accurate conformance claim per R-11.3
without permission, and nothing here restricts that. If a certification mark is
later registered, it will be registered for the purpose of **policing false
claims**, and accurate claims made under this section will remain permitted
without fee. Vendors should not build brand dependence on an ASE badge until
that exists.

**12.4 No warranty.** The specification and the reference code are provided "as
is", without warranty of any kind. Conformance is not a safety, security,
medical, or regulatory certification, and it does not substitute for any
approval a device requires in its market.

## 13. Governance

**13.1 Current state, stated plainly.** This is a single-editor specification
with no organisation behind it. A vendor is entitled to weigh that, so it is
written here rather than left to be discovered.

**13.2 Change process.** Errata and clarifications that do not change what a
conformant device must do may be issued at any time and are recorded in
`CHANGELOG.md`. Anything that changes a requirement increments the minor version
(0.1 → 0.2) and MUST include a migration note stating what a 0.1-conformant
device must do, if anything, to remain conformant. Requirement identifiers are
**never reused or renumbered**; a withdrawn requirement is marked withdrawn and
its number retired.

**13.3 Version negotiation.** A host MUST accept a descriptor whose
`ase_version` differs from its own and MUST ignore fields it does not
understand. A device MUST NOT refuse a host on version grounds. Within 0.x,
compatibility is best-effort and the descriptor is the authority.

**13.4 Registries.** New montage systems, profiles, `signal.kind` values, and
value encodings are added by pull request to this repository (Appendix B).
Vendor-specific extensions need no permission: prefix them with a reverse-DNS
vendor string (`com.example.foo`) and they will never collide with a registered
name. Registered names are lower-case, dotted, and versioned.

**13.5 Succession and abandonment.** If the editor becomes unreachable for 12
consecutive months, this specification is deemed permanently frozen at its last
published version, and every grant in §12 remains in force irrevocably. No
implementer is ever stranded by the editor's absence — the worst case is a
specification that stops improving, not one that stops being safe to implement.

## 14. Open issues

- `ase.limb.v1` fixes an origin at a named landmark but says nothing about how
  the device knows where that landmark is; in practice the user positions the
  band by eye. **Partly retired** by R-4.2.2: the measured cost of getting it
  wrong is ~9% at worst within one electrode spacing, and whole-electrode error
  is free, so the descriptor does not need millimetres. Axial (along-limb)
  placement **is no longer open**: experiment X-D measured ring-to-ring transfer
  at −0.0162, CI [−0.0238, −0.0084], which is a real cost rather than a
  labelling detail, and R-4.2.3 was written from it. This bullet claimed the
  opposite until 2026-07-31; it was stale, not a second finding.
- `ase.opaque.v1` still cannot be compared **across models**. R-4.2.1 recovered
  the within-model case, which is the one that actually occurs; cross-model
  comparability for opaque geometries is genuinely unsolved and may not be
  solvable from a descriptor alone.
- The feature-space criterion (§11.5) stays **relative**, because three datasets
  now show that an absolute multiple of chance does not transfer between sensor
  geometries (4.6×, 2.2×, 1.8×). (A companion claim, that the *ranking* of
  features does not transfer either, was retracted in §11.5 — it was a loader
  defect.) It is no longer non-normative: a third leg on EEG carried it to a
  second modality, so it is now **R-11.5 at SHOULD level**. What keeps it off
  MUST is the remaining open item, and it is a different one than before: the
  transfer task is vendor-chosen, and the margin can be earned from generic
  transferable structure rather than the intended signal — most of the EEG margin
  survives between people who never shared a round. Closing that needs a task a
  vendor cannot overfit, not another modality. Two ways the number could drift
  without anyone lying were closed in 2026-08 by R-11.5.1 and R-11.5.2, after a
  fourth dataset showed the same space's margin doubling with enrollment size and
  changing sign under a normalisation whose parameter count scales with `dim`.
- Enrollment data volume saturates around ~100 single-session trials on Hyser
  (P@1 0.132 at ~40 trials, 0.164 at ~100, 0.166 at ~200). The donning-diversity
  half **is no longer open**: CEMHSEY's 11 donnings give the curve in R-7.5.1,
  and a single-donning control arm separates diversity from volume rather than
  leaving them confounded. What is still open is that eleven donnings is not
  twenty, and that the curve is one modality read by one classifier.
- Whether a second donning helps or hurts enrollment **is resolved, and it
  helps**: Hyser's −0.015, CI [−0.039, +0.011] over 6 pairs was a power problem,
  not a null. CEMHSEY's single-donning control arm puts the second donning at
  +0.039, CI [+0.016, +0.068], positive on 6 of 6 subjects, with the day-distance
  offset differenced out.
- The self-test compares output on the specified input. Verifying the acquisition-to-export path requires controlled signal injection and observation of the exported frames.
- The security model (§10.5) leaves same-machine isolation to the host OS. That
  is defensible for a read-only export spec and would be indefensible the moment
  any successor adds a write path.
- The 90-day floor in R-7.5.1 now rests on **no** unmeasured parameter: wear
  frequency is sourced (Rock Health 2025, N = 8,000) and the enrollment target is
  bounded on CEMHSEY (95% of the achievable accuracy by six donnings, at most
  +0.036 left between ten and twenty). Both point the same way — the floor is
  conservative — so it is unchanged. It rests instead on a **judgement**, that a
  floor should cover the adherence tail rather than the median, and that is a
  policy choice no dataset settles.
- `time_echo` stays a SHOULD, now on evidence at the document's own window
  lengths rather than at gesture granularity (R-5.2.1). The untested case is a
  workload that pairs two people sample-by-sample rather than event-by-event.
## Appendix A — `quality` per signal kind (normative)

`quality` answers one question: *how much should a consumer discount this
frame?* It is a measurement, never a classifier's confidence (R-5.6).

**sEMG** — per channel, derived from electrode-skin impedance where measurable,
otherwise from a documented proxy. 1.0 = impedance within the vendor's stated
operating band; 0.0 = open contact. Power-line contamination (50/60 Hz band
power relative to signal band) MUST be folded in, as it is the dominant contact
failure mode in practice.

**EEG** — per channel: impedance in the stated band, plus railing/saturation
fraction over the window. Devices with dry electrodes SHOULD report the
impedance estimate itself in the descriptor alongside the normalised value,
since dry-electrode operating bands are not comparable to wet.

For EEG, document the impedance band and the function combining impedance and rail fraction. If impedance is unavailable, explicitly declare that limitation and label the rail fraction separately. A rail-only estimate MUST NOT attest the full EEG quality requirement. Use `t1.impedance_unavailable_reason` and a separate `rail_fraction` array when that measurement is available.

**Implanted / spike** — per channel or per array: fraction of the window lost to
artifact rejection, and whether the channel is currently included in the
device's own decoding. A channel the device has itself excluded MUST report
below 0.5.

**IMU / eye / face** — per channel tracking validity; for optical methods,
occlusion fraction over the window.

Any `kind` not listed: the vendor MUST document its own definition and MUST
state the failure mode it captures. An undocumented `quality` is a violation of
R-5.6 even when the number is present and in range.

## Appendix B — Registries

| Registry | Values in 0.2 | How to add |
| --- | --- | --- |
| Montage systems | `ase.eeg.1020.v1`, `ase.limb.v1`, `ase.face.v1`, `ase.opaque.v1` | PR per §13.4 |
| Profiles | `ase.t2`, `ase.t3`, `akasara.align.v1` | PR; profile must not weaken §§3–7 |
| `signal.kind` | `semg`, `eeg`, `ecog`, `spike`, `eog`, `eye`, `face`, `imu`, `mixed`, `other` | PR with an Appendix A entry |
| Value encodings | see value-encoding table below | PR; must state exactness vs R-5.7 |
| Control commands | `status`, `set_tier`, `set_encoding`, `set_adaptive`, `selftest`, `time_echo`, `subscribe_t0` | PR |

Vendor extensions use a reverse-DNS prefix and are never registered.

### B.1 Value encodings

| Descriptor/control token | ABF code | Wire representation |
| --- | --- | --- |
| `f32` | 0x00 | IEEE 754 binary32 |
| `f16` | 0x01 | IEEE 754 binary16 |
| `i16` | 0x02 | signed int16 values followed by one IEEE 754 binary32 scale |

Use i16 as the descriptor and control token for 0x02. Its wire representation MUST include the binary32 scale immediately after the value block. Show the token and wire representation in separate registry columns.

### B.2 Montage vocabulary revision 0.2

| System | Region tokens | Position tokens |
| --- | --- | --- |
| `ase.eeg.1020.v1` | frontal, central, temporal, parietal, occipital, parieto-occipital, scalp, whole-head | Fp1, Fp2, Fpz, AF3, AF4, AF7, AF8, AFz, F7, F5, F3, F1, Fz, F2, F4, F6, F8, FT7, FC5, FC3, FC1, FCz, FC2, FC4, FC6, FT8, T7, C5, C3, C1, Cz, C2, C4, C6, T8, TP7, CP5, CP3, CP1, CPz, CP2, CP4, CP6, TP8, P7, P5, P3, P1, Pz, P2, P4, P6, P8, PO7, PO5, PO3, POz, PO4, PO6, PO8, O1, Oz, O2, Iz, A1, A2, M1, M2, T3, T4, T5, T6 |
| `ase.limb.v1` | forearm-proximal, forearm-mid, forearm-distal, upper-arm, wrist, thigh, shank, neck-anterior, neck-posterior | numeric coordinates per R-4.2 |
| `ase.face.v1` | brow, eye, cheek, mouth, jaw, whole-face | frontalis, corrugator-supercilii, orbicularis-oculi, orbicularis-oris, zygomaticus-major, zygomaticus-minor, buccinator, masseter, mentalis, depressor-anguli-oris, levator-labii-superioris |
| `ase.opaque.v1` | device, body, handheld, wrist, forearm, head, face, unknown | no registered position tokens |

Systems MAY add terms through a versioned registry revision. A vendor MAY
use its own reverse-DNS-prefixed tokens with documented meaning (§13.4).
An unrecognised extension cannot establish cross-vendor comparability.

The electrical reference tokens are `monopolar-<site>`,
`differential-adjacent`, `differential-pair`, `average` and `laplacian`.
`device-body-frame` is the non-electrical reference for opaque inertial
sensors. `unknown` means the effective reference was unavailable. It
preserves the declared coordinates while preventing reference-based montage
comparisons.

T2 physical units are `V`, `mV`, `uV`, `nV`, `g`, `m/s^2`, `deg/s`,
`rad/s`, `T` and `fT`. T3 also admits `count` with its declared conversion.

## 15. Changelog from 0.1

For migration, use the 0.2 descriptor schema and the revised capture and
metadata declarations below. Recheck any live JSON stream against R-9.6,
and use ABF where required. Retain evidence for product-level claims
under R-11.7. See [the 0.1 errata](ERRATA-0.1.md) for the dispositions.

| Erratum | Changed clause |
| --- | --- |
| A05 | R-9.6, R-4.4 and R-7.2 |
| C01 | R-4.3 |
| C02 | R-3.3.1, Appendix B |
| C03 | R-5.6, Appendix A |
| C08 | R-4.1, R-5.4.1 |
| A03 | R-11.6 |
| A04 | R-5.3 |
| A06 | R-3.3 |
| A10 | R-5.3 |
| A12 | R-5.5, R-5.5.1 |
| A13 | R-11.7 |
| A15 | R-9.1 |
| C07 | R-5.7.2 |
| U03 | Appendix A |
| U05 | R-3.3.2 |
| U06 | R-4.2, Appendix B.2 |
| U07 | R-5.7.2 |
| U12 | R-7.5.1 |
| U13 | R-6.2 |
| A02 | R-5.2, R-5.7.1 |
| A08 | R-4.3 |
| A09 | R-6.1 |
| A16 | R-4.2 |
| U02 | R-5.7 |
| U14 | R-9.8 |
| V05 | R-11.7, R-5.4, R-3.2.1 |
| V07 | R-11.7 |
| C06 | Appendix B.1 |
| U04 | R-3.3.3 |
| U08 | R-10.8 |
| U09 | R-9.7 |
| U10 | R-9.9 |
| V01 | R-11.7 |
| V02 | R-11.7 |
| V03 | R-11.7 |
| V04 | R-11.7 |
| V06 | R-11.7 |
| V08 | R-11.7 |
| C04 | R-4.1 |
| C05 | R-4.1, R-4.2 |
| E01 | R-11.1 |
| E02 | §14 |
| E03 | R-9.5 |
