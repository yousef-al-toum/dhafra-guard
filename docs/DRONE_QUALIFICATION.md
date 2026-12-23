# Drone qualification matrix

What we know about each aircraft, and where each fact comes from. Four kinds of evidence are kept apart:

- **Manufacturer**: copied from the DJI specification page named in `src/domain/aircraft.js` (`source`). Not checked by us.
- **Our tests**: what this project has tested itself. All of it is software: no aircraft has been flown for this project yet.
- **Simulated**: what the prototype simulates (flight console, permissions, battery, wind screening).
- **To validate**: what a pilot must measure before anyone relies on it.

## Mavic 3E (mapping and verification)

| Topic | Manufacturer | Our tests | Simulated | To validate in a pilot |
|---|---|---|---|---|
| Endurance | 45 min max flight | Planning rule tested: each site is flown on its own battery of 80% health or more, and one deployment covers no more sites than it has such batteries (`tests/operations.test.mjs`) | Planning flight 35 min, leaving at least 20% of the rated time | Real flight time at 35 to 45 °C, and whether 20% is enough reserve |
| Wind | 12 m/s max wind resistance | Screening rule tested: flights refused above 70% of the limit (`tests/operations.test.mjs`) | Scenario forecast | Gusts at the shoreline, take-off from sand |
| Heat | Operating ceiling 40 °C | Rule tested: a flight above 40 °C is refused | Scenario forecast 24 °C | Battery heating and throttling in Al Dhafra summer; early-morning windows |
| Camera | 4/3 CMOS, mechanical shutter, 56x hybrid zoom tele | Detector tested on photos, not on our own Mavic 3E frames (`docs/MODEL_CARD.md`) | Aerial frames in the demo are AI-generated stand-ins | Detection at 30 to 60 m altitude over real tide lines |
| Positioning | RTK optional module | None | None | Repeatable re-check of the same site after clean-up |
| Salt and sand | No ingress-protection rating in our reference pack | None | None | Maintenance interval after coastal flights; ask the supplier |
| Connection | DJI Cloud API through DJI Pilot 2 | None on hardware | Flight console and telemetry are simulated | Cloud API link on the authority's network |

## Mavic 3T (thermal, specialist work)

| Topic | Manufacturer | Our tests | Simulated | To validate |
|---|---|---|---|---|
| Thermal camera | 640 x 512 | Thermal detector runs on public thermal images (`docs/MODEL_CARD.md`) | Thermal patrol in the flight console | Detection on our own dawn and dusk flights, with an ecologist |
| Endurance, wind, heat | As Mavic 3E (45 min, 12 m/s, 40 °C) | Same screening rules as above | Same | Same |
| Wildlife disturbance | Not a manufacturer topic | None | Altitude and buffer rules in the mission draft | Minimum altitude agreed with the environment authority |

## Mini 3 (routine patrol scout)

| Topic | Manufacturer | Our tests | Simulated | To validate |
|---|---|---|---|---|
| Endurance | 38 min max flight | None in the air | Planning sortie 28 min | Real sortie time in heat |
| Wind | 10.7 m/s | Screening rule tested | Scenario forecast | Gusts at the shoreline: a 249 g aircraft is more exposed |
| Obstacle sensing | Downward vision only | None | The product limits it to open, approved areas | Keep it to open beaches with a supervising person |
| Automation | No waypoint missions in DJI Mobile SDK V5 | None | Auto survey marked "simulator only" in the console | Manual patrol routes only, unless DJI adds support |
| Connection | DJI Mobile SDK V5 app on a phone | None on hardware | Simulated | Build and test the phone app with a real aircraft |

## What this means for the pitch

Say "the specifications say", not "we tested", for any flight figure. Our tested claims are the software ones: the screening rules, the allocation constraints, the detectors on held-out photos, and the end-to-end workflow with 12 people. A first real flight is a Phase 1 task in `docs/FEASIBILITY.md`.
