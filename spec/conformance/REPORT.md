# Conformance suite audit: does every check turn red when it should?

**A green run is not an audit.** R-11.2 says so and this report does not
change it. `check.mjs` decides structure, clocks, sequencing, montage
completeness, self-test consistency and bandwidth feasibility, using only a
descriptor and a capture. Everything the ICS marks *declaration* (a vendor's
terms, firmware process, product behaviour) and everything it marks
*inspection* (behaviour on the wire, on the radio, in a file reader) cannot be
decided from those two artefacts, so the suite cannot decide it. That holds by
construction, not because of a missing test. In §7 and §11.5 the suite only
records what the vendor *declared*. A false declaration passes, and it is a
false product statement, not a test failure. The question this branch answers
is narrower: for the clauses the suite does claim, can each check actually
fail? Before this work, several could not.

Branch: `conformance/coverage`, off `spec/ase-0.1`. The audit below left the
spec text alone and listed the defects for the editor. **The editor's
decisions (2026-11-17) are in the next section**; the audit sections after it
are kept as written, with each resolved item pointing back here.

## Editor's decisions, 2026-11-17

| # | Item | Decision | Where |
| --- | --- | --- | --- |
| 1 | R-4.3 `drift_ppm_max` MUST, suite warned | Keep MUST on the key; allow `null` = "no figure stated" (0.2-draft). Absent key **fails** R-4.3, `null` warns. gate and brainflow now declare `null` and stay CONFORMANT. New vectors `bad-drift-missing` / `good-drift-null`; `bad-t0only` gains R-4.3. | ASE §4 R-4.3, check.mjs, schema, both apps |
| 2 | R-3.2.1 contradicts itself on `confidence` | Erratum: `confidence` is carried iff the recogniser produces a posterior. No behaviour change. | ASE §3 |
| 3 | f16 / i16 / `duration_ms` rounding unspecified | New **R-9.4.1** (0.2-draft): f16 one step, ties to even; i16 and `duration_ms` ties away from zero, as R-9.4. abf.mjs f16 rewritten (no float32 detour), both codecs' integer rounding changed. The four `todo`s are now hard tests that pin the bytes, plus 500 random f16 frames byte-identical. | ASE §9, abf.mjs, abf.py, abf-cross.test.mjs |
| 4 | A failing profile made Core NOT CONFORMANT | Fixed in the suite, not the spec: a profile failure prints `PROFILE … NOT MET` beside the Core verdict and **exits 3**. Core verdict untouched (R-8.1, §8). `bad-align-timing` now exits 3. | check.mjs, vectors.test.mjs |
| 5 | R-6.1 interpretation | Kept, on R-5.3's emission order. | — |
| 6 | R-10.6 warning on the wrong condition | Relabelled `§10` (the non-normative bandwidth note). R-10.6 stays inspection. | check.mjs |
| 7 | ICS summary / README counts | Already consistent after the private 0.2-draft commits this branch was rebased onto; recomputed again after this change: 60 ids, 61 rows, 57 answerable — 19 suite, 7 part, 19 declaration, 12 inspection, 4 informational. | ICS.md, spec/README.md |
| 8 | ICS understates the suite | R-3.2 and R-5.5 moved to part suite. | ICS.md |
| 9 | "R-8" in replay README prose | Replaced with the profile / §8. | apps/replay/README.md |

Also fixed while re-running on Windows: `apps/replay/serve.py` timed
`time_echo` with `time.monotonic_ns()`, which ticks every ~15.6 ms on Windows,
so a reply inside one tick of start read `t_mono_ns = 0` and 10.4 failed about
five runs in six. Now `perf_counter_ns()`: 6/6 runs pass with that change
alone (8/8 more with an end-of-stream grace period that turned out to be
unnecessary and was removed). The Python bridge in
the tests now uses `python` on Windows (`PYTHON` overrides).

Replay was **re-run on real data locally**, where the cloud run got 403s:
results are in the "What was run" table below.

## How to reproduce

```bash
node --test spec/conformance/test/*.test.mjs          # 74 pass, 0 fail, 1 todo (R-9.3 .ase container; needs Python 3, PYTHON overrides)
node spec/conformance/test/make-vectors.mjs           # regenerate the single-clause vectors
node spec/conformance/test/run-implementations.mjs --pdeeg-root <ds007822>
node spec/conformance/test/coverage.mjs               # regenerate COVERAGE.md (--check to verify)
```

`vectors/manifest.json` gives each of the 54 vectors an exit code and the
**exact** set of failing clause ids. An extra or missing id fails the test. The
test also reads the ICS and fails if any row marked *suite* (19 outright, 5 in
part) loses its vector that fails that clause alone. `COVERAGE.md` has the
per-clause matrix for all 57 identifiers.

## What was wrong in `check.mjs`, and is now fixed

Each fix is its own commit, and each comes with a vector that was green before
the fix and is red after it.

| # | Clause | Defect | Before | After |
| --- | --- | --- | --- | --- |
| 1 | "R-8" | The align-profile check reported under an id that does not exist. §8's only clause is R-8.1, which binds the editor, not the device. | `FAIL R-8` | `FAIL akasara.align.v1` (`bad-align-timing`) |
| 2 | R-4.2.3 | A missing `axial_mm` was caught by the generic R-4.2 position check, which returned first, so R-4.2.3 could only ever warn. | `bad-axial-missing` → R-4.2 | → R-4.2.3 alone |
| 3 | R-6.2 | A missing `don_count` produced only a warning, and that warning sat after an early return for T1-less captures. A MUST with no way to fail. | `bad-no-don-count` CONFORMANT | fails R-6.2 |
| 4 | R-6.1 | `sessions.size > 0` is always true once a T1 frame exists (a missing id is keyed as `undefined`), so the fail branch was unreachable. | `bad-session-resumed` (s-a, s-b, s-a) CONFORMANT | fails R-6.1 |
| 5 | R-3.2.2 | The clause requires `duration_ms` on derived events. The suite never read the field. | `bad-t0-no-duration` CONFORMANT, 30 pass | fails R-3.2.2 |
| 6 | R-3.2.1 | `t0.confidence: false` with events at 1.0 produced only a warning, which is exactly the case the clause forbids. | `bad-t0-saturated` CONFORMANT, 1 warn | fails R-3.2.1 |
| 7 | R-9.5 | **The lead was correct.** The ICS lists R-9.5 as *suite*, but `check.mjs` imported only `frameBytes` and never called the T0 encoder. Only `abf.mjs --selftest` exercised the refusals. | `bad-t0-abf-only` CONFORMANT | fails R-9.5. Every event is run through the reference `encodeT0`/`decodeT0` whenever a transport declares `abf`. An event the payload refuses passes only if some transport carries JSON. |
| 8 | R-3.3, R-4.4 | These could fail, but never printed PASS, so a green run showed no sign they had run. | — | PASS lines added. No verdict changed. |

One change to an existing vector's expected outcome: **`bad-t0only` gains
R-6.2** in its failing set (fix 3). It has no `don_count`, and the suite never
said so, not even as a warning. Its exit code (1) and verdict are unchanged.
No other existing vector's outcome changed.

The leads, checked rather than assumed:

- **"R-8" is a wrong id**: confirmed and fixed (row 1).
- **R-9.5 not exercised by `check.mjs`**: confirmed and fixed (row 7).
- **Missing bad vectors**: confirmed for all 16 listed clauses. None of R-3.1,
  3.2.1, 3.3.1, 4.1, 4.2, 4.2.3, 4.3, 4.4, 5.1, 5.4.1, 5.6, 5.7, 6.1, 6.2,
  7.2, 7.5.1 had a vector failing it alone. Where a vector did trip the clause
  (R-3.1, R-3.2.1, R-4.1, R-5.1, R-5.4.1, R-5.6, R-5.7, R-7.2), it also
  tripped 1 to 8 other clauses. R-3.3 and R-5.5.1 were missing too. R-4.2.3,
  R-6.1, R-6.2 and R-9.5 had no vector at all, and could not have one until
  fixes 2 to 4 and 7. Every *suite* row now has one.
  So do the checks the suite runs on declarations (R-3.2, R-5.5, R-7.1, R-7.3,
  R-7.4, R-7.5, R-11.5, R-11.5.1, R-11.5.3).

## Outside `check.mjs`

- **`apps/replay/test_replay.py`, 2 of 36 failing on a clean checkout.** The
  cause was the test client, not the server. The handshake `recv()` read the
  first WebSocket frame along with the headers and threw it away (10.3). The
  unpaced server also closed before the `time_echo` reply could leave (10.4,
  intermittent). Both are fixed. The suite then passed 36/36 on six
  consecutive runs.

## ABF cross-codec (`test/abf-cross.test.mjs`)

`apps/replay/abf.py` and `spec/conformance/abf.mjs` encode the same inputs, and
each side decodes the other's bytes.

**Byte-identical in both directions:**
- T1 f32 with every trailer.
- f16 and i16 on values that need no rounding.
- **R-9.4**: `quality_q` on all 65,535 exact halves and the per-channel trailer
  on all 255. Every `quality_q` byte equals `floor(v×65535+0.5)`.
  `confidence_q` on exact halves.
- **R-9.5**: T0 with and without `t1_seq`, wall clock and anchor. Absent
  `t1_seq` stays absent on both sides. Both codecs **refuse** a confidence-less
  event and a `t1_seq` equal to `0xFFFFFFFF`. Both decoders reject six forged T0
  headers (flag bit 0, flag bit 1, venc, dim, reserved byte, reserved word).
- **R-9.3 CRC-32**: Python `zlib.crc32` and Node `zlib.crc32` agree on every
  payload, including the ISO-HDLC check value `0xCBF43926`.

**Where they differ.** These are kept as `todo` tests: each asserts equality,
is reported as failing, and does not fail the run.

| Field | abf.mjs | abf.py | Which side deviates |
| --- | --- | --- | --- |
| f16, exact ties | rounds half up (`+0x1000` then truncate) | rounds half to even | **abf.mjs**, from IEEE 754 binary16's default rounding. §9.2 says only "float16". 13 of 500 random frames differed in one LSB. |
| f16, value just below a tie | rounds **up** (`1 + 2^-11 - 2^-40` → `0x3c01`) | `0x3c00` | **abf.mjs**, under any tie rule. It double-rounds, float64 → float32 → float16. |
| i16 quantiser, `.5` | `Math.round` (half up) | `round()` (half to even) | Neither. §9.2 defines only the decode (`values[i] × scale`). **Spec defect.** |
| T0 `duration_ms`, `.5` | `Math.round` | `round()` | Neither. The schema allows a fractional number, §9.5 carries a `uint32`, and no rounding is stated. **Spec defect.** |
| R-9.3 `.ase` container | not implemented | not implemented | Both. No code in this repo writes or reads `.ase`, so no reader here verifies a CRC, checks the SHA-256 trailer, or reports truncation. Only the CRC polynomial could be compared. |

I did not change either codec. The f16 fix belongs in abf.mjs, but it changes
bytes that vendors may already diff against, so the owner should decide when.

## Spec and ICS defects for the owner's decision

The normative text is not edited on this branch.

1. **R-4.3 `drift_ppm_max`: normative MUST, implemented as a warning, and
   documented as a warning on purpose.** R-4.3 says the descriptor "MUST carry
   … the manufacturer's worst-case oscillator drift in ppm". `check.mjs` only
   warns when it is missing. The gate (`index.html:569`) and brainflow (README)
   both state that "R-4.3 would rather have a warning than a number nobody
   took", and both omit it. Either the clause is a SHOULD for drift, or the
   suite should fail and two of the three implementations are not conformant.
   I left this unchanged because it is the owner's call. If it changes, the
   gate and brainflow turn red.
2. **R-3.2.1 contradicts itself on `confidence`.** It says a T0 event "MUST
   carry … `code`, and `confidence`", and three lines later "a device that does
   not produce one MUST omit the field". The ICS row and the suite follow the
   second reading.
3. **The rounding of f16, i16 and `duration_ms` is unspecified** (§9.2, §9.5).
   This is the class of bug R-9.4 was written to prevent, one field over. It
   now produces real byte mismatches between the two reference codecs (table
   above).
4. **A failing profile makes the Core verdict NOT CONFORMANT.** A device that
   declares `akasara.align.v1` and misses the 10 ms target fails the whole run
   (exit 1). R-8.1 says Core is never conditioned on a profile licence, and §8
   says profiles "do not change Sections 3–7". Should a profile failure count
   against the Core verdict, or be reported separately? I moved the check to
   the correct id but kept its effect.
5. **R-6.1: the fix makes an interpretation explicit.** The suite now fails a
   session id that recurs after a different one began, on the grounds that a
   new id is issued at every don, so the earlier one was continued across a
   removal. That assumes captures are in emission order, which R-5.3's "MUST
   NOT reorder" supports. If the owner reads R-6.1 differently, revert fix 4's
   second condition.
6. **R-10.6 check is warn-only, and on the wrong condition.** It warns when BLE
   is the *only* transport. In that case T1 and T2/T3 share one protection,
   which R-10.6 allows. The warning is really §10's non-normative "T2/T3 belong
   on USB" bandwidth note. ICS calls R-10.6 inspection. Relabel or drop it.
7. **The ICS summary and `spec/README.md` disagree with the ICS table, and with
   each other.** The table has 58 rows: 4 informative, 54 answerable, of which
   19 are decided by the suite outright, 5 in part, 18 by declaration and 12 by
   inspection. The ICS summary says 49 / 18 / 5 / 15 / 11, and "twenty" rows
   rest on a signature (the table gives 23). README says 53 answerable,
   "19 outright and one in part", 12 inspection, 21 declaration.
8. **The ICS "Checked by" column understates the suite in places.** R-3.2 is
   marked inspection and R-5.5 declaration, yet `check.mjs` fails both on what
   the capture shows. This is harmless, but a vendor reading the form will
   underestimate what the suite looks at.
9. **"R-8" also appears in prose** in `apps/replay/README.md` (lines 322
   and 391). It is not changed here.

## Sub-requirements the suite claims and does not check

The ICS row for each of these is *suite*, and each has a vector, but part of
the clause text is not looked at:

- **R-4.2**: the `reference` vocabulary and `site` terms are not validated
  (only presence is).
- **R-3.3.1**: filter parameters per `kind` are not validated (only that `kind`
  is in the vocabulary).
- **R-3.2.1**: "`seq` MUST NOT be shared with, or derived from, the T1 counter"
  is not checked.
- **R-6.2**: "placement shift within a session" is not checked.
- **R-5.2**: whether `t_mono_ns` marks the end of the window is not checked,
  and cannot be decided from a capture.
- **R-9.5**: only representability and the refusals are checked. The capture
  does not show which transport an event actually travelled on.

## What was run, and what was not

| Implementation | What ran | Result observed |
| --- | --- | --- |
| `apps/gate` | `node --test apps/gate/test/*.test.mjs`. Its descriptor and frames (simulated IMU through the production transform; a T1+T0 trace through its recogniser) were also fed to `check.mjs` | 23/23 tests pass. **CONFORMANT** 20 pass / 3 warn (T1) and 25 pass / 2 warn (T1+T0). Warnings: R-4.2 opaque, R-4.3 drift, R-3.2 no events. Simulated source only: no phone IMU was used in this run. |
| `apps/brainflow` | `pip install brainflow numpy scipy` succeeded (BrainFlow 5.23.0, `python3 -m pip`; the bare `pip` targets another interpreter). `SYNTHETIC_BOARD`, eeg and semg, then `check.mjs` | `test_producer.py` 13/13. **CONFORMANT** 22 pass / 1 warn (eeg) and 22 pass / 2 warn (semg). Synthetic board, no hardware. |
| `apps/replay` | **ds007822 sub-G01S01 (OpenNeuro), real EEG**, downloaded from the public S3 bucket and run through `replay.py` and `check.mjs` | **CONFORMANT** 23 pass / 0 warn. `test_replay.py --eeg-root` 38/38. |
| `apps/replay` | **Ninapro DB5 s1** and **THINGS-EEG2 sub-01** (test partition), re-run locally on 2026-11-17 after the cloud run got 403s, with ds007822 again | **CONFORMANT**: db5 s1 26 pass / 0 warn, THINGS-EEG2 sub-01 23 pass / 0 warn, ds007822 23 pass / 0 warn. `test_replay.py` with all three roots 46/46 (Windows, Python 3.12). |

Pass counts are two or three higher than the apps' READMEs state (gate 18 →
20, brainflow 19 → 22, replay ds007822 20 → 23). The new PASS lines for R-3.3,
R-4.4 and R-6.2 account for exactly that difference. The
READMEs are not updated here.

## What else was not verified

- Every *declaration* and *inspection* row: §7 terms, R-5.7.1/R-5.7.2 (that
  the self-test really runs the production path), R-9.1 to R-9.3 on a real
  reader, all of §10, R-11.3. These are undecidable by the suite. The suite
  records the declaration for R-7.1, 7.3, 7.4, 7.5 and 11.5.x and nothing more.
- R-4.2.3 and R-5.5.1 are exercised only by vectors. The implementations run
  here declare no limb montage (DB5 would) and no frozen adaptation
  (THINGS-EEG2 would), so neither clause appears in any implementation result.
- R-9.5 on an implementation: none of the runs declares an `abf` transport
  together with T0, so the new check was exercised by vectors only.
