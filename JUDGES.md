# Dhafra Guard: proof for the judges

**From aerial detection to verified ground intervention.** One environmental operations platform for the Al Dhafra coast, built on commercially available drones and designed around the authorities and field teams already responsible for it.

Tatweer Hackathon 2026 · Track 1 Environment · Team The Wolves

Every claim below links to the screen, file or measurement that backs it. Status words are used strictly:

| Word | Meaning |
|---|---|
| **Implemented** | Our code, running and covered by tests |
| **Live** | Real open data fetched at run time (maps, imagery, weather) |
| **Recorded** | Real people or real outcomes, written down by the team |
| **Simulated** | Scenario data or a stand-in for a system we are not connected to |
| **Future** | Designed or costed, not built |

---

## 1. Three-minute guided demo
No install and no sign-up: each link opens the app with a demo role. To run it on your own machine instead, see [section 5](#5-how-to-run-it).

| Step | What to do | Link |
|---|---|---|
| 1 | **Plan a patrol.** Open Dhafra Intelligence (top bar) and type "Prepare a coastal litter survey at Al Mirfa tomorrow morning". Every field of the draft shows where its value came from | [Mission planning](https://abood.media/tatweer/demo/index.html?as=controller#/plan) |
| 2 | **Run our detector.** Our own model runs in your browser on a drone clip, a photo or your camera. Press *Log as observation* | [Smart Vision lab](https://abood.media/tatweer/demo/index.html?as=controller#/vision) |
| 3 | **Review what it found.** Accept, relabel or reject each box. A case opens with an explained priority, a due time and a proposed responsible authority | [Detections](https://abood.media/tatweer/demo/index.html?as=reviewer#/observations) |
| 4 | **Be the crew, on your phone.** Accept the task, arrive on site, add the after photo, or press *Report a problem* | [Field app](https://abood.media/tatweer/demo/field.html?as=crew) |
| 5 | **Watch it close.** The case closes only on evidence; the audit log shows who did what | [Cases](https://abood.media/tatweer/demo/index.html?as=reviewer#/cases) · [Audit log](https://abood.media/tatweer/demo/index.html?as=controller#/activity) |

The judges' page walks through the same path with QR codes and a cost calculator: [judges.html](https://abood.media/tatweer/demo/judges.html).

## 2. Hardware evidence
**We do not own a drone yet, and we do not build hardware.** The proposed pilot flies commercially available DJI aircraft (1 Mavic 3 Enterprise, 1 Mavic 3 Thermal and 5 to 10 Mini 3); they are costed, not bought ([feasibility, Revision 2](docs/FEASIBILITY.md)).

What runs on real hardware today:

| Evidence | Status |
|---|---|
| The command centre on laptops and the field app on testers' own phones, during 17 test sessions with 12 people ([test report](docs/TEST_REPORT.md)) | Recorded |
| Our litter detector running in a normal browser on a laptop or phone camera ([try it](https://abood.media/tatweer/demo/index.html?as=controller#/vision)) | Implemented |
| A phone and a laptop sharing one live copy of the data, changes visible within a second ([how](#5-how-to-run-it)) | Implemented |

Recordings of the app working (screen captures of the running software, on scenario data):

<p align="center"><img src="docs/readme/how-it-works.gif" alt="The Dhafra Guard loop running in the app: detect, check, dispatch, clean, verify, learn" width="820"></p>
<p align="center"><img src="docs/readme/live-vision.gif" alt="Smart Vision layers drawn live over three drone feeds" width="820"></p>
<p align="center"><sub>The drone footage in these clips is AI-generated test footage of Al Dhafra scenes. The boxes, outline and count are produced by the app, not drawn by hand.</sub></p>

More screens: [field app](docs/screenshots/field/), [flight console](docs/screenshots/flight-console.jpg), [coastal twin](docs/screenshots/twin.jpg), [wildlife](docs/screenshots/wildlife.jpg).

## 3. How it works: data flow
```mermaid
flowchart LR
  subgraph Sense
    D[Drone patrol<br/>simulated] --> V[Our detector<br/>in the browser]
    P[Public and crew<br/>phone reports] --> O
    V --> O[Observation<br/>with evidence]
    S[Sensors and tide<br/>scenario] --> A
  end
  O --> R{Reviewer<br/>if confidence below 0.8}
  R -->|accept| C[Case<br/>priority, due time,<br/>proposed authority]
  R -->|reject| X[Closed, kept in log]
  A[Access window] --> C
  C --> K[Crew task<br/>capacity, distance, shift]
  K --> F[Field app<br/>offline, geofenced arrival]
  F -->|Report a problem| SUP[Supervisor answers]
  SUP --> F
  F --> E[After photo<br/>and quantities]
  E --> VR[Drone re-check<br/>then sign-off]
  VR -->|clean| CL[Case closed]
  VR -->|not clean| K
  CL --> AN[Analytics and<br/>closure report]
```

Mission authorization runs beside it:
```mermaid
flowchart LR
  Q[Request in plain words] --> DR[Draft mission<br/>source on every field]
  DR --> CH[14 preflight checks]
  CH --> H[Prepare the application]
  H --> G[A person submits on<br/>drones.gov.ae]
  G --> REF[Reference recorded<br/>marked unverified]
  CH --> SIM[Simulated provider<br/>for the demo]
  SIM --> FC[Flight console<br/>take-off only with an active authorization]
```

**How the data is structured.** One state object, changed only by named actions in [`src/domain/store.js`](src/domain/store.js); each action is checked against the role in [`src/domain/permissions.js`](src/domain/permissions.js) and appended to `activity`, the audit log.

| Collection | Holds | Linked by |
|---|---|---|
| `observations` | A sighting from a drone, phone or sensor, with evidence assets and location | `zoneId`, `sourceId` |
| `detections` | Each box from the model, its score, model version and review status | `observationId` |
| `cases` | The incident: priority with its factors, due time, status | `observationIds`, `zoneId` |
| `tasks` | Crew work: accept, en route, arrived, evidence, blocker and answer | `caseId`, `crewId` |
| `authorizations` | Mission plans, checks, lifecycle history, handoff reference | aircraft, pilot, zone |
| `zones`, `crews`, `users`, `fleet` | The scenario: places, teams, people, aircraft and batteries | ids |
| `activity` | Append-only log: time, actor, action, summary | every entity |

## 3b. Thermal: drone and satellite
Two separate layers. Neither is presented as something it is not.

**Mavic 3T thermal console (simulated).** Open [the flight console for UAV-06](https://abood.media/tatweer/demo/index.html?as=controller#/fleet/UAV-06/control), press **Patrol demo** or **Take off**, then switch the camera between **Visual, Thermal and Fusion**. You get White Hot, Black Hot, Ironbow and Rainbow palettes, fusion opacity, a split view, automatic gain with a temperature scale, a centre spot reading, a click-to-inspect spot reading and a "mark above 45 °C" isotherm. Warm bodies (the pilot and vehicle at launch, a cormorant roost, people, warm engines, small fires) are placed along the approved route. **Photo** then **Send for specialist review** files a staff-only *thermal anomaly* observation, marked synthetic. The image is a model, not a measurement: a 640 × 512 class sensor (the Mavic 3T's thermal resolution) over a simulated dawn scene, with each surface given a plausible temperature. Every reading is labelled *simulated*.

**Satellite surface temperature (real).** On the [Map](https://abood.media/tatweer/demo/index.html?as=controller#/map), *Surface temperature (satellite)* adds live NASA GIBS tiles: VIIRS on NOAA-20 daily (750 m) or the MODIS Aqua 8-day composite (1 km). Each pixel is about 1 km, so it shows regional heat patterns (sabkha, desert, built-up land, coast), not individual objects. Gaps are cloud or missing passes. Imagery: NASA GIBS, NASA EOSDIS. Data: NASA LP DAAC / LANCE.

**What thermal is good for here:** wildlife and roost counts at dawn or dusk, people or vehicles in protected areas at night, hot spots and small fires, and warm engines at the shore. **What it cannot reliably do on its own:** confirm an oil sheen, judge water quality, or find submerged animals (water hides body heat). Those stay with RGB review, sampling and specialists.

## 4. What is new, and where to see it
We do not build aircraft; the original work is in the software. The parts on their own are not new. What is new is one workflow that runs from detection to verified clean-up for one coastline, with the rules below in our own code. More in [docs/NOVELTY.md](docs/NOVELTY.md).

| Innovation | See it | Code |
|---|---|---|
| Our own litter detector, trained for this project, running in the browser, measured on photos it never saw | [Smart Vision lab](https://abood.media/tatweer/demo/index.html?as=controller#/vision) | [`models/`](models/), [model card](docs/MODEL_CARD.md) |
| A second model that checks the first: it sets aside shells, rocks, seaweed and driftwood the litter detector boxed. On held-out objects at drone scale, 92 called litter by the detector alone, 7 after the filter; 94% of litter kept. Tested with a control after it first fooled us | [Smart Vision lab](https://abood.media/tatweer/demo/index.html?as=controller#/vision), *Visible* | [`natural_filter.py`](ml/natural_filter.py), [`eval_layers.py`](ml/eval_layers.py), [model card](docs/MODEL_CARD.md) |
| Our thermal detector: people, vehicles and bicycles in drone infrared frames, mAP50 0.66 on 579 frames it never trained on | [Smart Vision lab](https://abood.media/tatweer/demo/index.html?as=controller#/vision), *Thermal* | [`thermal.py`](ml/thermal.py), [model card](docs/MODEL_CARD.md) |
| Explained priority: every case shows the factors and weights that ranked it | [A case](https://abood.media/tatweer/demo/index.html?as=reviewer#/cases) | [`priority.js`](src/domain/priority.js) |
| Crew choice by capacity, distance and shift | [Crews](https://abood.media/tatweer/demo/index.html?as=controller#/crews) | `crewSuggestions` in [`store.js`](src/domain/store.js) |
| A case closes only on evidence: after photo, drone re-check, sign-off | [Field app](https://abood.media/tatweer/demo/field.html?as=crew) | `VERIFY_CLOSE` in [`store.js`](src/domain/store.js) |
| Proposed responsible authority per incident, with the reason | Any case page | [`routing.js`](src/domain/routing.js) |
| Crew escalation: a blocker from the phone, an answer from the supervisor | Field app, *Report a problem* | `TASK_BLOCKED`, `TASK_UNBLOCK` in [`store.js`](src/domain/store.js) |
| Dhafra Intelligence: drafts missions from plain words, picks aircraft by capability, finds blockers and proposes fixes. Every record change waits for a person; it cannot submit, authorize or fly | [Mission planning](https://abood.media/tatweer/demo/index.html?as=controller#/plan) | [`intel.js`](src/domain/intel.js) |
| Mission authorization lifecycle with 14 preflight checks and a launch gate | [Mission planning](https://abood.media/tatweer/demo/index.html?as=controller#/plan) | [`missionauth.js`](src/domain/missionauth.js) |
| Fleet roles: Scout (Mini 3) for routine patrol, Survey (Mavic 3E), Thermal (Mavic 3T); the agent picks Scout first and says why | [Fleet](https://abood.media/tatweer/demo/index.html?as=controller#/fleet) | `scoutFirst` in [`agent.js`](src/domain/agent.js) |
| Aircraft and battery health decide which drone may fly | [Fleet](https://abood.media/tatweer/demo/index.html?as=controller#/fleet) | [`fleet.js`](src/domain/fleet.js) |
| Wildlife locations kept at zone level | [Wildlife](https://abood.media/tatweer/demo/index.html?as=controller#/wildlife) | [`wildlife.js`](src/ui/wildlife.js) |
| The same loop runs with no drones at all, from phone reports | [Field app report](https://abood.media/tatweer/demo/field.html#/report) | [`store.js`](src/domain/store.js) |

## 5. How to run it
Needs Python 3 and a current browser. No install and no build step.
```bash
git clone https://github.com/yousef-al-toum/dhafra-guard.git
cd dhafra-guard
python scripts/serve.py            # then open http://localhost:8080
```
- Command centre: `http://localhost:8080/` · Field app: `http://localhost:8080/field.html` · Judges' page: `http://localhost:8080/judges.html`
- A phone on the same Wi-Fi: `python scripts/serve.py 8080 --lan`, then open `http://<this computer's IP>:8080/field.html` (trusted networks only).
- Secure mode with real accounts and server-side role checks: `python scripts/serve.py --secure` (see the [README](README.md#sign-in-and-roles)).

**How the code works.** Plain ES modules, no framework. All business rules live in pure functions in [`src/domain/`](src/domain/); the screens in `src/ui/`, `src/field/`, `src/wall/` and `src/twin/` only render state and dispatch actions. [`scripts/serve.py`](scripts/serve.py) (Python standard library) serves the files, keeps one shared state at `/api/state` with long-poll sync, and checks sign-in and writes. The detector runs client-side from the weights in `models/`. Full layout: [README, How it is built](README.md#how-it-is-built).

**Tests.**
```bash
node --test                                           # 151 JavaScript tests (plus 11 Python tests)
python -m unittest discover -s tests -p "test_*.py"   # 11 tests
```
They cover the workflow rules, role permissions, mission authorization, routing and escalation, the assistant's policy limits, the benchmark and both cost models.

## 6. Evidence
### Model evaluation
| Measure | Result |
|---|---|
| AP at IoU 0.5 on 62 held-out drone photos (401 items) | **0.69** |
| At the working threshold | 86% of boxes are litter; 64% of items found |
| False alarms on Al Dhafra wildlife footage with no litter | 0.34 per frame |

Held-out photos are public drone imagery from outside the UAE; the wildlife frames are AI-generated. A test on our own photos of UAE ground is written ([protocol](docs/evidence/REAL_PHOTO_TEST.md)) but not yet run. Full card: [docs/MODEL_CARD.md](docs/MODEL_CARD.md).

### Operations research (simulated)
Our dispatch rules against simple baselines, 200 simulated days each: high-priority items reached **24% faster** than first come, first served (0.81 h against 1.06 h at 25 incidents a day), with fewer missed due times. The cost, which we show: low-priority items wait longer. Method, results and where we lose: [docs/OPERATIONS_RESEARCH.md](docs/OPERATIONS_RESEARCH.md).

### Real people (recorded)
- **12 people outside the team** used it: 2 on 15 December and 10 adults in Al Ain on 18 December (IT staff, media professors and students, clean-up volunteers, a health and safety officer), who retested on 19 December; their UI, UX and flow suggestions were applied the same day. 17 testing sessions in total with the same people, about 10 to 15 minutes each. [Test report](docs/TEST_REPORT.md)
- Each finding, the change it caused, its commit and its retest: [FEEDBACK_TRACEABILITY.md](docs/evidence/FEEDBACK_TRACEABILITY.md).
- Testers are anonymous by their choice; the team can put a verifier in touch on request.

### Collaboration
**None claimed.** The organisations in section 7 are prospective users. We have no agreement, letter or confirmed collaboration with any of them, and the app sends them nothing.

## 7. Feasibility, cost and pilot plan
**Established hardware, original intelligence.** Commercial aircraft mean existing supply chains, spare parts and maintenance, less engineering risk and a faster route to a pilot. Integration limits are stated per model: the Mavic 3E and 3T would connect through DJI Pilot 2 and the DJI Cloud API; the Mini 3 only through a phone app built on DJI Mobile SDK V5, with no remote fleet control.

| Reference pilot (Revision 2) | AED |
|---|---|
| Setup, 8 aircraft, with a 15% contingency | 204,275 |
| 90-day pilot envelope | 257,214 |
| 3-year total (830,186 of it cash; the rest is reassigned staff time) | 1,796,186 |
| Cost per mission, 690 missions a year | 868 |
| Software first, no aircraft: setup | 31,000 |

GCAA and EAD permission fees and real supplier quotes are kept as **missing**, not guessed. Every input is labelled listed, assumption or missing in [`src/domain/pilotplan.js`](src/domain/pilotplan.js), checked by [`tests/pilotplan.test.mjs`](tests/pilotplan.test.mjs).

**Phased deployment.** Phase 0 baseline (days 0 to 30), Phase 1 initial regional pilot at Al Mirfa (31 to 90), Phase 2 operational validation against targets agreed beforehand, with a stop-or-go gate, Phase 3 regional expansion (91 to 180 and later). [Roadmap and operating model](docs/FEASIBILITY.md#operating-model).

**Prospective users** (not partners): Al Dhafra Region Municipality (inspectors, cleanliness and field operations), Environment Agency – Abu Dhabi (inspectors, wildlife and protected areas), GCAA and the [UAE Drones platform](https://drones.gov.ae/) (authorization, future UTM), Tadweer Group and Tajmee'e (waste collection), DMT and TAMM (future integration). Roles and sources: [README, Who would use it](README.md#who-would-use-it).

**Regulation.** Built around Federal Decree by Law No. 26 of 2022, GCAA CAR-UAC and Abu Dhabi Decision No. 48 of 2024. Where no API is confirmed, a person submits on the official platform; Dhafra Guard never issues or imitates an authorization. [REGULATORY_ALIGNMENT.md](docs/REGULATORY_ALIGNMENT.md).

**One platform, multiple missions.** Litter and lost nets run the full loop; oil sheen, dumping, wildlife, protected areas and mangroves share the same map, cases, crews and audit log at lower maturity; agriculture and water are future modules. [Maturity table](README.md#one-platform-multiple-missions).

## 8. What is real
| Part | Status | Notes |
|---|---|---|
| Litter detector | Implemented | Our model; accuracy above |
| Natural-object filter (layer 2) | Implemented | Our model; trained on open-licence photos from other coasts, not yet checked on our own flights |
| Thermal detector | Implemented | Our model on real drone infrared frames (HIT-UAV), not yet Al Dhafra frames |
| Cases, tasks, roles, audit log, escalation | Implemented | Rules engine with tests |
| Field app on phones, offline, shared state | Implemented | Used by testers on their own phones |
| Dhafra Intelligence assistant | Implemented | Rules, no language model; human approval for every record change |
| Maps, satellite imagery, weather | Live | OpenStreetMap, Sentinel-2, Esri imagery, a public weather service |
| Satellite land-surface temperature | Live | NASA GIBS (VIIRS, MODIS), about 1 km per pixel |
| Drone thermal view and readings | Simulated | A Mavic 3T class sensor model over a simulated scene; not measured temperature |
| Tester sessions and feedback | Recorded | 12 people, anonymous |
| Drone flights, telemetry, footage | Simulated | No aircraft is controlled; footage is AI-generated |
| Flight authorization decisions | Simulated | A labelled mock provider; manual handoff to drones.gov.ae is the real route |
| Cases, people, crews and sensor readings in the demo | Simulated | A fictional scenario at real Al Mirfa places |
| Responsible authority | Implemented as a proposal | No organisation is connected |
| DJI Cloud API and Mobile SDK link, on-drone AI | Future | Designed and costed |
| Links to authority systems, UTM | Future | Depend on approvals |

## 9. Known limits
- No drone has flown for this project; detection accuracy on real Al Dhafra flights is unknown.
- The real-photo and staged field tests are written and not yet run.
- Cost inputs marked assumption or missing need supplier and authority quotes.
- The interface is English only.
- Hand-checked behaviour and remaining risks: [docs/QA_REPORT.md](docs/QA_REPORT.md).
