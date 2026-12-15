"""Manage sign-in accounts for the local Dhafra Guard server.

Usage:
  python scripts/accounts.py add <sign-in name> <user id>   asks for a password
  python scripts/accounts.py password <sign-in name>        sets a new password
  python scripts/accounts.py remove <sign-in name>
  python scripts/accounts.py list
  python scripts/accounts.py users                           scenario users and roles
  python scripts/accounts.py seed                            one account per user, random passwords

Accounts are kept in .local/accounts.json as salted PBKDF2 hashes. That folder
is ignored by Git and never served. The server reads the file on every sign-in,
so changes apply without a restart.
"""
import getpass
import secrets
import sys

import auth


def ask_password():
    for _ in range(3):
        pw = getpass.getpass("Password (10 characters or more): ")
        if len(pw) < auth.MIN_PASSWORD:
            print("Too short.")
            continue
        if getpass.getpass("Same password again: ") != pw:
            print("They don't match.")
            continue
        return pw
    sys.exit("No password set.")


def main(argv):
    if not argv:
        sys.exit(__doc__)
    cmd, args = argv[0], argv[1:]
    accounts = auth.read_accounts()
    if cmd == "users":
        for uid, u in auth.USERS.items():
            print(f"{uid:16} {u['name']:12} {u['role']}")
    elif cmd == "list":
        if not accounts:
            print("No accounts yet.")
        for login, rec in sorted(accounts.items()):
            u = auth.USERS.get(rec.get("userId"), {})
            print(f"{login:20} {rec.get('userId', '?'):16} {u.get('role', 'unknown user')}")
    elif cmd == "add" and len(args) == 2:
        login, uid = args[0].lower(), args[1]
        if not auth.LOGIN_RE.match(login):
            sys.exit("Sign-in names use 3 to 40 lowercase letters, digits, dots, dashes or underscores.")
        if uid not in auth.USERS:
            sys.exit(f"Unknown user id {uid}. See: python scripts/accounts.py users")
        if login in accounts:
            sys.exit(f"{login} already exists. Use 'password' to change it.")
        accounts[login] = {"userId": uid, **auth.hash_password(ask_password())}
        auth.write_accounts(accounts)
        print(f"Added {login} as {auth.USERS[uid]['name']} ({auth.USERS[uid]['role']}).")
    elif cmd == "password" and len(args) == 1:
        login = args[0].lower()
        if login not in accounts:
            sys.exit(f"No account {login}.")
        accounts[login].update(auth.hash_password(ask_password()))
        auth.write_accounts(accounts)
        print(f"Password changed for {login}.")
    elif cmd == "remove" and len(args) == 1:
        if accounts.pop(args[0].lower(), None) is None:
            sys.exit(f"No account {args[0]}.")
        auth.write_accounts(accounts)
        print(f"Removed {args[0].lower()}.")
    elif cmd == "seed":
        made = []
        for uid, u in auth.USERS.items():
            login = u["name"].lower().replace("dr ", "").replace(" ", "")
            if login in accounts:
                continue
            pw = secrets.token_urlsafe(9)
            accounts[login] = {"userId": uid, **auth.hash_password(pw)}
            made.append((login, pw, u))
        auth.write_accounts(accounts)
        if not made:
            print("Every user already has an account.")
        for login, pw, u in made:
            print(f"{login:12} {pw:14} {u['name']} ({u['role']})")
        if made:
            print("Passwords are shown once. Keep them off the repo and change them with 'password'.")
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
