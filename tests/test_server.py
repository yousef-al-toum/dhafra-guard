"""Sign-in, sessions and server-side write checks of scripts/serve.py.

Run:  python -m unittest discover -s tests -p "test_*.py"
"""
import http.client
import json
import pathlib
import sys
import tempfile
import threading
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "scripts"))
import auth  # noqa: E402
import serve  # noqa: E402

PASSWORDS = {"khalid": "reviewer-pass-1", "mariam": "controller-pass-1", "auditor": "auditor-pass-1"}
ACCOUNT_USERS = {"khalid": "usr_reviewer", "mariam": "usr_controller", "auditor": "usr_auditor"}


def state(activity=None, users=None):
    return {
        "meta": {}, "cases": [], "observations": [], "tasks": [], "crews": [],
        "users": users if users is not None else [{"id": k, **{x: v[x] for x in ("name", "role", "crewId")}} for k, v in auth.USERS.items()],
        "activity": activity or [],
    }


def event(n, actor, kind):
    return {"id": f"evt_{n:05d}", "at": "2026-12-14T08:00:00Z", "actorId": actor, "type": kind, "entity": "cas_0009", "summary": "test"}


class ServerCase(unittest.TestCase):
    secure = True

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        path = pathlib.Path(cls.tmp.name) / "accounts.json"
        auth.write_accounts({login: {"userId": ACCOUNT_USERS[login], **auth.hash_password(pw)} for login, pw in PASSWORDS.items()}, path)
        serve.SESSIONS = auth.Sessions(accounts_path=path)
        serve.STATE = serve.SharedState()
        serve.CONFIG["secure"] = cls.secure
        handler = lambda *a, **k: serve.Handler(*a, directory=str(serve.ROOT), **k)  # noqa: E731
        cls.httpd = serve.Server(("127.0.0.1", 0), handler)
        cls.port = cls.httpd.server_address[1]
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.tmp.cleanup()

    def req(self, method, path, body=None, cookie=None, csrf=True):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        headers = {"Host": f"localhost:{self.port}"}
        if csrf:
            headers["X-Dhafra"] = "1"
        if cookie:
            headers["Cookie"] = cookie
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        conn.request(method, path, body=data, headers=headers)
        res = conn.getresponse()
        raw = res.read()
        conn.close()
        try:
            payload = json.loads(raw)
        except ValueError:
            payload = None
        return res.status, payload, res.getheader("Set-Cookie")

    def login(self, name):
        status, payload, cookie = self.req("POST", "/api/login", {"login": name, "password": PASSWORDS[name]})
        self.assertEqual(status, 200, payload)
        return cookie.split(";")[0]

    def rev(self, cookie):
        return self.req("GET", "/api/state", cookie=cookie)[1]["rev"]


class SecureMode(ServerCase):
    def test_01_session_and_reads_need_sign_in(self):
        status, payload, _ = self.req("GET", "/api/session")
        self.assertEqual((status, payload["mode"], payload["user"]), (200, "secure", None))
        self.assertEqual(self.req("GET", "/api/state")[0], 401)
        self.assertEqual(self.req("PUT", "/api/state?base=0", state())[0], 401)

    def test_02_login_needs_the_custom_header(self):
        self.assertEqual(self.req("POST", "/api/login", {"login": "khalid", "password": PASSWORDS["khalid"]}, csrf=False)[0], 403)

    def test_03_cookie_is_http_only_and_strict(self):
        _, payload, cookie = self.req("POST", "/api/login", {"login": "khalid", "password": PASSWORDS["khalid"]})
        self.assertIn("HttpOnly", cookie)
        self.assertIn("SameSite=Strict", cookie)
        self.assertEqual(payload["user"]["role"], "COASTAL_REVIEWER")
        self.assertNotIn("hash", json.dumps(payload))
        status, payload, _ = self.req("GET", "/api/session", cookie=cookie.split(";")[0])
        self.assertEqual(payload["user"]["userId"], "usr_reviewer")

    def test_04_writes_are_checked_against_the_role(self):
        khalid, mariam = self.login("khalid"), self.login("mariam")
        base = [event(1, "usr_reviewer", "CASE_CREATED")]
        status, payload, _ = self.req("PUT", f"/api/state?base={self.rev(khalid)}", state(base), cookie=khalid)
        self.assertEqual(status, 200, payload)
        r = self.rev(khalid)
        # reviewer may confirm priority, not assign a crew
        ok = base + [event(2, "usr_reviewer", "PRIORITY_CONFIRMED")]
        self.assertEqual(self.req("PUT", f"/api/state?base={r}", state(ok), cookie=khalid)[0], 200)
        r = self.rev(khalid)
        for bad, why in [
            (ok + [event(3, "usr_reviewer", "CREW_ASSIGNED")], "Your role"),
            (ok + [event(3, "usr_controller", "CREW_ASSIGNED")], "your own"),
            (ok + [event(3, "usr_reviewer", "NOT_A_TYPE")], "Your role"),
            (ok[:1], "only grow"),
            ([dict(ok[0], summary="edited")] + ok[1:], "only grow"),
        ]:
            status, payload, _ = self.req("PUT", f"/api/state?base={r}", state(bad), cookie=khalid)
            self.assertEqual(status, 403, why)
            self.assertIn(why, payload["error"])
        # no promoting yourself, no extra users
        users = state()["users"]
        users[1] = dict(users[1], role="ENVIRONMENT_CONTROLLER")
        self.assertEqual(self.req("PUT", f"/api/state?base={r}", state(ok, users), cookie=khalid)[0], 403)
        self.assertEqual(self.req("PUT", f"/api/state?base={r}", state(ok, state()["users"] + [{"id": "usr_x", "role": "ENVIRONMENT_CONTROLLER", "crewId": None}]), cookie=khalid)[0], 403)
        # reset: controller only
        self.assertEqual(self.req("PUT", "/api/state?force=1", state(), cookie=khalid)[0], 403)
        self.assertEqual(self.req("PUT", "/api/state?force=1", state(), cookie=mariam)[0], 200)

    def test_05_read_only_role_can_read_but_not_write(self):
        aud = self.login("auditor")
        self.assertEqual(self.req("GET", "/api/state", cookie=aud)[0], 200)
        status, payload, _ = self.req("PUT", f"/api/state?base={self.rev(aud)}", state(), cookie=aud)
        self.assertEqual(status, 403)
        self.assertIn("read only", payload["error"])

    def test_06_logout_ends_the_session(self):
        c = self.login("khalid")
        self.assertEqual(self.req("POST", "/api/logout", {}, cookie=c)[0], 200)
        self.assertEqual(self.req("GET", "/api/state", cookie=c)[0], 401)
        self.assertEqual(self.req("GET", "/api/state", cookie="dg_session=forged")[0], 401)

    def test_07_secrets_are_never_served(self):
        for path in ("/.local/accounts.json", "/%2elocal/accounts.json", "/scripts/auth.py", "/scripts/accounts.py"):
            self.assertEqual(self.req("GET", path)[0], 404, path)

    def test_99_repeated_failures_lock_the_address(self):
        for _ in range(auth.MAX_FAILURES):
            status, payload, _ = self.req("POST", "/api/login", {"login": "khalid", "password": "wrong-password"})
            self.assertEqual(status, 401)
            self.assertEqual(payload["error"], "Wrong sign-in name or password.")
        self.assertEqual(self.req("POST", "/api/login", {"login": "nobody", "password": "x"})[0], 429)
        self.assertEqual(self.req("POST", "/api/login", {"login": "khalid", "password": PASSWORDS["khalid"]})[0], 429)


class DemoMode(ServerCase):
    secure = False

    def test_demo_reads_and_writes_without_sign_in(self):
        status, payload, _ = self.req("GET", "/api/session")
        self.assertEqual((payload["mode"], payload["accounts"]), ("demo", True))
        self.assertEqual(self.req("GET", "/api/state")[0], 200)
        self.assertEqual(self.req("PUT", "/api/state?base=0", state())[0], 200)

    def test_demo_still_needs_the_custom_header_for_writes(self):
        self.assertEqual(self.req("PUT", "/api/state?force=1", state(), csrf=False)[0], 403)

    def test_accounts_work_in_demo_mode(self):
        c = self.login("mariam")
        self.assertEqual(self.req("GET", "/api/session", cookie=c)[1]["user"]["role"], "ENVIRONMENT_CONTROLLER")


if __name__ == "__main__":
    unittest.main()
