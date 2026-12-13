"""Serve Dhafra Guard locally with no-cache headers and a shared state service (standard library only).

Usage:  python scripts/serve.py [port] [--lan]      (default port 8080)
Then open http://localhost:8080 (command centre), /field.html (field app),
/wall.html (operations wall) and /twin.html (digital twin).

Shared state: every page on every device that opens this server reads and
writes one copy of the scenario through /api/state, so a phone and a laptop
see the same cases. Use --lan to listen on the local network (phones on the
same Wi-Fi then open http://<this computer's IP>:<port>/field.html).
The state lives in memory: restarting the server starts from whatever the
first device sends, or from the fixture after a reset.
"""
import functools
import ipaddress
import http.server
import json
import os
import pathlib
import sys
import threading

ROOT = pathlib.Path(__file__).resolve().parent.parent
MAX_BODY = 24 * 1024 * 1024  # photos travel inside the state as data URLs (900 KB each at most)
POLL_SECONDS = 25


class SharedState:
    """One scenario state with a revision number and long-poll waiting."""

    def __init__(self):
        self.rev = 0
        self.body = None  # JSON text of the state, or None before the first write
        self.cond = threading.Condition()

    def snapshot(self):
        with self.cond:
            return self.rev, self.body

    def write(self, base_rev, body, force=False):
        with self.cond:
            if not force and self.body is not None and base_rev != self.rev:
                return False, self.rev, self.body
            self.rev += 1
            self.body = body
            self.cond.notify_all()
            return True, self.rev, None

    def wait_newer(self, since, timeout):
        with self.cond:
            self.cond.wait_for(lambda: self.rev > since, timeout=timeout)
            return self.rev, self.body


STATE = SharedState()


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript"}

    timeout = 30  # a client that stops sending mid-request frees its thread

    def _host_ok(self):
        """Refuse names other than localhost or an IP literal (blocks DNS-rebinding pages)."""
        host = (self.headers.get("Host") or "").strip()
        name = host[1:].split("]")[0] if host.startswith("[") else host.rsplit(":", 1)[0] if host.count(":") == 1 else host
        if name in ("localhost", "") or name.endswith(".localhost"):
            return True
        try:
            ipaddress.ip_address(name)
            return True
        except ValueError:
            return False

    def _hidden(self):
        path = self.path.split("?", 1)[0]
        return any(part.startswith(".") for part in path.split("/") if part)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Accept-Ranges", "bytes")
        super().end_headers()

    def send_head(self):
        # Byte ranges so videos can seek (browsers ask for ranges on <video>).
        rng = self.headers.get("Range")
        if not rng or not rng.startswith("bytes="):
            return super().send_head()
        path = self.translate_path(self.path)
        if not os.path.isfile(path):
            return super().send_head()
        size = os.path.getsize(path)
        try:
            start_s, end_s = rng[6:].split(",")[0].split("-")
            if start_s == "":
                start, end = max(0, size - int(end_s)), size - 1
            else:
                start, end = int(start_s), (int(end_s) if end_s else size - 1)
            end = min(end, size - 1)
            if start > end or start >= size:
                raise ValueError
        except ValueError:
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.end_headers()
            return None
        f = open(path, "rb")
        f.seek(start)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.end_headers()
        self._range_left = end - start + 1
        return f

    def copyfile(self, source, outputfile):
        left = getattr(self, "_range_left", None)
        if left is None:
            return super().copyfile(source, outputfile)
        self._range_left = None
        while left > 0:
            chunk = source.read(min(64 * 1024, left))
            if not chunk:
                break
            outputfile.write(chunk)
            left -= len(chunk)

    def log_message(self, fmt, *args):
        if "/api/state" not in (self.path or ""):
            super().log_message(fmt, *args)

    def _json(self, code, payload_text):
        data = payload_text.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    @staticmethod
    def _envelope(rev, body):
        return '{"rev":%d,"state":%s}' % (rev, body if body is not None else "null")

    def do_HEAD(self):
        if self._hidden():
            return self._json(404, '{"error":"not found"}')
        return super().do_HEAD()

    def do_GET(self):
        if not self._host_ok():
            return self._json(421, '{"error":"unknown host"}')
        if self._hidden():
            return self._json(404, '{"error":"not found"}')
        path, _, query = self.path.partition("?")
        if path != "/api/state":
            return super().do_GET()
        params = dict(p.split("=", 1) for p in query.split("&") if "=" in p)
        if "since" in params:
            try:
                since = int(params["since"])
            except ValueError:
                return self._json(400, '{"error":"bad since"}')
            rev, body = STATE.wait_newer(since, POLL_SECONDS)
        else:
            rev, body = STATE.snapshot()
        return self._json(200, self._envelope(rev, body))

    def do_PUT(self):
        path, _, query = self.path.partition("?")
        if path != "/api/state":
            return self._json(404, '{"error":"not found"}')
        if not self._host_ok():
            return self._json(421, '{"error":"unknown host"}')
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return self._json(400, '{"error":"bad Content-Length"}')
        if length <= 0 or length > MAX_BODY:
            return self._json(413, '{"error":"body missing or too large"}')
        try:
            raw = self.rfile.read(length).decode("utf-8")
            doc = json.loads(raw)  # stored as text once its shape is checked
        except (ValueError, UnicodeDecodeError, OSError):
            return self._json(400, '{"error":"not JSON"}')
        lists = ("cases", "observations", "activity", "users", "tasks", "crews")
        if not isinstance(doc, dict) or not all(isinstance(doc.get(k), list) for k in lists) or not isinstance(doc.get("meta"), dict):
            return self._json(400, '{"error":"not a Dhafra Guard state"}')
        params = dict(p.split("=", 1) for p in query.split("&") if "=" in p)
        try:
            base = int(params.get("base", "-1"))
        except ValueError:
            base = -1
        ok, rev, current = STATE.write(base, raw, force=params.get("force") == "1")
        if ok:
            return self._json(200, '{"rev":%d}' % rev)
        return self._json(409, self._envelope(rev, current))


class Server(http.server.ThreadingHTTPServer):
    # The default backlog of 5 drops bursts of ES module requests on Windows (net::ERR_FAILED).
    request_queue_size = 128
    daemon_threads = True


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    port = int(args[0]) if args else 8080
    host = "0.0.0.0" if "--lan" in sys.argv else "127.0.0.1"
    handler = functools.partial(Handler, directory=str(ROOT))
    with Server((host, port), handler) as httpd:
        where = "on your local network: anyone on this Wi-Fi can read and change the demo state" if host == "0.0.0.0" else "on this computer only"
        print(f"Dhafra Guard running at http://localhost:{port} ({where}). Shared state at /api/state. Ctrl+C to stop.")
        httpd.serve_forever()


if __name__ == "__main__":
    main()
