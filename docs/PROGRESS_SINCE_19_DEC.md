# Progress since the 19 December submission (draft, local only)

The submitted version is frozen at `65a7035` on GitHub (19 Dec 23:52 UAE). Everything below was built after it, in
local commits only, and is shown only on the live demo once the founder approves an upload. Each line names its commit.

## The big addition: real satellite analysis in the workflow (23 Dec)
| What | Before (19 Dec) | Now | Commit |
|---|---|---|---|
| Satellite | Sentinel-2 named in the pitch; no analysis behind it | `tools/satellite/pipeline.py` downloads public Sentinel-2 L2A passes, masks cloud, computes six indices, compares the newest clear pass with the clear passes before it (every 2 to 5 days), and outputs candidate areas with confidence, severity, before/after crops and a trend since 2024 | 1941c2d |
| Satellite page | none | Compare slider, spectral layers, candidate list, method, limits, run history, "not a live feed" label | 1941c2d |
| Workflow | Cases started from drone frames and public reports | A satellite candidate enters the same review queue, unconfirmed. A person accepts it, a case opens, a crew acts, a reviewer closes it | 1941c2d |
| Decisions | Crew suggestions only | A rules-based recommendation for the lowest-cost response that can do the job (watch, ground check, drone look, specialist, soil test), with reasons and planning costs | 1941c2d |
| Deployment | Fleet assumed | Zero aircraft, shared service, own fleet or regional, set by the controller and audited. Zero hides drone pages and stops flight proposals | 1941c2d, ff2c65e |
| Safeguards | Agent could auto-open cases | A person always opens and prioritises a case from a satellite candidate | ff2c65e |
| Guided demo | Drone journey only | Satellite to verified clean-up journey as the default; Reset also clears the demo's progress | 1941c2d |
| Resolution | not explained | A panel that shows what drone, 30 cm, Sentinel-2, Landsat and MODIS pixels could record, on one labelled illustrative frame | ff2c65e |
| Tests | 128 Node + 11 Python | 139 Node + 11 Python | 1941c2d, ff2c65e |

## Fixes and honesty corrections
- Screening Fix buttons, drone re-check offer and scan labels (f59a1a5).
- Judges page: false-alarm figure now says it was measured on AI-generated frames; satellite-and-phones is stage 1 (1941c2d).
- Mini 3: auto survey marked simulator-only, as waypoint missions are not offered for it in DJI Mobile SDK V5 (ff2c65e).
- 20 to 21 Dec: demo reliability fixes for simulated authorizations and the judges page (eb6e7a5 and earlier).

## What it still is not
- Satellite candidates are not validated in the field; a sample is reviewed by eye against the images.
- All flight authorizations are simulated. No government approval or partnership exists.
- The detector has not yet been scored on real photos of Al Dhafra.

Screenshots: to add, dated, from the local build before the upload decision.
