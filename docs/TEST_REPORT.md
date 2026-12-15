# Test report: Milestone 3

Two people outside the team used the working core themselves. The project founder recruited and ran both sessions; this report records the founder's account of them. Testers are named by role only. All data in the app is a simulation on real Al Mirfa coordinates, and testers were told so.

Kit and task scripts: [`TEST_KIT.md`](TEST_KIT.md).

## Sessions
| # | Tester (role, no name) | Screen used | Persona in the app | Focus |
|---|---|---|---|---|
| 1 | University faculty member (holds a doctorate) | Desktop command centre, drone fleet and flight console | Environment controller | End-to-end Clean Coast loop, drone operations, desktop usability |
| 2 | Safety officer | Mobile field app (`field.html`) on a phone | Crew lead, then public reporter | Reporting an issue, logging field work, location |

## Tester 1: university faculty member (desktop)
**Overall:** positive about the end-to-end loop from detection to verified clean-up.

**Feedback, as relayed by the founder:**
- The drone side should do more on its own: an operator should be able to send a drone on a survey rather than fly every metre by hand.
- Some parts of the desktop view were harder to use than they should be.

**What we changed:**
| Finding | Change | Commit |
|---|---|---|
| Drones should run surveys on their own | **Auto survey** in the flight console: pick an area, the drone flies lawnmower lanes at 60 m, logs each lane, keeps the geofence and battery rules, and returns home. Moving the sticks or pressing Stop takes over at once | `b3e8e23` |
| Drone screens needed clearer information | Fleet screen rebuilt around the real aircraft types: specs, connection path, sortie times, fleet plan; flight console per aircraft | `d6277aa`, `136f75c`, `9146a1e` |
| Desktop usability | Top bar keeps every control visible at narrower widths; fleet table no longer overlaps the page header; collapsed navigation shows the emblem instead of clipped text | `dda7d1c`, `d19b588`, `7bab4be` |

## Tester 2: safety officer (field app)
**Overall:** positive about the crew task flow and the safety guidance.

**Feedback, as relayed by the founder:** capturing and logging an issue should take fewer keystrokes: more dropdowns and one-tap choices, and easier use of the phone's location.

**What we changed** (all in `b3e8e23`):
| Finding | Change |
|---|---|
| Too much typing | One-tap **quick picks** ("Tangled fishing net", "Drum or container", ...) fill the title and set the category |
| Reports lacked structure | **Dropdowns** for how serious, how much and when it was seen; severity and amount are logged with the report |
| Location was a buried checkbox | **Locate me** button: shows GPS accuracy and picks the nearest zone; device location is on by default. Animal reports still store the zone only, to protect wildlife |

![Field report form after the changes](screenshots/field-report.jpg)

## What we learned
1. People expect drones to work as tools that run missions, not only as aircraft to steer.
2. On a phone in the field, every typed word is friction: choices beat text boxes.
