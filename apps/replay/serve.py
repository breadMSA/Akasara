#!/usr/bin/env python3
"""§10.3 loopback WebSocket binding for the replay producer.

The descriptor `replay.py` writes declares a `ws://localhost:<port>` transport.
A declared transport that nothing serves is a false claim, and R-4.4 exists to
stop exactly that — so this is the thing that makes the claim true.

Hand-rolled RFC6455, no dependencies. That is not minimalism for its own sake:
the browser gate's `bridge.mjs` is a second hand-rolled implementation of the
same section in a different language, and the two agreeing is evidence about
the spec text rather than about a shared library.

Binds 127.0.0.1 only (R-10.5: the listener MUST bind to loopback only).

    python serve.py --capture out/db5-s1
    python serve.py --capture out/db5-s1 --measure     # throughput, no client
"""

import argparse
import base64
import hashlib
from pathlib import Path
import json
import os
import socket
import struct
import threading
import time

import abf

GUID = b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
OP_TEXT, OP_BINARY, OP_CLOSE, OP_PING, OP_PONG = 0x1, 0x2, 0x8, 0x9, 0xA


# ------------------------------------------------------------------ framing
def encode(payload, opcode=OP_TEXT):
    """Server -> client frame. Servers never mask (RFC6455 §5.1)."""
    if isinstance(payload, str):
        payload = payload.encode("utf-8")
    n = len(payload)
    head = bytes([0x80 | opcode])
    if n < 126:
        head += bytes([n])
    elif n < (1 << 16):
        head += bytes([126]) + struct.pack(">H", n)
    else:
        head += bytes([127]) + struct.pack(">Q", n)
    return head + payload


def read_exactly(sock, n):
    buf = b""
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("peer closed mid-frame")
        buf += chunk
    return buf


def decode(sock):
    """Client -> server frame. Returns (opcode, payload); client frames are
    always masked and an unmasked one is a protocol error, not a warning."""
    b0, b1 = read_exactly(sock, 2)
    opcode = b0 & 0x0F
    masked = bool(b1 & 0x80)
    n = b1 & 0x7F
    if n == 126:
        n = struct.unpack(">H", read_exactly(sock, 2))[0]
    elif n == 127:
        n = struct.unpack(">Q", read_exactly(sock, 8))[0]
    if not masked:
        raise ConnectionError("client frame is not masked")
    key = read_exactly(sock, 4)
    data = bytearray(read_exactly(sock, n))
    for i in range(n):
        data[i] ^= key[i % 4]
    return opcode, bytes(data)


def handshake(sock, allowed_origins=()):
    req = b""
    while b"\r\n\r\n" not in req:
        chunk = sock.recv(4096)
        if not chunk:
            return False
        req += chunk
    headers = {}
    for line in req.split(b"\r\n")[1:]:
        name, colon, value = line.partition(b":")
        if colon:
            headers[name.lower()] = value.strip()
    origin = headers.get(b"origin")
    if origin is not None and origin not in allowed_origins:
        sock.sendall(b"HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")
        return False
    key = headers.get(b"sec-websocket-key")
    if not key:
        sock.sendall(b"HTTP/1.1 400 Bad Request\r\n\r\n")
        return False
    accept = base64.b64encode(hashlib.sha1(key + GUID).digest())
    sock.sendall(
        b"HTTP/1.1 101 Switching Protocols\r\n"
        b"Upgrade: websocket\r\nConnection: Upgrade\r\n"
        b"Sec-WebSocket-Accept: " + accept + b"\r\n\r\n")
    return True


def write_manifest(directory, record_count, complete=True):
    directory = Path(directory)
    manifest = {"record_count": record_count, "complete": complete,
                "sha256": archive_digests(directory)}
    (directory / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


def archive_digests(directory):
    digests = {}
    for name in ("capability.json", "frames.jsonl"):
        with (directory / name).open("rb") as stream:
            digests[name] = hashlib.file_digest(stream, "sha256").hexdigest()
    return digests


def read_archive(path):
    directory = Path(path)
    with (directory / "capability.json").open(encoding="utf-8") as stream:
        capability = json.load(stream)
    frames = []
    record_count = 0
    with (directory / "frames.jsonl").open(encoding="utf-8") as stream:
        for line in stream:
            if line.strip():
                record = json.loads(line)
                record_count += 1
                if record.get("tier") not in {"t2", "t3"}:
                    frames.append(record)
    if capability.get("ase_version") == "0.2":
        manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
        if (manifest.get("sha256") != archive_digests(directory)
                or manifest.get("record_count") != record_count
                or type(manifest.get("complete")) is not bool
                or manifest["complete"] != capability.get("capture_complete")):
            raise ValueError("JSON archive members, record count or completeness disagree with the manifest")
    return capability, frames


def session_announce(ordinal, session_id, state):
    def utf8(value):
        data = value.encode("utf-8")
        return struct.pack("<H", len(data)) + data

    header = struct.pack("<BBBBHHIIQ", abf.TYPE_SESSION, 0, 0, 0, 0, 0, 0, ordinal, 0)
    adaptation = struct.pack("<H", int(state is not None))
    if state is not None:
        adaptation += struct.pack("<H", 0) + utf8(state)
    return header + utf8(session_id) + adaptation + b"\0" * 4


# ------------------------------------------------------------------- source
class Capture:
    def __init__(self, path):
        self.capability, self.frames = read_archive(path)
        if self.capability.get("ase_version") == "0.2":
            for tier in ("t2", "t3"):
                if tier in self.capability["tiers"]:
                    self.capability["tiers"].remove(tier)
                    self.capability["profiles"].remove(f"ase.{tier}")
                    del self.capability[tier]
        st = os.path.join(path, "selftest.json")
        self.selftest = None
        if os.path.exists(st):
            with open(st, encoding="utf-8") as fh:
                self.selftest = json.load(fh)
        self.configure()

    def configure(self):
        self.encoding = next((t.get("live_encoding", "json")
                              for t in self.capability.get("transport", [])
                              if t["uri"].startswith("ws:")), "json")
        self.t0 = time.perf_counter_ns()

    def iter_records(self):
        return iter(self.frames)

    def wire_frames(self):
        ordinals = {}
        for frame in self.iter_records():
            if self.encoding == "abf":
                session = frame["session_id"]
                if session not in ordinals:
                    ordinals[session] = len(ordinals)
                    yield None, encode(session_announce(
                        ordinals[session], session, frame.get("adapt_state")), OP_BINARY)
                yield frame, encode(abf.encode_t1(frame, session_ord=ordinals[session]), OP_BINARY)
            else:
                yield frame, encode(json.dumps(frame, ensure_ascii=False))

    @property
    def stride_s(self):
        return self.capability["t1"]["stride_ms"] / 1000.0

    def mono_ns(self):
        # perf_counter_ns, not monotonic_ns: on Windows monotonic_ns ticks every
        # ~15.6 ms, so a time_echo answered within one tick of t0 read 0.
        return time.perf_counter_ns() - self.t0

    def control(self, msg):
        """§10.4. Only the commands this source can honestly answer; an
        unknown or inapplicable command is refused with a reason rather than
        silently ignored."""
        cmd = msg.get("cmd")
        if cmd == "status":
            cur = self.frames[0]["session_id"] if self.frames else None
            return {"cmd": "status", "don_count": self.capability.get("don_count"),
                    "session_id": cur, "tier": "t1", "encoding": self.encoding}
        if cmd == "selftest":
            if self.selftest is None:
                return {"cmd": "selftest", "error": "no self-test output in this capture"}
            return {"cmd": "selftest", "input": "ase.selftest.v1", "values": self.selftest}
        if cmd == "time_echo":
            return {"cmd": "time_echo", "token": msg.get("token"),
                    "t_mono_ns": self.mono_ns()}
        if cmd in ("set_tier", "set_encoding", "set_adaptive"):
            return {"cmd": cmd, "error":
                    "a replay exports one tier in one encoding and is never adaptive"}
        return {"error": f"unknown command {cmd!r}"}


def serve_client(conn, cap, rate_limited=True):
    conn.sendall(encode(json.dumps(cap.capability, ensure_ascii=False)))

    stop = threading.Event()
    lock = threading.Lock()
    state = {"next_seq": 0, "session_id": None}

    def send(message):
        with lock:
            conn.sendall(message)

    def reply_for(msg):
        response = cap.control(msg)
        if cap.capability.get("ase_version") != "0.2":
            return response
        cmd = msg.get("cmd")
        response["id"] = msg.get("id")
        selection = {
            "tier": "t1", "encoding": cap.encoding,
            "adaptive": bool(cap.capability["t1"].get("adaptive")),
            "t0_subscribed": False, "first_seq": state["next_seq"],
        }
        accepted = {
            "set_tier": msg.get("tier") == "t1",
            "set_encoding": msg.get("venc") == "f32" and cap.encoding == "abf",
            "set_adaptive": msg.get("on") is selection["adaptive"],
            "subscribe_t0": msg.get("on") is False,
        }
        if cmd in accepted:
            return {"id": msg.get("id"), "cmd": cmd, **(selection if accepted[cmd] else
                    {"error_code": "unsupported-selection"})}
        if cmd == "status":
            response.update(selection)
            if state["session_id"] is not None:
                response["session_id"] = state["session_id"]
        if "error" in response:
            response["error_code"] = "unavailable" if cmd == "selftest" else "unknown-command"
        return response

    def reader():
        try:
            while not stop.is_set():
                op, data = decode(conn)
                if op == OP_CLOSE:
                    break
                if op == OP_PING:
                    send(encode(data, OP_PONG))
                elif op == OP_TEXT:
                    try:
                        msg = json.loads(data.decode("utf-8"))
                    except ValueError:
                        continue
                    if isinstance(msg, dict):
                        send(encode(json.dumps(reply_for(msg))))
        except (ConnectionError, OSError):
            pass
        finally:
            stop.set()

    threading.Thread(target=reader, daemon=True).start()

    sent = 0
    start = time.perf_counter()
    for frame, packet in cap.wire_frames():
        if stop.is_set():
            break
        with lock:
            conn.sendall(packet)
            if frame is not None:
                state.update(next_seq=frame["seq"] + 1, session_id=frame["session_id"])
        if frame is None:
            continue
        sent += 1
        if rate_limited:
            # R-7.2 is about the live rate: pace at the declared stride so the
            # socket carries what a device would actually put on it.
            target = start + sent * cap.stride_s
            delay = target - time.perf_counter()
            if delay > 0:
                time.sleep(delay)
    stop.set()
    return sent


def measure(cap, seconds=3.0):
    """Throughput of the framing path alone, so the declared
    max_sustained_kbps has a measurement behind it."""
    from itertools import islice

    payloads = [packet for _, packet in islice(cap.wire_frames(), 200)]
    if not payloads:
        raise SystemExit("capture has no frames")
    tx, rx = socket.socketpair()
    drained = threading.Event()

    def drain():
        try:
            while not drained.is_set():
                if not rx.recv(1 << 20):
                    break
        except OSError:
            pass

    threading.Thread(target=drain, daemon=True).start()

    total, n = 0, 0
    t0 = time.perf_counter()
    try:
        while time.perf_counter() - t0 < seconds:
            p = payloads[n % len(payloads)]
            tx.sendall(p)
            total += len(p)
            n += 1
    except OSError:
        pass
    dt = time.perf_counter() - t0
    drained.set()
    tx.close()
    rx.close()
    kbps = total * 8 / dt / 1000
    per_frame = total / max(n, 1)
    live_kbps = per_frame * 8 * (1 / cap.stride_s) / 1000
    print(f"loopback socket sustained {kbps:,.0f} kbps "
          f"({n:,} frames in {dt:.1f} s, {per_frame:.0f} B/frame)")
    print(f"live rate needs {live_kbps:.0f} kbps at {1/cap.stride_s:.0f} Hz "
          f"— headroom {kbps/live_kbps:.0f}x")
    return kbps


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--capture", required=True, help="directory written by replay.py")
    ap.add_argument("--port", type=int)
    ap.add_argument("--origin", action="append", default=[], help="allow this WebSocket Origin")
    ap.add_argument("--measure", action="store_true",
                    help="measure framing throughput and exit, no listener")
    ap.add_argument("--once", action="store_true", help="serve one client then exit")
    args = ap.parse_args()

    cap = Capture(args.capture)
    if args.measure:
        measure(cap)
        return

    from urllib.parse import urlsplit

    declared = next((urlsplit(t["uri"]).port for t in cap.capability["transport"]
                     if t["uri"].startswith("ws:")), None)
    port = args.port if args.port is not None else (declared or 8765)
    if cap.capability.get("ase_version") == "0.2" and port != declared:
        ap.error("port differs from the capability's declared WebSocket port")
    allowed_origins = {origin.encode("utf-8") for origin in args.origin}
    listen(cap, port, allowed_origins, once=args.once)


def listen(cap, port, allowed_origins=(), once=False, rate_limited=True):
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("127.0.0.1", port))          # loopback only, per R-10.5
    srv.listen(1)
    print(f"ASE §10.3 loopback source on ws://localhost:{port} "
          f"— {cap.capability['t1']['dim']}-dim, "
          f"{1/cap.stride_s:.0f} Hz")
    try:
        while True:
            conn, _ = srv.accept()
            try:
                if handshake(conn, allowed_origins):
                    sent = serve_client(conn, cap, rate_limited=rate_limited)
                    print(f"client done, {sent} frames sent")
            except (ConnectionError, OSError):
                pass
            finally:
                conn.close()
            if once:
                break
    except KeyboardInterrupt:
        pass
    finally:
        srv.close()


if __name__ == "__main__":
    main()
