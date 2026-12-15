<p align="center">
  <img src="assets/brand/kit/horizontal-transparent.png" alt="Dhafra Guard" width="420">
</p>

<p align="center">
  <b>Drones patrol the coast. People confirm, clean and verify.</b><br>
  A drone-first environmental intelligence and response platform for the Al Dhafra coastline.<br>
  Tatweer Hackathon 2026 · Track 1: Environment
</p>

<p align="center">
  <img alt="Licence: MIT" src="https://img.shields.io/badge/code-MIT-006588">
  <img alt="No build step" src="https://img.shields.io/badge/build-none%20needed-006548">
  <img alt="Tests" src="https://img.shields.io/badge/tests-33%20Node%20%2B%2011%20Python-B99A50">
  <img alt="Field app works offline" src="https://img.shields.io/badge/field%20app-works%20offline-22282A">
</p>

<p align="center"><b><a href="https://abood.media/tatweer/demo/">Open the live demo</a></b> · no install, pick a demo role · open <a href="https://abood.media/tatweer/demo/field.html">the field app</a> on a phone and watch its reports reach the desktop live</p>

<p align="center"><img src="docs/screenshots/tour.gif" alt="Tour: overview, aerial operations, drone fleet, flight console, coastal twin" width="880"></p>

> **A working MVP, running on test data.** The demo uses a test scenario at real Al Mirfa coordinates, so anyone can run the full loop safely. Maps, Sentinel-2 satellite imagery and weather are live open data, credited in [`docs/DATA_PROVENANCE.md`](docs/DATA_PROVENANCE.md). Cases, crews and sensor readings are test records, and the aerial scenes are AI-generated test imagery, labelled as such in the app. Each input arrives through a defined source, so going live means connecting real drone feeds (DJI Cloud API or Mobile SDK V5), field reports and sensors; the rules, roles and audit trail stay the same. The flight console follows DJI's remote-control flow and stays in simulation mode until it is connected to an operator's aircraft.

---

## The problem
Litter, lost fishing nets, oil sheen and dumped drums reach the Al Dhafra shore every week, along a coast that is long, remote and home to mangroves, turtles and dugongs. Today a sighting travels by phone call and photo in a chat group, and most of the coast is only seen when someone happens to drive past. Nobody can see what is open, who is on it, or whether the beach was really cleaned.

## What Dhafra Guard does
**Drones do the looking; people make the calls.** Scheduled drone patrols fly survey lanes along the shore and flag what they see. A person confirms each finding before anything moves, a crew cleans it, and a drone flies back to check the result.

| | Step | Who | What happens |
|---|---|---|---|
| 1 | **Detect** | Drone patrols first, then crews and the public | Survey flights cover the shore lane by lane and send images with candidate regions (litter, nets, oil sheen). Crews and the public add reports from a phone where the drones have not flown. |
| 2 | **Review** | Coastal reviewer | Accept, relabel or reject each region. Nothing moves without a person. |
| 3 | **Case** | Reviewer | Accepted evidence becomes a case with an explained priority score: every factor shown with its source. |
| 4 | **Assign** | Environment controller | Pick a crew from the options table: capacity, distance, shift. |
| 5 | **Clean** | Field crew | Accept, travel, arrive, clean, add the after photo and quantities, on a phone that works offline. |
| 6 | **Verify** | Drone re-check, then reviewer | A drone re-flies the site for the after image. The reviewer compares before and after, then closes the case or returns it to the field. |

Every action lands in an append-only audit log, checked against the signed-in role on the server.

## A tour
<table>
<tr>
<td width="50%"><img src="docs/screenshots/overview.jpg" alt="Command centre overview"><br><b>Command centre.</b> Where every detection and case sits right now, from "to review" to "verified clean".</td>
<td width="50%"><img src="docs/screenshots/aerial-operations.jpg" alt="Aerial operations"><br><b>Aerial operations.</b> Drone patrols on Sentinel-2 imagery, alerts and replayed drone feeds side by side.</td>
</tr>
<tr>
<td><img src="docs/screenshots/fleet-3d.jpg" alt="Drone fleet with a 3D Mavic"><br><b>Drone fleet.</b> The planned hybrid fleet (DJI Mavic 3E, 3T, 3M and Mini 4 Pro) with batteries, service and health, in 3D.</td>
<td><img src="docs/screenshots/flight-console.jpg" alt="Flight console running an auto survey"><br><b>Flight console.</b> Request control, the pilot approves, then fly by stick or send an <b>auto survey</b>. Simulation only.</td>
</tr>
<tr>
<td><img src="docs/screenshots/twin.jpg" alt="Coastal twin"><br><b>Coastal twin.</b> Al Mirfa in 3D: fly between the beach, tidal flats and Corniche, with modelled tide levels, open cases, crews and drone paths.</td>
<td align="center"><img src="docs/screenshots/field/home.jpg" alt="Field app home on a phone" width="220"><br><b>Field app.</b> Phone-first for crews and the public. <a href="#the-field-app">More below</a>.</td>
</tr>
</table>

## The field app
A phone-first app for crews and the public. Installable, works offline, and syncs when the connection returns. Open it on a phone from [the live demo](https://abood.media/tatweer/demo/field.html).

<table>
<tr>
<td align="center" width="33%"><img src="docs/screenshots/field/home.jpg" width="240" alt="Field app home"><br><b>Home.</b> The crew's day at a glance and the next task.</td>
<td align="center" width="33%"><img src="docs/screenshots/field/task.jpg" width="240" alt="Task detail"><br><b>Task.</b> Five clear steps from accept to done, with the due time and site.</td>
<td align="center" width="33%"><img src="docs/screenshots/field/navigate.jpg" width="240" alt="Navigation to site"><br><b>Navigate.</b> A road route on OpenStreetMap to the site area.</td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/field/report-quick.jpg" width="240" alt="Report with quick picks"><br><b>Report.</b> One-tap quick picks fill the title and category.</td>
<td align="center"><img src="docs/screenshots/field/report-details.jpg" width="240" alt="Dropdowns and Locate me"><br><b>Details.</b> Dropdowns for severity, amount and time; <b>Locate me</b> picks the nearest zone.</td>
<td align="center"><img src="docs/screenshots/field/receipt.jpg" width="240" alt="Report receipt"><br><b>Receipt.</b> A reference number and the steps the report will go through.</td>
</tr>
</table>

## Highlights
- **Drone first.** Patrols cover the coast on a schedule, so finding a problem does not depend on someone walking past. The aerial view, the fleet, the flight console and the twin all start from the drones.
- **A person signs off each step.** Drone detections are proposals. A named person reviews, decides and verifies; the audit log shows who and when.
- **Explainable priority.** Each case score lists its factors and where each one came from.
- **Field-first.** The crew app is an installable PWA that keeps working offline and syncs when the connection returns.
- **Drones that fit the budget.** A costed hybrid fleet: Mavic 3E for precise mapping, Mini 4 Pro scouts for frequent checks, Mavic 3T and 3M as specialist options, each with its real connection path (DJI Cloud API or Mobile SDK V5) and its wind and 40 °C heat limits.
- **Remote control, done safely.** The flight console follows DJI's remote-control pattern: request, pilot approval, the pilot can take over at any moment, geofence, ceiling, automatic return home on low battery.
- **Privacy built in.** Wildlife locations are stored at zone level only; public reports need consent; no real personal data in the repo.
- **Roles and sign-in.** Eight roles, server-side checks on every write, salted password hashes, session limits and lockout.

## Tested with real people
Two people outside the team used the working core. Full write-up: [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md).

| Tester | Signed in as (demo role) | What changed because of them |
|---|---|---|
| Tester 1 | Mariam · Environment controller, on the desktop | **Auto survey** missions in the flight console; desktop layout fixes |
| Tester 2 | Saeed · Field crew lead, then Visitor · Public reporter, on a phone | One-tap **quick picks**; **dropdowns** for severity, amount and time; **Locate me** with nearest zone |

## Run it in one minute
Needs Python 3 and a current browser. No install, no build step.

The live demo runs the same app on a PHP host, with [`deploy/php/`](deploy/php/) providing the shared state so phones and laptops work on one copy.

```bash
python scripts/serve.py            # then open http://localhost:8080
```

| Screen | URL | Try this |
|---|---|---|
| Command centre | http://localhost:8080/ | Pick **Mariam (Environment controller)** on the sign-in screen |
| Field app (phone) | http://localhost:8080/field.html | Report an issue with a quick pick and **Locate me** |
| Flight console | http://localhost:8080/#/fleet/UAV-01/control | **Request control**, then **Fly auto survey** |
| Operations wall | http://localhost:8080/wall.html | The big-screen view for a control room |
| Coastal twin | http://localhost:8080/twin.html | Drag the tide slider |

Open two screens side by side: a change in one shows in the other within a second. For a real phone on the same Wi-Fi, run `python scripts/serve.py 8080 --lan` and open `http://<this computer's IP>:8080/field.html` (trusted networks only).

## Sign-in and roles
- **Demo mode (default).** Pick a role and go: scenario data only. **Viewing as** switches role; **Reset** restores the scenario.
- **Secure mode.** `python scripts/serve.py --secure`. Only accounts sign in, and the server checks every change against the signed-in role.

```bash
python scripts/accounts.py users                       # scenario users and their roles
python scripts/accounts.py add mariam usr_controller   # asks for a password (10+ characters)
python scripts/accounts.py seed                        # one account per user, random passwords shown once
```

Accounts are stored as salted PBKDF2 hashes in `.local/accounts.json`, which Git ignores and the server never serves.

| Role | Screen | Can |
|---|---|---|
| Environment controller | Command centre | Assign crews, hold, cancel, reset, plan missions, everything a reviewer can |
| Coastal reviewer | Command centre | Review detections, create cases, confirm priority, verify and close |
| Marine and wildlife specialist | Command centre | Review detections and wildlife sightings |
| GIS and data admin, Auditor | Command centre | Read and export (read only) |
| Field crew lead, Field worker | Field app | Run their own crew's tasks, add evidence |
| Public reporter | Field app | Report what they see, with consent |

## How it is built
```
 Browser screens (plain ES modules, no framework)
 ┌──────────────┬──────────────┬──────────────┬──────────────┐
 │ Command      │ Field app    │ Operations   │ Coastal twin │
 │ centre       │ (PWA)        │ wall         │ (three.js)   │
 └──────┬───────┴──────┬───────┴──────┬───────┴──────┬───────┘
        └──── one pure rules engine: src/domain/store.js ────┘
              every action checked against permissions.js
                              │
              scripts/serve.py (Python standard library)
              shared state, long-poll sync, sign-in, write checks
```

| Path | What it holds |
|---|---|
| `src/domain/` | The rules: `store.js` (every action), `permissions.js`, priority scoring, fleet and aircraft data |
| `src/ui/` | Command centre views, flight console, 3D drone loader |
| `src/field/` | Field app |
| `src/wall/`, `src/twin/` | Operations wall, coastal twin |
| `scripts/` | Local server, sign-in, account tool |
| `data/fixtures/` | The Al Mirfa scenario |
| `docs/` | Decisions, test report, QA report, data provenance, visual identity |

**From prototype to service:** the same rules engine sits behind a real API; DJI Cloud API (Mavic 3 Enterprise family) and a Mobile SDK V5 app (Mini 4 Pro) replace the simulated drone link; detection runs on real patrol footage. The decision log ([`docs/DECISION_LOG.md`](docs/DECISION_LOG.md)) records why each choice was made.

## Tests
```bash
node --test                                          # 33 tests: workflow rules, every role's permissions, validation, limits
python -m unittest discover -s tests -p "test_*.py"  # 11 tests: sign-in, sessions, lockout, server write checks
```
Known limits and what was checked by hand: [`docs/QA_REPORT.md`](docs/QA_REPORT.md).

## Brand
The approved Dhafra Guard identity (falcon, mangrove, dunes and the blue Gulf) lives in `assets/brand/kit/`. `00-approved-master.png` is the master and stays unchanged (checksum in `SHA256.txt`). Rules: [`docs/VISUAL_IDENTITY.md`](docs/VISUAL_IDENTITY.md).

## Licence and credits
Our code is [MIT](LICENSE). Third-party code, maps, imagery, fonts, the DJI aircraft models and the logo keep their own terms: see [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) and [`docs/DATA_PROVENANCE.md`](docs/DATA_PROVENANCE.md). The DJI aircraft models are DJI's property, included for this prototype without a licence from DJI. No government or DJI endorsement is implied.
