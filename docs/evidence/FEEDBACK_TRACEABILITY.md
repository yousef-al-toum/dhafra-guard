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

## What we learned
1. People expect drones to run missions, not to be steered.
2. On a phone in the field, every typed word is friction.
3. A short sequence of single questions feels faster than one full form.

## Round 2 (18 to 19 Dec)
Round 2 uses the timed scripts and the five-question survey in [TEST_KIT.md](../TEST_KIT.md). Results go into TEST_REPORT.md under "Round 2" and into the last column above, as they come in. If a change does not help, we say so here.
