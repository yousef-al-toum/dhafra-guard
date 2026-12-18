# Real photo test: our litter detector on real ground

The model card scores the detector on held-out drone photos from Europe and on AI-generated Al Dhafra frames. This test adds what is missing: **real photos of real UAE ground, taken by us**, with litter and without. About 1.5 hours: 45 minutes to shoot, 30 minutes to label, 5 minutes to run.

## 1. Take the photos (50 or more)
**Where.** Any UAE beach or park where photography is allowed: Al Dhafra if you can, otherwise the nearest one. Real litter is fine to photograph. If it is safe, collect it afterwards.

**Mix.**
| Kind | How many | What |
|---|---|---|
| Litter | 30 or more | Real litter on sand, lawn, rocks or the tideline: bottles, cans, bags, wrappers, cups, rope, cardboard. Some photos with 1 item, some with several |
| Clean ground | 20 or more | No litter at all, but with the things that fool a detector: shells, seaweed lines, sticks, palm fronds, stones, footprints, tyre tracks, shadows, birds |

**Heights and angles.** Spread the photos over these four, roughly evenly:
| Height | Straight down | Tilted, about 45 degrees |
|---|---|---|
| 1.5 m (phone at chest or eye height) | yes | yes |
| About 3 m (arm fully up, or the phone on a stick or selfie pole, with the timer) | yes | yes |

Straight down is closest to what a drone sees, so it is the fairer test of the model. Tilted is closest to what a person on the beach sends.

**Light.** Half in the morning (before 10:00), half around midday (12:00 to 14:00).

**Rules.**
- No faces and no car plates. If someone is in the frame, wait or retake.
- Photos stay **out of the repo**: phone photos carry GPS in their file data. Keep them in `C:\dg-real-photos\` or another private folder.
- JPG only. On iPhone: Settings, Camera, Formats, *Most Compatible*. PNG and WebP also work; HEIC does not.

**File names.** Keep the camera names, or use this pattern so you can sort later: `place-h15-down-am-01.jpg` (`h15` or `h30`, `down` or `tilt`, `am` or `pm`).

## 2. Label them (count mode, required)
Make `labels.csv` in the same folder as the photos, one row per photo:
```
filename,litter_count,notes
place-h15-down-am-01.jpg,3,two cans one bag
place-h30-tilt-pm-07.jpg,0,seaweed line only
```
- `litter_count` is the number of separate litter items you can see in the photo that a person would pick up (bigger than about 2 cm). 0 for clean ground.
- A pile: count the pieces you can tell apart. If you cannot, write your best count and say "pile" in `notes`.
- One person labels all photos. A second person recounts 10 of them. If you disagree on more than 2, talk it through and fix the rule, then recount.
- Label **before** you run the model, and do not change labels after seeing its result, unless you find a plain mistake (wrong file name, a typo). Note any change.

## 3. Boxes (optional, better)
Boxes give precision and recall per item, the same way as the model card. Use **LabelImg**, a free desktop tool that works offline:
```
python -m pip install labelImg
labelImg C:\dg-real-photos
```
In LabelImg: set the format to **YOLO** (left bar), set the save folder to `C:\dg-real-photos\boxes`, draw one box per item, class name `litter`, and save each photo. For a clean photo, save it with no boxes (an empty `.txt` file). LabelImg is no longer maintained; if it will not start on this laptop, skip boxes and use count mode only.

## 4. Run the test
From the repo folder:
```
python -P ml/eval_real_photos.py --photos C:\dg-real-photos --labels C:\dg-real-photos\labels.csv --out C:\dg-real-photos\_eval
```
Add `--boxes C:\dg-real-photos\boxes` if you drew boxes. It needs `numpy`, `onnxruntime` and `pillow` (`python -m pip install numpy onnxruntime pillow`). About 1 second per photo on the laptop CPU.

The script prepares each photo exactly as the app does (1024 px wide, sides rounded to 32, the app's threshold of 0.4) and writes:
- `results.md`: the summary table.
- `results.json`: every number and every find, per photo.
- `contact-sheet.jpg`: every photo with the model's finds in red (with scores) and your boxes in green.

## 5. Read the result
| Measure | What it means |
|---|---|
| Litter photos with at least one find | Out of the photos with litter, how many the model flagged at all. This is what decides whether a photo reaches a reviewer with a mark on it |
| False alarms per clean photo | Finds on photos with no litter. The model card reports 0.34 per frame on wildlife footage. Shells and seaweed may be worse |
| Mean count error | Found minus true, per photo. Negative means it misses items |
| Precision and recall (boxes only) | Of its finds, how many sit on a real item. Of the real items, how many it finds. A find counts when its centre is inside your box |
| Other thresholds | The same at 0.3, 0.5 and 0.6. Do not pick a new threshold from this small set and then report it as a result on the same photos |

## 6. Publish it honestly
1. Look at the contact sheet first. Check there are no faces or plates in it.
2. Copy `results.md` to `docs/evidence/REAL_PHOTO_RESULTS.md` and add a line at the top: where, when, how many photos, who labelled (roles only), and how the photos were taken.
3. You may commit `contact-sheet.jpg` as `docs/evidence/real-photo-contact-sheet.jpg` after that check. It holds no file data (GPS). Do not commit the raw photos or `labels.csv` if file names reveal a place you do not want public.
4. Add one row to "How it was tested" in `docs/MODEL_CARD.md` with the real numbers, and say it was a small sample from one team on one or two days.
5. If the numbers are poor, say so. The model card already says close-up items are often missed: this test tells us by how much.
