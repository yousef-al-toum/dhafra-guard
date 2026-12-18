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

## What we learned
1. People expect drones to work as tools that run missions, not only as aircraft to steer.
2. On a phone in the field, every typed word is friction: choices beat text boxes.
3. Fewer choices on one screen beat more options: a short sequence of single questions feels faster than one full form.
