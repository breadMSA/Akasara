# exp-61 / exp-61b: same person on another device vs. another person on the same device

Data: Epinat-Duclos et al., PeerJ (doi:10.7717/peerj.20416), Zenodo 10.5281/zenodo.15698441 (CC BY 4.0).
19 subjects, each recorded with EMOTIV EPOC Flex (EM), BrainProducts LiveAmp (LA) and BrainAmp (BA) on the same tasks.
28 shared electrodes, resampled to 128 Hz. Score: balanced accuracy, subject-level bootstrap 95% CI (10,000 resamples, seed 61).

Arms (one fixed linear decoder per task):

- WITHIN: same person, same device, cross-validated.
- X-DEV: same person, train on device A, test on device B.
- X-PER-1: same device, train on one other person (each of 18 donors, averaged).
- X-DEV-CAL: X-DEV plus a few calibration trials per class on the target device (covariance re-centering).
- CAL-ONLY: target device, calibration trials only.
- Transfer gain G(A→B) = X-DEV-CAL(A→B) − CAL-ONLY(B), following the design of Chiang, Wei et al., JNE 2021 (doi:10.1088/1741-2552/abcb6e).

| Task | WITHIN | X-DEV | X-PER-1 | X-DEV − X-PER-1 (pp) | G(EM→BA) − G(BA→EM) (pp) |
|---|---|---|---|---|---|
| SSVEP (3 class) | 0.616 | 0.602 | 0.528 | +7.33 [+3.49, +11.04] | −7.43 [−13.68, −1.40] |
| Active oddball | 0.722 | 0.651 | 0.583 | +6.81 [+4.70, +8.96] | −3.59 [−6.35, −0.87] |

The face-vs-scrambled task failed its pre-registered permutation check (within-fold label permutation kept a fold-level covariance, expected 0.5029), so it is reported in the JSON but not judged.

Files: `run_exp61.py` (download, preprocessing, WITHIN / X-DEV / X-PER / X-BOTH / X-DEV-CAL), `run_exp61b.py` (X-PER-1, CAL-ONLY, gains), `run_exp58.py` (shared OpenCL helper), `data/exp61*.json` (per-subject, per-pair and per-donor scores).
