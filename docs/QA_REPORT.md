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
| No login. Anyone using the app can switch role | Deliberate for a demo of six roles | Real sign-in (UAE Pass or the agency's directory) |
| In `--lan` mode anyone on the Wi-Fi can read and rewrite the state | Off by default; the server warns at start | Sign-in and server-side rules |
| Rules run in the browser; the server only checks the shape of the state | Single-team prototype | Move `dispatch` to the server |
| Exports are limited by role in the UI only | Same as above | Server-side export |
| Crew positions sit in shared state | Scenario positions only, no real people | Keep live positions server-side, show coarse positions |
| Map tiles and weather need the internet | Fallbacks show when they fail | Cached tiles for the demo area |
| Two accepted edge cases: a negative uncertainty without coordinates (ignored), a quantity sent as a numeric string (read as a number) | No effect on the data | Stricter type checks |
| The 3D twin needs WebGL 2 | A clear fallback message is shown | None needed |
| Imagery is AI-generated | Labelled in the app and in `DATA_PROVENANCE.md` | Real drone footage from a pilot |

## How to repeat the checks
- `node --test tests/` for the rules.
- Open two screens side by side and follow `docs/TEST_KIT.md`, persona by persona.
