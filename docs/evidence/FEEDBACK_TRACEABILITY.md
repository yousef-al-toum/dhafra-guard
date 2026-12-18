# From feedback to change

Every row starts with something a real person told us and ends with the change we made and how we checked it. Sources: [TEST_REPORT.md](../TEST_REPORT.md) (Milestone 3 sessions and the 16 Dec follow-up, as relayed by the founder who ran them). Testers are anonymous. Nothing here is invented: where a change has not been retested with people yet, the last column says so and names the round 2 task that checks it.

| # | Who | What they said | Problem behind it | What we changed | Commit | Checked by |
|---|---|---|---|---|---|---|
| F1 | Tester 1, desktop, controller | Drones should do more on their own, not be flown by hand | Operators would spend their time steering, not deciding | Auto survey in the flight console: pick an area, the drone flies lanes, keeps geofence and battery rules, returns home; sticks or Stop take over | `9c47ad9` | Automated tests on mission and survey rules (`tests/workflow.test.mjs`, `tests/agent.test.mjs`). Later the operations agent plans survey flights itself, with a 72 h coverage limit found by the [benchmark](../OPERATIONS_RESEARCH.md). Round 2: controller task 5 |
| F2 | Tester 1 | Drone screens needed clearer information | Generic drones gave no basis for a real plan | Fleet rebuilt around real aircraft types (specs, connection path, sortie times); a flight console per aircraft | `5ba8eb1`, `3d488c6`, `3a0d766` | Not yet retested with people. Round 2: controller task 5 |
| F3 | Tester 1 | Parts of the desktop view were harder to use than they should be | Controls clipped or overlapping at laptop widths | Top bar keeps every control visible at narrower widths; fleet table no longer overlaps the header; collapsed navigation shows the emblem | `18f3e0e`, `fb07204`, `0cb335d` | Not yet retested with people. Round 2: all desktop tasks, timed |
| F4 | Tester 2, phone, crew lead and public reporter | Logging an issue takes too much typing | Typing on a beach is slow and error-prone | One-tap quick picks fill the title and category | `9c47ad9` | Superseded and simplified by F7 |
| F5 | Tester 2 | Wanted more dropdowns and one-tap choices | Reports lacked structure, so triage had to guess | Dropdowns for how serious, how much, when seen; logged with the report | `9c47ad9` | Superseded and simplified by F7 |
| F6 | Tester 2 | Using the phone's location should be easier | Location was a buried checkbox | Locate me: shows GPS accuracy, picks the nearest zone; on by default. Animal reports keep the zone only, to protect wildlife | `9c47ad9` | Automated test: animal reports stay at zone level (`tests/workflow.test.mjs`). Round 2: public reporter task |
| F7 | People trying the field app after Milestone 3 (16 Dec) | The report form looked cluttered, with too many buttons; "click, click, done" | One long form felt slow even with picks | Report is three short steps: icon tile, then which one and how much, then location fills itself in. Severity is worked out, not asked | `01eab8b` | Not yet timed with people. Round 2: public reporter task, target under 60 seconds, timed |
| F8 | Same follow-up | The app felt hard to use; too much on the crew home | Crew had to search for their next job | Crew home shows one card, the next task, with one button; task details fold away | `01eab8b`, `d82e28b` | Round 2: crew lead task, timed |

## Round 2: Al Ain panel (18 Dec)
Participants T01 to T10 are described in [TEST_REPORT.md](../TEST_REPORT.md#round-2-18-dec-ten-participants-in-al-ain). "Reviewer" means the separate browser review of the deployed build.

| # | Who | What they found | What we changed | Commit | Checked by |
|---|---|---|---|---|---|
| U1 | T03, T05, T06, reviewer | No obvious place to start among ten roles and many screens | Four starting points on the first screen: Guided tour, Command centre, Field crew, Report on the beach. The guided tour is the judges page with a click-through journey | `068d841` | Checked in the browser. Not yet retested with participants |
| U2 | T07, T10 | Members of the public should not have to pick an operational role | "Report on the beach" opens the public report directly; QR posters already do the same | `068d841` | Checked in the browser |
| U3 | T02, T05, reviewer | Without WebGL the twin and 3D drone views showed only a message | The twin shows a labelled screenshot and links to the 2D map and aerial operations; the fleet page shows a still render; the flight console explains that the remote, log and takeover still work | `068d841` | Checked with WebGL switched off in the browser |
| U4 | Reviewer, T08 | Travel time on one task disagreed between two screens (about 1 vs 6 minutes) | The two screens measured different trips. Both now use the road route from the crew's position to the report pin, split into drive and walk ("~6 min, 2 min drive + 4 min on foot"); a rough estimate is labelled as such until road data loads | `d512762` | Reproduced, then checked on the same task in the browser; unit tests in `tests/consistency.test.mjs` |
| U5 | Reviewer, T09 | One case showed "overdue by 39 hours" while its access window "closes in 6 hours" | Due times ran on the real clock while access windows ran from the scenario start, and the priority text froze "closes in 6 h". Windows now have a fixed close time; the case shows the window now and, separately, as it was when scored; a passed window adds no urgency and the field app says to check the real tide | `d512762` | Reproduced, then checked on the case and the field task; unit tests |
| U6 | Reviewer, T09 | Live weather advised care while replayed data said conditions were within limits | One flight recommendation for the whole app, always with its source and time. Only fresh, complete live data can say "Good to fly"; replayed, stale or missing data reads "Not verified: check wind on site". The replayed station is shown as scenario data, not used for decisions | `d512762` | Reproduced, then checked on the Sensors page; the offline case by unit test only |
| U7 | T07, reviewer | Without GPS, the manual place picker was hidden | When location is off or refused, the place chooser opens by itself: "Choose the place below" | `d512762` | Checked in the browser with location refused |
| U8 | T09 | Battery charge and battery health were easy to confuse | Every fleet battery figure is labelled as health (capacity left), not charge | `d512762` | Checked in the browser |
| U9 | Reviewer | The older Smart Vision layer found one region and no objects on a scenario image | Our own trained detector replaced it as the main AI and is measured on held-out photos; a test on new real photos is ready | `51f2413`, `2cd77af` | [Model card](../MODEL_CARD.md). Real-photo test: not yet run |
| U10 | T04, T06 | Arabic, starting with public reporting | Not in this version. The interface stays English only for the submission; Arabic is planned for public reporting first | | Deferred |

## What we learned
1. People expect drones to run missions, not to be steered.
2. On a phone in the field, every typed word is friction.
3. A short sequence of single questions feels faster than one full form.

## Round 2 (18 to 19 Dec)
Round 2 uses the timed scripts and the five-question survey in [TEST_KIT.md](../TEST_KIT.md). Results go into TEST_REPORT.md under "Round 2" and into the last column above, as they come in. If a change does not help, we say so here.
