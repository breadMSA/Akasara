"""Batch bridge to apps/replay/abf.py for test/abf-cross.test.mjs.

Reads one JSON array of requests on stdin, writes one JSON array of replies.
Each request is {"op": ..., ...}; each reply is {"ok": true, ...} or
{"ok": false, "error": "..."}. Python's own zlib.crc32 is exposed too, so
the CRC-32 that R-9.3 names can be compared against Node's.

Usage: python3 -I abf_bridge.py <dir containing abf.py>
"""

import json
import sys
import zlib

sys.path.insert(0, sys.argv[1])
import abf  # noqa: E402


def handle(r):
    op = r["op"]
    if op == "enc_t1":
        o = r.get("opts", {})
        return {"hex": abf.encode_t1(r["frame"], venc=o.get("venc", "f32"),
                                     session_ord=o.get("sessionOrd", 0),
                                     adapt_ord=o.get("adaptOrd", 0),
                                     schedule_ord=o.get("scheduleOrd", 0),
                                     item_ord=o.get("itemOrd", 0)).hex()}
    if op == "dec_t1":
        d = abf.decode_t1(bytes.fromhex(r["hex"]), channels=r.get("channels"))
        return {"value": d}
    if op == "enc_t0":
        o = r.get("opts", {})
        return {"hex": abf.encode_t0(r["ev"], session_ord=o.get("sessionOrd", 0),
                                     schedule_ord=o.get("scheduleOrd", 0),
                                     item_ord=o.get("itemOrd", 0)).hex()}
    if op == "dec_t0":
        return {"value": abf.decode_t0(bytes.fromhex(r["hex"]))}
    if op == "fixed":
        return {"value": abf._fixed(r["v"], r["max"])}
    if op == "crc32":
        return {"value": zlib.crc32(bytes.fromhex(r["hex"])) & 0xFFFFFFFF}
    raise ValueError(f"unknown op {op}")


def main():
    out = []
    for r in json.load(sys.stdin):
        try:
            res = handle(r)
            res["ok"] = True
        except Exception as e:  # the refusals are the point of some requests
            res = {"ok": False, "error": f"{type(e).__name__}: {e}"}
        out.append(res)
    json.dump(out, sys.stdout)


if __name__ == "__main__":
    main()
