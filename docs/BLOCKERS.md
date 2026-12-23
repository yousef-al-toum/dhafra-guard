# Blocker register

| ID | Opened | Blocker | Impact | Owner | Status |
|---|---|---|---|---|---|
| B-001 | 2026-12-13 | No team GitHub repo yet | Push is the last step before submission (founder rule) | Founder | Resolved 15 Dec: repo created and pushed for Milestone 3 |
| B-002 | 2026-12-13 | Pushing to a remote needs founder approval (workstation local-first policy) | Same as B-001 | Founder | Standing rule: the final push and deploy happen on 19 Dec with the founder's approval |
| B-003 | 2026-12-13 | Missed Check-in 2 | None. The founder chose not to pursue it | Founder | Closed |
| B-004 | 2026-12-13 | Two real testers are needed before 15 Dec 23:59 UAE | Milestone 3 is pass/fail | Founder books sessions, the team prepares the test kit | Resolved 15 Dec: Milestone 3 passed |
| B-005 | 2026-12-13 | The Git author identity for commits is not set | Organiser rule (2026-12-14): every commit must come from a team member. All commits use a placeholder author and must be re-authored before the push | Founder gave the identity on 15 Dec; local history rewritten so every commit is authored by the team member | Resolved 15 Dec |
| B-006 | 2026-12-13 | FFmpeg is not installed on the workstation | Only affects the video montage (P1) | Founder or deferred | Deferred: not needed for the submission |

## B-new (13 Dec): licence of AI-generated media in a public repo
Generated stills and clips come from the founder's paid AI image tool account. Their licence allows commercial use, but may not allow redistribution of the files themselves in a public repository. Founder to confirm before the public push (also applies to any generated 3D models from other projects).
**Resolved 13 Dec:** the founder confirmed the licence is fine for the public repo.

## 2026-12-23 Stage bugs found while recording the finals demo (first three fixed locally on 23 Dec, not yet on the live demo)
- **Screening "Fix" buttons throw** `RangeError: Invalid time value` (`src/ui/planner.js` applyFix): the patch table is built eagerly and the `conflict` entry does `new Date(Math.max(...[]))` when no other approved mission exists. No Fix button works. FIXED locally: each fix is built only when chosen, and an empty list is guarded.
- **"Request drone re-check" offered but always fails** on cases from a flight-console scan ("No drone covers this site yet"): `canRecheck` in app.js does not check what REQUEST_DRONE_RECHECK in store.js needs. FIXED locally: the button only shows where a drone after-image exists; otherwise the step says to verify from the crew photo.
- **Drone scan frames labelled "Field photo, Phone, ground level"** and "Location is rough, about 400 m" in the evidence chain, review viewer and field app, although they come from the drone camera. FIXED locally: flight-console frames are marked as simulated drone frames, labelled "Drone scan", and the location note says the simulator has no GPS fix.
- Smaller: operations wall KPI second lines clipped at 1920x1080; Smart Vision card shows threshold 0.4 and 0.8; agent calls the Mavic 3E UAV-01 a "Scout".
