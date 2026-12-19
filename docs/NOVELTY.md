# What is new in Dhafra Guard

**Established hardware. Our Operations and Intelligence. Coordinated action.**

## Where the originality is, and where it is not
We do not build aircraft. Dhafra Guard flies commercially available drones (a DJI Mavic 3 Enterprise, a Mavic 3 Thermal and small DJI Mini 3 patrol drones) and puts the new work in the software that turns their flights into environmental action. That choice lowers engineering risk, uses existing supply chains, spare parts and maintenance, shortens the time to a pilot and keeps the capital needed small. The platform is hardware-adaptable: another aircraft can be added where its maker offers an SDK.

The parts on their own are not new: litter detection models, reporting apps, drone fleet software, crew scheduling, offline field apps and audit logs all exist. What is new is joining them into one workflow for one coastline, owned by the people who already protect it.

## The workflow, end to end
1. **Prioritise:** zones left too long without a survey, or with open work, are surveyed first (a 72-hour coverage limit, benchmarked in [OPERATIONS_RESEARCH.md](OPERATIONS_RESEARCH.md)).
2. **Prepare and check a mission:** a mission drafted from one sentence, with the source of every value shown, checked against altitude, airspace, time window, registration, Remote ID, pilot licence, battery and aircraft health.
3. **Authorization:** a manual handoff to the official UAE Drones platform, with the reference recorded. In the demo a clearly labelled simulated provider stands in for the decision. Dhafra Guard never issues or imitates an authorization.
4. **Patrol and detect:** our own litter detector, trained for this project, runs on the device ([MODEL_CARD.md](MODEL_CARD.md)). A person reviews what it is unsure of.
5. **Locate and assess:** each find is placed on the map with its uncertainty and given an explained priority and a due time.
6. **Route:** a proposed responsible authority for each incident (municipal cleanliness, environmental authority, waste collection), with the reason.
7. **Respond:** a crew is chosen by capacity, distance and shift. It works from a phone app that works offline, checks arrival against the site area, and can raise a blocker that a supervisor answers.
8. **Verify:** a case closes only on evidence: an after photo, a drone re-check from the same angle, then a person's sign-off.
9. **Report:** analytics, closure reports with before and after photos, and an append-only audit log of every step.

## Safeguards that are part of the design
- The assistant drafts and recommends. Every record change waits for a person's approval, and it cannot submit to an authority, grant authorization or start a flight. These limits are enforced in code and tested.
- Wildlife locations are kept at zone level.
- Simulated, recorded, live and field-validated data are labelled as such on screen.
- The same workflow runs with no drones at all, from public and crew reports.

## Built and working (on scenario data)
- Judges' path: [judges.html](../judges.html)
- Smart Vision lab: [index.html#/vision](../index.html#/vision)
- Mission planning and Dhafra Intelligence: [index.html#/plan](../index.html#/plan)
- Field app: [field.html](../field.html)
- Rules in code: `src/domain/priority.js`, `src/domain/store.js` (crew choice, the evidence rule, escalation), `src/domain/fleet.js`, `src/domain/missionauth.js`, `src/domain/intel.js`, `src/domain/routing.js`.

Limits: no commands reach an aircraft in the demo; flight approvals are simulated; cases, crews and sensor readings are test records. Detector accuracy is in [MODEL_CARD.md](MODEL_CARD.md); the dispatch results in [OPERATIONS_RESEARCH.md](OPERATIONS_RESEARCH.md) are simulated.
