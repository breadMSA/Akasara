"""Run the preregistered image-anchor experiment using only local exp-56 inputs."""

import argparse
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from contextlib import nullcontext
import csv
import ctypes as ct
from datetime import datetime
from itertools import product
import os
from pathlib import Path
import tempfile

os.environ["CPU_FULL"] = "1"

import run_exp56 as base
import numpy as np
from scipy.linalg import cho_factor, cho_solve, cholesky, eigh, solve_triangular, svd

from run_exp55 import EEG_PARTS, MEG_PARTS, concept_means
from run_te2_hub import erp, load


OUT = base.HERE / "data" / "exp58.json"
SCRATCH = Path(tempfile.gettempdir()) / "akasara-exp58"
DIMENSIONS = (120, 240)


class OpenCLProjection:
    """Use the installed NVIDIA driver for batched FP64 image projection."""

    GPU = 1 << 2
    KERNEL_READ_ONLY = 1 << 2
    KERNEL_WRITE_ONLY = 1 << 1
    COPY_HOST_POINTER = 1 << 5
    BLOCKING = 1
    SOURCE = br"""
    #pragma OPENCL EXTENSION cl_khr_fp64 : enable
    #define T 16
    __kernel void project(__global const double *a, __global const double *b,
                          __global double *out, int rows, int width, int k) {
        int x = get_local_id(0), y = get_local_id(1);
        int col = get_global_id(0), row = get_global_id(1);
        __local double l[T][T+1], r[T][T+1];
        double total = 0.;
        for (int left=0; left<width; left+=T) {
            l[y][x] = row < rows && left+x < width ? a[row*width+left+x] : 0.;
            r[y][x] = col < k && left+y < width ? b[(left+y)*k+col] : 0.;
            barrier(CLK_LOCAL_MEM_FENCE);
            #pragma unroll
            for (int i=0; i<T; ++i) total = fma(l[y][i], r[i][x], total);
            barrier(CLK_LOCAL_MEM_FENCE);
        }
        if (row < rows && col < k) out[row*k+col] = total;
    }
    """

    def __init__(self):
        self.cl = ct.WinDLL("OpenCL.dll")
        self.handles = []
        p, i, z, u, q = ct.c_void_p, ct.c_int, ct.c_size_t, ct.c_uint, ct.c_uint64
        pp, pi, pz = ct.POINTER(p), ct.POINTER(i), ct.POINTER(z)
        signatures = {
            "GetPlatformIDs": (i, u, pp, p),
            "GetDeviceIDs": (i, p, q, u, pp, p),
            "CreateContext": (p, p, u, pp, p, p, pi),
            "CreateCommandQueue": (p, p, p, q, pi),
            "CreateProgramWithSource": (p, p, u, ct.POINTER(ct.c_char_p), pz, pi),
            "BuildProgram": (i, p, u, pp, ct.c_char_p, p, p),
            "CreateKernel": (p, p, ct.c_char_p, pi),
            "CreateBuffer": (p, p, q, z, p, pi),
            "SetKernelArg": (i, p, u, z, p),
            "EnqueueWriteBuffer": (i, p, p, u, z, z, p, u, p, p),
            "EnqueueReadBuffer": (i, p, p, u, z, z, p, u, p, p),
            "EnqueueNDRangeKernel": (i, p, p, u, pz, pz, pz, u, p, p),
        }
        for suffix in ("Context", "CommandQueue", "Program", "Kernel", "MemObject"):
            signatures["Release" + suffix] = (i, p)
        for name, (restype, *args) in signatures.items():
            function = getattr(self.cl, "cl" + name)
            function.restype, function.argtypes = restype, args
            setattr(self, name, function)
        platform, device = p(), p()
        try:
            self.check(self.GetPlatformIDs(1, ct.byref(platform), None))
            self.check(self.GetDeviceIDs(platform, self.GPU, 1, ct.byref(device), None))
            self.context = self.create("Context", None, 1, ct.byref(device), None, None)
            self.queue = self.create("CommandQueue", self.context, device, 0)
            source = ct.c_char_p(self.SOURCE)
            program = self.create("ProgramWithSource", self.context, 1, ct.byref(source), None)
            self.check(self.BuildProgram(program, 1, ct.byref(device), None, None, None))
            self.kernel = self.create("Kernel", program, b"project")
        except Exception:
            self.__exit__(None, None, None)
            raise

    @staticmethod
    def check(status):
        if status:
            raise RuntimeError(f"OpenCL operation failed with status {status}")

    def create(self, name, *args):
        err = ct.c_int()
        handle = ct.c_void_p(getattr(self, "Create" + name)(*args, ct.byref(err)))
        self.check(err.value)
        release = {"ProgramWithSource": "Program", "Buffer": "MemObject"}.get(name, name)
        self.handles.append((getattr(self, "Release" + release), handle))
        return handle

    def release_since(self, start):
        while len(self.handles) > start:
            release, handle = self.handles.pop()
            self.check(release(handle))

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.release_since(0)

    def project(self, source, selected, transform, offset):
        width, k = transform.shape
        batch = 512
        transform = np.ascontiguousarray(transform, dtype=np.float64)
        projected = np.empty((len(selected), k))
        checkpoint = len(self.handles)
        try:
            a = self.create("Buffer", self.context, self.KERNEL_READ_ONLY, batch * width * 8, None)
            b = self.create("Buffer", self.context, self.KERNEL_READ_ONLY | self.COPY_HOST_POINTER,
                            transform.nbytes, transform.ctypes.data)
            output = self.create("Buffer", self.context, self.KERNEL_WRITE_ONLY, batch * k * 8, None)
            local = (ct.c_size_t * 2)(16, 16)
            for first in range(0, len(selected), batch):
                raw = np.ascontiguousarray(source[selected[first:first + batch]], dtype=np.float64)
                target = projected[first:first + len(raw)]
                args = (a, b, output, ct.c_int(len(raw)), ct.c_int(width), ct.c_int(k))
                for index, arg in enumerate(args):
                    self.check(self.SetKernelArg(self.kernel, index, ct.sizeof(arg), ct.byref(arg)))
                shape = (ct.c_size_t * 2)(16 * ((k + 15) // 16), 16 * ((len(raw) + 15) // 16))
                self.check(self.EnqueueWriteBuffer(self.queue, a, self.BLOCKING, 0, raw.nbytes,
                                                   raw.ctypes.data, 0, None, None))
                self.check(self.EnqueueNDRangeKernel(self.queue, self.kernel, 2, None, shape, local, 0, None, None))
                self.check(self.EnqueueReadBuffer(self.queue, output, self.BLOCKING, 0, target.nbytes,
                                                  target.ctypes.data, 0, None, None))
                target -= offset
        finally:
            self.release_since(checkpoint)
        return projected


def store_array(path, array):
    staging = path.with_suffix(".part.npy")
    np.save(staging, array)
    staging.replace(path)


def extract_meg(subject, ids, entry):
    import mne

    prefix = SCRATCH / f"MEG-{subject}"
    paths = {feature: prefix.with_suffix(f".{feature}.npy") for feature in ("F1", "F2")}
    labels_path = prefix.with_suffix(".labels.npy")
    if labels_path.exists() and all(path.exists() for path in paths.values()):
        return
    root = base.ROOT / "thingsmeg"
    with (root / Path(base.trial_table(subject)).name).open(newline="", encoding="utf-8") as source:
        trials = list(csv.DictReader(source))
    epochs = mne.read_epochs(root / Path(entry["path"]).name, preload=False, verbose="ERROR")
    picks = mne.pick_types(epochs.info, meg=True, exclude=[])
    assert len(picks) in (271, 272)
    assert len(epochs) == len(trials) and np.array_equal(epochs.selection, np.arange(len(trials)))
    if epochs.metadata is not None:
        for column in ("trial_type", "image_path", "things_category_nr", "session_nr", "run_nr"):
            if column in epochs.metadata:
                convert = int if column.endswith("_nr") else str
                actual = [convert(v) if v == v else None for v in epochs.metadata[column]]
                expected = [convert(r[column]) if r[column] not in ("", "NaN", "n/a") else None
                            for r in trials]
                assert actual == expected, (subject, column)
    selected = [i for i, trial in enumerate(trials) if trial["trial_type"] in MEG_PARTS]
    assert np.array_equal(epochs.events[selected, 2],
                          [int(trials[i]["things_image_nr"]) for i in selected])
    by_id = {label: index for index, label in enumerate(ids)}
    image_trials = defaultdict(list)
    for index in selected:
        trial = trials[index]
        image_trials[Path(trial["image_path"]).name].append(index)
    ordered = []
    for name, indices in image_trials.items():
        labels = {by_id[int(trials[i]["things_category_nr"])] for i in indices}
        assert len(labels) == 1, name
        ordered.append((labels.pop(), name, indices))
    ordered.sort()
    labels = np.array([label for label, _, _ in ordered])
    counts = np.bincount(labels, minlength=len(ids))
    assert (counts > 0).all()
    row_by_trial = {index: row for row, (_, _, indices) in enumerate(ordered) for index in indices}

    # Apply the same linear edge-padded resampler and window as exp-56.
    response = mne.filter.resample(np.eye(len(epochs.times)), up=100, down=epochs.info["sfreq"],
                                   npad="auto", pad="edge", verbose="ERROR")
    times = epochs.times[0] + np.arange(response.shape[-1]) / 100
    first, stop = np.searchsorted(times, [-1e-9, 0.8 - 1e-9])
    assert stop - first == 80 and np.isclose(times[first], 0.0)
    waveform = response[:, first:stop]
    widths = {"F1": len(picks) * 80, "F2": len(picks) * 20}
    stages = {key: path.with_suffix(".part.npy") for key, path in paths.items()}
    full = np.lib.format.open_memmap(stages["F1"], mode="w+", dtype=np.float64,
                                   shape=(len(labels), widths["F1"]))
    repeated = {}
    for start in range(0, len(selected), 256):
        indices = np.array(selected[start:start + 256])
        block = epochs.get_data(picks=picks, item=indices, verbose="ERROR")
        vectors = (block @ waveform).reshape(len(indices), -1)
        for index, vector in zip(indices, vectors, strict=True):
            row = row_by_trial[index]
            if len(ordered[row][2]) == 1:
                full[row] = vector
            elif row in repeated:
                repeated[row] += vector
            else:
                repeated[row] = vector.copy()
    for row, total in repeated.items():
        full[row] = total / len(ordered[row][2])
    del repeated

    reduced = np.lib.format.open_memmap(stages["F2"], mode="w+", dtype=np.float64,
                                      shape=(len(labels), widths["F2"]))
    starts = np.r_[0, np.cumsum(counts)]
    means = np.empty((len(ids), widths["F1"]))
    for i, (left, right) in enumerate(zip(starts[:-1], starts[1:], strict=True)):
        rows = full[left:right]
        means[i] = rows.mean(axis=0)
        reduced[left:right] = rows.reshape(len(rows), len(picks), 20, 4).mean(axis=-1).reshape(len(rows), -1)
    del rows
    cached = np.load(base.ROOT / "features" / f"MEG-{subject}-F1.npy", mmap_mode="r")
    np.testing.assert_allclose(means, cached, rtol=1e-11, atol=np.max(np.abs(cached)) * 1e-14)
    full.flush()
    reduced.flush()
    del full, reduced
    for feature, stage in stages.items():
        stage.replace(paths[feature])
    store_array(labels_path, labels)
    print(f"MEG-{subject}: {len(selected)} trials, {len(labels)} images, "
          f"{counts.min()}–{counts.max()} per concept; verified against exp-56 F1", flush=True)


def extract_eeg(ids):
    root = base.ROOT
    metadata = np.load(root / "metadata-eeg" / "image_metadata.npy", allow_pickle=True).item()
    concepts = [int(label.split("_", 1)[0]) for part in EEG_PARTS
                for label in metadata[f"{part}_img_concepts_THINGS"]]
    names = [Path(name).name for part in EEG_PARTS for name in metadata[f"{part}_img_files"]]
    assert len(concepts) == len(names) == len(set(names))
    by_id = {label: index for index, label in enumerate(ids)}
    labels = np.array([by_id.get(label, -1) for label in concepts])
    shared = labels >= 0
    with np.load(root / "features" / "eeg.npz") as cached:
        for subject, response in load(base.HERE / "data" / "thingseeg2"):
            key = f"EEG-{subject}"
            path = SCRATCH / f"{key}.npy"
            if path.exists():
                continue
            source = root / "thingseeg2-training" / f"{subject}_training.npy"
            data = np.load(source, allow_pickle=True).item()["preprocessed_eeg_data"]
            assert data.shape == (16540, 4, 17, 100) and response.shape == (200, 17, 100)
            images = np.concatenate([erp(block.mean(axis=1, dtype=np.float64))
                                     for block in np.array_split(data, 32)] + [erp(response)])
            del data
            np.testing.assert_array_equal(concept_means(images, concepts, ids), cached[key])
            store_array(path, images[shared])
            print(f"{key}: {shared.sum()} images; verified against exp-56 ERP", flush=True)
    assert (np.bincount(labels[shared], minlength=len(ids)) > 0).all()
    store_array(SCRATCH / "EEG.labels.npy", labels[shared])


def extract(workers):
    SCRATCH.mkdir(exist_ok=True)
    reference = base.read_result(base.BASELINE)
    base.verify_downloads(base.ROOT, reference)
    stage = reference["stage_0"]
    ids = stage["shared_concept_ids"]
    entries = {Path(entry["path"]).name: entry for entry in stage["sources"]["meg_fif_parts"]}
    with ProcessPoolExecutor(max_workers=min(5, workers)) as pool:
        jobs = [pool.submit(extract_meg, subject, ids, entries[f"preprocessed_P{subject}-epo.fif"])
                for subject in base.SUBJECTS]
        jobs.append(pool.submit(extract_eeg, ids))
        for job in base.as_completed(jobs):
            job.result()


def concept_features():
    eeg, meg = base.load_features(base.ROOT, ("F1",))
    return eeg | meg["F1"]


def pca_basis(train, k):
    """Recover the same standardized PCA basis used by exp-56."""
    mean, scale = train.mean(0), train.std(0) + 1e-9
    standardized = (train - mean) / scale
    if train.shape[1] > train.shape[0]:
        n = len(train)
        values, vectors = eigh(standardized @ standardized.T, subset_by_index=(n - k, n - 1))
        if values[0] > 0:
            basis = (standardized.T @ vectors[:, ::-1]) / np.sqrt(values[::-1])
            return mean, scale, basis, standardized @ basis
    _, _, vectors = np.linalg.svd(standardized, full_matrices=False)
    basis = vectors[:k].T
    return mean, scale, basis, standardized @ basis


def reduce_fold(features, feature, fit, valid, k, use_images, projector=None):
    reduced, images = {}, {}
    positions = np.full(len(next(iter(features.values()))), -1)
    positions[fit] = np.arange(len(fit))
    assert (positions[valid] == -1).all()
    for subject, rows in features.items():
        meg = subject.startswith("MEG-")
        train, test = rows[fit], rows[valid]
        if meg and feature == "F2":
            train = train.reshape(len(train), -1, 20, 4).mean(-1).reshape(len(train), -1)
            test = test.reshape(len(test), -1, 20, 4).mean(-1).reshape(len(test), -1)
        mean, scale, basis, train = pca_basis(train, k)
        reduced[subject] = train, ((test - mean) / scale) @ basis
        if use_images:
            prefix = subject if meg else "EEG"
            labels = positions[np.load(SCRATCH / f"{prefix}.labels.npy")]
            selected = np.flatnonzero(labels >= 0)
            path = SCRATCH / (f"{subject}.{feature}.npy" if meg else f"{subject}.npy")
            source = np.load(path, mmap_mode="r")
            transform = basis / scale[:, None]
            offset = mean @ transform
            if meg and projector is not None:
                projected = projector.project(source, selected, transform, offset)
            else:
                projected = np.empty((len(selected), k))
                for first in range(0, len(selected), 512):
                    indices = selected[first:first + 512]
                    projected[first:first + len(indices)] = source[indices] @ transform - offset
            images[subject] = projected, labels[selected]
    return reduced, images


def normalize_images(images, k):
    return {subject: (base._l2_normalize(rows[:, :k]), labels)
            for subject, (rows, labels) in images.items()}


class ImageEegHubs:
    """Fit exp-56 SRM on shared EEG image rows, then average each concept."""

    def __init__(self, images, split, n_concepts, k):
        self.subjects = [subject for subject in images if subject.startswith("EEG-")]
        self.k = k
        labels = images[self.subjects[0]][1]
        assert all(np.array_equal(images[subject][1], labels) for subject in self.subjects)
        source = np.concatenate([images[subject][0] for subject in self.subjects], axis=1)
        self.gram = source.T @ source
        self.means = np.zeros((n_concepts, source.shape[1]))
        np.add.at(self.means, labels, source)
        self.means /= np.bincount(labels, minlength=n_concepts)[:, None]
        rng = np.random.default_rng(split)
        initial = np.linalg.qr(rng.standard_normal((len(labels), k)))[0]
        self.initial_cross = source.T @ initial

    def fit(self, donors):
        k = self.k
        columns = np.concatenate([np.arange(i * k, (i + 1) * k)
                                  for i in map(self.subjects.index, donors)])
        gram = self.gram[np.ix_(columns, columns)]
        cross = self.initial_cross[columns]
        # Every post-initial SRM iterate is X @ weights. Its QR uses the
        # smaller weights.T @ (X.T @ X) @ weights. The sign convention
        # is immaterial because SRM, ridge and retrieval are rotation invariant.
        weights = np.empty_like(cross)
        for _ in range(30):
            for left in range(0, len(columns), k):
                block = slice(left, left + k)
                u, _, vt = svd(cross[block], full_matrices=False, check_finite=False)
                weights[block] = u @ vt
            numerator = gram @ weights
            right = cholesky(weights.T @ numerator, check_finite=False)
            cross = solve_triangular(right.T, numerator.T, lower=True, check_finite=False).T
        return solve_triangular(right.T, (self.means[:, columns] @ weights).T,
                                lower=True, check_finite=False).T


def ridge_operator(rows, test, labels, n_concepts, alpha):
    gram = rows.T @ rows + alpha * np.eye(rows.shape[1])
    # X.T @ Y_image equals sums.T @ Y_concept.
    sums = np.zeros((n_concepts, rows.shape[1]))
    np.add.at(sums, labels, rows)
    factor = cho_factor(gram, check_finite=False)
    return cho_solve(factor, test.T, check_finite=False).T @ sums.T


class Encoder:
    def __init__(self, reduced, images, split, k):
        self.reduced = reduced
        self.images = images
        self.split = split
        self.k = k
        self.n_concepts = len(next(iter(reduced.values()))[0])
        self.permutation = np.random.default_rng(1000 + split).permutation(self.n_concepts)
        self.image_eeg = ImageEegHubs(images, split, self.n_concepts, k) if images else None
        self.hubs = {}

    def evaluate(self, alpha, arms, fraction=1.0, one_image=False):
        count = int(self.n_concepts * fraction)
        operators, encoded = {}, {}

        def encode(donors, subject, shuffled):
            key = tuple(donors)
            if key not in self.hubs:
                if self.image_eeg is not None and key[0].startswith("EEG-"):
                    self.hubs[key] = self.image_eeg.fit(key)
                else:
                    self.hubs[key] = base.det_srm([self.reduced[donor][0] for donor in key],
                                                  self.k, seed=self.split)[1]
            cache_key = key, subject, shuffled
            if cache_key not in encoded:
                train, test = self.reduced[subject]
                anchors = self.hubs[key][self.permutation] if shuffled else self.hubs[key]
                if subject.startswith("MEG-"):
                    if subject not in operators:
                        if self.images:
                            rows, labels = self.images[subject]
                            selected = np.flatnonzero(labels < count)
                            if one_image:
                                _, first = np.unique(labels[selected], return_index=True)
                                selected = selected[first]
                            train, labels = rows[selected], labels[selected]
                        else:
                            train, labels = train[:count], np.arange(count)
                        operators[subject] = ridge_operator(train, test, labels, self.n_concepts, alpha)
                    encoded[cache_key] = operators[subject] @ anchors
                else:
                    encoded[cache_key] = test @ base.linear_map(train, anchors, ridge=alpha)
            return encoded[cache_key]

        return base.score_hubs(self.reduced, encode, arms=arms)


def smoke(reference, order):
    chosen = reference["selection"][0]["chosen"]
    test, fit = order[:base.TEST_ROWS], order[base.TEST_ROWS:]
    k = chosen["k"]
    reduced, images = reduce_fold(concept_features(), chosen["feature"], fit, test, k, use_images=False)
    encoder = Encoder(base.normalize_dimensions(reduced, k), images, 0, k)
    scores = encoder.evaluate(chosen["alpha"], base.ARMS)
    expected = reference["stage_b"]["splits"][0]
    assert expected["test_indices"] == test.tolist()
    assert scores == expected["scores"], "Concept-row exp-58 must reproduce all exp-56 pair scores"
    print(f"Smoke passed: all {len(scores)} exp-56 split 1 ordered pair scores reproduced", flush=True)
    base.write_result(OUT, "smoke", {"passed": True, "chosen": chosen, "pairs": len(scores),
                                    "scores": scores, "test_indices": test.tolist()})


def select(split, order, frozen):
    feature = frozen["chosen"]["feature"]
    assert feature in ("F1", "F2") and frozen["chosen"]["map"] == "ridge"
    path = SCRATCH / f"selection-{split + 1}.json"
    if cached := base.read_result(path).get("selection"):
        return cached
    totals = {key: [] for key in product(DIMENSIONS, base.ALPHAS)}
    features = concept_features()
    for fold, (fit, valid) in enumerate(base.inner_folds(order), 1):
        assert frozen["folds"][fold - 1] == {"fit": fit.tolist(), "validation": valid.tolist()}
        reduced, images = reduce_fold(features, feature, fit, valid, max(DIMENSIONS), use_images=True)
        for k in DIMENSIONS:
            encoder = Encoder(base.normalize_dimensions(reduced, k), normalize_images(images, k), split, k)
            for alpha in base.ALPHAS:
                scores = encoder.evaluate(alpha, base.SELECTION_ARMS)
                queries = base.per_subject([{"scores": scores}])
                totals[k, alpha].append([float(np.mean(list(queries[arm].values())))
                                          for arm in base.SELECTION_ARMS])
        print(f"Split {split + 1}: inner fold {fold}/{base.FOLDS} complete", flush=True)
    candidates = [{"feature": feature, "k": k, "map": "ridge", "alpha": alpha,
                   "inner_by_fold": rows, "inner_p1": float(np.mean(rows))}
                  for (k, alpha), rows in totals.items()]
    chosen = max(candidates, key=lambda row: round(row["inner_p1"], 12))
    result = {"split": split, "chosen": chosen, "candidates": candidates, "folds": frozen["folds"]}
    base.write_result(path, "selection", result)
    print(f"Split {split + 1}: {feature}, k={chosen['k']}, ridge alpha={chosen['alpha']}, "
          f"inner P@1={chosen['inner_p1']:.6f}", flush=True)
    return result


def assess(split, order, chosen, use_gpu=False):
    path = SCRATCH / f"assessment-{split + 1}.json"
    if cached := base.read_result(path).get("assessment"):
        assert cached["chosen"] == chosen
        return cached
    test, fit = order[:base.TEST_ROWS], order[base.TEST_ROWS:]
    k, feature, alpha = (chosen[key] for key in ("k", "feature", "alpha"))
    with OpenCLProjection() if use_gpu else nullcontext() as projector:
        reduced, images = reduce_fold(concept_features(), feature, fit, test, k,
                                      use_images=True, projector=projector)
    encoder = Encoder(base.normalize_dimensions(reduced, k), normalize_images(images, k), split, k)
    scores = encoder.evaluate(alpha, base.ARMS)
    result = {"split": split, "chosen": chosen, "test_indices": test.tolist(), "scores": scores,
              "meg_image_projection": "OpenCL FP64" if use_gpu else "CPU FP64"}
    if split == 0:
        curve = []
        for fraction, one in product(base.LEVELS, (True, False)):
            count = int(fraction * len(fit))
            rows = encoder.evaluate(alpha, ("X-EH",), fraction=fraction, one_image=one)
            if fraction == 1 and not one:
                assert rows == [score for score in scores if score["arm"] == "X-EH"]
            curve.append({"fraction": fraction, "concepts": count, "images": "one" if one else "all",
                          "rows_by_meg": {subject: count if one else int((labels < count).sum())
                                          for subject, (_, labels) in images.items()
                                          if subject.startswith("MEG-")},
                          **base.summary([{"scores": rows}])["arms"]["X-EH"]})
        result["calibration"] = curve
    base.write_result(path, "assessment", result)
    print(f"Split {split + 1}: scored outer test ({len(scores)} ordered arm pairs; "
          f"MEG image projection {result['meg_image_projection']})", flush=True)
    return result


def run(workers, stage, gpu_splits):
    reference = base.read_result(base.OUT)
    rng = np.random.default_rng(0)
    orders = [rng.permutation(reference["stage_0"]["concepts"]) for _ in range(base.SPLITS)]
    for order, split in zip(orders, reference["stage_b"]["splits"], strict=True):
        assert order[:base.TEST_ROWS].tolist() == split["test_indices"]
    if stage in ("all", "smoke"):
        smoke(reference, orders[0])
    if stage in ("all", "extract"):
        extract(workers)
    if stage not in ("all", "score", "assess"):
        return
    assert base.read_result(OUT).get("smoke", {}).get("passed"), "Run the concept-row smoke first"
    with ProcessPoolExecutor(max_workers=workers) as pool:
        if stage == "assess":
            selections = base.read_result(OUT)["selection"]
            assert len(selections) == base.SPLITS
        else:
            jobs = [pool.submit(select, i, order, frozen)
                    for i, (order, frozen) in enumerate(zip(orders, reference["selection"], strict=True))]
            selections = [job.result() for job in jobs]
            base.write_result(OUT, "selection", selections)
        gpu = {row["split"] for row in selections if row["chosen"]["feature"] == "F1"}
        gpu = set(sorted(gpu)[:gpu_splits])
        jobs = [pool.submit(assess, i, order, selection["chosen"], i in gpu)
                for i, (order, selection) in enumerate(zip(orders, selections, strict=True))]
        splits = [job.result() for job in jobs]
    stats = base.summarize(splits, {"stage_a": {"splits": reference["stage_b"]["splits"]},
                                   "stage_b": reference["stage_b"]["statistics"]})
    base.write_result(OUT, "stage_b", {"date": datetime.now().date().isoformat(),
                                       "splits": splits, "statistics": stats,
                                       "workers": workers, "threads": 1, "inner_folds": base.FOLDS,
                                       "test_rows": base.TEST_ROWS})
    print(f"X-EH {base.format_stat(stats['arms']['X-EH'])}; H1 {base.format_stat(stats['h1'])}; "
          f"H2 {base.format_stat(stats['h2'], 'ratio')}; perm {base.format_stat(stats['arms']['perm'])}",
          flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=("all", "smoke", "extract", "score", "assess"),
                        default="all", nargs="?")
    parser.add_argument("--workers", type=int, choices=range(1, 17), default=10)
    parser.add_argument("--gpu-splits", type=int, choices=range(0, 11), default=0,
                        help="number of F1 outer splits to project on the installed OpenCL GPU")
    options = parser.parse_args()
    run(options.workers, options.stage, options.gpu_splits)
