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
