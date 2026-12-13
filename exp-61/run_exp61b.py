"""Re-evaluate exp-61 with one donor and a calibration-only baseline."""

import argparse
from concurrent.futures import ProcessPoolExecutor
import ctypes
import json
import os
from pathlib import Path
import shutil
import tempfile

import run_exp61 as base
import numpy as np
from run_exp58 import OpenCLProjection


FACE = "臉孔"
DEVICE_ARMS = ("WITHIN", "X-PER-1", "CAL-ONLY")
PAIR_ARMS = ("X-DEV", "X-DEV-CAL")
CONTRASTS = (("EM", "BA"), ("LA", "BA"), ("EM", "LA"))


def low_priority():
    kernel = ctypes.windll.kernel32
    kernel.GetCurrentProcess.restype = ctypes.c_void_p
    kernel.SetPriorityClass.argtypes = (ctypes.c_void_p, ctypes.c_uint)
    if not kernel.SetPriorityClass(kernel.GetCurrentProcess(), 0x00004000):
        raise ctypes.WinError()


def face_null(y, pred, folds, seed, expected):
    """Independently audit the registered null and its conditional expectation."""
    true_counts = np.array([np.bincount(y[test], minlength=2) for test in folds])
    pred_counts = np.array([np.bincount(pred[test], minlength=2) for test in folds])
    fold_sizes = true_counts.sum(axis=1, keepdims=True)
    totals = true_counts.sum(axis=0)
    conditional = ((true_counts / fold_sizes * pred_counts).sum(axis=0) / totals).mean()
    observed = [np.mean(pred[y == label] == label) for label in range(2)]
    if not np.isclose(np.mean(observed), base.balanced(y, pred, 2), rtol=0, atol=1e-14):
        raise ValueError("WITHIN balanced accuracy disagrees with class recalls")

    rng = np.random.default_rng(seed)
    shuffled = np.empty((base.PERMUTATIONS, len(y)), dtype=y.dtype)
    for test, counts in zip(folds, true_counts):
        order = rng.random((base.PERMUTATIONS, len(test))).argsort(axis=1)
        shuffled[:, test] = y[test][order]
        if not np.all((shuffled[:, test] == 1).sum(axis=1) == counts[1]):
            raise ValueError("Permutation changed a fold's class counts")
    matches = shuffled == pred
    recalls = [(matches & (shuffled == label)).sum(axis=1) / totals[label]
               for label in range(2)]
    np.testing.assert_allclose(np.mean(recalls, axis=0), expected, rtol=0, atol=1e-14)

    order = np.random.default_rng([*seed, 1]).random(shuffled.shape).argsort(axis=1)
    global_labels = y[order]
    global_scores = ((global_labels == pred) / (2 * totals[global_labels])).sum(axis=1)
    return {"true_counts_by_fold": true_counts.tolist(),
            "predicted_counts_by_fold": pred_counts.tolist(),
            "within_recalls": observed, "fold_null_expectation": float(conditional),
            "global_null_expectation": 0.5, "global_perm": global_scores.tolist()}


def score_subject(job):
    task, subject, index, entries, models = job
    classes = len(base.TASKS[task])
    arms = {arm: {} for arm in (*DEVICE_ARMS, *PAIR_ARMS)}
    null, diagnostics, donors = {}, {}, {}
    own = {device: models[subject, device] for device in entries}
    colors = {device: base.covariance_power(epochs, y, classes, 0.5)
              for device, (epochs, y, _, _, _) in entries.items() if own[device] is not None}
    for target_index, target in enumerate(base.DEVICES):
        if target not in entries:
            continue
        epochs, y, group, x, fold_data = entries[target]
        within = np.full(len(y), -1)
        cal_only = within.copy()
        calibrated = {source: within.copy() for source in base.DEVICES if source != target}
        for test, train_stats, chosen, cal_stats in fold_data:
            model = base.fit(train_stats)
            if model is not None:
                within[test] = base.predict(model, x[test])
            if cal_stats is None:
                continue
            cal_only[test] = base.predict(base.fit(cal_stats), x[test])
            whitener = base.covariance_power(epochs[chosen], y[chosen], classes, -0.5)
            for source, output in calibrated.items():
                if source in colors:
                    transform = colors[source] @ whitener
                    aligned = base.features(task, np.clip(transform @ epochs[test], -150, 150))
                    output[test] = base.predict(own[source], aligned)
        arms["WITHIN"][target] = base.balanced(y, within, classes)
        arms["CAL-ONLY"][target] = base.balanced(y, cal_only, classes)
        donor_scores = {donor: base.balanced(y, base.predict(model, x), classes)
                        if model is not None else None
                        for (donor, device), model in models.items()
                        if device == target and donor != subject}
        donors[target] = donor_scores
        arms["X-PER-1"][target] = (
            float(np.mean(list(donor_scores.values())))
            if len(donor_scores) == 18 and all(v is not None for v in donor_scores.values())
            else None
        )
        for source, output in calibrated.items():
            pair = f"{source}→{target}"
            arms["X-DEV"][pair] = (base.balanced(y, base.predict(own[source], x), classes)
                                   if own.get(source) is not None else None)
            arms["X-DEV-CAL"][pair] = base.balanced(y, output, classes)
        seed = [6100, index, target_index]
        folds = [row[0] for row in fold_data]
        null[target] = base.permuted_scores(task, y, within, group, folds, classes,
                                           np.random.default_rng(seed))
        if task == FACE and null[target] is not None:
            diagnostics[target] = face_null(y, within, folds, seed, null[target])
    return {"arms": arms, "PERM": null, "donors": donors, "face_null": diagnostics}


def evaluate(task, data, subjects, gpu, executor):
    classes = len(base.TASKS[task])
    entries, full_stats = {}, {}
    for key, (epochs, y, group) in data.items():
        subject, device = key
        x = base.features(task, epochs)
        full_stats[key] = full = base.statistics(x, y, classes, gpu)
        folds = []
        for fold, test in enumerate(base.fold_indices(task, y, group)):
            test_stats = base.statistics(x[test], y[test], classes, gpu)
            train_stats = tuple(a - b for a, b in zip(full, test_stats))
            outside = np.setdiff1d(np.arange(len(y)), test, assume_unique=True)
            options = [outside[y[outside] == label] for label in range(classes)]
            chosen = cal_stats = None
            if min(map(len, options)) >= base.CALIBRATION_COUNT:
                rng = np.random.default_rng([61, subjects.index(subject),
                                             base.DEVICES.index(device), fold])
                chosen = np.concatenate([rng.choice(option, base.CALIBRATION_COUNT, replace=False)
                                         for option in options])
                cal_stats = base.statistics(x[chosen], y[chosen], classes, gpu)
            folds.append((test, train_stats, chosen, cal_stats))
        entries[key] = (epochs, y, group, x, folds)

    models = dict(zip(full_stats, executor.map(base.fit, full_stats.values())))
    jobs = [(task, subject, index,
             {device: entries[subject, device] for device in base.DEVICES
              if (subject, device) in entries}, models)
            for index, subject in enumerate(subjects)]
    return dict(zip(subjects, executor.map(score_subject, jobs)))


def verify_baseline(scores, original):
    """Verify each frozen arm and permutation array against exp-61."""
    for subject, score in scores.items():
        prior = original["scores"][subject]
        for arm in ("WITHIN", *PAIR_ARMS, "PERM"):
            observed = score["PERM"] if arm == "PERM" else score["arms"][arm]
            expected = prior["PERM"] if arm == "PERM" else prior["arms"][arm]
            if observed.keys() != expected.keys():
                raise ValueError(f"Baseline keys differ for {subject} {arm}")
            for key, value in observed.items():
                np.testing.assert_allclose(np.asarray(value, dtype=float),
                                           np.asarray(expected[key], dtype=float),
                                           atol=1e-14, rtol=0, err_msg=f"{subject} {arm} {key}")


def perm_interval(arrays, sample, rng):
    null = np.array([np.mean(row, axis=0) if len(row) == len(base.DEVICES)
                     and all(v is not None for v in row) else np.full(base.PERMUTATIONS, np.nan)
                     for row in arrays])
    cell = base.interval(null.mean(axis=1), sample)
    if np.isfinite(null).all():
        distribution = np.empty(len(sample))
        for i in range(0, len(sample), 100):
            members = sample[i:i + 100, :, None]
            draws = rng.integers(0, base.PERMUTATIONS,
                                 size=(len(members), null.shape[0], base.PERMUTATIONS))
            distribution[i:i + len(members)] = null[members, draws].mean(axis=(1, 2))
        cell["ci"] = np.quantile(distribution, [0.025, 0.975]).tolist()
    return cell


def summarize(task, scores):
    n = len(scores)
    rng = np.random.default_rng(61)
    sample = rng.integers(0, n, size=(base.BOOTSTRAPS, n))
    chance = 1 / len(base.TASKS[task])
    values = {}
    for arm in (*DEVICE_ARMS, *PAIR_ARMS):
        keys = base.DEVICES if arm in DEVICE_ARMS else [f"{a}→{b}" for a, b in base.PAIRS]
        values[arm] = {key: np.array([row["arms"][arm].get(key) for row in scores.values()], float)
                       for key in keys}
    averages = {arm: np.mean(list(cells.values()), axis=0) for arm, cells in values.items()}
    overall = {arm: base.interval(data, sample) for arm, data in averages.items()}
    ordered = {arm: {key: base.interval(data, sample) for key, data in cells.items()}
               for arm, cells in values.items()}
    overall["PERM"] = perm_interval([[row["PERM"].get(dev) for dev in base.DEVICES]
                                     for row in scores.values()], sample, rng)
    within = overall["WITHIN"]["ci"]
    perm = overall["PERM"]["ci"]
    gates = {"WITHIN": within is not None and within[0] > chance,
             "PERM": perm is not None and perm[0] <= chance <= perm[1],
             "COMPLETE": all(overall[arm]["n"] == n for arm in values)}
    h1 = base.interval(averages["X-DEV"] - averages["X-PER-1"], sample)
    gains = {f"{a}→{b}": values["X-DEV-CAL"][f"{a}→{b}"] - values["CAL-ONLY"][b]
             for a, b in base.PAIRS}
    h2 = {f"{a}→{b}−{b}→{a}": base.interval(gains[f"{a}→{b}"] - gains[f"{b}→{a}"], sample)
          for a, b in CONTRASTS}
    for cell in (h1, *h2.values()):
        ci = cell["ci"]
        cell["direction"] = (None if not all(gates.values()) or ci is None
                             else 1 if ci[0] > 0 else -1 if ci[1] < 0 else 0)
    audit = {}
    if task == FACE:
        rows = [row["face_null"] for row in scores.values()]
        conditional = [np.mean([cell["fold_null_expectation"] for cell in row.values()])
                       if len(row) == len(base.DEVICES) else np.nan for row in rows]
        audit = {
            "fold_null_expectation": base.interval(conditional, sample),
            "global_perm": perm_interval([[row[dev]["global_perm"] if dev in row else None
                                           for dev in base.DEVICES] for row in rows], sample, rng),
            "balanced_accuracy_and_fold_counts_verified": all(
                len(row) == len(base.DEVICES) for row in rows),
        }
    return {"chance": chance, "gates": gates, "overall": overall, "ordered": ordered,
            "H1b": h1, "G": {key: base.interval(data, sample) for key, data in gains.items()},
            "H2b": h2, "face_null_diagnostics": audit, "scores": scores}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=min(19, os.cpu_count() or 1))
    args = parser.parse_args()
    raw = base.SCRATCH / "raw data"
    io = base.DiskIO(base.SCRATCH)
    reference = json.loads((base.HERE / "data" / "exp61.json").read_text(encoding="utf-8"))
    subjects, files, channels = base.source_files(raw)
    if subjects != reference["subjects"] or channels != reference["electrodes"]:
        raise ValueError("Cohort or channel intersection differs from exp-61")
    base.log(f"{len(subjects)} subjects; {sum(map(len, files.values()))} recordings; "
             f"{len(channels)} channels; sequential reads; low CPU and I/O priority")
    datasets, audits = base.preprocess(subjects, files, channels, io)
    if audits != reference["audit"]:
        raise ValueError("Recording audit differs from exp-61")
    base.log(f"OpenCL FP64 scatter computation; {args.workers} CPU workers; THREADS=1")
    results = {}
    with OpenCLProjection() as gpu, ProcessPoolExecutor(
        max_workers=args.workers, initializer=low_priority
    ) as executor:
        for task, data in datasets.items():
            scores = evaluate(task, data, subjects, gpu, executor)
            original = reference["tasks"][task]
            verify_baseline(scores, original)
            results[task] = summary = summarize(task, scores)
            if summary["overall"]["PERM"] != original["overall"]["PERM"]:
                raise ValueError(f"PERM summary differs from exp-61 for {task}")
            base.log(f"{task}: frozen arms and PERM reproduced; gates={summary['gates']}; "
                     f"H1b={summary['H1b']}; H2b={summary['H2b']}; "
                     f"face_null={summary['face_null_diagnostics']}")
    result = {"experiment": "61b", "baseline": "exp61.json", "release": reference["release"],
              "archive_md5": reference["archive_md5"], "subjects": subjects,
              "electrodes": channels, "sampling_rate": base.RATE, "class_codes": base.TASKS,
              "audit": audits, "tasks": results}
    destination = base.HERE / "data" / "exp61b.json"
    with tempfile.TemporaryDirectory(prefix="akasara-exp61b-") as scratch:
        staging = Path(scratch) / destination.name
        staging.write_text(json.dumps(result, ensure_ascii=False, allow_nan=False, indent=2) + "\n",
                           encoding="utf-8")
        shutil.copyfile(staging, destination)
    base.log(f"Saved {destination}")


if __name__ == "__main__":
    main()
