# Dhafra Guard

From shoreline observation to verified clean-up action, for the Al Dhafra coast.
Tatweer Hackathon Edition 2, Track 1: Environment.

**Scenario data.** Everything in this prototype runs on a simulated scenario set on real Al Mirfa coordinates. Cases, crews, sensors and wildlife records are invented for the demo. Aerial and drone imagery is AI-generated and labelled as such in the app. Open map and satellite layers are real and credited in `docs/DATA_PROVENANCE.md`.

## What works today
The Clean Coast loop, end to end, across three screens that stay in sync:

1. **Detect.** Drone and patrol images arrive with candidate regions (litter, nets, oil sheen).
2. **Review.** A coastal reviewer accepts, relabels or rejects each region. Nothing moves without a person.
3. **Case.** Accepted evidence becomes a case with an explained priority score (each factor shown, with its source).
4. **Assign.** The environment controller picks a crew from the options table (capacity, distance, shift).
5. **Field work.** The crew lead takes the task on a phone: accept, travel, arrive, clean, add the after photo and quantities.
6. **Verify and close.** The reviewer checks the before and after evidence and closes the case, or returns it to the field.

Drone fleet: the founder's hybrid plan of DJI Mavic 3E, Mavic 3T, Mavic 3M and Mini 4 Pro, with specs, connection path (DJI Cloud API or Mobile SDK V5), sortie hours and planning costs, code-built 3D models, and a **flight console** (`#/fleet/UAV-01/control`) that simulates remote control: request control, pilot approval, virtual sticks, camera and gimbal, return to home, geofence. It is a simulation; nothing reaches an aircraft.

Also in the build: public reporting with consent (wildlife reports stored at zone level only), an operations wall, wildlife and sensor views, analytics, a full audit log with export, and a 3D coastal twin.

## Run it
Needs Python 3 and a current browser. No build step, no install.

```
python scripts/serve.py            # http://localhost:8080
```

| Screen | URL |
|---|---|
| Command centre | http://localhost:8080/ |
| Field app (phone) | http://localhost:8080/field.html |
| Operations wall | http://localhost:8080/wall.html |
| Coastal twin | http://localhost:8080/twin.html |

Open two of them side by side: a change in one shows in the other within a second. To test the field app on a real phone on the same Wi-Fi, run `python scripts/serve.py 8080 --lan` and open `http://<this computer's IP>:8080/field.html`. In LAN mode anyone on that network can read and change the demo state, so use it only on a network you trust.

## Sign-in and roles
The command centre and the field app open on a sign-in screen (the wall and the twin do too in secure mode). Two modes:

- **Demo mode (default).** Pick a role and go: no password, scenario data only. **Viewing as** at the top switches role, and **Reset** restores the starting scenario. Signing in with an account also works here, and locks that browser to the account's role.
- **Secure mode.** Start the server with `--secure`. Only accounts can sign in. The server refuses to read or change the state without a session, and it checks every change against the signed-in role.

Add accounts with:

```
python scripts/accounts.py users                       # scenario users and their roles
python scripts/accounts.py add mariam usr_controller   # asks for a password (10+ characters)
python scripts/accounts.py seed                        # one account per user, random passwords shown once
```

Accounts are stored as salted password hashes in `.local/accounts.json`. Git ignores that file and the server never serves it.

| Role | Screen | Can |
|---|---|---|
| Environment controller | Command centre | Assign crews, hold, cancel, reset the scenario, everything a reviewer can |
| Coastal reviewer | Command centre | Review detections, create cases, confirm priority, verify and close |
| Marine and wildlife specialist | Command centre | Review detections and wildlife sightings |
| GIS and data admin, Auditor | Command centre | Read; export data (read only) |
| Field crew lead, Field worker | Field app | Run their own crew's tasks, add evidence |
| Public reporter | Field app | Report what they see, with consent |

## Brand

The approved Dhafra Guard identity (falcon, mangrove, dunes and blue sea) is in `assets/brand/kit/`; `00-approved-master.png` is the master and must stay unchanged (checksum in `SHA256.txt`). Rules: `docs/VISUAL_IDENTITY.md`. All logos on screen come from `src/brand/logo.js`.

## Tests
```
node --test
python -m unittest discover -s tests -p "test_*.py"
```
33 Node tests cover the workflow rules, permissions for every role, validation and the hardening limits. 11 Python tests cover sign-in, sessions, lockout and the server's write checks in both modes.

## Layout
| Path | What it holds |
|---|---|
| `src/domain/` | The rules: `store.js` (every action, checked against `permissions.js`), priority scoring, scenario data |
| `src/ui/` | Command centre views |
| `src/field/` | Field app |
| `src/wall/` | Operations wall |
| `scripts/serve.py`, `scripts/auth.py` | Local server: shared state, sign-in, sessions, write checks |
| `scripts/accounts.py` | Add, list and remove sign-in accounts |
| `docs/` | Decisions, blockers, data provenance, QA report, tester kit |

## Status
Prototype for the hackathon. See `docs/QA_REPORT.md` for what was tested and the known limits. Licence: MIT.
