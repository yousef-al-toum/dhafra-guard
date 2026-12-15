"""Serve Dhafra Guard locally with no-cache headers and a shared state service (standard library only).

Usage:  python scripts/serve.py [port] [--lan] [--secure]      (default port 8080)
Then open http://localhost:8080 (command centre), /field.html (field app),
/wall.html (operations wall) and /twin.html (digital twin).

Shared state: every page on every device that opens this server reads and
writes one copy of the scenario through /api/state, so a phone and a laptop
see the same cases. Use --lan to listen on the local network (phones on the
same Wi-Fi then open http://<this computer's IP>:<port>/field.html).
The state lives in memory: restarting the server starts from whatever the
first device sends, or from the fixture after a reset.

Sign-in: accounts are added with scripts/accounts.py. In the default demo mode
anyone can still pick a role on the sign-in screen, and signing in with an
account locks that browser to the account's role. With --secure only signed-in
users can read or change the state, and every change is checked against the
signed-in role (see scripts/auth.py).
"""
import functools
import ipaddress
import http.server
import json
import os
import pathlib
import sys
import threading
from http.cookies import SimpleCookie

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import auth  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
MAX_BODY = 24 * 1024 * 1024  # photos travel inside the state as data URLs (900 KB each at most)
POLL_SECONDS = 25


class SharedState:
    """One scenario state with a revision number and long-poll waiting."""

    def __init__(self):
        self.rev = 0
        self.body = None  # JSON text of the state, or None before the first write
        self.doc = None  # the same state, parsed, for the secure-mode write checks
        self.cond = threading.Condition()

    def snapshot(self):
        with self.cond:
            return self.rev, self.body

    def write(self, base_rev, body, force=False, doc=None, check=None):
        """Returns (ok, rev, current_body_or_None, refusal_reason_or_None)."""
        with self.cond:
            if not force and self.body is not None and base_rev != self.rev:
                return False, self.rev, self.body, None
            if check:
                reason = check(self.doc)
                if reason:
                    return False, self.rev, None, reason
            self.rev += 1
            self.body = body
            self.doc = doc
            self.cond.notify_all()
            return True, self.rev, None, None

    def wait_newer(self, since, timeout):
        with self.cond:
            self.cond.wait_for(lambda: self.rev > since, timeout=timeout)
            return self.rev, self.body


STATE = SharedState()
SESSIONS = auth.Sessions()
CONFIG = {"secure": False}
COOKIE = "dg_session"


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
        parts = [p for p in path.split("/") if p]
        return any(p.startswith(".") or "%2e" in p.lower()[:3] for p in parts) or (parts[:1] in (["scripts"], ["private"]))

    def _token(self):
        try:
            jar = SimpleCookie(self.headers.get("Cookie") or "")
        except Exception:
            return None
        return jar[COOKIE].value if COOKIE in jar else None

    def _session(self):
        return SESSIONS.get(self._token())

    def _same_origin_write(self):
        """Writes need our own header, which a page on another site cannot send without CORS approval."""
        return self.headers.get("X-Dhafra") == "1"

    def _read_json(self, limit):
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None, (400, '{"error":"bad Content-Length"}')
        if length <= 0 or length > limit:
            return None, (413, '{"error":"body missing or too large"}')
        try:
            raw = self.rfile.read(length).decode("utf-8")
            return (raw, json.loads(raw)), None
        except (ValueError, UnicodeDecodeError, OSError):
            return None, (400, '{"error":"not JSON"}')

    def _session_cookie(self, token, max_age):
        self.send_header("Set-Cookie", f"{COOKIE}={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age={max_age}")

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

    def _json(self, code, payload_text, cookie=None):
        data = payload_text.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        if cookie:
            self._session_cookie(*cookie)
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
        if path == "/api/session":
            sess = self._session()
            payload = {"mode": "secure" if CONFIG["secure"] else "demo", "accounts": bool(SESSIONS.accounts()), "user": auth.Sessions.public(sess) if sess else None}
            return self._json(200, json.dumps(payload))
        if path != "/api/state":
            return super().do_GET()
        if CONFIG["secure"] and not self._session():
            return self._json(401, '{"error":"sign in first"}')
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

    def do_POST(self):
        path = self.path.partition("?")[0]
        if path not in ("/api/login", "/api/logout"):
            return self._json(404, '{"error":"not found"}')
        if not self._host_ok():
            return self._json(421, '{"error":"unknown host"}')
        if not self._same_origin_write():
            return self._json(403, '{"error":"missing X-Dhafra header"}')
        if path == "/api/logout":
            SESSIONS.logout(self._token())
            return self._json(200, '{"ok":true}', cookie=("", 0))
        got, err = self._read_json(4096)
        if err:
            return self._json(*err)
        body = got[1] if isinstance(got[1], dict) else {}
        try:
            token, user = SESSIONS.login(self.client_address[0], str(body.get("login", "")).strip().lower(), body.get("password"))
        except auth.AuthError as e:
            print(f"Sign-in refused for {str(body.get('login', ''))[:40]!r} from {self.client_address[0]}: {e.message}")
            return self._json(e.status, json.dumps({"error": e.message}))
        print(f"Signed in: {user['login']} as {user['role']} from {self.client_address[0]}")
        return self._json(200, json.dumps({"user": user}), cookie=(token, auth.SESSION_SECONDS))

    def do_PUT(self):
        path, _, query = self.path.partition("?")
        if path != "/api/state":
            return self._json(404, '{"error":"not found"}')
        if not self._host_ok():
            return self._json(421, '{"error":"unknown host"}')
        if not self._same_origin_write():
            return self._json(403, '{"error":"missing X-Dhafra header"}')
        sess = self._session()
        if CONFIG["secure"] and not sess:
            return self._json(401, '{"error":"sign in first"}')
        got, err = self._read_json(MAX_BODY)
        if err:
            return self._json(*err)
        raw, doc = got  # stored as text once its shape is checked
        lists = ("cases", "observations", "activity", "users", "tasks", "crews")
        if not isinstance(doc, dict) or not all(isinstance(doc.get(k), list) for k in lists) or not isinstance(doc.get("meta"), dict):
            return self._json(400, '{"error":"not a Dhafra Guard state"}')
        params = dict(p.split("=", 1) for p in query.split("&") if "=" in p)
        try:
            base = int(params.get("base", "-1"))
        except ValueError:
            base = -1
        force = params.get("force") == "1"
        check = (lambda prev: auth.check_write(prev, doc, sess, force)) if CONFIG["secure"] else None
        ok, rev, current, refused = STATE.write(base, raw, force=force, doc=doc, check=check)
        if ok:
            return self._json(200, '{"rev":%d}' % rev)
        if refused:
            return self._json(403, json.dumps({"error": refused}))
        return self._json(409, self._envelope(rev, current))


class Server(http.server.ThreadingHTTPServer):
    # The default backlog of 5 drops bursts of ES module requests on Windows (net::ERR_FAILED).
    request_queue_size = 128
    daemon_threads = True


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    port = int(args[0]) if args else 8080
    host = "0.0.0.0" if "--lan" in sys.argv else "127.0.0.1"
    CONFIG["secure"] = "--secure" in sys.argv
    if CONFIG["secure"] and not SESSIONS.accounts():
        print("No accounts yet. Add one first: python scripts/accounts.py add <name> <user id>")
        sys.exit(1)
    handler = functools.partial(Handler, directory=str(ROOT))
    with Server((host, port), handler) as httpd:
        if CONFIG["secure"]:
            where = "sign-in required" + (", on your local network" if host == "0.0.0.0" else ", on this computer only")
        else:
            where = "demo mode, on your local network: anyone on this Wi-Fi can read and change the demo state" if host == "0.0.0.0" else "demo mode, on this computer only"
        print(f"Dhafra Guard running at http://localhost:{port} ({where}). Shared state at /api/state. Ctrl+C to stop.")
        httpd.serve_forever()


if __name__ == "__main__":
    main()
