# Smart Vision QA and red team, 16 Dec 2026

How to run: start the app's local server and open `/tools/qa-detection.html`. It runs both detector layers and the fusion step on every demo image as a fresh upload (nothing marked), and compares the result with the hand-marked regions.

![QA grid](smart-vision-qa.jpg)

## Results (CPU, in the browser)

| | Before fixes | After fixes |
|---|---|---|
| Hand-marked regions found | 13 of 27 (4 only by an oversized or wrong-class box) | 9 of 27 |
| Animals labelled as litter by the network | 2 (dugong as "plastic sheet", oryx as "bird") | 0 |
| Litter piles labelled "person" | 3 | 0 where the scene layer also sees the pile |
| Fixed beach umbrellas called debris | 1 | 0 |
| Boxes on clean or re-check shots | 8 | 7 (people on the promenade and far shore, one ash pit) |

## What we found and fixed

1. **Litter read as people.** From the air a heap of bags looks like a person to a network trained on street photos. A person box under 0.8 that overlaps debris seen by the scene layer is now dropped, and the debris box is kept.
2. **People and animals need more evidence.** Person 0.6, vehicle and boat 0.5, bird 0.6. Litter-like classes stay at 0.3, since a missed bag costs more than an extra look.
3. **Animals as litter.** "Kite" and "frisbee" were a dugong and a seagrass patch from above. They no longer map to litter labels.
4. **Furniture as debris.** Umbrella, bench and chair are now context only: they explain a scene box away instead of raising one.
5. **Far field on angled shots.** The colour layer ignores the upper part of oblique frames (promenade, buildings, horizon).
6. **Repeat runs.** Running twice adds nothing new: boxes overlapping an existing region are skipped (rules engine).
7. **Stuck button.** If detection fails or finds nothing, the button now comes back.

Checked and fine: the network failing to load (offline), where the scene layer still runs and the toast says so; observations already in a case, where the button is hidden; uploaded field photos (data URLs); a sheen film, where the app warns that the object detector is not built for films.

## Known gaps (next: train on aerial litter)

- Misses white bags in mangrove roots, nets on a pier, and distant bird flocks.
- Sheen is a film, not an object: it needs the segmentation head, not this detector.
- The scene layer still boxes shadows next to animals on dunes.
- Nothing here is calibrated, so every box goes to a person (the rules engine enforces it).

These are the cases the training set in `data/training/` is built to cover.
