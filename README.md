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

Roles are switched with **Viewing as** at the top (there is no login in this prototype). **Reset** restores the starting scenario.

## Tests
```
node --test tests/
```
32 tests cover the workflow rules, permissions for every role, validation and the hardening limits.

## Layout
| Path | What it holds |
|---|---|
| `src/domain/` | The rules: `store.js` (every action, checked against `permissions.js`), priority scoring, scenario data |
| `src/ui/` | Command centre views |
| `src/field/` | Field app |
| `src/wall/` | Operations wall |
| `scripts/serve.py` | Small local server with shared state |
| `docs/` | Decisions, blockers, data provenance, QA report, tester kit |

## Status
Prototype for the hackathon. See `docs/QA_REPORT.md` for what was tested and the known limits. Licence: MIT.
