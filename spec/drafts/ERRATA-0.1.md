# ASE-0.1 errata for the 0.2 editor

Of the 50 blind-implementation findings, **43 hold and seven are rejected**. Each retained entry quotes the branch working copy with line wrapping normalized and proposes wording for 0.2. The status header identifies the draft-only provisions already present in the working copy.

## Verification and suite decisions

At the pre-change revision `a1e218b52e3a`, replaying the ordered inputs from `stage-b/runs.json` reproduced all 111 reference-checker invocations and all 61 blind-checker invocations, including exit codes and ordered clause messages. The 65 named cases comprise the blind EEG export, 56 manifest cases and eight implementation captures. Of the 52 manifest cases with identical two-file evidence, 48 agreed on Core. The four disagreements were `good-sessions` (A15), `good-drift-null` (C01), `bad-latency-undocumented` (A10) and `bad-terms-silent` (A13). S001R04 failed the reference checker on latency and the blind checker on drift. Applying the reference generator's 64 × 320 samples to the blind EDF calibration, final window and CAR/MAV transform reproduced its 64 published values exactly.

| Cross-check issue | Disposition in the reference suite |
| --- | --- |
| JSON rate, R-4.4 / R-7.2 / §9.1 | Measure captured UTF-8 T1 object bytes, excluding JSONL delimiters, at the declared stride. Exclude T0 and metadata. Check local link capacity independently. A feasible ABF route permits archival JSONL at higher rates. For the provisional suite interpretation of “~30”, warn above 30 while the rate still rounds to 30 kbps at one significant digit. Fail at 35 kbps and above when no feasible local ABF route exists. A05 proposes an exact future rule. The estimate uses the submitted serialization. The capture does not identify the encoding actually selected by a live client. |
| Local binding and binary budget | Parse the WebSocket hostname. A URL path containing localhost, a producer label, and a file export cannot establish a live local route. BLE T1 uses ABF. Count ABF header, dimension, value width, int16 scale and observed trailers. Check the encoding declaration where ABF is offered. A15 leaves the JSON-only duty open. R-4.4 reports descriptor completeness and R-7.2 reports insufficient link capacity. |
| Montage and events | Enforce R-4.2 reference forms, including for opaque geometry, and the closed limb site vocabulary. Continue checking events when their tier is undeclared and a recogniser descriptor exists. Compare its event-space pin with the records. |
| Updates and notice | Compare-mode reports tier or transport loss even with an unchanged feature space. Removal or a changed pin triggers an R-7.5 warning to inspect notice. Two descriptors cannot prove an install-time violation. Missing the previous identifier still fails R-7.5.1. Equal golden vectors and a declared prior pin attest only those observations (V05, V07). |
| Deferred decisions | Keep current checks for null drift (C01), T2 units (C02), quality shape (C03), capture completeness (A03), latency location (A10), adaptation mode (A12), access declarations (A13) and JSON-only lossless lists (A15). Registry spellings (C06) and frozen injection (C07) also need specification decisions. |
| Evidence and attribution | All cross-check schema disagreements already had specific failing clauses. A PASS for a field-level predicate is not full schema validation. An early exit or absent row cannot establish success. Only the third self-test input changes the mismatch vector's verdict. Four update pairs require compare mode. A 25 ms alignment error gives exit 3 with Core passing. §8 calls 10 ms a target and leaves the full profile outside Core. |
| Other diagnostics | Opaque comparability and unexercised T0 already warn. A non-derived event omits its citation. The suite exercises ABF event representability when applicable and tests a declared raw tier block after a missing badge. Opaque channel reduction fails R-5.4.1, and margin disclosure defects fail R-11.5.x. Different clause labels, advisory margin warnings, or an unmatched stride supply no additional Core failure. |

## Implementation rerun

On 2026-11-29, `node spec/conformance/test/run-implementations.mjs` exercised Gate and BrainFlow 5.24.0. With no public dataset roots supplied, it recorded Replay as **not run**. The current Replay CLI was then run directly on the three t1 synthetic loader fixtures, including both THINGS-EEG2 feature spaces. Each fresh descriptor, capture and actual self-test went through the revised checker. Rechecking all eight saved Stage B implementation captures produced the same failing clause sets.

| Implementation and input | Core | Reason |
| --- | --- | --- |
| Gate, simulated IMU, T1 and T1+T0 | Both fail | R-4.2. The opaque montage declares `device-body-frame`, outside the reference vocabulary. |
| BrainFlow, synthetic board, EEG | Fail | R-4.2, `unspecified-by-brainflow`. R-7.1, `loopback://brainflow-producer` names no §10 endpoint. EEG fits the JSON limit. |
| BrainFlow, synthetic board, sEMG | Fail | Same R-4.2 and R-7.1 defects, plus §9.1 at 55.63 kbps on the rerun (55.61 in the saved capture) with JSON alone. |
| Replay, synthetic DB5 | Fail | §9.1 at 52.31 kbps. The declared link capacity can carry the bytes but the JSON encoding exceeds its own limit. |
| Replay, synthetic PD-EEG | Pass | JSON uses 23.98 kbps, reference is `average`. The existing T2 unit policy applies (C02). |
| Replay, synthetic THINGS-EEG2, bandpower and evoked | Both fail | R-4.2. Both export a prose description of an unknown reference. Bandpower uses 10.80 kbps. Evoked uses 30.95 kbps and receives a separate §9.1 warning. |

The 72 manifest cases check exact exit codes and failing clause sets. The vector suite also asserts the new boundary and notice warnings. The cross-language ABF suite retains its existing container TODO. On this Windows runner, Node's default child-process pipes returned EPERM. The tests and implementation runner used temporary files for child standard I/O while retaining the original harness, inputs, outputs and exit statuses.

## Findings that can change a verdict

### A05 · What consumes transport capacity

R-4.4, R-7.2, §9.1 · ambiguous · **Verdict flip** Yes.

> JSON MUST NOT be used for T1 streaming above ~30 kbps of payload

The §10 example counts whole serialized messages. R-4.4's link commitment and §9.1's encoding limit are independent. Neither the averaging interval nor the precision of “~” is specified. A JSONL submission can be a transcription of live ABF.

**Proposed 0.2 wording**

For a declared live JSON mode, divide the sum of UTF-8 T1 message octets by the number of T1 messages and multiply by eight and the declared frames per second. Exclude transport framing, T0 and metadata. The result MUST be at most 30,000 bit/s. Report the live encoding and serialization used. Archival JSONL MAY transcribe a stream sent as ABF.

### C01 · Unknown oscillator drift across versions

R-4.3, status header, capability schema · contradiction · **Verdict flip** Yes.

> the manufacturer's worst-case oscillator drift in ppm (`drift_ppm_max`)

The conflict is between editions distributed under the 0.1 identifier. The status header assigns the null relaxation to 0.2. The capability schema admits null in a 0.1 descriptor and `good-drift-null` exits 0 with a warning. Published 0.1 requires a figure.

**Proposed 0.2 wording**

Publish distinct schema and suite versions. In 0.2 the drift key MUST be present and MAY be null when no bound is known. Consumers MUST treat null as unbounded. A 0.1-only verdict MUST use the published numeric rule.

### C02 · Arbitrary T2 units

R-3.3.1, capability schema · contradiction · **Verdict flip** Yes.

> `unit` MUST be an SI unit string with its prefix stated

The capability schema and `checkRawTiers` allow `a.u.` for T2. It supplies no physical scale. The prose also lists conventional units alongside SI units. BrainFlow sEMG and Replay DB5/PD-EEG exercise the difference.

**Proposed 0.2 wording**

T2 MUST state a calibrated physical unit from the registry, which includes g and deg/s. Remove a.u. from the T2 enum. T3 MAY use count with the declared conversion. An uncalibrated stream MAY be exposed as a vendor extension.

### C03 · Aggregate EEG quality

R-5.6, Appendix A, frame schema · ambiguous · **Verdict flip** Yes.

> `quality` MUST be either a single 0..1 aggregate or an array of **exactly `signal.channels` values** in 0..1

R-5.6 expressly makes Appendix A normative. The frame schema and `checkFrames` permit a scalar. For EEG, sEMG and tracking, the text does not distinguish measuring each channel from transmitting each measurement.

**Proposed 0.2 wording**

For EEG, sEMG and IMU/eye/face, quality MUST contain one measured value per signal channel. Implanted/spike devices MAY use an aggregate for a single array. Other kinds MUST document the aggregation and its failure mode.

### C08 · Mandatory layout absent from the descriptor grammar

R-5.4.1, R-4.1, capability schema · contradiction · **Verdict flip** Yes.

> `t1.layout` MUST be present and MUST be one of:

The worked descriptor omits layout. The capability schema's t1 properties do not even define it. `bad-layout-missing` correctly fails the explicit prose requirement.

**Proposed 0.2 wording**

Require layout in the T1 schema with enum feature-major, channel-major or opaque. The example SHALL specify feature-major. Validate dim divisibility against the channel count for both factored layouts.

### A03 · Capture completeness and event evidence

R-3.2.2, R-5.3 · ambiguous · **Verdict flip** Yes.

> one or more T1 frames the device also exported in the same session

The event schema carries a session-scoped reference but neither JSONL input indicates excerpting or loss. `bad-t0-dangling` proves the submitted pair cannot resolve a citation. It cannot establish what the producer originally exported.

**Proposed 0.2 wording**

A conformance submission MUST identify whether it includes all cited evidence. Resolve each citation against (session_id, T1 seq) across the capture. A missing target in a complete submission fails. In an excerpt, report missing evidence as unassessed and request the referenced frames.

### A04 · Discontinuity versus concealed loss

R-5.3 · underspecified · **Verdict flip** Yes.

> Gaps MUST be visible as `seq` gaps, never silently concealed by re-numbering.

R-5.3 prohibits hiding drops. Counters and timestamps do not distinguish an acquisition pause from a missed scheduled window. The suite detects reversals and repeated counters. `bad-seq-renumbered` actually repeats a counter.

**Proposed 0.2 wording**

Assign seq when the scheduled analysis window completes, before export queuing. Dropping such a window MUST leave a gap. Document pauses in acquisition. A stride discrepancy alone MUST NOT fail sequencing.

### A06 · Scope of the tier badge

R-3.3, R-3.3.1 · ambiguous · **Verdict flip** Yes.

> T2 and T3 are declared as the badges `ase.t2` / `ase.t3`.

The schema requires tiers but cross-validates neither index. The checker rejects a tier without its badge yet accepts a badge and block without the tier. `bad-t2-unbadged` exercises only the first direction.

**Proposed 0.2 wording**

For each supported higher tier, tiers MUST include its tier name, profiles MUST include its ase.t2 or ase.t3 badge, and its descriptor block MUST be present. Require agreement in both directions.

### A10 · Latency documentation location

R-5.3, R-4.1 · ambiguous · **Verdict flip** Yes.

> The device MUST document typical and worst-case sensor-to-host latency

The sample places both latency figures in t1. Neither is required by the schema. The checker fails a missing maximum, ignores a missing typical value, and has no documentation input. For S001R04 the missing maximum is genuine, but absence from JSON alone is weaker evidence.

**Proposed 0.2 wording**

In t1, latency_typ_ms and latency_max_ms MUST be finite nonnegative milliseconds for the declared measurement conditions. The maximum MUST be at least the typical value. An archive without acquisition latency MUST disclose that limitation and cannot attest live latency.

### A12 · Switchable adaptation in a capture

R-5.5, R-5.5.1 · ambiguous · **Verdict flip** Yes.

> If adaptive normalisation is applied, the frame MUST carry `adapt_state` identifying the current adaptation

t1.adaptive and non_adaptive_mode describe the device. The frame schema gives no active-mode discriminator. `checkFrames` interprets adaptive=true as active for every frame, including streams from switchable devices.

**Proposed 0.2 wording**

The descriptor MUST distinguish support for adaptation from the active stream mode. Announce mode at capture start and when it changes, with the first affected T1 seq. Require adapt_state on every adapted frame. Keep the frozen-state rule for each session.

### A13 · When a declaration is missing

R-7.1, R-7.3, R-7.4, R-11.2 · ambiguous · **Verdict flip** Yes.

> the suite can only check that the vendor has *declared* it

R-11.2 limits evidence to declarations. The capability schema makes the access and terms flags optional. The checker accepts missing access flags and fails a missing terms permission. The product duties in §7 still apply.

**Proposed 0.2 wording**

A Core submission MUST declare requires_account, requires_network, developer_gate and terms.cross_user_processing_permitted as booleans. Missing declarations fail the submission. Report contract and product verification separately.

### A15 · Lossless encodings on JSON-only bindings

R-9.1 · ambiguous · **Verdict flip** Yes.

> MUST declare in `t1` which encodings are lossless for its feature space

R-9.1 is in the ABF section and names binary venc values, yet its declaration duty says “A device”. The schema makes the list optional. All six missing-list rows in the cross-check involve JSON-only descriptors. The ABF declaration itself is testable today.

**Proposed 0.2 wording**

A device offering live ABF MUST declare t1.lossless_encodings using the registry's descriptor tokens. JSON-only devices MAY omit it. An entry asserts that encoding stays within the published tolerance for this feature space.

### C07 · Frozen upstream fit and self-test bypass

R-5.5.1, R-5.7.2 · underspecified · **Verdict flip** Yes.

> The self-test MUST bypass acquisition and per-user adaptation

Frozen upstream adaptation is allowed even when the unadapted values do not exist. R-5.7.2 does not place the synthetic injection point relative to that fit. Production-path sharing alone cannot define the synthetic input's units there.

**Proposed 0.2 wording**

Declare the production transform input domain and self-test injection point. For a frozen upstream fit, document the conversion of ase.selftest.v1 to that domain and inject there. Run the same downstream transform as for export.

### U03 · Missing EEG impedance

R-5.6, Appendix A · underspecified · **Verdict flip** Yes.

> impedance in the stated band, plus railing/saturation fraction over the window

Appendix A requires both impedance and railing for EEG, but defines neither their combination nor how an archive exposes unavailable impedance. The schema cannot distinguish a rail-only estimate from a complete measurement. The sEMG proxy allowance is specific to sEMG.

**Proposed 0.2 wording**

For EEG, document the impedance band and the function combining impedance and rail fraction. If impedance is unavailable, explicitly declare that limitation and label the rail fraction separately. A rail-only estimate MUST NOT attest the full EEG quality requirement.

### U05 · Filter parameters by kind

R-3.3.1 · underspecified · **Verdict flip** Yes.

> the parameters that kind takes

The schema lists filter kinds and optional hz, band edges, order and q, with only kind required. `checkRawTiers` can print a recognized bandpass with undefined edges. Decimation has no ratio field.

**Proposed 0.2 wording**

For highpass/lowpass require cutoff in Hz, for bandpass/bandstop require ordered lower and upper cutoffs, for notch require center and bandwidth or Q, and for decimate require an integer factor. Document detrend order. car and none take no parameters. Define a coefficient representation for equivalent filters.

### U06 · Unbounded coordinate vocabularies

R-4.2 · underspecified · **Verdict flip** Yes.

> region term from that system's vocabulary

R-4.2 closes the limb-site set. EEG coverage and face examples end in ellipses and Appendix B registers systems without versioned term lists. The suite can enforce the closed limb set and reference forms today. An unknown EEG label or an IMU with no electrode reference needs a registry decision.

**Proposed 0.2 wording**

Publish versioned tables of valid region, label and muscle tokens per system and an extension mechanism. Define a non-electrical reference for opaque inertial sensors and an explicit unknown-reference value with its comparability limit.

### U07 · How much tolerance is a match

R-5.7.2 · underspecified · **Verdict flip** Yes.

> `tolerance` MUST be at least the vendor's own build-to-build variation for the same transform

The schema requires positive tolerance. `compareSelftest` uses maximum componentwise absolute error. R-5.7.2 specifies a lower bound from build variation but gives no norm or protocol for establishing that bound.

**Proposed 0.2 wording**

Compare equal-length vectors componentwise in the units of each emitted value. Pass when the maximum absolute difference is at most tolerance. Publish the builds and maximum observed repeatability error used to set tolerance.

### U12 · The refit completion signal

R-7.5.1 · underspecified · **Verdict flip** Yes.

> until re-enrollment under the new one is complete

The 90 days and the previous identifier are explicit. Neither the status command nor the schema records how a user signals completion. The compare-mode positive vector shows only that the identifier is declared.

**Proposed 0.2 wording**

Keep the previous transform obtainable for at least 90 days after installation and thereafter until the subject acknowledges completion. Expose the cutoff date and acknowledgment state locally and describe how the previous transform can be selected or restored.

### U13 · Unknown measurement declarations

R-4.1, R-5.3, R-6.2 · underspecified · **Verdict flip** Yes.

> The device MUST expose `don_count`

R-6.2 requires a don count, while the schema allows omission but disallows null. No standard field distinguishes unknown historical donnings from a measured zero. One archived run does not establish one physical don.

**Proposed 0.2 wording**

For live acquisition don_count MUST be an observed nonnegative integer available through status. In a retrospective export, allow null only with an explicit unavailable-history reason. Report the acquisition limits of the archive independently of live Core conformance.

### A02 · The instant a window ends

R-5.2, R-5.7.1 · ambiguous · **Verdict flip** Yes.

> the **end of the analysis window**, not the time of transmission

For 160 samples at 160 Hz starting at zero, the last sample occurs at 993.75 ms and the next sample boundary is 1000 ms. R-5.7.1 uses the end to select the final eligible window.

**Proposed 0.2 wording**

Treat a window starting at sample k and containing N samples as the half-open interval [k/fs, (k+N)/fs). Timestamp its exclusive end on the device timeline. Use the same endpoint in R-5.7.1.

### A08 · Replay clock and RTC

R-4.3, R-5.1 · ambiguous · **Verdict flip** Yes.

> `t_wall_ms` MUST be present if and only if the device has an RTC.

The clock and frame schemas enforce RTC-dependent presence on the declared device. Neither identifies which device supplies time for replay. A recording date or playback-host RTC does not establish acquisition UTC.

**Proposed 0.2 wording**

For replay, clock and t_wall_ms MUST describe the acquisition. Preserve a known acquisition wall time. When acquisition UTC is unavailable, declare that fact and omit t_wall_ms. Playback time MAY be carried separately.

### A09 · Which don a file represents

R-6.1, R-6.2 · underspecified · **Verdict flip** Yes.

> A new `session_id` MUST be issued at every don, re-seat, or power cycle.

§2 defines continuous wear and R-6.1 names physical boundaries. A replay connection can restart without a re-don. A recording run can also span an undocumented wear boundary. Contiguous IDs only test the submitted grouping.

**Proposed 0.2 wording**

Replaying or reconnecting to a recording MUST preserve its recorded session identities. Mark inferred segment boundaries and unknown wear history explicitly. A playback connection MUST NOT increment the historical don count.

### A16 · Scope of montage reference

R-4.2 · ambiguous · **Verdict flip** Yes.

> `monopolar-<site>`

R-4.2 enumerates reference forms without distinguishing the acquisition circuit from software re-referencing. The schema only requires a nonempty string. The existing forms have no token for an unknown hardware reference or an IMU body frame.

**Proposed 0.2 wording**

montage.reference MUST identify the effective reference at the described signal interface. Document acquisition reference separately where known. Record re-referencing in the T2 filter chain. See U06 for proposed new vocabulary.

### U02 · Synthetic input calibration

R-5.7 · underspecified · **Verdict flip** Yes.

> ±1.0 corresponds to the device's own ADC full-scale range

R-5.7 delegates normal scaling and clipping to the device. That suffices for a known physical device, but does not tell independent readers how an offset ADC or a recording maps normalized zero to a code. The supplied generator emits continuous samples.

**Proposed 0.2 wording**

Declare the normalized-to-production-input mapping, including zero, endpoints, input units, clipping and any integer rounding. Apply that same conversion during self-test. A reader MUST use the declared mapping.

### U14 · Fixed-point scale selection

R-9.1, §9.2 · underspecified · **Verdict flip** Yes.

> a float32 `scale` immediately follows the value block

Different encoders may legally choose different scales because each message carries its scale. The unresolved conformance question is the admissible error across the declared feature domain. The schema describes lossless as within tolerance.

**Proposed 0.2 wording**

The encoder MAY choose a finite positive per-frame scale. After quantization, decode with the transmitted binary32 scale and require the maximum absolute error to be within tolerance on every emitted frame. Declare the input domain for which this is guaranteed.

### V05 · Stable transform identifiers across updates

R-5.4, R-3.2.1 · unverifiable · **Verdict flip** Yes.

> Any change to that transform

An unchanged golden vector for one input cannot prove identical transforms. A single capture cannot attest either transform or recogniser history. A changed comparable vector beyond tolerance can contradict an unchanged pin.

**Proposed 0.2 wording**

Compare frame and event pins with their descriptors. Across releases report whether the published vector changed beyond tolerance. Require transform and recogniser change records to attest identifier stability across all inputs.

### V07 · Grant, terms and product behavior

§2, R-7.1–R-7.6, R-11.2 · unverifiable · **Verdict flip** Yes.

> the rights in §7 follow the **subject**

R-11.2 already states the declaration limit. Two descriptors show the loss of a transport, but cannot show an install notice, consent, contractual permission or continued access to old firmware.

**Proposed 0.2 wording**

Record the declared access conditions, terms and prior feature-space identifier. Flag changes requiring notice for install-flow inspection. Verify subject consent, actual offline access, terms and refit availability from independent evidence.

### C06 · Integer value encoding name

R-9.1, Appendix B, capability schema · contradiction · **Verdict flip** Yes.

> `i16+scale` (0x02)

Appendix B names the 0x02 encoding i16+scale. The capability schema restricts lossless_encodings entries to f32, f16 or i16. A literal registry token fails schema validation.

**Proposed 0.2 wording**

Use i16 as the descriptor and control token for 0x02. Its wire representation MUST include the binary32 scale immediately after the value block. Show the token and wire representation in separate registry columns.

## Wire interoperability

### U04 · Higher-tier samples on the wire

R-3.3.1, §§9–10 · underspecified · **Verdict flip** No for 0.1 Core. The proposed 0.2 wire format would introduce a testable obligation.

> A device declaring `ase.t2` MUST populate `t2` with `channels`, `sample_rate_hz`, `unit`, `layout`, and `filters`

R-3.3.1 specifies the T2 and T3 descriptors. The frame/event schemas and §9.2 type table cover neither higher-tier sample blocks nor their sequence and timing. A layout label alone cannot delimit successive blocks.

**Proposed 0.2 wording**

For each T2/T3 block, transmit tier, session_id, per-tier seq, first-sample device time, sample count and samples in the declared layout. Derive sample times from sample_rate_hz. Publish the corresponding schema and assign ABF types before offering these blocks as ABF.

### U08 · Control replies and tier switching

§10.4, R-3.2 · underspecified · **Verdict flip** No for 0.1 Core. The proposed 0.2 wire format would introduce a testable obligation.

> selects the streaming tier

§10.4 specifies command effects and some return values. It does not specify acknowledgments, failure replies or whether T0 is still multiplexed when T1 is selected. R-3.2 establishes availability of both tiers.

**Proposed 0.2 wording**

Correlate each reply with the request ID. On success report the resulting selection and the first affected seq. On failure return a registered error code and preserve the selection. Let the host subscribe to T0 independently of the continuous tier.

### U09 · Descriptor-to-file framing

R-4.1, R-7.6, §9.1 · underspecified · **Verdict flip** No for 0.1 Core. The proposed 0.2 wire format would introduce a testable obligation.

> UTF-8 JSON objects exactly as shown in §4 and §5.

§9.3 specifies a descriptor line, ABF records and an integrity trailer for .ase. R-11.1 gives the suite a descriptor and a separate JSONL capture. R-7.6 permits JSON export but does not prescribe a portable JSON archive.

**Proposed 0.2 wording**

A JSON archive MUST contain a UTF-8 capability sidecar and a UTF-8 JSONL stream of ordered records. Bind the files in a manifest with record count, content digests and completeness declaration. Readers MUST report a missing or mismatched member.

### U10 · ABF identifier resolution

§9.2 · underspecified · **Verdict flip** No for 0.1 Core. The proposed 0.2 wire format would introduce a testable obligation.

> `adapt_state` as a `uint16` id resolved via the descriptor

§9.2 allocates session-announce and self-test types and ordinal trailers. None of the three schemas provides adaptation or anchor ordinal dictionaries. The reference ABF codec accepts ordinals from its caller. Skipping unknown records does not resolve identifiers.

**Proposed 0.2 wording**

Publish session-announce and self-test payload layouts. An announce MUST bind a session ordinal to its UTF-8 ID before first use. Publish session-scoped ordinal-to-identifier tables for adaptation states, schedules and items before referring to them. Reject unresolved ordinals.

## Limits of artifact evidence

### V01 · Event provenance and the last consumed frame

R-3.2.1, R-3.2.2 · unverifiable · **Verdict flip** No from the same artifact pair. A product audit with independent evidence can reach a different verdict.

> the `seq` of the last T1 frame the recogniser consumed before firing

A registered code, matching seq and prior timestamp prove a possible citation. The same records can be written by a recogniser that never consumed the frame or computed the reported posterior. Equal T0 and T1 counters do not establish shared state.

**Proposed 0.2 wording**

Report registry membership, declared posterior presence and resolvable citations from the capture. Verify last-frame consumption, independent counters and posterior origin against a recogniser trace before attesting those properties.

### V02 · Concealed acquisition loss

R-5.3 · unverifiable · **Verdict flip** No from the same artifact pair. A product audit with independent evidence can reach a different verdict.

> never silently concealed by re-numbering

Even with A04's allocation rule, a producer can renumber before export and emit an internally consistent stream. `bad-seq-renumbered` catches a duplicate, not a perfectly concealed loss.

**Proposed 0.2 wording**

A capture verdict MUST report only observed order, repeats and visible gaps. To attest loss visibility, compare acquisition-window counters from before the drop point with exported counters under induced loss.

### V03 · Golden vector versus production path

R-5.7.1, R-5.7.2 · unverifiable · **Verdict flip** No from the same artifact pair. A product audit with independent evidence can reach a different verdict.

> any path other than its production transform is non-conformant

A cached vector passes the same three-file comparison as a computed vector. §14 acknowledges the fixture limit. The optional actual vector tests consistency, and a descriptor alone tests less.

**Proposed 0.2 wording**

Report whether a runtime result was compared and its maximum deviation. Attest production-path sharing only with implementation inspection or controlled injection into the production path.

### V04 · Contact measurement provenance

R-5.6, Appendix A · unverifiable · **Verdict flip** No from the same artifact pair. A product audit with independent evidence can reach a different verdict.

> It MUST be produced by measurement, not by the classifier's confidence.

Numerically identical quality fields may come from measurement or from a classifier. Neither a frame-schema pass nor an Appendix A shape check verifies impedance, rail fraction or line-noise provenance.

**Proposed 0.2 wording**

Report shape and numeric range for captured quality. Verify each required measurement source by inspecting the acquisition path or observing a controlled contact, saturation or tracking failure.

### V06 · Wear, clock and placement history

R-4.2.1–R-4.3, R-5.2, R-6.1–R-6.2 · unverifiable · **Verdict flip** No from the same artifact pair. A product audit with independent evidence can reach a different verdict.

> A new `session_id` MUST be issued at every don, re-seat, or power cycle.

Contiguous sessions and ordered device times can hide a reseat or a substituted oscillator. Valid positions and equal geometry IDs assert placement and interchangeability without measuring either.

**Proposed 0.2 wording**

Report the declared clock, coordinates and session grouping. Attesting physical wear boundaries, drift bounds, placement accuracy or geometry equivalence requires a wear/power log, a reference clock or measurements of the units as applicable.

### V08 · Comparable margin experiment

R-11.5–R-11.5.3 · unverifiable · **Verdict flip** No from the same artifact pair. A product audit with independent evidence can reach a different verdict.

> MUST be identical in both arms

The capability schema records subject count, pipeline and task choices. The same fields could describe correlated trials or a different fitted pipeline. R-11.2 already places the experiment outside the suite.

**Proposed 0.2 wording**

Report presence and consistency of the R-11.5 disclosures. To attest the result, inspect subject grouping, splits, fitted parameters, cue selection and resampling, then reproduce both arms from the experimental records.

## Editorial corrections

### C04 · Worked descriptor fails its own self-test schema

R-4.1, R-5.7 · editorial · **Verdict flip** No. The correction changes the example or presentation.

> "selftest": { "input": "ase.selftest.v1", "expected": [], "tolerance": 1e-4 }

The R-4.1 example is syntactically valid JSON. Empty expected fails the capability schema's minItems: 1 and the checker's dim check. The actual R-5.7 example signals abbreviation explicitly.

**Proposed 0.2 wording**

Replace the worked descriptor with a complete, tested descriptor and its expected array of exactly t1.dim numeric outputs from the named transform. Validate that example in the suite.

### C05 · Worked montage has fewer positions than channels

R-4.1, R-4.2 · editorial · **Verdict flip** No. The correction changes the example or presentation.

> one entry per channel, in that system's coordinates

The same descriptor declares 16 channels and supplies two positions. The schema lacks a cross-field length constraint. `checkMontage` enforces the prose length. It also rejects duplicate ch indices.

**Proposed 0.2 wording**

Supply all 16 positions in the R-4.1 example. For a non-opaque montage include each channel index from zero through channels minus one exactly once. Verify completeness after schema validation.

### E01 · Two suite paths

R-11.1 · editorial · **Verdict flip** No. The correction changes the example or presentation.

> node spec/conformance/check.mjs <capability.json> <frames.jsonl> [selftest.json]

R-11.1 names the directory relative to spec/ and gives both CLI commands relative to the repository root. Running them from spec/ doubles the path.

**Proposed 0.2 wording**

From the repository root, run the following commands. The reference suite is in spec/conformance/.

### E02 · Repeated open issue

§14, R-5.7 · editorial · **Verdict flip** No. The correction changes the example or presentation.

> R-5.7 self-test proves the transform is unchanged, not that it is applied to real acquisition.

§14 lists the same physical-fixture limitation twice. It also overstates what one matching golden vector proves (V03 and V05).

**Proposed 0.2 wording**

Keep one §14 item: The self-test compares output on the specified input. Verifying the acquisition-to-export path requires controlled signal injection and observation of the exported frames.

### E03 · Duplicated modal construction

R-9.5 · editorial · **Verdict flip** No. The correction changes the example or presentation.

> with `dim` MUST be 0 and `venc` MUST be `0x00`

The header constants are clear in the type table and ABF tests. The dangling “with” obscures the grammar of R-9.5.

**Proposed 0.2 wording**

A type 0x02 message uses the 24-byte header. Set dim to 0 and venc to 0x00. The fixed 16-byte event payload follows the header.

## Rejected

- **A01 · Cue labels as T0** (R-3.2). §3 defines T0 as discrete recognised outputs. R-3.2.1 and event.schema.json describe a recogniser, and R-3.2.2 already covers recognisers operating on inputs other than exported T1. A stimulus cue alone does not establish recognition. Both checkers accepting a well-formed cue establishes only its representation.
- **A07 · EDF storage versus native ADC** (§3, R-3.3.1). The tier table requires ADC resolution and native rate, and R-3.3.1 separately requires adc_bits and lsb_per_unit. EDF container width alone proves neither. Insufficient provenance supports withholding a T3 claim. It supplies no alternative definition of T3.
- **A11 · Implicit posterior capability** (R-3.2.1, event and capability schemas). The capability schema gives t0.confidence default true and describes false as the posterior-free case. A validator need not insert a field for a reader to apply its documented default. checkEvents already applies it and `bad-t0-saturated` exercises explicit false.
- **A14 · Scope of the margin disclosures** (R-11.2, R-11.5–R-11.5.3). R-11.5 attaches the disclosure MUST to a vendor publishing a margin, with the performance criterion at SHOULD. R-11.5.1–3 and the optional cross_user_margin schema block confirm that scope. R-11.2 describes the limits of inspection. No unconditional margin requirement follows.
- **A17 · Order across multiplexed sessions** (R-5.3, R-6.1). R-4.1 describes a device, R-11.3 names one exact firmware and descriptor, and §2 defines a session as continuous wear. The suite consumes one ordered capture from that device. Combining independent devices under its single descriptor is outside that input contract. `bad-session-resumed` is valid for this scope.
- **U01 · Synthetic noise generator** (R-5.7). R-5.7 explicitly defines ase.selftest.v1 by conformance/selftest.mjs. The linked generator fixes unsigned state, shifts 13/17/5, output after update and division by 0xffffffff. A standalone transcription could repeat these details, but the distributed generator leaves no alternative sequence.
- **U11 · ABF-only transport and mandatory JSON** (§9.1, §10.1, R-4.4). §9.1 explicitly requires JSON metadata on every transport. The R-4.1 BLE example lists only ABF and §10.1 separately prescribes JSON metadata reads and ABF T1 notifications. Together they resolve the array as stream encodings. R-9.5 independently requires JSON for posterior-free events.
