"""Accounts, sessions and write checks for scripts/serve.py (standard library only).

Accounts live in .local/accounts.json, outside Git (dot folders are never served
and are ignored by Git). Each account maps a sign-in name to one scenario user
(and so to that user's role). Passwords are stored as PBKDF2-SHA256 hashes with
a random salt; the file never holds a password.

Roles and capabilities are read from the app's own source files
(src/domain/permissions.js, data/fixtures/al-mirfa.js), so the server and the
browser enforce the same table.
"""
import hashlib
import hmac
import json
import os
import pathlib
import re
import secrets
import threading
import time

ROOT = pathlib.Path(__file__).resolve().parent.parent
ACCOUNTS_FILE = ROOT / ".local" / "accounts.json"
ITERATIONS = 310_000
SESSION_SECONDS = 12 * 3600
IDLE_SECONDS = 2 * 3600
MAX_FAILURES = 5
LOCK_SECONDS = 300
MIN_PASSWORD = 10
LOGIN_RE = re.compile(r"^[a-z0-9._-]{3,40}$")


# ---------- the app's own role table ----------

def _block(text, name):
    start = text.index(f"export const {name} = {{")
    return text[start: text.index("\n};", start)]


def load_capabilities():
    text = (ROOT / "src" / "domain" / "permissions.js").read_text(encoding="utf-8")
    caps = {k: re.findall(r"'([A-Z_]+)'", v) for k, v in re.findall(r"^\s+([A-Z_]+): \[([^\]]*)\]", _block(text, "CAPABILITIES"), re.M)}
    events = dict(re.findall(r"^\s+([A-Z_]+): '([A-Z_]+)'", _block(text, "EVENT_CAPABILITY"), re.M))
    return caps, events


def load_users():
    text = (ROOT / "data" / "fixtures" / "al-mirfa.js").read_text(encoding="utf-8")
    users = {}
    for uid, name, role, crew in re.findall(r"\{ id: '(usr_\w+)', name: '([^']*)', role: '([A-Z_]+)', crewId: (null|'\w+') \}", text):
        users[uid] = {"name": name, "role": role, "crewId": None if crew == "null" else crew.strip("'")}
    return users


CAPABILITIES, EVENT_CAPABILITY = load_capabilities()
USERS = load_users()
WRITE_ROLES = {r for cap, roles in CAPABILITIES.items() if cap != "EXPORT_DATA" for r in roles}
RESET_ROLES = {"ENVIRONMENT_CONTROLLER"}


# ---------- passwords and accounts ----------

def hash_password(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, ITERATIONS)
    return {"salt": salt.hex(), "hash": digest.hex(), "iterations": ITERATIONS}


def check_password(password, record):
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(record["salt"]), int(record["iterations"]))
    return hmac.compare_digest(digest.hex(), record["hash"])


_DUMMY = hash_password(secrets.token_hex(8))


def read_accounts(path=None):
    path = path or ACCOUNTS_FILE
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def write_accounts(accounts, path=None):
    path = path or ACCOUNTS_FILE
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(accounts, indent=2), encoding="utf-8")
    os.replace(tmp, path)


# ---------- sessions ----------

class Sessions:
    def __init__(self, accounts_path=None):
        self.accounts_path = accounts_path
        self.by_token = {}
        self.failures = {}  # ip -> [count, first_failure_time, locked_until]
        self.lock = threading.Lock()

    def accounts(self):
        return read_accounts(self.accounts_path)

    def login(self, ip, login, password):
        """Returns (token, user) or raises AuthError with a status and a message."""
        now = time.time()
        with self.lock:
            count, first, until = self.failures.get(ip, [0, now, 0])
            if until > now:
                raise AuthError(429, f"Too many attempts. Try again in {int(until - now) // 60 + 1} minutes.")
        record = self.accounts().get(login) if isinstance(login, str) else None
        ok = check_password(password, record) if record and isinstance(password, str) else (check_password("x", _DUMMY) and False)
        if not ok or record.get("userId") not in USERS or record.get("disabled"):
            with self.lock:
                count, first, _ = self.failures.get(ip, [0, now, 0])
                if now - first > LOCK_SECONDS:
                    count, first = 0, now
                count += 1
                self.failures[ip] = [count, first, now + LOCK_SECONDS if count >= MAX_FAILURES else 0]
            raise AuthError(401, "Wrong sign-in name or password.")
        token = secrets.token_urlsafe(32)
        with self.lock:
            self.failures.pop(ip, None)
            self.by_token[token] = {"login": login, "userId": record["userId"], "created": now, "seen": now}
        return token, self.public(self.by_token[token])

    def get(self, token):
        if not token:
            return None
        now = time.time()
        with self.lock:
            s = self.by_token.get(token)
            if not s:
                return None
            if now - s["created"] > SESSION_SECONDS or now - s["seen"] > IDLE_SECONDS:
                del self.by_token[token]
                return None
            s["seen"] = now
            return dict(s)

    def logout(self, token):
        with self.lock:
            self.by_token.pop(token, None)

    @staticmethod
    def public(s):
        u = USERS[s["userId"]]
        return {"userId": s["userId"], "login": s["login"], "name": u["name"], "role": u["role"]}


class AuthError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


# ---------- write checks (secure mode) ----------

def check_write(prev, new, session, force):
    """Returns None when the signed-in user may store `new`, else a reason.

    The browser runs every rule (store.js); the server cannot re-run them, so it
    checks what would let a user act beyond their role: who the users are,
    that the audit log only grows, and that each new audit entry is the
    signed-in user's own, for a capability their role holds.
    """
    uid = session["userId"]
    role = USERS[uid]["role"]
    if role not in WRITE_ROLES:
        return "Your role is read only."
    for u in new.get("users", []):
        pinned = USERS.get(u.get("id")) if isinstance(u, dict) else None
        if not pinned or u.get("role") != pinned["role"] or u.get("crewId") != pinned["crewId"]:
            return "Users and roles can't be changed from the app."
    if len(new.get("users", [])) != len(USERS):
        return "Users and roles can't be changed from the app."
    if prev is None:
        return None
    if force:
        return None if role in RESET_ROLES else "Only an environment controller can reset the scenario."
    old, cur = prev.get("activity", []), new.get("activity", [])
    if len(cur) < len(old) or any(a != b for a, b in zip(old, cur)):
        return "The audit log can only grow."
    for ev in cur[len(old):]:
        if not isinstance(ev, dict) or ev.get("actorId") != uid:
            return "New audit entries must be your own."
        cap = EVENT_CAPABILITY.get(ev.get("type"))
        if not cap or role not in CAPABILITIES.get(cap, []):
            return "Your role can't make this change."
    return None
