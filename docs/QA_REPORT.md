# QA and red-team report, 14 Dec 2026

Scope: the whole prototype (command centre, field app, operations wall, coastal twin, local server), run in a browser at desktop, tablet (768 px) and phone (375 px) sizes, as a normal user in every role and as an attacker. Two rounds of fixes, then a full regression.

## What was tested
| Area | How | Result |
|---|---|---|
| Full Clean Coast loop | Reviewer, controller, crew lead (phone) and reviewer again, in two tabs at once | Passes, twice (round 1 and regression). Phone updates reach the console within a second |
| Roles and permissions | Every role against every action type | The rules refuse what a role may not do, with a clear message. Buttons a role can't use are now disabled in the UI too |
| Fuzzing | 10 roles x 27 action types x 300 random payloads | 0 crashes, 0 bad values accepted |
| Abuse cases | Double clicks, repeats, wrong crew, negative / NaN / huge numbers, huge text, fake image files, empty permits | All refused, except two harmless cases (see risks) |
| XSS | Script and image-tag payloads in titles, labels and search, shown on every screen | Rendered as text everywhere after one fix |
| Uploads | SVG renamed to .jpg, text file, mismatched header, oversized data, real JPEG | Only real images accepted; they are re-encoded before storage |
| Server | Path traversal, dotfiles, foreign Host header (DNS rebinding), bad Content-Length, non-JSON, wrong shape, wrong method | All refused with the right status code |
| Navigation | 18 console routes, field routes for 4 roles, unknown routes and IDs, 126 local links and media files | No broken links, no console errors, graceful fallbacks |
| Layout | Every route at 3 sizes, checked for horizontal overflow | Fixed where it failed (see below) |
| Accessibility | Images without alt, buttons without names, unlabelled inputs, one h1 per page, focus styles, page language | All pass; a skip link was added |
| Search, filters, sorting, export | Regex characters, script text, 3000-character input, sort both ways, band filter, CSV and audit export | Correct; CSV is safe against spreadsheet formula injection |
| Performance | Load timing on the overview | DOM ready 0.37 s, full load 0.64 s, largest paint 0.79 s on localhost |
| Offline support | Service worker in real Chrome | Registers and controls the page |

## What was fixed
**Security**
- Stored XSS in the aerial detection boxes (labels were inserted as raw HTML).
- Number fields in insight cards and the wall now render only numbers.
- CSV export prefixes cells that start with `=`, `+`, `-` or `@`, so a spreadsheet won't run them as formulas.
- The lightbox "open" link accepts only http and https.
- Server: refuses foreign Host headers, hides dotfiles (`.git`), rejects malformed or oversized bodies and anything that isn't a Dhafra Guard state, adds nosniff and no-referrer headers, times out slow clients.
- Uploads: size limit enforced on the encoded data, and the file signature must match its type.

**Data and rules**
- Text limits on every field (titles 160, labels 60, notes 2000); a 4000-character cap on any action.
- Wildlife reports are always stored at the zone centre, never at the reporter's exact position.
- Review decisions can't be repeated (double accept used to log twice).
- Quantities must be whole numbers in a sensible range; "weighed" needs a weight.
- Location uncertainty must be a finite number in range.

**Experience**
- Buttons a role can't use are disabled with the reason on hover, instead of failing after the click.
- The current review decision shows as selected.
- Field tasks are sorted by due time; done tasks by most recent.
- Inline errors in forms, focus moves to the first error, at most three toasts at once.
- Layout fixes: top bar at tablet width, wide tables scroll inside their card, overview, weather, sensors and analytics fit a phone, long crew names in the field header.
- Skip-to-content link; export file names use the UAE date; overview thumbnails load lazily.

## Remaining risks
| Risk | Why it is acceptable for now | What would fix it |
|---|---|---|
| Demo mode (the default) lets anyone pick any role | Deliberate for testers and the pitch; `--secure` turns it off | Run `--secure` for anything beyond a demo |
| In demo mode with `--lan`, anyone on the Wi-Fi can read and rewrite the state | The server warns at start | Use `--secure` on shared networks |
| Secure mode checks roles, users and the audit log on the server, but not every rule (for example which crew owns a task, or a change that writes no audit entry) | The browser still enforces all rules; a forged change has to bypass the app | Move `dispatch` to the server |
| Every signed-in role reads the whole state, including crew positions | Scenario data only | Filter what each role receives |
| Sessions use cookies over plain HTTP on localhost or the LAN | Local prototype | HTTPS and the `Secure` cookie flag when hosted; UAE Pass or the agency directory for real accounts |
| Exports are limited by role in the UI only | Same as above | Server-side export |
| Crew positions sit in shared state | Scenario positions only, no real people | Keep live positions server-side, show coarse positions |
| Map tiles and weather need the internet | Fallbacks show when they fail | Cached tiles for the demo area |
| Two accepted edge cases: a negative uncertainty without coordinates (ignored), a quantity sent as a numeric string (read as a number) | No effect on the data | Stricter type checks |
| The 3D twin needs WebGL 2 | A clear fallback message is shown | None needed |
| Imagery is AI-generated | Labelled in the app and in `DATA_PROVENANCE.md` | Real drone footage from a pilot |

## Sign-in and roles (added 14 Dec, after the QA rounds)
Tested in the browser in both modes and by 11 server tests:
- Demo mode: the sign-in screen offers roles for each screen; signing out returns to it; a wrong password gives one generic message and clears the field.
- An account locks the browser to its role: no role switcher, and the session cookie can't be read by page scripts. A console role opening the field app (or the reverse) is sent to the right screen.
- Secure mode: no demo roles; the wall, twin, console and field app all ask for sign-in; the state returns 401 without a session.
- Attack in the browser: signed in as the reviewer, the role was changed to controller in the browser's own copy and a crew assigned. The server refused ("Users and roles can't be changed from the app"), the browser took the shared copy back and showed the reason. A normal review by the same user went through, recorded as theirs.
- Server tests: missing header refused, forged and ended sessions refused, someone else's audit entry refused, an action outside the role refused, edited or shortened audit log refused, reset by a non-controller refused, read-only roles can't write, 5 failures lock the address, `.local` and `scripts` never served.

## Dhafra Intelligence: scripted scenario runs (19 Dec)

Run by the team in a desktop browser (1280 x 706) and a phone-sized one (375 x 812), on the scenario data. These are scripted checks, not sessions with testers.

| Scenario | Result |
|---|---|
| "Prepare a coastal litter survey at Al Mirfa tomorrow morning" becomes a draft | Pass. Every field has a source; "Al Mirfa" is flagged for confirmation because it is broad; ready for review with 2 conditions |
| A thermal wildlife request picks the Mavic 3T | Pass. UAV-06 chosen for its thermal camera; the Mini 3s are listed as "no thermal camera" |
| A blocker resolved through review | Pass. 120 m on UAV-07 showed 2 blockers (no registration, above the 90 m ceiling); the two proposed fixes cleared both; saving asked for approval first |
| A simulated decision updates the lifecycle | Pass. The saved record went to "Approved with conditions" from the simulated provider, labelled as not a government decision |
| A detection becomes a reviewed incident | Pass. After a reviewer accepted every region, the incident card appeared; approving it opened DG-0009 |
| Crew dispatch and a completion report | Pass. Crew A assigned to DG-0006 after approval; the DG-0008 closure report shows the first capture, crew photo, drone re-check and history |
| Activity history | Pass. Each task kept its time, approver and result; drafts closed without saving are marked "Not saved" |
| Phone layout | Pass. Bottom sheet with a sticky footer and no horizontal scroll |

Fixed during the runs: the collected quantity printed as raw data; the cards for the open record now come first; drafts left open no longer stay "waiting" forever; the icon rail on narrow screens no longer shows the new group labels.

## Handoff, routing and escalation: scripted runs (19 Dec)

Same setup as above; scripted checks by the team, not tester sessions.

| Scenario | Result |
|---|---|
| Manual handoff on an approved mission | Pass. "Prepare and copy" marked step 1 done; a reference typed in step 3 was stored with "Not verified by Dhafra Guard"; the status stayed "Approved with conditions" |
| Proposed responsible authority on DG-0006 (lost net, public beach) | Pass. Municipality as lead, waste collection and EAD as also involved, with the reason and the no-agreement note |
| A crew reports a problem from the phone (375 x 812) | Pass. Crew A lead chose "Cannot reach the site" with a note; the task showed "Waiting for the supervisor" |
| The supervisor answers | Pass. The case showed "Crew needs a decision", the assistant raised it on the case page, and the answer cleared the card and went back to the crew |

Fixed during the runs: the handoff steps were cramped in the side panel and now stack; a lone "Add a note" button now spans the row; the raw task id was removed from the field task card.

## How to repeat the checks
- `node --test tests/` for the rules.
- Open two screens side by side and follow `docs/TEST_KIT.md`, persona by persona.
