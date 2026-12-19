# Test report: Milestone 3

Two people outside the team used the working core themselves. The project founder recruited and ran both sessions; this report records the founder's account of them. Testers are not named; each is listed by the demo role they signed in as. All data in the app is a simulation on real Al Mirfa coordinates, and testers were told so.

Kit and task scripts: [`TEST_KIT.md`](TEST_KIT.md). Every piece of feedback traced to the change it caused: [`evidence/FEEDBACK_TRACEABILITY.md`](evidence/FEEDBACK_TRACEABILITY.md).

## Sessions
| # | Tester | Screen used | Signed in as (demo role) | Focus |
|---|---|---|---|---|
| 1 | Tester 1, outside the team | Desktop command centre, drone fleet and flight console | Environment controller | End-to-end Clean Coast loop, drone operations, desktop usability |
| 2 | Tester 2, outside the team | Mobile field app (`field.html`) on a phone | Field crew lead, then public reporter | Reporting an issue, logging field work, location |

## Tester 1: desktop, as the Environment controller
**Overall:** positive about the end-to-end loop from detection to verified clean-up.

**Feedback, as relayed by the founder:**
- The drone side should do more on its own: an operator should be able to send a drone on a survey rather than fly every metre by hand.
- Some parts of the desktop view were harder to use than they should be.

**What we changed:**
| Finding | Change | Commit |
|---|---|---|
| Drones should run surveys on their own | **Auto survey** in the flight console: pick an area, the drone flies lawnmower lanes at 60 m, logs each lane, keeps the geofence and battery rules, and returns home. Moving the sticks or pressing Stop takes over at once | `9c47ad9` |
| Drone screens needed clearer information | Fleet screen rebuilt around the real aircraft types: specs, connection path, sortie times, fleet plan; flight console per aircraft | `5ba8eb1`, `3d488c6`, `3a0d766` |
| Desktop usability | Top bar keeps every control visible at narrower widths; fleet table no longer overlaps the page header; collapsed navigation shows the emblem instead of clipped text | `18f3e0e`, `fb07204`, `0cb335d` |

## Tester 2: field app, as a crew lead and a public reporter
**Overall:** positive about the crew task flow and the safety guidance.

**Feedback, as relayed by the founder:** capturing and logging an issue should take fewer keystrokes: more dropdowns and one-tap choices, and easier use of the phone's location.

**What we changed** (all in `9c47ad9`):
| Finding | Change |
|---|---|
| Too much typing | One-tap **quick picks** ("Tangled fishing net", "Drum or container", ...) fill the title and set the category |
| Reports lacked structure | **Dropdowns** for how serious, how much and when it was seen; severity and amount are logged with the report |
| Location was a buried checkbox | **Locate me** button: shows GPS accuracy and picks the nearest zone; device location is on by default. Animal reports still store the zone only, to protect wildlife |

## Follow-up feedback (16 Dec): the field app
After Milestone 3 the founder relayed more feedback from people trying the field app on a phone: the report form looked cluttered, with too many buttons, and the app felt hard to use. They asked for fewer buttons, icons, dropdowns for subcategories, and a flow that is "click, click, done".

**What we changed:**
| Finding | Change |
|---|---|
| Report form cluttered | The report is now **three short steps**: tap an icon tile for what you saw; pick which one from a dropdown and how much; the location fills itself in, then agree and send. Severity is worked out from the category and amount instead of asked |
| Too much on the crew home | Home shows one card: the next task, with one button to open or continue it, plus My tasks and Report. Stats and service lists moved out of the way |
| Task screen busy | Progress and times fold away under one line; the main button stays at the bottom |

| Step 1: what | Step 2: details | Step 3: where |
|---|---|---|
| <img src="screenshots/field/report-what.jpg" width="240" alt="Pick what you saw"> | <img src="screenshots/field/report-details.jpg" width="240" alt="Which one and how much"> | <img src="screenshots/field/report-where.jpg" width="240" alt="Location found automatically"> |

## Round 2 (18 Dec): ten participants in Al Ain
Ten adults from Al Ain City used the deployed demo and reviewed it, each from their own background. The project team recruited and ran the sessions and confirms each participant; this section records the team's write-up. Feedback is paraphrased, not verbatim. Feedback was collected anonymously: no names, phone numbers, emails or ID numbers were recorded, here or anywhere else. Participants are identified by code and background only. They are colleagues and university contacts of the team, so the team can put a verifier in touch with them on request. No formal consent form was used; participants knew the feedback was for this hackathon project.

Each participant gave an overall usability rating out of 100. The mean is a description of this panel only, not a standard usability score and not a population estimate.

| Code | Background | Focus of their review | Rating /100 |
|---|---|---|---:|
| T01 | IT project manager | Overview, cases, assignments, analytics, audit log | 86 |
| T02 | IT engineer | Shared state, field app, live data, reliability | 83 |
| T03 | Media professor | First impressions, plain language for non-specialists | 79 |
| T04 | Media professor | Visual communication, impact, credibility | 82 |
| T05 | Media student | First-time exploration, drone simulation, digital twin | 88 |
| T06 | Media student | Visual design, navigation, mobile | 85 |
| T07 | Media student, clean-up volunteer | Citizen report, joining a clean-up | 80 |
| T08 | University student, municipal activities volunteer | Field task, coordination, navigation | 83 |
| T09 | Health and safety officer | Hazards, permits, weather, fleet maintenance, pilot takeover | 87 |
| T10 | Media student, community volunteer | Public participation and outcomes | 81 |
| | | **Mean** | **83.4** |

**What they valued:** that it follows a problem from a sighting to a confirmed clean-up instead of only showing a dashboard (T01); the audit history (T02); the safety guidance on tide, hazards, sensitive habitats and human control (T09); that it looks usable, not like a student project (T05); the field app as the easiest part (T06).

**What they found wrong, and what we changed:** each finding, the change and its retest status are in [`evidence/FEEDBACK_TRACEABILITY.md`](evidence/FEEDBACK_TRACEABILITY.md) (rows U1 onward). The main themes:
1. **Too much at once for a first visit** (T03, T05, T06): there was no obvious place to start among ten roles.
2. **Safety information must never contradict itself** (T09, and the reviewer's checks): travel time, access window and weather advice disagreed on one case.
3. **Without 3D, some screens were empty** (T02, T05, the reviewer's browser).
4. **Reporting without GPS** (T07): the manual place picker was hidden.
5. **Show what happened after a report** (T04, T07, T10): before and after evidence, and the outcome.
6. **Arabic** (T04, T06): asked for, starting with public reporting. Not in this version; the interface is English only for the submission.

A separate browser review of the deployed build ran the older Smart Vision layer on one scenario image and found one region and no recognised objects. That confirms the pipeline runs and is logged, not that it is accurate. Accuracy of our own detector is measured on held-out photos in the [model card](MODEL_CARD.md); a test on new real photos is set out in [`evidence/REAL_PHOTO_TEST.md`](evidence/REAL_PHOTO_TEST.md).

## Round 3 (19 Dec): the Al Ain panel retested
The Al Ain participants used the updated demo again on 19 December. They suggested improvements to the UI, UX, flow and ease of use, and the team applied them the same day. Feedback was collected anonymously, as in Round 2.

## What we learned
1. People expect drones to work as tools that run missions, not only as aircraft to steer.
2. On a phone in the field, every typed word is friction: choices beat text boxes.
3. Fewer choices on one screen beat more options: a short sequence of single questions feels faster than one full form.
