"""Download and evaluate the preregistered nm001302 transfer experiment."""

import argparse
from collections import Counter
from concurrent.futures import FIRST_COMPLETED, ProcessPoolExecutor, ThreadPoolExecutor, wait
import csv
import ctypes
from datetime import datetime
from fractions import Fraction
import hashlib
from itertools import permutations
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import zipfile

for variable in ("THREADS", "OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS",
                 "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS", "BLIS_NUM_THREADS"):
    os.environ[variable] = "1"

import numpy as np
import requests
from scipy.linalg import eigh, solve
from scipy.signal import butter, resample_poly, sosfiltfilt

HERE = Path(__file__).resolve().parent
SCRATCH = Path(tempfile.gettempdir()) / "akasara-exp61"
ARCHIVE = "dataset.zip"
URL = "https://zenodo.org/records/15698441/files/dataset.zip"
SIZE = 3294723748
MD5 = "0bc3a4473cc42ce414839e1610822b9e"
GIB = 1024 ** 3
CHUNK = 1024 ** 2
RATE = 128
DEVICES = ("EM", "LA", "BA")
PAIRS = tuple(permutations(DEVICES, 2))
TASKS = {"SSVEP": {19: "ssvep/6 Hz", 17: "ssvep/10 Hz", 18: "ssvep/15 Hz"},
         "臉孔": {15: "n170/texture", 13: "n170/face"},
         "主動oddball": {6: "gng/std", 5: "gng/dev"}}
SHIFTED_EVENT_FILES = {
    "sub-011_ses-LA_task-all_run-1_events.tsv",
    "sub-014_ses-EM_task-all_run-1_events.tsv",
}
ARMS = ("WITHIN", "X-DEV", "X-PER", "X-BOTH", "X-DEV-CAL")
CALIBRATION_COUNT = 4
PERMUTATIONS = 200
BOOTSTRAPS = 10_000
DISK_BUSY_THRESHOLD = 90


def log(message):
    print(f"{datetime.now().isoformat(timespec='seconds')} {message}", flush=True)


def guard_space(path, buffer=0):
    free = shutil.disk_usage(path).free
    if free - buffer < 100 * GIB:
        raise RuntimeError(f"Insufficient disk headroom: {free} free, {buffer} required")
    return free


class DiskIO:
    """Use low Windows I/O priority and monitor sequential disk operations."""

    def __init__(self, path):
        self.path = path
        self.next_sample = time.monotonic()
        self.above = 0
        self.below = 0
        self.storage_delay = 0.0
        kernel = ctypes.windll.kernel32
        kernel.GetCurrentProcess.restype = ctypes.c_void_p
        kernel.SetPriorityClass.argtypes = (ctypes.c_void_p, ctypes.c_uint)
        process = kernel.GetCurrentProcess()
        if not kernel.SetPriorityClass(process, 0x00004000):  # BELOW_NORMAL_PRIORITY_CLASS
            raise ctypes.WinError()
        # Set I/O scheduling independently so low disk priority does not lower memory priority.
        priority = ctypes.c_ulong(1)  # IoPriorityLow
        setter = ctypes.windll.ntdll.NtSetInformationProcess
        setter.argtypes = (ctypes.c_void_p, ctypes.c_ulong, ctypes.c_void_p, ctypes.c_ulong)
        status = setter(process, 33, ctypes.byref(priority), ctypes.sizeof(priority))
        if status:
            raise OSError(f"Cannot set low I/O priority: NTSTATUS {status:#x}")
        self.sample()

    def sample(self, storage_active=False):
        try:
            result = subprocess.run(
                ["powershell.exe", "-NoProfile", "-Command",
                 r"(Get-Counter '\PhysicalDisk(_Total)\% Disk Time').CounterSamples.CookedValue"],
                capture_output=True, text=True, timeout=15, check=True,
                creationflags=subprocess.CREATE_NO_WINDOW | subprocess.NORMAL_PRIORITY_CLASS,
            )
            busy = float(result.stdout.strip())
            display = f"{busy:.2f}%"
        except (subprocess.SubprocessError, ValueError) as exc:
            busy = None
            display = f"unavailable ({type(exc).__name__})"
        self.above = (
            self.above + 1 if storage_active and busy is not None and busy > DISK_BUSY_THRESHOLD else 0
        )
        self.below = (
            self.below + 1 if storage_active and busy is not None and busy <= DISK_BUSY_THRESHOLD else 0
        )
        if self.above == 3:
            self.storage_delay = min(0.25, max(0.025, self.storage_delay * 2))
            self.above = 0
        elif self.below == 3:
            self.storage_delay = max(0.0, (self.storage_delay - 0.025) / 2)
            self.below = 0
        log(f"PhysicalDisk busy={display} free={guard_space(self.path) / GIB:.2f} GiB "
            f"storage_delay={1000 * self.storage_delay:.1f} ms/MiB")
        self.next_sample = time.monotonic() + 15

    def observe(self, storage_bytes=0):
        if time.monotonic() >= self.next_sample:
            self.sample(storage_active=storage_bytes > 0)
        if storage_bytes and self.storage_delay:
            time.sleep(self.storage_delay * storage_bytes / CHUNK)


def download_part(path, start, end):
    expected = end - start + 1
    with requests.Session() as session:
        for attempt in range(12):
            existing = path.stat().st_size if path.exists() else 0
            if existing == expected:
                return
            if existing > expected:
                raise ValueError(f"Unexpected size for {path}")
            offset = start + existing
            try:
                headers = {"Range": f"bytes={offset}-{end}"}
                with session.get(URL, headers=headers, stream=True, timeout=(20, 90)) as response:
                    response.raise_for_status()
                    if (response.status_code != 206 or
                            response.headers.get("Content-Range") != f"bytes {offset}-{end}/{SIZE}"):
                        raise ValueError("Zenodo did not honor the requested HTTP range")
                    current = offset
                    with path.open("ab") as dest:
                        for block in response.iter_content(4 * CHUNK):
                            if current + len(block) > end + 1:
                                raise ValueError("Zenodo sent more than the requested range")
                            dest.write(block)
                            current += len(block)
                if current == end + 1:
                    log(f"Zenodo range {start}-{end} complete")
                    return
                raise OSError("Download ended before the end of the range")
            except (requests.RequestException, OSError, ValueError) as exc:
                log(f"Zenodo range {start}-{end}, attempt {attempt + 1}: {exc}")
                if attempt < 11:
                    time.sleep(min(30, 2 ** attempt))
        raise RuntimeError(f"Zenodo range {start}-{end} failed after 12 retries")


def download(root, io):
    archive = root / ARCHIVE
    plan = root / f"{ARCHIVE}.ranges.json"
    offset = archive.stat().st_size if archive.exists() else 0
    if offset > SIZE:
        raise ValueError(f"Unexpected size for {archive}")
    parts = []
    if offset < SIZE or plan.exists():
        base = json.loads(plan.read_text(encoding="utf-8"))["base"] if plan.exists() else offset
        if not 0 <= base <= offset <= SIZE or base == SIZE:
            raise ValueError(f"Invalid resume plan: base={base}, archive={offset}")
        if not plan.exists():
            staging = plan.with_suffix(".tmp")
            staging.write_text(json.dumps({"base": base, "archive_size": SIZE}), encoding="utf-8")
            staging.replace(plan)
        edges = [base + (SIZE - base) * i // 8 for i in range(9)]
        parts = [(root / f"{ARCHIVE}.{start}-{stop - 1}.part", start, stop - 1)
                 for start, stop in zip(edges, edges[1:]) if start < stop]
        remaining_parts = sum(end - start + 1 - (path.stat().st_size if path.exists() else 0)
                              for path, start, end in parts)
        guard_space(root, remaining_parts + SIZE - offset)
        if offset < SIZE:
            log(f"Zenodo restart from {offset}/{SIZE}; {len(parts)} HTTP ranges, low I/O priority")
            with ThreadPoolExecutor(max_workers=8) as pool:
                pending = {pool.submit(download_part, *item) for item in parts}
                progress_at = 0.0
                while pending:
                    complete, pending = wait(pending, timeout=5, return_when=FIRST_COMPLETED)
                    for future in complete:
                        future.result()
                    io.observe()
                    if time.monotonic() >= progress_at:
                        amount = base + sum(path.stat().st_size for path, _, _ in parts if path.exists())
                        log(f"Zenodo downloaded {amount}/{SIZE} bytes across the archive and parts")
                        progress_at = time.monotonic() + 45
            guard_space(root, SIZE - offset)
            with archive.open("ab") as dest:
                for path, start, end in parts:
                    if offset > end:
                        continue
                    with path.open("rb") as src:
                        src.seek(offset - start)
                        for block in iter(lambda: src.read(CHUNK), b""):
                            dest.write(block)
                            offset += len(block)
                            io.observe(len(block))
            if offset != SIZE:
                raise ValueError(f"Range assembly ended at {offset}/{SIZE}")

    digest = hashlib.md5()
    with archive.open("rb") as src:
        for block in iter(lambda: src.read(CHUNK), b""):
            digest.update(block)
            io.observe(len(block))
    if digest.hexdigest() != MD5:
        raise ValueError(f"Zenodo MD5 mismatch: {digest.hexdigest()}")
    log(f"Zenodo MD5 verified: {MD5}")
    for path, _, _ in parts:
        path.unlink(missing_ok=True)
    plan.unlink(missing_ok=True)
    return archive


def extract(archive, root, io):
    with zipfile.ZipFile(archive) as pack:
        selected = [item for item in pack.infolist()
                    if not item.is_dir() and
                    (item.filename.startswith("raw data/") or item.filename == "README")]
        pending = [(item, root / item.filename) for item in selected
                   if not (root / item.filename).exists()
                   or (root / item.filename).stat().st_size != item.file_size]
        guard_space(root, sum(entry.file_size for entry, _ in pending))
        for item, path in pending:
            if not path.resolve().is_relative_to(root.resolve()):
                raise ValueError(f"Invalid archive path: {item.filename}")
            path.parent.mkdir(parents=True, exist_ok=True)
            staging = path.with_name(path.name + ".part")
            with pack.open(item) as src, staging.open("wb") as dest:
                for block in iter(lambda: src.read(CHUNK), b""):
                    dest.write(block)
                    io.observe(len(block))
            staging.replace(path)
    log(f"Raw release extracted: {len(selected)} files, {sum(i.file_size for i in selected)} bytes")
    return root / "raw data"


def tsv(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream, delimiter="\t"))


def channel_name(value):
    # EEG exporters may prefix signal names with modality.
    return value.strip().upper().removeprefix("EEG ")


def source_files(raw):
    subjects = [row["participant_id"] for row in tsv(raw / "participants.tsv")]
    expected = [f"sub-{n:03d}" for n in range(1, 22) if n not in (17, 19)]
    if subjects != expected:
        raise ValueError(f"Unexpected cohort: {subjects}")
    files = {}
    common = None
    for subject in subjects:
        for device in DEVICES:
            directory = raw / subject / f"ses-{device}" / "eeg"
            runs = sorted(directory.glob("*_events.tsv"))
            if not runs:
                raise FileNotFoundError(directory)
            files[subject, device] = runs
            for events in runs:
                rows = tsv(events.with_name(events.name.replace("_events.tsv", "_channels.tsv")))
                channels = {channel_name(row["name"]) for row in rows if row["type"] == "EEG"}
                common = channels if common is None else common & channels
    if not common or not {"O1", "OZ", "O2", "P7", "P8", "CZ", "PZ"} <= common:
        raise ValueError(f"Unexpected montage intersection: {common}")
    return subjects, files, sorted(common)


def read_run(events, channels, io):
    import mne

    stem = events.name.removesuffix("_events.tsv")
    edf = events.with_name(stem + "_eeg.edf")
    if edf.exists():
        binary = edf
        recording = mne.io.read_raw_edf(edf, preload=False, verbose="ERROR")
    else:
        header = events.with_name(stem + "_eeg.vhdr")
        binary = header.with_suffix(".eeg")
        recording = mne.io.read_raw_brainvision(
            header, preload=False, verbose="ERROR",
        )
    actual = {channel_name(name): name for name in recording.ch_names}
    native_rate = recording.info["sfreq"]
    ratio = Fraction(RATE / native_rate).limit_denominator(1000)
    # Read disjoint consecutive chunks with all analysis channels in one pass.
    step = max(1, int(native_rate * 32))
    eeg = np.empty((len(channels), recording.n_times), dtype=np.float64)
    picks = [actual[name] for name in channels]
    bytes_per_sample = binary.stat().st_size / recording.n_times
    for start in range(0, recording.n_times, step):
        stop = min(start + step, recording.n_times)
        eeg[:, start:stop] = recording.get_data(picks=picks, start=start, stop=stop)
        io.observe((stop - start) * bytes_per_sample)
    recording.close()
    eeg *= 1e6
    eeg -= eeg.mean(axis=0)
    if ratio != 1:
        eeg = resample_poly(eeg, ratio.numerator, ratio.denominator, axis=-1)
    return eeg, native_rate


def epoch_run(eeg, rows, task, native_rate, event_offset):
    event_map = {tag: (code + event_offset, index)
                 for index, (code, tag) in enumerate(TASKS[task].items())}
    discontinuities = sorted(
        round(float(row["onset"]) * RATE) for row in rows
        if row["trial_type"].casefold().startswith(
            ("bad boundary", "edge boundary", "new segment")
        ) and float(row["onset"]) > 0
    )
    epochs, labels, groups = [], [], []
    missing = Counter()
    for row in rows:
        tag = row["trial_type"].removeprefix("Comment/")
        if tag not in event_map:
            continue
        expected, label = event_map[tag]
        if row["value"] != str(expected):
            raise ValueError(f"Inconsistent BIDS event: {row}")
        onset = round(float(row["onset"]) * RATE)
        if abs(float(row["sample"]) - float(row["onset"]) * native_rate) > 0.51:
            raise ValueError(f"Inconsistent BIDS sample and onset: {row}")
        if task == "SSVEP":
            left, right = onset, onset + 30 * RATE
        else:
            left, right = onset - 26, onset + 102
        if left < 0 or right > eeg.shape[1] or any(left < t < right for t in discontinuities):
            missing[tag] += 1
            continue
        epoch = eeg[:, left:right]
        if not np.isfinite(epoch).all():
            missing[tag] += 1
            continue
        if task == "SSVEP":
            windows = epoch.reshape(len(eeg), 15, 2 * RATE).transpose(1, 0, 2)
            group = len(groups)
        else:
            windows = (epoch - epoch[:, :26].mean(axis=-1, keepdims=True))[None]
            group = len(groups)
        epochs.extend(np.clip(windows, -150, 150).astype(np.float32))
        labels.extend([label] * len(windows))
        groups.extend([group] * len(windows))
    return np.asarray(epochs), np.asarray(labels, dtype=int), np.asarray(groups, dtype=int), dict(missing)


def preprocess(subjects, files, channels, io):
    datasets, checks = {task: {} for task in TASKS}, {}
    ssvep_filter = butter(4, (4, 45), "bandpass", fs=RATE, output="sos")
    erp_filter = butter(4, (0.5, 30), "bandpass", fs=RATE, output="sos")
    for subject in subjects:
        for device in DEVICES:
            key = (subject, device)
            sessions = {task: [] for task in TASKS}
            audits = {}
            for events in files[key]:
                eeg, native_rate = read_run(events, channels, io)
                rows = tsv(events)
                event_offset = int(events.name in SHIFTED_EVENT_FILES)
                audits[events.name] = {
                    "sampling_rate": native_rate, "event_code_offset": event_offset, "tasks": {},
                }
                for band, tasks in ((ssvep_filter, ("SSVEP",)), (erp_filter, ("臉孔", "主動oddball"))):
                    filtered = sosfiltfilt(band, eeg, axis=-1)
                    for task in tasks:
                        x, y, group, missing = epoch_run(filtered, rows, task, native_rate, event_offset)
                        audits[events.name]["tasks"][task] = {
                            "counts": np.bincount(y, minlength=len(TASKS[task])).tolist(),
                            "discarded_events": missing,
                        }
                        if len(y):
                            sessions[task].append((x, y, group))
                    del filtered
            checks["/".join(key)] = audits
            for task, runs in sessions.items():
                x, y, groups = [], [], []
                offset = 0
                for trials, labels, blocks in runs:
                    x.append(trials)
                    y.append(labels)
                    groups.append(blocks + offset)
                    offset += len(labels)
                if y:
                    datasets[task][key] = tuple(np.concatenate(parts) for parts in (x, y, groups))
            compact = [f"{task}={sum(len(run[1]) for run in runs)}"
                       for task, runs in sessions.items()]
            log(f"{subject}/{device} " + " ".join(compact))
    return datasets, checks


def features(task, epochs):
    if task == "SSVEP":
        window = np.hanning(epochs.shape[-1])
        power = np.abs(np.fft.rfft(epochs * window, axis=-1)) ** 2
        centers = 2 * np.array([6, 10, 15, 12, 20, 30])
        numerator = power[..., centers[:, None] + np.arange(-1, 2)].mean(axis=-1)
        denominator = power[..., centers[:, None] + np.array([-4, -3, -2, 2, 3, 4])].mean(axis=-1)
        values = np.log((numerator + 1e-12) / (denominator + 1e-12))
    else:
        left, right = (8, 48) if task == "臉孔" else (16, 80)
        values = epochs[..., 26 + left:26 + right].reshape(
            len(epochs), epochs.shape[1], -1, 8,
        ).mean(axis=-1)
    return values.reshape(len(epochs), -1).astype(np.float64)


def statistics(x, y, classes, gpu):
    counts = np.bincount(y, minlength=classes)
    sums, gram = [], []
    for label in range(classes):
        data = np.ascontiguousarray(x[y == label], dtype=np.float64)
        sums.append(data.sum(axis=0))
        gram.append(gpu.project(data.T, np.arange(data.shape[1]), data, 0)
                    if len(data) else np.zeros((x.shape[1], x.shape[1])))
    return counts, np.asarray(sums), np.asarray(gram)


def fit(stats):
    count, total, gram = stats
    if np.any(count < 2):
        return None
    mean = total / count[:, None]
    within = gram - total[:, :, None] * mean[:, None, :]
    covariance = (within / (count - 1)[:, None, None]).mean(axis=0)
    variance = max(np.trace(covariance) / len(covariance), 1e-12)
    shrunk = 0.25 * (covariance + covariance.T) + 0.5 * variance * np.eye(len(covariance))
    weights = solve(shrunk, mean.T, assume_a="pos")
    return weights, -0.5 * (mean * weights.T).sum(axis=1)


def predict(model, x):
    weights, bias = model
    return (x @ weights + bias).argmax(axis=1)


def fold_indices(task, y, group):
    if task == "SSVEP":
        folds = np.empty(len(y), dtype=int)
        for label in np.unique(y):
            for occurrence, block in enumerate(np.unique(group[y == label])):
                folds[group == block] = occurrence % 2
        return [np.flatnonzero(folds == fold) for fold in range(2)]
    return np.array_split(np.arange(len(y)), 5)


def covariance_power(epochs, y, classes, exponent):
    centered = epochs.astype(np.float64)
    centered -= centered.mean(axis=-1, keepdims=True)
    trial_cov = centered @ centered.swapaxes(1, 2) / (centered.shape[-1] - 1)
    covariance = np.mean([trial_cov[y == label].mean(axis=0)
                          for label in range(classes)], axis=0)
    ridge = max(0.1 * np.trace(covariance) / len(covariance), 1e-12)
    values, vectors = eigh(covariance)
    return (vectors * (np.maximum(values, 0) + ridge) ** exponent) @ vectors.T


def balanced(y, pred, classes):
    totals = np.bincount(y, minlength=classes)
    if np.any(totals == 0) or np.any(pred < 0):
        return None
    hits = np.bincount(y[pred == y], minlength=classes)
    return float(np.mean(hits / totals))


def permuted_scores(task, y, pred, group, folds, classes, rng):
    if balanced(y, pred, classes) is None:
        return None
    shuffled = np.broadcast_to(y, (PERMUTATIONS, len(y))).copy()
    for test in folds:
        if task == "SSVEP":
            _, idx, inverse = np.unique(group[test], return_index=True, return_inverse=True)
            labels = y[test[idx]]
        else:
            labels = y[test]
            inverse = slice(None)
        order = rng.random((PERMUTATIONS, len(labels))).argsort(axis=1)
        shuffled[:, test] = labels[order][:, inverse]
    weights = 1 / (np.bincount(y, minlength=classes) * classes)
    return np.sum((shuffled == pred) * weights[shuffled], axis=1).tolist()


def score_subject(job):
    task, subject_index, entries, donor_fits, local_stats = job
    classes = len(TASKS[task])
    by_arm = {arm: {} for arm in ARMS}
    null = {}
    source_fits = {device: fit(local_stats[device][0]) for device in entries}
    source_colors = {device: covariance_power(epochs, y, classes, 0.5)
                     for device, (epochs, y, group, x, folds) in entries.items()
                     if source_fits[device] is not None}
    for target_index, target in enumerate(DEVICES):
        if target not in entries:
            continue
        epochs, y, group, x, folds = entries[target]
        within = np.full(len(y), -1)
        calibrated = {source: within.copy() for source in DEVICES if source != target}
        _, fold_stats = local_stats[target]
        for fold, test in enumerate(folds):
            if not len(test):
                continue
            model = fit(fold_stats[fold])
            if model is not None:
                within[test] = predict(model, x[test])
            outside = np.setdiff1d(np.arange(len(y)), test, assume_unique=True)
            options = [outside[y[outside] == label] for label in range(classes)]
            if min(map(len, options)) < CALIBRATION_COUNT:
                continue
            rng = np.random.default_rng([61, subject_index, target_index, fold])
            chosen = np.concatenate([rng.choice(options_i, CALIBRATION_COUNT, replace=False)
                                     for options_i in options])
            whitener = covariance_power(epochs[chosen], y[chosen], classes, -0.5)
            for source in calibrated:
                if source in source_colors:
                    transform = source_colors[source] @ whitener
                    aligned = features(task, np.clip(transform @ epochs[test], -150, 150))
                    calibrated[source][test] = predict(source_fits[source], aligned)
        by_arm["WITHIN"][target] = balanced(y, within, classes)
        null_rng = np.random.default_rng([6100, subject_index, target_index])
        null[target] = permuted_scores(task, y, within, group, folds, classes, null_rng)
        for source in DEVICES:
            pair = f"{source}→{target}"
            donor = donor_fits[source]
            if source == target:
                by_arm["X-PER"][target] = (
                    balanced(y, predict(donor, x), classes) if donor is not None else None
                )
                continue
            by_arm["X-BOTH"][pair] = (
                balanced(y, predict(donor, x), classes) if donor is not None else None
            )
            model = source_fits.get(source)
            by_arm["X-DEV"][pair] = (
                balanced(y, predict(model, x), classes) if model is not None else None
            )
            by_arm["X-DEV-CAL"][pair] = balanced(y, calibrated[source], classes)
    return {"arms": by_arm, "PERM": null}


def evaluate(task, data, subjects, gpu, executor):
    classes = len(TASKS[task])
    entries, stats = {}, {}
    for key, (epochs, y, group) in data.items():
        x = features(task, epochs)
        folds = fold_indices(task, y, group)
        full = statistics(x, y, classes, gpu)
        by_fold = []
        for test in folds:
            test_stats = statistics(x[test], y[test], classes, gpu)
            by_fold.append(tuple(a - b for a, b in zip(full, test_stats)))
        stats[key] = (full, by_fold)
        entries[key] = (epochs, y, group, x, folds)
    jobs = []
    for index, subject in enumerate(subjects):
        local, local_stats, donor_fits = {}, {}, {}
        for device in DEVICES:
            key = subject, device
            donor_stats = [stats[other, device][0] for other in subjects
                           if other != subject and (other, device) in stats]
            donor_fits[device] = (
                fit(tuple(np.sum(parts, axis=0) for parts in zip(*donor_stats)))
                if len(donor_stats) == 18 else None
            )
            if key in entries:
                local[device] = entries[key]
                local_stats[device] = stats[key]
        jobs.append((task, index, local, donor_fits, local_stats))
    scores = dict(zip(subjects, executor.map(score_subject, jobs)))
    log(f"{task}: finished scoring {len(scores)} subjects")
    return scores


def interval(values, sample):
    values = np.asarray(values, dtype=float)
    valid = np.isfinite(values)
    count = int(valid.sum())
    if not count:
        return {"mean": None, "ci": None, "n": 0}
    if count != len(values):
        return {"mean": float(values[valid].mean()), "ci": None, "n": count}
    return {"mean": float(values.mean()), "ci": np.quantile(
        values[sample].mean(axis=1), [0.025, 0.975],
    ).tolist(), "n": count}


def summarize(task, scores):
    classes = len(TASKS[task])
    chance = 1 / classes
    n = len(scores)
    rng = np.random.default_rng(61)
    sample = rng.integers(0, n, size=(BOOTSTRAPS, n))
    means, comparisons, ordered, null = {}, {}, {}, []
    for arm in ARMS:
        keys = DEVICES if arm in ("WITHIN", "X-PER") else [f"{a}→{b}" for a, b in PAIRS]
        values = np.array([[score["arms"][arm].get(key) for key in keys]
                           for score in scores.values()], dtype=float)
        means[arm] = values.mean(axis=1)
        ordered[arm] = {key: interval(values[:, i], sample) for i, key in enumerate(keys)}
    for score in scores.values():
        arrays = [score["PERM"].get(device) for device in DEVICES]
        null.append(np.mean(arrays, axis=0) if all(row is not None for row in arrays)
                    else np.full(PERMUTATIONS, np.nan))
    null = np.asarray(null)
    means["PERM"] = null.mean(axis=1)
    summary = {arm: interval(values, sample) for arm, values in means.items()}
    if np.isfinite(null).all():
        # Resample permutations within each sampled subject. Batch to bound RAM.
        distribution = np.empty(BOOTSTRAPS)
        for i in range(0, BOOTSTRAPS, 100):
            members = sample[i:i + 100, :, None]
            draws = rng.integers(0, PERMUTATIONS, size=(len(members), n, PERMUTATIONS))
            distribution[i:i + len(members)] = null[members, draws].mean(axis=(1, 2))
        summary["PERM"]["ci"] = np.quantile(distribution, [0.025, 0.975]).tolist()
    comparisons["H1"] = interval(means["X-DEV"] - means["X-PER"], sample)
    comparisons["X-DEV−WITHIN"] = interval(means["X-DEV"] - means["WITHIN"], sample)
    comparisons["X-PER−WITHIN"] = interval(means["X-PER"] - means["WITHIN"], sample)
    for a, b in (("EM", "BA"), ("LA", "BA"), ("EM", "LA")):
        left, right = f"{a}→{b}", f"{b}→{a}"
        by_subject = [s["arms"]["X-DEV-CAL"] for s in scores.values()]
        diff = (np.array([s.get(left) for s in by_subject], float)
                - np.array([s.get(right) for s in by_subject], float))
        comparisons[f"H2 {left}−{right}"] = interval(diff, sample)
    within_ci, perm_ci = summary["WITHIN"]["ci"], summary["PERM"]["ci"]
    gates = {"WITHIN": within_ci is not None and within_ci[0] > chance,
             "PERM": perm_ci is not None and perm_ci[0] <= chance <= perm_ci[1],
             "COMPLETE": all(summary[arm]["n"] == n for arm in ARMS)}
    for label, result in comparisons.items():
        if not label.startswith("H"):
            continue
        ci = result["ci"]
        if not all(gates.values()) or ci is None:
            result["判定"] = "不判"
        elif ci[0] > 0 or (label.startswith("H2") and ci[1] < 0):
            result["判定"] = "通過"
        else:
            result["判定"] = "未通過"
    per_subject = {subject: {arm: float(values[i]) if np.isfinite(values[i]) else None
                             for arm, values in means.items()}
                   for i, subject in enumerate(scores)}
    return {"chance": chance, "gates": gates, "overall": summary, "ordered": ordered,
            "comparisons": comparisons, "by_subject": per_subject, "scores": scores}


def fmt(cell):
    mean, ci = cell["mean"], cell["ci"]
    if mean is None:
        return "—"
    if ci is None:
        return f"{mean:.4f}（{cell['n']}人）"
    return f"{mean:.4f} [{ci[0]:.4f}, {ci[1]:.4f}]"


def table(headers, rows):
    return ["| " + " | ".join(headers) + " |",
            "| " + " | ".join(["---"] * len(headers)) + " |",
            *("| " + " | ".join(row) + " |" for row in rows)]


def report(result):
    tasks = result["tasks"]
    lines = ["### exp-61結果（2026-12-13）", "",
             "分數為平衡準確率，區間為受試者bootstrap 95% CI。"
             "EM為EPOC Flex、LA為LiveAmp、BA為BrainAmp。", "",
             *table(["作業", "機率值", *ARMS, "PERM"],
                    [[task, f"{s['chance']:.4f}", *map(fmt, s["overall"].values())]
                     for task, s in tasks.items()]), "",
             *table(["作業", "比較", "配對差值及95% CI", "判定"],
                    [[task, label.replace("H1", "H1 X-DEV−X-PER"), fmt(cell),
                      cell.get("判定", "描述")] for task, s in tasks.items()
                     for label, cell in s["comparisons"].items()]), ""]
    for task, s in tasks.items():
        gates = s["gates"]
        label = "、".join(f"{key}{'通過' if passed else '未通過'}"
                         for key, passed in gates.items())
        explanations = []
        if not gates["COMPLETE"]:
            explanations.append("至少一臂缺少完整19人的有效評分，缺失格與原始試次數見JSON。")
        if not gates["WITHIN"]:
            explanations.append("WITHIN未證實高於機率值，依登記不判H1、H2。")
        if not gates["PERM"]:
            explanations.append("置換對照未取得涵蓋機率值的區間，依登記不判H1、H2。")
        lines.extend([f"#### {task}", "", f"方法檢查為{label}。{''.join(explanations)}", "",
                      *table(["受試者", *ARMS, "PERM"],
                             [[subject, *(f"{v:.4f}" if v is not None else "—"
                                          for v in row.values())]
                              for subject, row in s["by_subject"].items()]), "",
                      *table(["裝置或源→目標", *ARMS],
                             [[key, *(fmt(s["ordered"][arm][key])
                                      if key in s["ordered"][arm] else "—" for arm in ARMS)]
                              for key in [*DEVICES, *(f"{a}→{b}" for a, b in PAIRS)]]), ""])
    lines.extend(["逐受試者的每對裝置分數、試次數和置換分數均見JSON。"
                  "方向差限於這三套鹽水或凝膠裝置在獨立錄製中的結果。", "",
                  "[完整資料與配對分數](../alignment/data/exp61.json) · "
                  "[執行紀錄](../alignment/exp61.log)", ""])
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=min(19, os.cpu_count() or 1))
    args = parser.parse_args()
    SCRATCH.mkdir(parents=True, exist_ok=True)
    io = DiskIO(SCRATCH)
    archive = download(SCRATCH, io)
    raw = extract(archive, SCRATCH, io)
    subjects, files, channels = source_files(raw)
    log(f"{len(subjects)} subjects, {len(channels)} common electrodes: {channels}")
    datasets, audits = preprocess(subjects, files, channels, io)
    from run_exp58 import OpenCLProjection

    log(f"OpenCL FP64 scatter computation; {args.workers} CPU workers; THREADS=1")
    results = {}
    with OpenCLProjection() as gpu, ProcessPoolExecutor(max_workers=args.workers) as executor:
        for task, data in datasets.items():
            results[task] = summarize(task, evaluate(task, data, subjects, gpu, executor))
    result = {"experiment": 61, "release": "10.5281/zenodo.15698441", "archive_md5": MD5,
              "subjects": subjects, "electrodes": channels, "sampling_rate": RATE,
              "class_codes": TASKS, "audit": audits, "tasks": results,
              "disk": {"free_bytes": guard_space(SCRATCH),
                       "data_bytes": archive.stat().st_size
                       + sum(path.stat().st_size for path in raw.rglob("*") if path.is_file())}}
    destination = HERE / "data" / "exp61.json"
    temporary = SCRATCH / "exp61.json.part"
    temporary.write_text(json.dumps(result, ensure_ascii=False, allow_nan=False, indent=2)
                         + "\n", encoding="utf-8")
    shutil.copyfile(temporary, destination)
    temporary.unlink()
    (SCRATCH / "result.md").write_text(report(result), encoding="utf-8")
    for task, row in results.items():
        log(f"{task}: {row['gates']} {row['comparisons']}")
    log(f"Saved {destination}; disk={result['disk']}")


if __name__ == "__main__":
    main()
