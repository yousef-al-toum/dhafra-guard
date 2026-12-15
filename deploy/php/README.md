# Shared state on a PHP host

`scripts/serve.py` is the reference server. This folder gives a plain PHP host (for example cPanel) the same shared state, so a phone and a laptop work on one copy of the scenario.

Copy the `api/` folder and `.htaccess` next to `index.html`. The `.htaccess` makes browsers check for a newer copy of pages and code on each load. It provides:

| Path | What it does |
|---|---|
| `api/session` | Reports demo mode (anyone picks a demo role; no accounts) |
| `api/state` | `GET` returns the state and its revision; `GET ?since=n` waits up to 20 s for a newer one; `PUT ?base=n` writes, or answers 409 with the newer state |

The state is stored in `api/data/state.json`, which the web server will not serve directly. Secure mode with accounts needs `scripts/serve.py`.
