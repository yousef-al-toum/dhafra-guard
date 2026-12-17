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
