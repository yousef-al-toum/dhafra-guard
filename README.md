<p align="center">
  <img src="assets/brand/kit/horizontal-transparent.png" alt="Dhafra Guard" width="420">
</p>

<p align="center">
  <b>Drones patrol the coast. People confirm, clean and verify.</b><br>
  A drone-first environmental intelligence and response platform for the Al Dhafra coastline.<br>
  Tatweer Hackathon 2026 · Track 1: Environment · Team The Wolves
</p>

<p align="center">
  <img alt="Licence: MIT" src="https://img.shields.io/badge/code-MIT-006588">
  <img alt="No build step" src="https://img.shields.io/badge/build-none%20needed-006548">
  <img alt="Tests" src="https://img.shields.io/badge/tests-33%20Node%20%2B%2011%20Python-B99A50">
  <img alt="Field app works offline" src="https://img.shields.io/badge/field%20app-works%20offline-22282A">
</p>

<p align="center"><b><a href="https://abood.media/tatweer/demo/">Open the live demo</a></b> · no install, pick a demo role · open <a href="https://abood.media/tatweer/demo/field.html">the field app</a> on a phone and watch its reports reach the desktop live</p>

<p align="center"><img src="docs/readme/devices.jpg" alt="Dhafra Guard on three screens: the operations wall, the command centre on a tablet and the field app on a phone" width="900"></p>
<p align="center"><sub>One live system on every screen: the operations wall for the control room, the command centre for reviewers and controllers, the field app for crews and the public. Screens show the demo scenario.</sub></p>

---

## The problem
Litter, lost fishing nets, oil sheen and dumped drums reach the Al Dhafra shore every week. The coast is long, remote and home to mangroves, turtles and dugongs. Today a sighting travels by phone call and a photo in a chat group, and most of the shore is only seen when someone happens to drive past. Nobody can say what is open, who is on it, or whether the beach was really cleaned.

## The idea
**Drones do the looking. People make the calls.** Scheduled patrols fly survey lanes along the shore and flag what they see. A person confirms every finding before anything moves, a crew cleans it, and a drone flies back to prove the result. Every step is recorded, so the coast gets a history, not just a to-do list.

## How it works
<p align="center"><img src="docs/readme/how-it-works.gif" alt="The Dhafra Guard loop in motion: sense, review, decide, act, verify, learn" width="840"></p>
<p align="center"><sub>The loop as it runs in the app. The aerial and field scenes are AI-generated test footage and the numbers are test data.</sub></p>

| | Step | Who | What happens |
|---|---|---|---|
| <img src="docs/readme/icons/sense.svg" width="32" alt=""> | **Sense** | Drone patrols first, then crews, the public and sensors | Survey flights cover the shore lane by lane and send images with candidate regions (litter, nets, oil sheen). Phone reports fill the gaps between flights. |
| <img src="docs/readme/icons/review.svg" width="32" alt=""> | **Review** | Coastal reviewer | Accept, relabel or reject every region. The on-device detector only suggests; nothing moves without a person. |
| <img src="docs/readme/icons/decide.svg" width="32" alt=""> | **Decide** | Reviewer, then environment controller | Accepted evidence becomes a case with an explained priority and a due time from the tide window. The controller picks a crew from capacity, distance and shift. |
| <img src="docs/readme/icons/act.svg" width="32" alt=""> | **Act** | Field crew | Accept, travel, arrive inside the site geofence, clean, add the after photo and quantities, on a phone that works offline. |
| <img src="docs/readme/icons/verify.svg" width="32" alt=""> | **Verify** | Drone re-check, then reviewer | A drone re-flies the site from the same angle. The reviewer compares before and after, then closes the case or sends it back. |
| <img src="docs/readme/icons/learn.svg" width="32" alt=""> | **Learn** | Controller and data team | Recurring zones, time per step, fleet and sensor health feed the next patrol plan. |

Every action lands in an append-only audit log, checked against the signed-in role on the server.

## In the command centre
<table>
<tr>
<td width="50%"><img src="docs/screenshots/overview.jpg" alt="Command centre overview"><br><b>Command centre.</b> Where every detection and case sits right now, from "to review" to "verified clean".</td>
<td width="50%"><img src="docs/screenshots/aerial-operations.jpg" alt="Aerial operations"><br><b>Aerial operations.</b> Drone patrols on Sentinel-2 imagery, alerts and replayed drone feeds side by side.</td>
</tr>
<tr>
<td><img src="docs/screenshots/fleet-3d.jpg" alt="Drone fleet with a 3D Mavic"><br><b>Drone fleet.</b> The planned hybrid fleet (DJI Mavic 3E, 3T, 3M and Mini 4 Pro) with batteries, service and health, in 3D.</td>
<td><img src="docs/screenshots/twin.jpg" alt="Coastal twin following a drone"><br><b>Coastal twin.</b> Al Mirfa in 3D. Click a drone to follow it along its patrol, with modelled tide levels, open cases and crews.</td>
</tr>
</table>

## Fly a patrol
<p align="center"><img src="docs/screenshots/flight-console.jpg" alt="Flight console: 3D aircraft over satellite imagery of Al Mirfa, camera view inset, simulated remote controller below" width="880"></p>

The flight console opens with control already granted, so you can fly straight away. The aircraft flies in 3D over Sentinel-2 imagery of the Al Mirfa shore, and the camera view sits in the corner. Fly with the on-screen remote or the keyboard (W A S D and the arrow keys), or send an **auto survey** that flies lawnmower lanes at 60 m and comes home. The console follows DJI's remote-control pattern: the pilot approves control and can take it back at any moment, with a geofence, a 120 m ceiling and automatic return home on low battery. **It is a simulation: no commands reach an aircraft.**

## In the field
A phone-first app for crews and the public. Installable, works offline, and syncs when the connection returns. Open it on a phone from [the live demo](https://abood.media/tatweer/demo/field.html).

<table>
<tr>
<td align="center" width="33%"><img src="docs/screenshots/field/home.jpg" width="240" alt="Field app home for a crew"><br><b>Home.</b> One card: your next task and one button to continue it.</td>
<td align="center" width="33%"><img src="docs/screenshots/field/task.jpg" width="240" alt="Task screen"><br><b>Task.</b> Five steps from accept to done, the due time and the way to the site.</td>
<td align="center" width="33%"><img src="docs/screenshots/field/receipt.jpg" width="240" alt="Report receipt"><br><b>Receipt.</b> A reference number and the steps the report goes through next.</td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/field/report-what.jpg" width="240" alt="Report step 1: pick what you saw"><br><b>Report, step 1.</b> Tap what you saw.</td>
<td align="center"><img src="docs/screenshots/field/report-details.jpg" width="240" alt="Report step 2: which one and how much"><br><b>Step 2.</b> Pick which one and how much. A photo is optional.</td>
<td align="center"><img src="docs/screenshots/field/report-where.jpg" width="240" alt="Report step 3: location found automatically"><br><b>Step 3.</b> The location fills itself in. Agree and send.</td>
</tr>
</table>

## Why it works
- **Drone first.** Patrols cover the coast on a schedule, so finding a problem does not depend on someone walking past.
- **A person signs off every step.** Drone detections are proposals. A named role reviews, decides and verifies, and the audit log shows who and when.
- **Explainable priority.** Each case score lists its factors and where each one came from.
- **Built for the field.** The crew app is an installable PWA that keeps working offline. Reporting takes four taps.
- **Drones that fit the budget.** A costed hybrid fleet: Mavic 3E for precise mapping, Mini 4 Pro scouts for frequent checks, Mavic 3T and 3M as specialist options, each with its real connection path (DJI Cloud API or Mobile SDK V5) and its wind and 40 °C heat limits.
- **Privacy built in.** Wildlife locations are stored at zone level only, public reports need consent, and there is no real personal data in the repo.
- **Roles and sign-in.** Eight roles, server-side checks on every write, salted password hashes, session limits and lockout.

## What is real and what is test data
This is a working MVP on test data. The demo runs a test scenario at real Al Mirfa coordinates, so anyone can run the full loop safely. Maps, Sentinel-2 satellite imagery and weather are live open data, credited in [`docs/DATA_PROVENANCE.md`](docs/DATA_PROVENANCE.md). Cases, crews and sensor readings are test records, and the aerial scenes are AI-generated test imagery, labelled as such in the app. Each input arrives through a defined source, so going live means connecting real drone feeds (DJI Cloud API or Mobile SDK V5), field reports and sensors. The rules, roles and audit trail stay the same.

## Tested with real people
Two people outside the team used the working core, and their feedback changed the product. Testers are not named. Full write-up: [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md).

| Tester | Demo role used | What changed because of them |
|---|---|---|
| Tester 1 | Environment controller, on a desktop | **Auto survey** missions in the flight console; clearer drone screens; desktop layout fixes |
| Tester 2 | Field crew lead, then public reporter, on a phone | Fewer keystrokes: choices instead of typing, location filled in automatically |
| Follow-up feedback | Field app, on a phone | The report became **three short steps** with icon tiles and one dropdown; the crew home shows only the next task |

## Run it in one minute
Needs Python 3 and a current browser. No install, no build step.

The live demo runs the same app on a PHP host, with [`deploy/php/`](deploy/php/) providing the shared state so phones and laptops work on one copy.

```bash
python scripts/serve.py            # then open http://localhost:8080
```

| Screen | URL | Try this |
|---|---|---|
| Command centre | http://localhost:8080/ | Pick **Environment controller** on the sign-in screen |
| Field app (phone) | http://localhost:8080/field.html | Pick **Visitor**, then report an issue in four taps |
| Flight console | http://localhost:8080/#/fleet/UAV-01/control | Fly with W A S D and the arrow keys, or **Fly auto survey** |
| Operations wall | http://localhost:8080/wall.html | The big-screen view for a control room |
| Coastal twin | http://localhost:8080/twin.html | Click a drone to follow it, drag the tide slider |

Open two screens side by side: a change in one shows in the other within a second. For a real phone on the same Wi-Fi, run `python scripts/serve.py 8080 --lan` and open `http://<this computer's IP>:8080/field.html` (trusted networks only).

## Sign-in and roles
- **Demo mode (default).** Pick a role and go: scenario data only. **Viewing as** switches role; **Reset** restores the scenario.
- **Secure mode.** `python scripts/serve.py --secure`. Only accounts sign in, and the server checks every change against the signed-in role.

```bash
python scripts/accounts.py users                       # scenario users and their roles
python scripts/accounts.py add controller1 usr_controller  # asks for a password (10+ characters)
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
