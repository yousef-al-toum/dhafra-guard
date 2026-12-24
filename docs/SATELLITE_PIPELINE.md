# Satellite pipeline: how to run it, and its limits

`tools/satellite/pipeline.py` compares each new pass with the clear passes before it (every 2 to 5 days), using free Sentinel-2 L2A imagery from the Microsoft Planetary Computer catalogue. It writes candidate changes that a person reviews in the Satellite page. It never decides on its own that something is pollution.

## Regions (configuration)

The monitored areas are the `REGIONS` table at the top of `pipeline.py`. Each region has a name, a bounding box (lon/lat), a pixel size (10 or 20 m), a kind (coast, mangrove, farms), a sensitivity value and a one-line reason. Today:

| Key | Area | Pixel |
|---|---|---|
| `mirfa_coast` | Al Mirfa coast: beach, corniche, port, desert edge | 10 m |
| `north_tidal_flats` | Tidal flats between Marawah and Al Mirfa | 20 m |
| `mezairaa_farms` | Mezairaa farms (Liwa) | 10 m |

To add an area, add a row with the same fields and run the pipeline for it. Nothing else changes.

## Running it

Manual run, all regions:

```
python tools/satellite/pipeline.py
```

One region: `python tools/satellite/pipeline.py mirfa_coast`.

Scheduled run: run the same command from the operating system scheduler (Windows Task Scheduler or cron) with `DG_SAT_TRIGGER=scheduled`. Sentinel-2 passes Al Dhafra every 2 to 5 days at about 11:00 UAE time, processed about 3 hours later, so run it daily after 15:00 UAE time. Each run is appended to `data/satellite/runs.json` with its start time, duration, regions, newest pass, scenes read, candidates and trigger. The Satellite page shows that history.

Downloaded tiles are cached outside the repository (`E:/_scratch/tatweer/sat/cache` on the build machine).

## Method, in one paragraph

Cloud and shadow pixels are removed with the Sentinel-2 scene classification layer. For each pixel, "now" is the newest clear pass (plus the pass before it, if at most 6 days older, as a confirmation) and "before" is the median of up to 6 clear passes in the 35 days before that. The spread of those earlier passes is the normal pass-to-pass variation. Changes in vegetation (NDVI), water (MNDWI) and bare surface brightness are flagged when they are both large in absolute terms and unusual for the region (z-score). Connected pixels become candidates with an area, a polygon, a confidence band and a plain list of what else they could be (tide, wet sabkha, crops harvested).

## Limits

- A 10 m pixel shows that the ground changed. It cannot show a bottle, a net or an oil drum. Every candidate needs a person, a phone photo or a drone look before anyone acts.
- Clouds, haze and tide state change the picture. Comparing against several recent passes and their spread reduces, not removes, that. Tide state differs between passes.
- The confidence band is a rule on the size and consistency of the change, not a calibrated probability.
- We have not compared candidates with field truth at scale yet. That is a Phase 1 measure.

## Privacy

- Satellite imagery at 10 m does not identify people or vehicles.
- Public reports store the location the reporter chooses (exact, approximate or zone). Reports of animals never store an exact location: only the zone, so nests and dens are not exposed (`src/domain/store.js`).
- Photos are re-drawn and compressed on the phone before upload (`compressImage`), which drops the file's embedded metadata; the location is sent only as the reporter chose it. The app asks reporters to photograph litter, not people, faces or car plates. No model in the product analyses faces.
- Public reporters appear as "Visitor": no name or account is needed.
- Drone frames can include people on a public beach. Retention and who may see raw frames are agreed with the authority in Phase 0 (`docs/FEASIBILITY.md`).
