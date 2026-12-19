# Model card: Dhafra litter detector v1

`models/dhafra-litter-v1.onnx` (11.4 MB) finds litter in drone photos and video. It runs in the browser with ONNX Runtime Web: images never leave the device. It powers **Run Smart Vision** on a detection and the **Smart Vision lab** page, where you can also try your own photo or video.

## What it is
- **Task:** one class, `litter`. It draws a box around each item.
- **Model:** a centre-point detector. Backbone: MobileNetV3-Large with ImageNet weights (torchvision). Neck: a small feature pyramid at width 64. Head: one shared depthwise trunk, then a heatmap, a size and an offset output at stride 4. 2.9 M parameters.
- **Input:** an RGB image of any size (a multiple of 32 after resizing). The app uses 1024 px wide for photos and 640 px for live video.
- **Trained:** 18 Dec 2026 on a laptop CPU. 1,200 steps from ImageNet weights, then 900 fine-tuning steps; batch 12, crop 320, AdamW with a one-cycle schedule.

## Training data
| Source | What | Count |
|---|---|---|
| UAVVaste (CC BY 4.0) | Drone photos with litter boxes drawn by people | 283 photos, 1,509 boxes |
| Copy-paste sheets | Real litter cut from those training photos, pasted onto clean Al Dhafra coast frames with a soft mask and shadow | 774 cut-outs on 130 frames |
| No-litter frames | Al Dhafra wildlife clips (oryx, dugongs), so animals are not called litter | 78 frames |

The Al Dhafra frames are AI-generated test footage from this project (see `docs/DATA_PROVENANCE.md`). 30% of the sheets have nothing pasted, so the model also learns what a clean coast looks like. Augmentation: 90 degree turns, flips, colour and light jitter, blur, JPEG damage and close-up zoom.

Example training sheets: `docs/readme/training-sheets-v1.jpg`.

## How it was tested
The test photos come from **flight batches that never appear in training**, so the scores reflect new places, not memory. Threshold 0.4.

| Test | Result |
|---|---|
| Held-out drone photos (62 photos, 401 items): AP at IoU 0.5 | **0.69** |
| Precision, box overlap at least 0.5 | 0.86 |
| Recall, box overlap at least 0.5 | 0.64 |
| Precision, centre of the box on a real item | 0.96 |
| Recall, centre of the box on a real item | 0.71 |
| False alarms on unseen simulated Al Dhafra wildlife frames with no litter (38 frames from 2 other generated clips and 2 generated stills; not field footage) | 0.34 per frame |

How sure it is, against how often it is right, on the held-out photos:

| Score | Finds | Share that are real litter |
|---|---|---|
| 0.4 to 0.5 | 57 | 84% |
| 0.5 to 0.6 | 80 | 99% |
| 0.6 to 0.7 | 102 | 98% |
| 0.7 and above | 57 | 100% |

Lower threshold, more found, more false alarms: at 0.3 it finds 81% of items (by centre) and raises 1.0 false alarm per wildlife frame.

A first round without the wildlife frames raised 3.2 false alarms per wildlife frame. Adding them cut that to 0.34 at the same threshold, and box accuracy went up from 0.66 to 0.69.

## Limits
- **One class.** It says "litter", not "bottle" or "net". People pick the type when they review.
- **Trained mostly on European ground.** UAVVaste is mostly roads, grass and gravel. On the Al Dhafra coast we have only judged it by eye: it finds bottles, cans and scattered plastic well, and often misses large close-up items such as bin bags and food tubs. Nets in mangrove roots are mostly missed.
- **White oryx from above** can still trigger a box.
- **Scores are not calibrated for Al Dhafra.** So every find goes to a person, and the automatic 0.8 rule does not apply to this model.

## Plan to make it better
1. **Label our own flights.** Every reviewer correction in the app is stored as a labelled box. Retrain once 500 Al Dhafra boxes exist.
2. **More classes:** bottle, bag, net, rope, tyre, drum, tar, using TACO and our own labels.
3. **Calibrate on Al Dhafra** photos, then allow the 0.8 auto-confirm for this model, zone by zone.
4. **On the drone:** export to the drone's edge computer so it flags litter during the flight.
5. **Retraining gate:** a new version ships only if it beats the old one on the same held-out batches and wildlife frames.

## Reproduce it
Code: `ml/`. Get UAVVaste with `ml/fetch_uavvaste.py`, cut frames with `ml/make_backgrounds.py`, then run `train.py`, `evaluate.py` and `export.py`. The dataset is not stored in this repository.

UAVVaste: Kraft, M., Piechocki, M., Ptak, B., Walas, K. "Autonomous, Onboard Vision-Based Trash and Litter Detection in Low Altitude Aerial Images Collected by an Unmanned Aerial Vehicle." Remote Sensing 13(5), 965, 2021. CC BY 4.0.

---

# Model card: Dhafra natural-object filter v1 (layer 2)

`models/dhafra-natural-v1.onnx` (16.9 MB) runs after the litter detector. For each box the detector draws, it looks at the box with some ground around it and answers **litter**, or names what it is: shell, rock, seaweed, driftwood, crab, mangrove root or bare ground. Boxes it is 0.8 or more sure are natural are set aside: shown greyed with their name (*Sea shell, not litter*), left out of the litter count, never deleted.

## What it is
- **Task:** 9 classes: litter, shell, rock, seaweed, wood, coral, crab, mangrove, ground. "Natural" is 1 minus the litter probability. (Coral has no training photos yet; see Limits.)
- **Model:** MobileNetV3-Large classifier, ImageNet weights, first blocks frozen. Input: the box made square with 0.35 of its size added on each side, resized to 96 × 96 RGB.
- **Trained:** 19 Dec 2026 on a laptop CPU, 700 steps, batch 48, AdamW one-cycle, label smoothing 0.05, litter weighted 1.5 so doubtful boxes stay litter.

## Training data
| Source | What | Count (train) |
|---|---|---|
| UAVVaste training flights (CC BY 4.0) | Litter boxes drawn by people, cropped with context | 1,403 crops |
| Wikimedia Commons (CC0, PD, CC BY, CC BY-SA) | Shells, rocks, seaweed, driftwood, crabs, mangrove roots. Credits per file: [`docs/data/natural-filter-credits.md`](data/natural-filter-credits.md) | 389 photos (4 in 5) |
| Al Dhafra coast frames (training set) | Bare ground: sand, water, mangrove, sabkha | 130 frames |

Every crop is made to look like a drone sees it: shrunk to 12 to 96 pixels, softened, JPEG-compressed, light and colour varied, rotated. Natural photos are close-ups, so half are placed on coast ground at drone scale. **Litter is placed the same way half the time**, so the way an object is placed is never a clue (see below).

## How it was tested
All on data neither model trained on: UAVVaste test flights, 1 in 5 Commons photos (by page id), and the 38 coast test frames. Script: `ml/eval_layers.py`. Litter detector threshold 0.4, filter threshold 0.8.

| Test | Litter detector alone | With the filter |
|---|---|---|
| 104 held-out shells, rocks, seaweed, driftwood, crabs and mangrove roots, placed on coast frames at drone scale | 92 called litter | **7** still called litter (92% set aside) |
| Control: 150 held-out litter items placed the same way | 141 called litter | **132** still litter (94% kept) |
| 62 held-out drone photos, 401 litter items, IoU 0.5 | precision 86.1%, recall 63.6% | precision 86.3%, recall 62.8% (3 found items set aside, 1 false box removed) |
| 38 coast frames with no litter | 0.34 false alarms a frame | 0.32 |

Per class (natural objects left after the filter / called litter by the detector): shell 1/24, rock 3/22, seaweed 1/22, driftwood 1/17, crab 0/2, mangrove root 1/5. The full threshold sweep (0.6 to 0.9) is in `models/dhafra-natural-v1.json`.

**A mistake we caught.** The first version set aside 100% of the natural objects in this test. Too good, so we added the control above: it also set aside 84% of litter placed the same way. It had learned how the test objects were placed, not what they were. We changed the training so litter is placed the same way half the time, retrained, and kept the control in the evaluation for good.

## Limits
- The natural-object photos are close-ups from other coasts, shrunk to drone scale and placed on frames. That is not the same as a shell photographed from 30 m over Al Mirfa. The test shows the filter can tell the objects apart at that size; it does not yet prove it on our own flights.
- No openly licensed coral-rubble photos were found in time, and only 10 crab photos: coral is untrained and crab is weak.
- On the coast test frames it removes almost none of the false alarms, because those are mostly not shells or rocks.
- It can only remove boxes, never add them: it cannot raise recall.

## Next
Label shells, rocks and seaweed in our own Al Mirfa flights; every reviewer "not litter" correction in the app is already stored as a labelled box for this.

---

# Model card: Dhafra thermal detector v1

`models/dhafra-thermal-v1.onnx` (11.4 MB) finds **people, vehicles and bicycles** in drone infrared frames by their heat. It runs in the browser (ONNX Runtime Web) in the Smart Vision lab, *Thermal* mode.

## What it is
- **Model:** the same centre-point design as the litter detector (MobileNetV3-Large backbone, feature pyramid, stride-4 heads) with three heat classes. 2.9 M parameters.
- **Input:** one grey channel, white-hot (hotter is brighter). A colour-palette frame is turned into brightness first, which keeps hot-to-cold order.
- **Trained:** 19 Dec 2026 on a laptop CPU. Round 1: 900 steps from ImageNet weights. Round 2: 600 fine-tuning steps at a lower learning rate. 256 px crops, batch 12; flips, rotation, gain, offset, gamma, noise and blur so it copes with different cameras and auto-gain settings.

## Training data
HIT-UAV (Suo et al., Scientific Data 10:227, 2023, CC BY 4.0): 2,898 drone infrared frames at 640 × 512, filmed at 60 to 130 m, camera angle 30 to 90 degrees, day and night. Training split: 2,029 frames, 17,518 boxes. *Car* and *OtherVehicle* are merged into *vehicle*; *DontCare* is ignored. Its own test split (579 frames) never reaches training.

## How it was tested
579 test frames, 4,780 objects. A box counts as right only when it has the right class and overlaps a labelled object by IoU 0.5 or more. Script: `python ml/thermal.py eval`.

| | Round 1 | Round 2 (shipped) |
|---|---|---|
| mAP50 | 0.573 | **0.66** |
| AP50 vehicle (1,373) | 0.672 | **0.79** |
| AP50 person (2,611) | 0.621 | **0.658** |
| AP50 bicycle (796) | 0.427 | **0.533** |
| Precision / recall at 0.4 | 66.5% / 64.5% | **68.8% / 70.5%** |

At 0.5: precision 80.4%, recall 58.8%. The app uses 0.4 because a person reviews every find.

## Limits
- The frames are from another country: schools, roads and car parks, not Al Dhafra beaches, sabkha or mangrove. It has never seen an oryx, a dugong or a turtle; animals are not a class yet.
- 8-bit frames, not radiometric: it detects shapes of heat, not temperatures. Hot spots and fires stay with the rules-based heat check in the flight console.
- Small, distant people at 130 m are its weakest case.

## Next
Fine-tune on our own Mavic 3T flights over Al Mirfa, and add animal classes from openly licensed conservation-drone thermal data.
