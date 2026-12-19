# UAE regulatory alignment and government UTM integration roadmap

Dhafra Guard is not a traffic management system and does not replace the UAE's authorised drone services. It is the environmental layer that sits beside them: it decides where a patrol is worth flying, plans it, checks the plan against the permission it holds, runs the detection and sends what it finds to people and crews. Flight permission, airspace, identification and traffic stay with the authority and its authorised providers.

Status words used here: **designed for regulatory alignment** and **proposed UTM interoperability**. We are not GCAA certified, not government approved and not connected to any UTM service. Every permission in the demo is a simulated record.

## The rules and services we designed around

Read on 19 December 2026. Fees and processing times change; check the source before relying on them.

| Reference | What it sets | What we take from it |
|---|---|---|
| Federal Decree by Law No. (26) of 2022, Regulating the Civil Use of Drones and Activities Affiliated with it (in force 28 Dec 2022) [uaelegislation.gov.ae](https://uaelegislation.gov.ae/en/legislations/1587) | The federal law on civil drone use and its air navigation services | Every flight needs the operator, pilot, aircraft and flight to be authorised under it |
| GCAA CAR-UAC, Unmanned Aircraft (UA) Commercial and Governmental Operations, Issue 02 (applies from 31 Jan 2023) [GCAA laws](https://www.gcaa.gov.ae/en/Pages/aboutgcaa/Laws.aspx) | Operator authorisation (UOA), pilot licence, airspace approval before each flight; default limits of daytime, visual line of sight and 400 ft above ground; prior approval for aerial photography; accidents reported within 3 hours | VLOS is the default classification; altitudes carry a datum; camera use is a separate clearance; the plan holds the operator, pilot and aircraft references |
| GCAA UAS registration [gcaa.gov.ae](https://www.gcaa.gov.ae/en/uas-registration) | Pilots and drones register through drones.gov.ae; organisations need a UOA, then an operational permission per red-zone flight and security clearance for any camera flight | Registration and Remote ID references are fields of every plan; no camera flight without camera clearance |
| Abu Dhabi Administrative Decision No. (48) of 2024 on regulating the civil use of drones, Department of Municipalities and Transport [Abu Dhabi Media Office](https://www.mediaoffice.abudhabi/en/transport/department-of-municipalities-and-transport-issues-regulations-on-use-of-unmanned-aerial-vehicles-in-abu-dhabi/) | Drone activity across the emirate, including free zones; the department issues permits and sets flight conditions | An Al Dhafra deployment needs the emirate's permit on top of the federal ones |
| GCAA CAR-ASP Airspace Part-U-SPACE: U-SPACE Service Providers, Issue 01 (applies from 31 Dec 2025) [GCAA laws](https://www.gcaa.gov.ae/en/Pages/aboutgcaa/Laws.aspx) | Certificates for U-space service providers; services: network identification, geo-awareness, flight authorisation, traffic information, weather, conformance monitoring; WGS-84, mean sea level, UTC, heights in feet | Our UTM adapter models the same services; times are kept in UTC; heights are shown with their datum and in feet |
| UAE Drones portal and the UTM Operator Manual, Version 4.0 [drones.gov.ae](https://drones.gov.ae/) · [manual (PDF)](https://drones.gov.ae/Content/User-Manual.pdf) | Sign-in with UAE PASS; mission areas as circle, polygon or waypoints; requests with start and end time, maximum altitude, purpose, operation type, pilot, drone and camera in use; statuses such as Approved, Rejected, Amended, Cancelled, Completed and Terminated; breach alerts for boundary, height and time; emergency banners and termination notices the operator must acknowledge | Our mission plan uses the same fields and status words; in-flight breach checks cover boundary, height and time; termination needs an acknowledgement, which is logged |
| EDGE and e& UTM for Abu Dhabi, 15 Oct 2025 [EDGE](https://edgegroup.ae/news/edge-and-e-pioneer-regions-unmanned-traffic-management-utm-solution-abu-dhabi) | EDGE to implement and operate a UTM solution in Abu Dhabi under a contract with e&, for real-time monitoring, deconfliction and coordination across operators; named uses include **environmental monitoring** | Environmental patrols are an intended use of the emirate's UTM, which is where Dhafra Guard would plug in |
| Astra UTM at the HERA Drone Hub, Zaragoza, March 2021 [UAS Weekly](https://uasweekly.com/2021/03/30/astra-utm-showcases-the-future-of-drone-traffic-management-at-zaragoza-drone-hub-inauguration/) | Four drone operations tracked and managed in real time in segregated urban airspace | Several operators' flights can share airspace under one UTM; our fleet would be one of them |

## How the design follows these principles

- **No launch without a clearance for exactly this plan.** The simulated aircraft cannot take off, fly an auto survey or start the patrol demo until the plan has a clearance whose fingerprint matches it. Editing the window, altitude, route or aircraft after clearance means asking again.
- **The plan carries what an authority asks for.** Purpose, aircraft, pilot, registration, Remote ID, operator reference, VLOS / EVLOS / BVLOS class, area, minimum and maximum altitude with datum, window, duration, battery and camera use.
- **Limits come from the permission, not from the code.** The demo's ceiling (90 m above ground) and area (600 m from home) are scenario values in the simulated permission. The aircraft's own height limit and geofence are separate settings.
- **Checks before and during flight.** Altitude above the ceiling, a window that ended, started in the past or is too long, a route that leaves the area, the same aircraft booked twice, missing permission. In flight: height, boundary and time breaches, each logged and acknowledged by the pilot.
- **Fail closed.** If airspace information is missing or older than 15 minutes, the request stays closed. The external provider stub refuses every call until a real integration exists.
- **Provider decisions are respected, not overridden.** Suspension, revocation and termination block new launches. Nothing reacts automatically on an aircraft: the console tells the pilot, and real emergencies follow approved operating procedures.
- **Time.** Stored in UTC, shown in Gulf Standard Time (UTC+4).
- **Record.** Every request, decision, breach and acknowledgement is in the session log and the post-flight report; the mission itself goes into the audit log.

## Architecture

```mermaid
flowchart LR
  subgraph Authority["Authorised aviation services (not ours)"]
    GCAA["GCAA rules and registration"]
    UTM["UAE Drones / Abu Dhabi UTM\nflight authorisation, airspace,\nidentification, traffic"]
  end
  subgraph DG["Dhafra Guard (environmental layer)"]
    PLAN["Mission planner\nreadiness checks, Go / No-Go"]
    ADP["UTM adapter\nmock today, provider later"]
    CV["On-device litter detector"]
    OPS["Review, priority, cases,\ncrew dispatch, audit log"]
  end
  DJI["DJI aircraft\nCloud API / Mobile SDK"]
  IOT["Coastal sensors\n(water, weather)"]
  CREW["Field crews\nphone app"]
  PLAN --> ADP
  ADP <-->|"proposed: request, status,\namend, terminate, telemetry"| UTM
  GCAA -.-> UTM
  PLAN -->|"cleared mission only"| DJI
  DJI -->|"imagery, telemetry"| CV
  CV --> OPS
  IOT --> OPS
  OPS --> CREW
  CREW -->|"after photo"| OPS
```

## Authorization lifecycle (simulated)

Implemented in `src/domain/missionauth.js` (rules) and `src/domain/store.js` (records, audit), shown in the Mission planning workspace (`#/plan`).

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Screening: run checks
  Screening --> Draft: fix and re-screen
  Screening --> Submitted: no blocking issue
  Submitted --> UnderReview
  UnderReview --> Approved: with conditions
  UnderReview --> Rejected
  Approved --> Expired: window passed
  Approved --> Reassess: plan changed
  Reassess --> Screening
  Approved --> Active: activate in console
  Active --> Suspended
  Suspended --> Active: resume
  Active --> Revoked
  Active --> Completed: landed
  Completed --> Archived
```

- A decision is bound to a fingerprint of the plan. Any change after approval moves the record to *Reassessment required*; the console refuses to launch on it.
- An approval past its window becomes *Expired* and cannot be activated.
- Every transition is written to the record's history and to the app's audit log with the user and time. All decisions are marked *simulated*.

## Capability matrix

| Capability | Status |
|---|---|
| Mission plan with authority fields, UTC storage and GST display | Implemented and tested in simulation |
| Assistant mission drafts with a source and status on every field | Implemented and tested (rules in `src/domain/intel.js`, no language model) |
| Assistant detects missing registration, expired licence, altitude, window and sensor mismatch, and proposes fixes | Implemented and tested in simulation |
| Assistant cannot submit to an authority, grant authorization or activate a flight | Enforced by its policy table and tested; record changes need a person's approval and are audited |
| Pre-flight checks: altitude, time window, boundary, missing permission, aircraft conflict, stale airspace | Implemented and tested in simulation (automated tests, including one negative case each) |
| Launch gate, revalidation after edits, no relaunch after completion or termination | Implemented and tested in simulation |
| In-flight breach detection (height, boundary, time) with acknowledgement | Implemented and tested in simulation |
| Mock UTM provider: request, decision, amendment, suspension, revocation, termination, completion | Implemented and tested in simulation |
| Post-flight compliance report | Implemented and tested in simulation (not a regulatory record) |
| Map-based mission planning (route, area, launch point, zones, VLOS, altitude profile, time window) | Implemented in simulation |
| Printable authorization and post-flight report, marked as demonstration documents | Implemented in simulation |
| Guided ten-step judge demo on live app state | Implemented |
| Environmental loop: patrol, camera, on-device detection, observation for review, case, crew | Implemented and tested in simulation |
| Manual handoff to the UAE Drones platform: application details prepared, submitted by a person, reference recorded as unverified | Implemented and tested; recording a reference never changes the status |
| Proposed responsible authority per incident, with the reason | Implemented as a proposal; no data is sent to any organisation |
| External UTM provider interface | Implemented but not externally integrated (fails closed) |
| DJI Cloud API remote control and live video | Designed, not integrated |
| Operator authorisation (UOA), pilot licences, drone registration and trackers | Planned for the authorised government pilot |
| UTM sandbox access, API credentials, data sharing terms | Dependent on government or third-party approval |
| Camera and security clearance for imaging flights | Dependent on government approval |
| BVLOS, multi-aircraft and docked operations | Dependent on specific approvals and safety assessment |

## Roadmap to an authorised pilot

1. **Authorised pilot with a partner authority.** One site in Al Mirfa, VLOS, daytime, one aircraft, licensed pilot, UOA and camera clearance in place. Dhafra Guard plans and records; the pilot files requests through the official portal.
2. **UTM sandbox and API onboarding.** With the provider's agreement, replace the mock with the real adapter: airspace, request, status, amendment and termination.
3. **Registration and Remote ID** held as live references from the official registers, not typed in.
4. **Supported DJI integration.** DJI Cloud API for docked or enterprise aircraft and Mobile SDK for the phone app, within the pilot's control.
5. **UAE-hosted infrastructure** with access control, logs and retention agreed with the partner.
6. **Flight authorisation and traffic advisories** shown in the console as they arrive.
7. **Approved multi-aircraft operations** once single-aircraft operations are routine.
8. **BVLOS safety assessment** and specific approvals before any beyond-sight flight.
9. **Docks and automated fleet operations** where the approvals allow them.
10. **Integration with authorised environmental and municipal systems** for cases and crews.

## Known limits

- No real permission, provider or aircraft is connected. All clearances are simulated.
- The operator manual does not state the altitude datum or time zone of a request; we store UTC and label heights AGL, and would follow the provider's API.
- Fees and processing times quoted by the sources differ (2 weeks vs 14 working days); check before planning.
