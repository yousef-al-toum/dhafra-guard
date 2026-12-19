# Training the litter detector

Results and limits: [`docs/MODEL_CARD.md`](../docs/MODEL_CARD.md). Python 3.12, PyTorch and torchvision (CPU is enough), OpenCV, onnx.

```
export DG_ML_ROOT=ml-data                          # data and runs live here, outside git
python ml/fetch_uavvaste.py ml-data/uavvaste       # UAVVaste photos and boxes (CC BY 4.0)
python ml/make_backgrounds.py                      # Al Dhafra frames: train, hardneg, neg_test, pos_test
python ml/sheet.py                                 # optional: preview training sheets
python ml/train.py 1200                            # round 1, from ImageNet weights
DG_OUT=ml-data/run2 DG_INIT=ml-data/run1/model.pt DG_LR=6e-4 python ml/train.py 900   # round 2, fine-tune
EVAL_THR=0.4 python ml/evaluate.py ml-data/run2    # held-out photos, wildlife frames, sheets
python ml/export.py ml-data/run2 models/dhafra-litter-v1.onnx
```

The test flight batches (`TEST_GROUPS` in `data.py`) and `bg/neg_test` never reach training.

## Layer 2: the natural-object filter

Says whether a box from the litter detector is litter, or a shell, rock, seaweed, driftwood, crab, mangrove root or bare ground. Training photos come from Wikimedia Commons (open licences, credits in `docs/data/natural-filter-credits.md`).

```
python ml/fetch_commons.py ml-data/natural && SEARCH=1 python ml/fetch_commons.py ml-data/natural   # categories, then keyword search
python ml/natural_filter.py train ml-data ml-data/natural ml-data/natural_run 700
python ml/eval_layers.py ml-data ml-data/run2 ml-data/natural_run ml-data/natural 0.4    # both layers, held-out data, several thresholds
python ml/natural_filter.py export ml-data/natural_run models/dhafra-natural-v1.onnx
```

1 in 5 photos (by Commons page id), the UAVVaste test flights and the coast test frames are held out. Litter is pasted onto the coast the same way as the natural objects half the time, so the filter cannot learn "pasted" instead of "shell"; `eval_layers.py` checks this with a pasted-litter control.

## Thermal detector

People, vehicles and bicycles in drone infrared frames. Data: HIT-UAV (CC BY 4.0), from its GitHub release; its own test split is held out.

```
python ml/thermal.py train  ml-data/HIT-UAV/normal_json ml-data/thermal_run 900
TH_INIT=ml-data/thermal_run/model.pt TH_LR=6e-4 python ml/thermal.py train ml-data/HIT-UAV/normal_json ml-data/thermal_run2 600   # round 2
python ml/thermal.py eval   ml-data/HIT-UAV/normal_json ml-data/thermal_run2
python ml/thermal.py export ml-data/thermal_run2 models/dhafra-thermal-v1.onnx
```
