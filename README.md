<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo-on-dark.png">
    <img src="assets/brand/kit/horizontal-transparent.png" alt="Dhafra Guard" width="420">
  </picture>
</p>

<p align="center">
  <b>From aerial detection to verified ground intervention.</b><br>
  One environmental operations platform for the Al Dhafra coast, built on commercially available drones and designed around the authorities and teams already responsible for it.<br>
  Tatweer Hackathon 2026 · Track 1: Environment · Team The Wolves
</p>

<p align="center">
  <img alt="Licence: MIT" src="https://img.shields.io/badge/code-MIT-006588">
  <img alt="No build step" src="https://img.shields.io/badge/build-none%20needed-006548">
  <img alt="Tests" src="https://img.shields.io/badge/tests-151%20Node%20%2B%2011%20Python-B99A50">
  <img alt="Field app works offline" src="https://img.shields.io/badge/field%20app-works%20offline-22282A">
</p>

<p align="center"><b><a href="JUDGES.md">JUDGES.md: all the proof in one file</a></b> · <b><a href="https://abood.media/tatweer/demo/judges.html">For judges: the three-minute path</a></b> · <b><a href="https://abood.media/tatweer/demo/">Open the live demo</a></b> · no install, pick a demo role · open <a href="https://abood.media/tatweer/demo/field.html">the field app</a> on a phone and watch its reports reach the desktop live</p>

<p align="center"><img src="docs/readme/devices.jpg" alt="Dhafra Guard on three screens: the operations wall, the command centre on a tablet and the field app on a phone" width="900"></p>
<p align="center"><sub>One live system on every screen: the operations wall for the control room, the command centre for reviewers and controllers, the field app for crews and the public. Screens show the demo scenario.</sub></p>

<p align="center"><b><a href="https://abood.media/tatweer/media/dhafra-guard-trailer.mp4">Watch the trailer</a></b> · <b><a href="https://abood.media/tatweer/media/dhafra-guard-pitch.pdf">Pitch deck (PDF)</a></b> · <a href="https://abood.media/tatweer/media/dhafra-guard-pitch.pptx">Pitch deck (PPTX)</a></p>

## Rate us in five minutes
| Criterion | What to check | Proof in one click |
|---|---|---|
| **Problem and fit** | A real Al Dhafra coastal problem, with the people who would use it | [The problem](#the-problem), [who would use it](#who-would-use-it) |
| **Working product** | The full loop runs live: patrol, AI detection, review, case, crew on a phone, evidence, verified close | [Live demo](https://abood.media/tatweer/demo/), [judges path](https://abood.media/tatweer/demo/judges.html) |
| **Original AI** | Three models we trained, measured on held-out data: litter 86% precision; shells and rocks wrongly flagged drop from 92 to 7; thermal mAP50 0.66 | [Detection stack](#our-detection-stack-three-models-in-layers), [Smart Vision lab](https://abood.media/tatweer/demo/index.html?as=controller#/vision) |
| **Innovation** | Layered AI, thermal drone view, an operations agent with human approval, a digital twin | [Flight console](https://abood.media/tatweer/demo/index.html?as=controller#/fleet/UAV-06/control), [operations agent](https://abood.media/tatweer/demo/index.html?as=controller#/agent) |
| **Tested with people** | 12 people outside the team over three rounds; every finding traced to a change | [Tested with real people](#tested-with-real-people) |
| **Feasibility** | Commercial drones, a costed pilot, and a software-first start with no aircraft | [Established hardware](#established-hardware-our-operations-and-intelligence), [feasibility study](docs/FEASIBILITY.md) |
| **Engineering quality** | 162 automated tests (151 JavaScript, 11 Python), open source, honest labels on every simulation | [Tests](#tests), [JUDGES.md](JUDGES.md) |

## What it guards
| <img src="docs/readme/icons/sense.svg" width="28" alt=""><br>**Clean coast** | <img src="docs/readme/icons/verify.svg" width="28" alt=""><br>**Marine Watch** | <img src="docs/readme/icons/review.svg" width="28" alt=""><br>**Wildlife** | <img src="docs/readme/icons/learn.svg" width="28" alt=""><br>**Coast sensing** |
|---|---|---|---|
| Litter, lost nets, tar and dumping, found from the air. A crew cleans it and a drone proves it. | Oil sheen and water pollution. A drift forecast shows where a slick lands; a sampling team goes, not a clean-up crew. | Dugongs, turtles, oryx herds and seabirds, counted on patrol. Locations stay private. | Water quality, tide, weather and smart-bin sensors feed every decision. Agriculture and water are future modules. |

---

## The problem
The Al Dhafra coast is long, remote and home to mangroves, turtles and dugongs, and litter, lost fishing nets, oil sheen and dumped waste can reach it. Our working hypotheses, which we are testing with the people we interview, not established facts about any agency:

- Sightings may travel informally (calls, photos in chat groups) rather than through one shared record.
- Remote stretches may be seen only occasionally, so problems can sit unnoticed.
- It may be hard to see at a glance what is open, who is on it, and whether a site was really cleaned.

If these hold, a shared, drone-first record should shorten the time from sighting to verified clean-up.

Why it matters here, with sources (dugongs, turtles, Marawah, lost nets at Al Mirfa): [`docs/PROBLEM.md`](docs/PROBLEM.md). What is new, and what is not: [`docs/NOVELTY.md`](docs/NOVELTY.md).

## The idea
**Drones do the looking, AI does the spotting, people do the cleaning.** Patrols fly the shore, our models flag litter, nets, oil sheen and wildlife, a person confirms, a crew cleans up, and a drone flies back to prove it.

## How it works
<p align="center"><img src="docs/readme/how-it-works.gif" alt="The Dhafra Guard loop in motion: detect, check when unsure, dispatch, clean, verify, learn" width="880"></p>
<p align="center"><sub>The loop as it runs in the app, on demo data.</sub></p>

| | Step | Who | What happens |
|---|---|---|---|
| <img src="docs/readme/icons/sense.svg" width="32" alt=""> | **Detect** | Drones and their on-board AI | Survey flights cover the shore lane by lane. The AI flags litter, nets, oil sheen and wildlife live, with a confidence for each, and raises an alert. Phone reports and sensors fill the gaps. |
| <img src="docs/readme/icons/review.svg" width="32" alt=""> | **Check** | A coastal reviewer, only when needed | Scenario detections below 0.8 confidence, and every detection from our trained model, wait for a person to accept, relabel or reject. Anyone on the team can also raise, correct or add to what the AI found. |
| <img src="docs/readme/icons/decide.svg" width="32" alt=""> | **Dispatch** | Automatic | A confident detection opens a case by itself, with an explained priority, a due time from the tide window and a suggested crew by capacity, distance and shift. The controller can override. |
| <img src="docs/readme/icons/act.svg" width="32" alt=""> | **Clean** | Field crew | The people on the ground: accept, travel, arrive inside the site geofence, clean, add the after photo and quantities, on a phone that works offline. |
| <img src="docs/readme/icons/verify.svg" width="32" alt=""> | **Verify** | Drone re-check and AI, then a person if unclear | A drone re-flies the site from the same angle and the AI compares before and after. The case closes, or goes back to the field. |
| <img src="docs/readme/icons/learn.svg" width="32" alt=""> | **Learn** | Controller and data team | Recurring zones, time per step, fleet and sensor health feed the next patrol plan. |

Every action lands in an append-only audit log, checked against the signed-in role on the server.

## Established hardware. Our Operations and Intelligence.
We do not build aircraft. The proposed pilot flies commercially available DJI drones, so the work goes into the software that turns flights into action: detection, mission orchestration, the digital twin, incident management, the assistant, regulatory readiness and ground-crew coordination. This means less engineering risk, existing supply chains, spare parts and maintenance, a shorter route to a pilot, less capital up front, and a fleet that can be standardised or changed later.

| Aircraft (proposed pilot) | Job | How Dhafra Guard would connect |
|---|---|---|
| 1 × DJI Mavic 3 Enterprise (**Survey**) | Mapping, re-checks, RTK positioning | DJI Pilot 2; DJI Cloud API for telemetry and media |
| 1 × DJI Mavic 3T (**Thermal**) | Thermal wildlife counts, dawn and dusk checks. 640 × 512 thermal, 12 μm, 30 Hz; spot and area temperature, -20 to 150 °C (High Gain), ±2 °C or ±2% (DJI specifications) | As the Mavic 3E |
| 5 to 10 × DJI Mini 3 (**Scout**) | Routine RGB patrol | A phone app built on DJI Mobile SDK V5 |

None of these links runs in the demo: the flight console is a simulator and no commands reach an aircraft. Costs are in [the feasibility study](docs/FEASIBILITY.md) (Revision 2).

## One platform, multiple missions
The same map, cases, crews, field app, fleet, audit log and assistant serve every mission, so a new environmental problem adds a module, not another fleet, app and control room. Maturity differs by module:

| Mission | What runs today | Next step to scale |
|---|---|---|
| Coastal litter and lost nets | Full loop, own detector on the device, verified close | Fine-tune on Al Dhafra flights; add a lost-net class |
| Suspected oil sheen | Sampling cases, drift forecast, sampling team flow | Train a sheen model on pilot flights; lab confirmation stays in the loop |
| Illegal dumping | Same loop; reviewers label dumping | Add dumping classes from the labels reviewers already make |
| Marine and desert wildlife | Sighting review, zone-level privacy, permit gating | Extend our thermal model from people and vehicles to species (species detections shown are scenario replays) |
| Protected-area surveillance | Permit and EAD-zone checks in mission planning | Plug in live airspace and protected-area feeds |
| Mangrove monitoring | Habitat layers on the map | Add satellite vegetation indices and change detection |
| Agriculture and water | Prototype kept out of the demo | Add field sensors with a partner use case |
| Incident coordination | Built: routing, crews, escalation, reporting | Connect to authority systems once approved |

## Who would use it
These are **prospective** stakeholders. None of them is a partner, customer or endorser of Dhafra Guard, and no data is exchanged with them.

| Organisation | Possible users | Possible role |
|---|---|---|
| Al Dhafra Region Municipality | Inspectors, public cleanliness teams, supervisors, operations centre | Lead deployment candidate: beach and campsite cleanliness, illegal dumping, clean-up verification. It already uses an [AI-assisted road sweeper](https://www.mediaoffice.abudhabi/en/transport/al-dhafra-region-municipality-utilises-ai-to-support-public-cleanliness-operations/) (July 2026) |
| Environment Agency – Abu Dhabi (EAD) | Inspectors, rangers, marine and wildlife specialists | Marine pollution, protected areas and wildlife; office in Madinat Zayed |
| GCAA and the UAE Drones platform | Operator, pilots | Registration, licences and flight authorization; Dhafra Guard prepares the application and a person submits it on [drones.gov.ae](https://drones.gov.ae/) |
| Tadweer Group (Tajmee'e) | Collection crews and dispatch | Waste collection; Tajmee'e is [rolling out across Al Dhafra](https://www.tadweer.ae/media/al-dhafra-mobilisation-awareness-campaign-tajmeee-waste-collection), with Al Mirfa scheduled for December 2026 |
| Department of Municipalities and Transport; TAMM | Programme owners; residents | Regional scale-up; a future route for public reports |

Each case shows a proposed responsible authority with the reason (`src/domain/routing.js`).

## What we measured
Every number below comes from a file in this repository that anyone can rerun.

| Claim | Result | Evidence |
|---|---|---|
| Our litter detector works on drone photos it never saw | AP50 0.69; 86% of its boxes are litter, it finds 64% of items (401 items, 62 photos); 0.34 false alarms per frame on simulated Al Dhafra wildlife scenes with no litter (generated clips and stills, not field footage) | [Model card](docs/MODEL_CARD.md) |
| Our dispatch rules get crews to high-priority items sooner | 24% faster than first come, first served at 25 incidents a day, about half the wait at 35; fewer missed due times. The trade-off: at 25 a day the average item waits about 8 minutes longer and the slowest 10% about 38 minutes longer | [Operations research](docs/OPERATIONS_RESEARCH.md), simulated |
| It can start with no drones | AED 3,000 in equipment (a tablet and beach signs), AED 31,000 fully budgeted setup with set-up work included; a reference pilot with 1 Mavic 3E, 1 Mavic 3T and 6 Mini 3 (Rev 2) | [Feasibility](docs/FEASIBILITY.md) |
| People outside the team can run the loop | 12 people: 2 on 15 Dec, then 10 in Al Ain on 18 Dec, retested 19 Dec; 17 testing sessions in total, about 10 to 15 minutes each. Every finding traced to a change | [Test report](docs/TEST_REPORT.md), [feedback to change](docs/evidence/FEEDBACK_TRACEABILITY.md) |
| A staged field comparison, manual vs Dhafra Guard | Protocol and claim committed before measuring | [Protocol](docs/evidence/EXPERIMENT_PROTOCOL.md) |

## Smart Vision
The on-board AI. It watches every frame of a patrol and calls what it sees, live.

<p align="center"><img src="docs/readme/live-vision.gif" alt="Smart Vision layers playing live on three drone feeds: boxes on litter, a shaded outline following an oil sheen, and a head count of six oryx" width="840"></p>
<p align="center"><sub>Layers drawn live over drone feeds in the app. Footage is AI-generated; the boxes, outline and count come from the vision layer, not by hand.</sub></p>

| It sees | How |
|---|---|
| Litter, nets, tar, tyres | Real-time object detection |
| Oil sheen | Surface segmentation |
| Wildlife, one animal or a whole herd | Wildlife classes, with a head count |
| How sure it is | Planned on-board rule: 0.8 or more opens a case; below that, a person decides first. Every detection from our trained model goes to a person to confirm before a crew is sent |
| Its own mistakes | Every correction becomes training data |

Detection runs on the edge: drone, field computer or browser. An image is uploaded only when someone logs it as evidence.

On the drone feeds, Smart Vision draws its layer live over the video: a shaded outline that follows an oil sheen as it drifts, nets caught in mangrove roots, and a steady head count for an oryx herd or a dugong pair. Counts and outlines from an uncalibrated model always go to a person to confirm.

**Our own litter detector.** We trained it for this project and it runs in your browser (ONNX Runtime Web), so detection needs no server; an image is uploaded only if you log it as evidence. On drone photos from flights it never saw in training, 86% of its boxes are litter and it finds 64% of the items (AP50 0.69). On Al Dhafra wildlife footage with no litter it raises 0.34 false alarms per frame. Its scores are not yet calibrated for this coast, so a person checks every find. Results, data and limits: [`docs/MODEL_CARD.md`](docs/MODEL_CARD.md). Training code: [`ml/`](ml/).

**Try it.** Open **Smart Vision lab** to run it live on drone clips or on your own photo or video. Or open any detection in the command centre and press **Run Smart Vision**.

## Operations agent
Six rule-based agents (vision, triage, dispatch, verify, fleet, deadlines) watch the live state and propose the next step, each with its evidence and what happens if nobody acts. You set each kind of step to Off, Ask me or Auto. Auto steps wait 12 seconds and can be stopped, Pause stops everything, and guardrails keep a person on high-priority work, sensitive habitat, possible oil and closing a case. Every step lands in the audit log, marked as run by the agent. No language model: the rules are written down and tested.

## In the command centre
Click any screenshot to open that page in the live demo.

<table>
<tr>
<td width="50%"><a href="https://abood.media/tatweer/demo/#/overview"><img src="docs/screenshots/overview.jpg" alt="Command centre overview"></a><br><b>Command centre.</b> Where every detection and case sits right now, from "to review" to "verified clean".</td>
<td width="50%"><a href="https://abood.media/tatweer/demo/#/aerial"><img src="docs/screenshots/aerial-operations.jpg" alt="Aerial operations"></a><br><b>Aerial operations.</b> Drone patrols on Esri World Imagery, alerts and replayed drone feeds side by side.</td>
</tr>
<tr>
<td><a href="https://abood.media/tatweer/demo/#/fleet"><img src="docs/screenshots/fleet-3d.jpg" alt="Drone fleet with a 3D Mavic"></a><br><b>Drone fleet.</b> The Rev 2 pilot fleet (1 DJI Mavic 3E, 1 Mavic 3T, 6 Mini 3) with batteries, service and health, in 3D.</td>
<td><a href="https://abood.media/tatweer/demo/twin.html"><img src="docs/screenshots/twin.jpg" alt="Coastal twin following a drone"></a><br><b>Coastal twin.</b> Al Mirfa in 3D. Click a drone to follow it along its patrol, with modelled tide levels, open cases and crews.</td>
</tr>
</table>

## Fly a patrol
<p align="center"><a href="https://abood.media/tatweer/demo/#/fleet/UAV-03/control"><img src="docs/screenshots/flight-console.jpg" alt="Flight console on UAV-03, a Mini 3: 3D aircraft over detailed satellite imagery of Al Mirfa, street minimap, camera view inset, mission authorization panel and simulated remote below" width="880"></a></p>
<p align="center"><a href="https://abood.media/tatweer/demo/#/fleet/UAV-06/control"><img src="docs/screenshots/flight-thermal.jpg" alt="Flight console in thermal mode on UAV-06, a Mavic 3T: Ironbow palette, on-board thermal AI labelling warm bodies, a warm engine and a hot spot, with temperature scale and mission authorization panel" width="880"></a></p>
<p align="center"><sub>Thermal mode on UAV-06 (Mavic 3T). The thermal view is simulated in the browser from satellite imagery and placed heat sources, not real footage.</sub></p>

The flight console opens with control granted. Before take-off, the **mission readiness** card checks the plan against a simulated permission (window, altitude ceiling, area, aircraft registration and camera clearance) and asks a mock UTM provider for clearance. Each drone starts where its footage was filmed and flies in 3D over detailed satellite imagery (Esri) with the town's buildings in 3D, built from open footprint data. A street minimap sits bottom left and the camera view top right. Fly with the on-screen remote or the keyboard (W A S D and the arrow keys), or send an **auto survey** that flies lawnmower lanes at 60 m and comes home. The console follows DJI's remote-control pattern: the pilot approves control and can take it back at any moment, with the aircraft's own geofence and height limit, and automatic return home on low battery. If the aircraft has no usable authorization, the demo issues a simulated one on the spot, so take-off always works; the planner shows each step and each refusal for anyone who wants them. Press **Patrol demo** for a 90-second patrol: clearance, take-off, beach strip, zoom, detection, return home. **It is a simulation: no commands reach an aircraft.**

## Our detection stack: three models, in layers
We trained three models for this project and they work together. Each one does one job, and the second checks the first.

```mermaid
flowchart LR
  F[Drone frame, visible] --> L1[Layer 1: litter detector<br>finds every candidate]
  L1 --> L2[Layer 2: natural-object filter<br>shell, rock, seaweed, driftwood,<br>crab, mangrove root, bare ground?]
  L2 -->|litter| K[Litter box]
  L2 -->|belongs on the beach| A[Set aside, shown greyed]
  T[Drone frame, thermal] --> T1[Thermal detector<br>people, vehicles, bicycles]
  T --> T2[Heat rules<br>hot spot, warm engine, roost]
  K --> P[A person confirms]
  T1 --> P
  T2 --> P
```

| Model | Job | Trained on | Result on data it never trained on | Size, speed |
|---|---|---|---|---|
| **Litter detector** (layer 1) | Box every possible litter item | 283 UAVVaste drone photos, 1,509 boxes drawn by people; real litter pasted on Al Dhafra coast frames; wildlife frames with no litter | AP50 0.69; 86% of boxes are litter (IoU 0.5), finds 64% (401 items, 62 photos) | 11.4 MB, about 0.5 s a frame in a browser |
| **Natural-object filter** (layer 2) | Say whether a box is litter or something that belongs on a beach | Litter crops from the same drone photos; 493 openly licensed photos of shells, rocks, seaweed, driftwood, crabs and mangrove roots, shrunk to drone scale; Al Dhafra ground | Of 104 shells, rocks, seaweed and driftwood at drone scale, layer 1 alone calls 92 litter; after layer 2, 7. It keeps 94% of litter shown the same way | 16.9 MB, one batch per frame |
| **Thermal detector** | Find people, vehicles and bicycles by heat | HIT-UAV: 2,029 drone infrared frames, 17,518 boxes, 60 to 130 m, day and night | mAP50 0.66 (vehicle 0.79, person 0.66, bicycle 0.53) on 579 test frames; at threshold 0.4, 69% of boxes are right and it finds 71% | 11.4 MB, about 1.4 s a frame in a browser |

All three run on the device (ONNX Runtime Web), so no image leaves it, and every find still goes to a person.

**Why a second layer.** A beach is full of things that look like litter from 30 m up: shells, pale rocks, clumps of seaweed, bleached driftwood. Our litter detector, on its own, called 92 of 104 such objects litter. Retraining it to ignore them would cost it litter it should find. So a second model looks only at the boxes the first one draws, with some sand around each, and answers *litter* or names what it is. Boxes it is confident are natural (0.8 or more) are set aside, not deleted: the reviewer sees them greyed, labelled *Sea shell, not litter*. On real held-out drone photos it costs little: 3 of 255 found items are set aside (recall 63.6% to 62.8%), and precision moves from 86.1% to 86.3%. Coast frames with no litter barely change (0.34 to 0.32 false alarms a frame): the filter does not see shells or rocks in most of those boxes, so they stay for layer 1 to improve on.

**How we kept it honest.** The first version of the filter looked too good: it set aside every natural object in the test. We checked why with a control: real litter pasted onto the coast the same way. It set aside 84% of that too. It had learned "pasted" rather than "shell". We fixed the training so litter is pasted the same way half the time, retrained, and kept the control in the evaluation. The numbers above are from the fixed model; it keeps 132 of 141 pasted litter items as litter. The full threshold sweep is in `models/dhafra-natural-v1.json`. Natural-object photos are close-ups from other coasts, shrunk to drone scale: the next step is labelled shells and rocks from our own Al Mirfa flights.

**Try it.** In the [Smart Vision lab](https://abood.media/tatweer/demo/index.html?as=controller#/vision), *Visible: litter* runs layers 1 and 2 on drone clips, your camera or your own file. *Thermal: people and vehicles* runs the thermal detector on real drone infrared frames from the HIT-UAV test split. Training code, evaluation and results: [`ml/`](ml/), [`docs/MODEL_CARD.md`](docs/MODEL_CARD.md).

## Thermal: drone and satellite
Two separate layers. Neither is presented as something it is not.

**Mavic 3T thermal console (simulated).** Open [the flight console for UAV-06](https://abood.media/tatweer/demo/index.html?as=controller#/fleet/UAV-06/control), press **Patrol demo** or **Take off**, then switch the camera between **Visual, Thermal and Fusion**. You get White Hot, Black Hot, Ironbow and Rainbow palettes, fusion opacity, a split view, automatic gain with a temperature scale, a centre spot reading, a click-to-inspect spot reading and a "mark above 45 °C" isotherm. Warm bodies (the pilot and vehicle at launch, a cormorant roost, people, warm engines, small fires) are placed along the approved route. **Photo** then **Send for specialist review** files a staff-only *thermal anomaly* observation, marked synthetic. The image is a model, not a measurement: a 640 × 512 class sensor (the Mavic 3T's thermal resolution) over a simulated dawn scene, with each surface given a plausible temperature. Every reading is labelled *simulated*.

**Satellite surface temperature (real).** On the [Map](https://abood.media/tatweer/demo/index.html?as=controller#/map), *Surface temperature (satellite)* adds live NASA GIBS tiles: VIIRS on NOAA-20 daily (750 m) or the MODIS Aqua 8-day composite (1 km). Each pixel is about 1 km, so it shows regional heat patterns (sabkha, desert, built-up land, coast), not individual objects. Gaps are cloud or missing passes. Imagery: NASA GIBS, NASA EOSDIS. Data: NASA LP DAAC / LANCE.

**What thermal is good for here:** wildlife and roost counts at dawn or dusk, people or vehicles in protected areas at night, hot spots and small fires, and warm engines at the shore. **What it cannot reliably do on its own:** confirm an oil sheen, judge water quality, or find submerged animals (water hides body heat). Those stay with RGB review, sampling and specialists.

## Wildlife and Marine Watch
The same patrols guard the animals and the water, not only the sand.

<table>
<tr>
<td align="center" width="50%"><a href="https://abood.media/tatweer/demo/#/wildlife"><img src="docs/screenshots/wildlife.jpg" alt="Wildlife page: a drone frame with an Arabian oryx herd boxed by the AI, waiting for a specialist to confirm the species"></a><br><b>Wildlife.</b> An oryx herd, boxed and counted. A specialist confirms the species.</td>
<td align="center" width="50%"><a href="https://abood.media/tatweer/demo/#/observations/obs_005"><img src="docs/screenshots/sheen.jpg" alt="Detections page: a candidate oil sheen on nearshore water, boxed by the AI and waiting for a reviewer"></a><br><b>Marine Watch.</b> A candidate oil sheen off Al Mirfa. One tap sends a sampling team.</td>
</tr>
</table>

**Marine Watch**
- **Sheen is a candidate, never a verdict.** An image cannot prove oil, so the app keeps it as a candidate and opens a water sampling case, with lookalikes (algae, glint, wake) one tap away.
- **Where will it land?** A drift forecast from live wind and tide shows the slick's path hour by hour and warns before it reaches the shore.
- **Water sensors close the loop.** Water quality and tide readings sit beside each case.

**Wildlife**

The Al Dhafra coast is home to dugongs, green and hawksbill turtles, humpback dolphins, Socotra cormorants, and on land Arabian oryx, sand gazelles, houbara bustards and sand cats.

- **Spotted on patrol.** Survey flights flag animals as well as litter. The AI says "an animal is here"; a marine and wildlife specialist confirms the species, marks it unknown or rejects it. Detection confidence and species confidence are kept separate.
- **Private locations.** Sightings are stored at protected-area level only (for example Marawah Marine Biosphere Reserve), so nests, dens and animals cannot be traced from the app. Flights over protected areas need a permit, and the app says which ones.
- **Clean-ups that put animals first.** Zones carry a habitat sensitivity, so litter near turtle nesting beaches or mangroves rises in priority, and lost nets (a known entanglement risk) are flagged as their own class.
- **No case for a healthy animal.** A sighting is recorded for the season tally; only an injured or dead animal reported from the field goes to the wildlife team.
- **A species register** of 9 local species, with the season tally of confirmed sightings.

## In the field
The ground-response layer: a phone app for municipal crews, inspectors and the public. A crew sees its assigned task with photos, priority, due time, safety notes and the way to the site; accepts it; marks en route and arrival (checked against the site area); adds before and after photos and quantities; and completes it for a supervisor to verify. If the work cannot be done (tide in, unsafe, too big, missing equipment), **Report a problem** alerts the supervisor, whose answer comes back to the phone. Installable, works offline, and syncs when the connection returns. Open it on a phone from [the live demo](https://abood.media/tatweer/demo/field.html).

<table>
<tr>
<td align="center" width="33%"><a href="https://abood.media/tatweer/demo/field.html#/home"><img src="docs/screenshots/field/home.jpg" width="240" alt="Field app home for a crew"></a><br><b>Home.</b> One card: your next task and one button to continue it.</td>
<td align="center" width="33%"><img src="docs/screenshots/field/task.jpg" width="240" alt="Task screen"><br><b>Task.</b> Five steps from accept to done, the due time and the way to the site.</td>
<td align="center" width="33%"><img src="docs/screenshots/field/proof.jpg" width="240" alt="Cleanup proof: after photo with distance from the site"><br><b>Proof of clean-up.</b> The crew adds an after photo on site. The app records how far from the site it was taken and the GPS accuracy, so the clean-up can be checked.</td>
</tr>
<tr>
<td align="center"><a href="https://abood.media/tatweer/demo/field.html#/report"><img src="docs/screenshots/field/report-what.jpg" width="240" alt="Report step 1: pick what you saw"></a><br><b>Report, step 1.</b> Tap what you saw. The words match the beach poster.</td>
<td align="center"><img src="docs/screenshots/field/report-details.jpg" width="240" alt="Report step 2: photo and size"><br><b>Step 2.</b> Add a photo if you can, then one question that fits: how big a net is, whether an animal is alive.</td>
<td align="center"><img src="docs/screenshots/field/report-where.jpg" width="240" alt="Report step 3: location from the scanned code"><br><b>Step 3.</b> The place comes from the poster code or the phone's location. Agree and send.</td>
</tr>
<tr>
<td align="center"><img src="docs/screenshots/field/receipt.jpg" width="240" alt="Receipt with case number and a timeline"><br><b>Receipt.</b> A number to read aloud, a timeline from received to verified clean, and what was and was not shared.</td>
<td align="center" colspan="2"><b>From a poster on the beach.</b> Each zone gets a printable poster or table tent (<code>poster.html</code>) with a QR code. Scanning it opens the report with the place already set: no sign-in, no location prompt. On the operations wall, <b>audience mode</b> (<code>wall.html?audience=1</code>) shows the code big and counts reports as they land, with only what, where and when. Photos and notes wait for a reviewer.</td>
</tr>
</table>

## Why it works
- **Drone first, AI live.** Patrols cover the coast on a schedule and the AI flags problems as the drone flies, so finding a problem does not depend on someone walking past.
- **Automated, with people where they count.** The AI confirms what it is sure of and opens the case itself. People check only the unsure detections, can correct the AI at any time, and the audit log shows whether the AI or a person made each call.
- **Explainable priority.** Each case score lists its factors and where each one came from.
- **Built for the field.** The crew app is an installable PWA that keeps working offline. Reporting takes three short steps: what, details, where.
- **Drones that fit the budget.** A costed hybrid fleet: Mavic 3E for precise mapping, Mavic 3T for thermal wildlife work and Mini 3 scouts for frequent checks, each with its real connection path (DJI Cloud API or Mobile SDK V5) and its wind and 40 °C heat limits.
- **Privacy built in.** Wildlife locations are stored at zone level only, public reports need consent, and there is no real personal data in the repo.
- **Roles and sign-in.** Eight roles, server-side checks on every write, salted password hashes, session limits and lockout.

## Training data
<p align="center"><img src="docs/readme/training-sheet.jpg" alt="Labelled aerial training images: nets, bottles, bags, tyres, sheen and wildlife" width="900"></p>

16 classes, from bottles to oryx herds, in YOLO format (`data/training/`).

**What our detector learned from.** 283 UAVVaste drone photos with 1,509 litter boxes drawn by people (CC BY 4.0), 774 real litter cut-outs pasted onto Al Dhafra coast frames, and 78 wildlife frames with no litter so that oryx and dugongs are not called litter. Next: TACO, more classes and our own flights over Al Mirfa.

<p align="center"><img src="docs/readme/training-sheets-v1.jpg" alt="Training samples: drone photos with litter boxes, litter pasted on Al Dhafra water and sand, and an oryx frame with no boxes" width="640"></p>

<p align="center"><img src="docs/readme/litter-imagery-v1.jpg" alt="Aerial litter scenes: bottles, bags, cans, nets and tyres on sand, rocks, mangrove and shallow water" width="900"></p>

Water too: oil sheen, slicks, tar, algal blooms, discharge plumes, foam and dumping, with lookalikes the AI must learn to ignore (`data/training/synthetic-water-v1/`).

<p align="center"><img src="docs/readme/water-imagery-v1.jpg" alt="Aerial water pollution scenes: oil sheen, slicks, tar balls and booms on the left; algal blooms, discharge plumes, foam, debris and dumping on the right" width="900"></p>

## What is real and what is test data
This is a working MVP on test data. The demo runs a test scenario at real Al Mirfa coordinates, so anyone can run the full loop safely. Maps (OpenStreetMap), satellite imagery (Sentinel-2 and Esri World Imagery) and weather are live open data, credited in [`docs/DATA_PROVENANCE.md`](docs/DATA_PROVENANCE.md). Cases, crews and sensor readings are test records, the aerial scenes are AI-generated test imagery, and the AI detections on them, with their confidence values, are simulated. All of this is labelled in the app. The scenario boxes marked "Simulated AI" stand for the planned on-board model. Separately, our own litter detector, trained for this project, runs for real in the browser on any clip, photo or camera ([model card](docs/MODEL_CARD.md)); it is not yet calibrated on Al Dhafra imagery, so everything it finds goes to a person. Each input arrives through a defined source, so going live means connecting real drone feeds (DJI Cloud API or Mobile SDK V5), field reports and sensors. The rules, roles and audit trail stay the same.

## Tested with real people
Twelve people outside the team used the deployed demo over three rounds: **17 testing sessions** in total with the same people, about 10 to 15 minutes each. Their feedback changed the product, and every finding is traced to the change it caused. Testers are anonymous: no names, phone numbers or emails were recorded.

| Round | Who | What they did |
|---|---|---|
| Round 1 (15 Dec) | 2 testers | Ran the full loop as a desktop controller and as a field crew lead and public reporter on a phone |
| Round 2 (18 Dec) | 10 adults in Al Ain: IT staff, media professors and students, clean-up volunteers, a health and safety officer | Each reviewed it from their own background |
| Round 3 (19 Dec) | The same Al Ain panel | Retested the updated demo and suggested UI, UX, flow and ease-of-use improvements, applied the same day |

**What they valued:** it follows a problem from a sighting to a confirmed clean-up instead of only showing a dashboard; the audit history; the safety guidance on tide, hazards, sensitive habitats and human control; it looks usable, not like a student project; the field app was the easiest part.

**What they found, and what we changed**

| They found | We changed |
|---|---|
| Auto missions were missing; drone screens were hard to read (round 1) | **Auto survey** missions in the flight console; clearer drone screens; desktop layout fixes |
| Too much typing on a phone (round 1) | Choices instead of typing, location filled in automatically; the report became **three short steps** with icon tiles |
| No obvious place to start among ten roles (Round 2) | Four starting points on the first screen: Guided tour, Command centre, Field crew, Report on the beach |
| Safety details disagreed on one case: travel time, access window, weather advice (Round 2) | One road-route travel time, fixed access windows, and one flight recommendation for the whole app, always with its source and time |
| Without 3D, some screens were empty (Round 2) | Labelled still images and 2D fallbacks; the remote, log and takeover still work |
| Without GPS the place picker was hidden (Round 2) | The place chooser opens by itself when location is off |
| Battery charge and battery health were easy to confuse (Round 2) | Every fleet battery figure is labelled as health |

Arabic was asked for, starting with public reporting. It is planned, not in this version.

Full write-up with each tester's background and rating: [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md). Each finding, its commit and how it was checked: [`docs/evidence/FEEDBACK_TRACEABILITY.md`](docs/evidence/FEEDBACK_TRACEABILITY.md). Staff guide: [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md).

## Run it in one minute
Needs Python 3 and a current browser. No install, no build step.

The live demo runs the same app on a PHP host, with [`deploy/php/`](deploy/php/) providing the shared state so phones and laptops work on one copy. That PHP shared state is a demo convenience with demo roles, not hardened security; `scripts/serve.py` is the reference server and the path for a real deployment, which would add proper sign-in.

```bash
python scripts/serve.py            # then open http://localhost:8080
```

| Screen | URL | Try this |
|---|---|---|
| Command centre | http://localhost:8080/ | Pick **Environment controller** on the sign-in screen |
| Field app (phone) | http://localhost:8080/field.html | Pick **Visitor**, then report an issue in three steps |
| Flight console | http://localhost:8080/#/fleet/UAV-01/control | Fly with W A S D and the arrow keys, or **Fly auto survey** |
| Operations wall | http://localhost:8080/wall.html | The big-screen view for a control room. Add `?audience=1` (or press A) for audience mode |
| Beach poster | http://localhost:8080/poster.html | Print a QR poster for a zone. Printing needs the public link, not localhost |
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
| `src/domain/` | The rules: `store.js` (every action), `permissions.js`, priority scoring, fleet and aircraft data, `missionauth.js` (mission records and checks), `intel.js` (the assistant: request reading, aircraft choice, action policy), `pilotplan.js` (Rev 2 cost model) |
| `src/ui/` | Command centre views, flight console, 3D drone loader |
| `src/field/` | Field app |
| `src/wall/`, `src/twin/` | Operations wall, coastal twin |
| `scripts/` | Local server, sign-in, account tool |
| `data/fixtures/` | The Al Mirfa scenario |
| `docs/` | Decisions, test report, QA report, data provenance, visual identity |

**From prototype to service:** the same rules engine sits behind a real API; DJI Cloud API (Mavic 3 Enterprise family) and a Mobile SDK V5 app (Mini 3) replace the simulated drone link; detection runs on real patrol footage. The decision log ([`docs/DECISION_LOG.md`](docs/DECISION_LOG.md)) records why each choice was made.

## Tests
```bash
node --test                                          # 151 JavaScript tests (plus 11 Python tests): workflow rules, permissions, thermal, model claims, mission authorization, routing, escalation, the assistant, cost model
python -m unittest discover -s tests -p "test_*.py"  # 11 tests: sign-in, sessions, lockout, server write checks
```
Known limits and what was checked by hand: [`docs/QA_REPORT.md`](docs/QA_REPORT.md).

## Dhafra Intelligence
An assistant for operations staff, opened from **Intelligence** in the top bar (a side panel on desktop, a bottom sheet on a phone). It runs on written rules in the browser (`src/domain/intel.js`); **no language model is used**, and the panel says so.

- **Mission drafts from a sentence.** It reads the task, place, day, time, altitude and duration, picks the aircraft by capability (a thermal or wildlife job gets the Mavic 3T, mapping gets the Mavic 3E, routine patrol a Mini 3) and fills every field. Each field shows its source: *From you*, *From app records*, *Simulated* or *Needs confirmation*, or *Missing* when nothing can be filled honestly.
- **Readiness with corrections.** The same preflight checks as the planner, plus fleet health and sensor fit: missing aircraft registration, an expired pilot licence, altitude above the ceiling, a window that is too long, the wrong camera for the job. Each blocker comes with a proposed fix that a person applies.
- **Internal readiness and external authorization stay apart.** Saving a draft makes a local mission record. Sending it goes only to the simulated provider, and every screen says the result is not a government decision. The assistant cannot submit to an authority, grant authorization or activate a flight: those actions are blocked in its policy table and tested.
- **Proposed responsible authority** for each incident (municipal cleanliness, EAD, waste collection), with the reason, on the case and in escalation drafts. It is a proposal: no organisation is connected.
- **Suggestions on each page,** labelled Monitor, Recommend or Assist: a replacement for a grounded aircraft, possible duplicate reports, a reviewed capture ready to become a case, the nearest free crew for a prioritised case, an escalation note for an overdue case, a closure report with before and after photos, and a daily brief on the overview. Each one shows its evidence and can be dismissed or snoozed, with undo.
- **Approval before change.** Every record change shows what it will write and waits for Approve or Reject. It then runs through the same permission checks as a click and lands in the audit log, and the panel's Activity tab keeps each task with its time, who approved it and the result.

## UAE Regulatory Alignment & Government UTM Integration Roadmap

Dhafra Guard is the environmental layer beside the UAE's authorised drone services, not a replacement for them. It is **designed for regulatory alignment**, with **proposed UTM interoperability**: we are not GCAA certified, not government approved and not connected to any UTM service.

- **Built around:** Federal Decree by Law No. (26) of 2022 on civil drone use; GCAA CAR-UAC (commercial and governmental operations); Abu Dhabi Administrative Decision No. (48) of 2024; GCAA CAR-ASP Part-U-SPACE (U-space service providers); the UAE Drones UTM Operator Manual, Version 4.0. EDGE and e&'s October 2025 Abu Dhabi UTM names environmental monitoring as an intended use; Astra UTM managed four drone operations at once at Zaragoza's HERA Drone Hub in March 2021.
- **Mission planning workspace** (menu: *Mission planning*): draw the route, operating area and launch point on satellite imagery of Al Mirfa, next to scenario restricted airspace, a shorebird roost buffer and the VLOS range. Set altitude, date, window, aircraft, pilot, VLOS or BVLOS, purpose, camera use, contingency, weather and battery reserve. An altitude profile and a time window strip sit under the map.
- **Preflight screening:** 14 checks (operator, pilot licence, registration, Remote ID, altitude, restricted airspace, wildlife zone, VLOS, window, daylight, conflicts, weather, battery, camera). Each failure explains itself and most offer a one-click fix.
- **Authorization lifecycle:** Draft, Preflight screening, Submitted, Under review, Decision, Mission active, Completed, Archived. It also covers approval with conditions, rejection, expiry (blocks activation), a changed plan (needs reassessment), suspension and revocation. Every step is in the record's history and the audit log. Eight ready-made scenarios show each case.
- **Official route, by hand:** no API to the UAE Drones platform is confirmed, so Dhafra Guard prepares the application details (operator, aircraft, pilot, area, altitude, time, purpose, weather), a person submits them on [drones.gov.ae](https://drones.gov.ae/), and the reference the portal returns is recorded as entered. Recording it never approves anything.
- **Documents:** a printable authorization and a post-flight report, both marked *Demonstration document, not a government permit*.
- **Flight console:** the drone cannot take off without an active authorization for that aircraft. In flight a strip shows the reference, time left, altitude against the ceiling and compliance, and the 3D view draws the approved walls. Landing closes the authorization and produces the report.
- **Guided judge demo** (Mission planning, *Scenarios* menu): ten steps on the live app state, from plan to report, through a restriction, a conditional approval, a detection, a case and a crew assignment.
- **Integration architecture:** at the bottom of the workspace, what each link with GCAA, the Abu Dhabi DMT, UAE Drones, the Abu Dhabi UTM, EAD, the municipality, Tadweer, crews, operators and DJI would exchange, marked implemented, simulated adapter, proposed or needs external approval.
- **Tested:** automated tests cover the clean plan, each negative check, the full lifecycle, expiry, reassessment, suspension, revocation, conflicts and role permissions.
- **Not yet:** real permissions, a real UTM connection or a real aircraft. The provider interface exists and refuses every call until an approved integration does.

Full references, the capability matrix, the architecture diagram and the roadmap: [docs/REGULATORY_ALIGNMENT.md](docs/REGULATORY_ALIGNMENT.md).

## Changes since the first test round
The first working core was submitted on 15 December (tag `milestone-3`). Since then:

- **Satellite change analysis (23 to 24 Dec).** `tools/satellite/pipeline.py` reads free Sentinel-2 passes, masks cloud and cloud edges, and compares the newest clear pass with the passes before it (every 2 to 5 days; newest pass 21 Dec 2026). Candidate areas enter the review queue unconfirmed: a 10 m pixel shows where to look, not what is there.
- **Weather centre (24 Dec).** Six Al Dhafra stations, derived crew and flight warnings, wind at 10, 80 and 120 m, humidity, dew point, pressure trend, visibility, cloud layers, UV, dust and air quality, waves, currents and modelled tide, a 48-hour meteogram, a 24-hour drone flight-window outlook and a 7-day table.

- **Our own AI.** A litter detector trained for this project (2.9 million parameters) runs in the browser on drone clips, your own photos and videos, or a live phone camera. Measured on photos it never saw: see the [model card](docs/MODEL_CARD.md).
- **From camera to case.** Any frame in the Smart Vision lab can be logged as an observation with the model's boxes, then reviewed, assigned, cleaned and verified in the normal flow.
- **Operations agent.** Six rule-based agents propose the next step; low-risk steps run after a stoppable countdown, sensitive ones wait for a person, and every step is in the audit log.
- **Tested decisions and costs.** The dispatch and survey rules were benchmarked against simple baselines ([results](docs/OPERATIONS_RESEARCH.md)), which led us to add a 72-hour coverage limit to drone surveys. A cost model covers three deployment levels ([feasibility](docs/FEASIBILITY.md)).
- **What testers asked for.** After the first round, people trying the field app said the report form was cluttered and asked for "click, click, done". The report is now three quick steps with icon tiles and a dropdown ([test report](docs/TEST_REPORT.md)). Each report also gets a number and a timeline the reporter can follow.
- **Ten more testers in Al Ain (18 Dec).** They found contradictory safety details on one case (travel time, access window, weather advice), no clear starting point, and empty screens without 3D. All fixed and traced in [feedback to change](docs/evidence/FEEDBACK_TRACEABILITY.md).
- **They retested on 19 Dec.** The same panel came back with UI, UX, flow and ease-of-use improvements, and we applied them the same day.
- **For the public.** A printable beach poster with a QR code opens the report for that zone with no sign-in; the operations wall has an audience mode.
- **For judges.** A [page for judges](https://abood.media/tatweer/demo/judges.html) with a three-minute path, the numbers, a cost calculator and what is real vs simulated.
- **Dhafra Intelligence (19 Dec).** Type a request such as "Prepare a coastal litter survey at Al Mirfa tomorrow morning" and get a mission draft: aircraft chosen by camera, time, altitude, route, pilot, weather, documents and a risk draft, each field marked with where it came from. Blockers come with proposed corrections, and nothing is saved, sent or assigned until a person approves it. See [Dhafra Intelligence](#dhafra-intelligence).
- **Rev 2 fleet and cost model.** 1 Mavic 3E, 1 Mavic 3T and 6 Mini 3 in the app, with a tested cost model for 5 to 10 Mini 3 ([feasibility](docs/FEASIBILITY.md)).
- **Faster and plainer.** Drone 3D models load 20 times faster (23.6 MB to 1.2 MB); plainer copy across the app.

## Brand
The approved Dhafra Guard identity (falcon, mangrove, dunes and the blue Gulf) lives in `assets/brand/kit/`. `00-approved-master.png` is the master and stays unchanged (checksum in `SHA256.txt`). Rules: [`docs/VISUAL_IDENTITY.md`](docs/VISUAL_IDENTITY.md).

## Licence and credits
Our code is [MIT](LICENSE). Training data: UAVVaste (CC BY 4.0, Kraft et al. 2021); HIT-UAV (CC BY 4.0, Suo et al. 2023), whose test-split frames appear in the Smart Vision lab; 493 Wikimedia Commons photos for the natural-object filter, credited one by one in [`docs/data/natural-filter-credits.md`](docs/data/natural-filter-credits.md). Third-party code, maps, imagery, fonts, the DJI aircraft models and the logo keep their own terms: see [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) and [`docs/DATA_PROVENANCE.md`](docs/DATA_PROVENANCE.md). The DJI aircraft models are DJI's property, included for this prototype without a licence from DJI. No government or DJI endorsement is implied.
