"""The two layers together, on data neither model trained on.

Layer 1 (litter detector) proposes boxes; layer 2 (natural-object filter) sets aside the ones it is
confident belong on a beach. Measured before and after layer 2:
A. Held-out UAVVaste test flights: precision, recall (IoU 0.5) and how many real litter boxes layer 2 drops.
B. Held-out Al Dhafra coast frames with no litter: false alarms per frame.
C. Held-out natural-object photos pasted on held-out coast frames at drone scale: how many the detector
   flags as litter, and how many of those layer 2 then removes.

  python ml/eval_layers.py <ml-root> <litter-run-dir> <filter-run-dir> <natural-dir> [det_thr] [nat_thr]
"""
import glob, json, os, random, sys
import numpy as np, cv2, torch, torch.nn.functional as F
sys.path.insert(0, os.path.dirname(__file__))
root, det_dir, nf_dir, nat_dir = sys.argv[1:5]
DET_THR = float(sys.argv[5]) if len(sys.argv) > 5 else 0.4
THRS = [float(t) for t in (sys.argv[6] if len(sys.argv) > 6 else '0.6,0.7,0.8,0.85,0.9').split(',')]
os.environ['DG_ML_ROOT'] = root
from dgnet import DGNet
import evaluate as ev
import natural_filter as nf
from data import load_uav, read_scaled

torch.set_num_threads(int(os.environ.get('EV_THREADS', '6')))
det = DGNet(pretrained=False); det.load_state_dict(torch.load(f'{det_dir}/model.pt', map_location='cpu')); det.eval()
flt = nf.net(False); flt.load_state_dict(torch.load(f'{nf_dir}/model.pt', map_location='cpu')); flt.eval()


def layer2(img, boxes):
    """p(natural) for each box, cropped as the app does (context margin 0.35, 96 px)."""
    if not len(boxes): return np.zeros(0), []
    crops = [nf.drone_look(nf.context_crop(img, b, 0.35), False) for b in boxes]
    with torch.no_grad(): p = F.softmax(flt(nf.to_t(crops)), 1).numpy()
    return 1 - p[:, 0], [nf.CLASSES[1 + int(np.argmax(r[1:]))] for r in p]


res = {'detector_threshold': DET_THR, 'natural_thresholds': THRS}
def paste(g, obj, o, x, y):
    sm = cv2.resize(obj, (o, o), interpolation=cv2.INTER_AREA).astype(np.float32)
    yy, xx = np.mgrid[0:o, 0:o]; r = np.sqrt(((xx - o / 2) / (o / 2)) ** 2 + ((yy - o / 2) / (o / 2)) ** 2)
    a = np.clip((1 - r) / 0.35, 0, 1)[..., None]
    g[y:y + o, x:x + o] = (g[y:y + o, x:x + o] * (1 - a) + sm * a).astype(np.uint8)
    return g


# A. Held-out drone photos with litter boxes: per box, (is it a real item, p natural).
A, N = [], 0
for it in load_uav('test'):
    img, gts = read_scaled(it)
    d = ev.run(det, img, width=img.shape[1]); d = d[d[:, 4] >= DET_THR]  # native size, as in evaluate.py
    hit, _ = ev.match(d, gts) if len(d) and len(gts) else (np.zeros(len(d), bool), None)
    pn, _ = layer2(img, d)
    A += list(zip(hit.tolist(), pn.tolist())); N += len(gts)

# B. Coast frames with no litter: p natural of every false alarm.
frames = sorted(glob.glob(f'{root}/bg/neg_test/*.jpg'))
B = []
for p in frames:
    img = cv2.cvtColor(cv2.imread(p), cv2.COLOR_BGR2RGB)
    d = ev.run(det, img); d = d[d[:, 4] >= DET_THR]
    pn, k = layer2(img, d); B += list(zip(pn.tolist(), k))

# C. Held-out natural objects pasted on held-out coast frames at drone scale, and the control:
# held-out litter pasted the same way. If layer 2 set the control aside it would be reacting to pasting.
grounds = [cv2.cvtColor(cv2.imread(p), cv2.COLOR_BGR2RGB) for p in frames]
def trial(obj):
    g = random.choice(grounds).copy(); H, W = g.shape[:2]; o = random.choice([18, 24, 32])
    x, y = random.randint(o, W - 2 * o), random.randint(o, H - 2 * o)
    g = paste(g, obj, o, x, y)
    d = ev.run(det, g); d = d[d[:, 4] >= DET_THR]
    on = [b for b in d if b[0] < x + o and b[2] > x and b[1] < y + o and b[3] > y]
    return None if not on else float(layer2(g, np.array(on))[0].min())  # min: the box most likely litter
random.seed(21); np.random.seed(21)
C = []
for k in nf.NATURAL:
    for p in [p for p in sorted(glob.glob(f'{nat_dir}/{k}/*.jpg')) if nf.held_out(p)]:
        im = cv2.imread(p)
        if im is not None: C.append((k, trial(nf.natural_crop(cv2.cvtColor(im, cv2.COLOR_BGR2RGB), False))))
random.seed(22); np.random.seed(22)
lit = []
for it in load_uav('test'):
    img, gts = read_scaled(it)
    lit += [nf.litter_core(nf.context_crop(img, b, 0.35)) for b in gts if (b[2] - b[0]) * (b[3] - b[1]) >= 64]
random.shuffle(lit)
L = [trial(o) for o in lit[:150]]

TP0 = sum(h for h, _ in A); FP0 = len(A) - TP0
res['A_detector_only'] = {'litter_items': N, 'precision': round(TP0 / max(len(A), 1), 3), 'recall': round(TP0 / max(N, 1), 3), 'false_boxes': FP0}
res['B_detector_only_false_alarms_per_frame'] = round(len(B) / max(len(frames), 1), 3); res['B_frames'] = len(frames)
res['C_objects'] = len(C); res['C_detector_called_litter'] = sum(v is not None for _, v in C)
res['C_control_objects'] = len(L); res['C_control_detector_called_litter'] = sum(v is not None for v in L)
res['by_threshold'] = []
for t in THRS:
    tp = sum(h and pn < t for h, pn in A); fp = sum((not h) and pn < t for h, pn in A)
    kinds = {}
    for pn, k in B:
        if pn >= t: kinds[k] = kinds.get(k, 0) + 1
    per = {}
    for k, v in C:
        e = per.setdefault(k, {'objects': 0, 'detector_flagged': 0, 'after_filter': 0}); e['objects'] += 1
        if v is not None: e['detector_flagged'] += 1; e['after_filter'] += int(v < t)
    res['by_threshold'].append({'threshold': t,
        'A_precision': round(tp / max(tp + fp, 1), 3), 'A_recall': round(tp / max(N, 1), 3), 'A_real_litter_dropped': TP0 - tp, 'A_false_boxes_removed': FP0 - fp,
        'B_false_alarms_per_frame': round(sum(pn < t for pn, _ in B) / max(len(frames), 1), 3), 'B_set_aside_as': kinds,
        'C_natural_still_litter': sum(v is not None and v < t for _, v in C), 'C_per_class': per,
        'C_control_litter_kept': sum(v is not None and v < t for v in L)})
json.dump(res, open(f'{nf_dir}/layers.json', 'w'), indent=1)
print(json.dumps(res, indent=1))
