"""Measure the litter detector on data it never trained on.

A. Held-out drone photos (UAVVaste batches never used in training): precision, recall, AP at IoU 0.5 and centre hits.
B. Held-out Al Dhafra wildlife footage with no litter (oryx and dugong clips): false alarms per frame.
C. Held-out Al Dhafra litter footage: picture sheets for a person to judge (no boxes exist for it).
Writes metrics.json and the sheets.
"""
import glob, json, os, sys, numpy as np, cv2, torch
sys.path.insert(0, os.path.dirname(__file__))
from dgnet import DGNet, decode
from data import load_uav, read_scaled

ROOT = os.environ.get('DG_ML_ROOT', 'ml-data')
MEAN = np.array([0.485, 0.456, 0.406], np.float32) * 255
STD = np.array([0.229, 0.224, 0.225], np.float32) * 255


def run(model, img, width=1024):
    k = width / img.shape[1]
    im = cv2.resize(img, (width, int(round(img.shape[0] * k))), interpolation=cv2.INTER_AREA)
    H, W = im.shape[:2]; PH, PW = (H + 31) // 32 * 32, (W + 31) // 32 * 32
    pad = np.zeros((PH, PW, 3), np.float32); pad[:H, :W] = (im.astype(np.float32) - MEAN) / STD
    with torch.no_grad():
        hm, wh, off = model(torch.from_numpy(pad).permute(2, 0, 1)[None])
    d = decode(hm, wh, off, thresh=0.05).numpy()
    d[:, :4] /= k
    return d


def iou(a, b):
    x1, y1 = np.maximum(a[0], b[:, 0]), np.maximum(a[1], b[:, 1]); x2, y2 = np.minimum(a[2], b[:, 2]), np.minimum(a[3], b[:, 3])
    inter = np.clip(x2 - x1, 0, None) * np.clip(y2 - y1, 0, None)
    return inter / ((a[2] - a[0]) * (a[3] - a[1]) + (b[:, 2] - b[:, 0]) * (b[:, 3] - b[:, 1]) - inter + 1e-9)


def match(dets, gts, thr=0.5):
    """Greedy by score. Returns per-detection hit flags (IoU >= thr) and centre-hit flags."""
    order = np.argsort(-dets[:, 4]); used = np.zeros(len(gts), bool); usedc = np.zeros(len(gts), bool)
    hit = np.zeros(len(dets), bool); chit = np.zeros(len(dets), bool)
    for i in order:
        d = dets[i]
        if len(gts):
            o = iou(d, gts); o[used] = -1; j = int(o.argmax())
            if o[j] >= thr: hit[i] = True; used[j] = True
            cx, cy = (d[0] + d[2]) / 2, (d[1] + d[3]) / 2
            inside = (gts[:, 0] <= cx) & (cx <= gts[:, 2]) & (gts[:, 1] <= cy) & (cy <= gts[:, 3]) & ~usedc
            if inside.any(): chit[i] = True; usedc[np.argmax(inside)] = True
    return hit, chit


def score_split(model, items):
    allS, allH, allC, ngt = [], [], [], 0
    for it in items:
        img, gts = read_scaled(it)
        d = run(model, img, width=img.shape[1])
        h, c = match(d, gts)
        allS += list(d[:, 4]); allH += list(h); allC += list(c); ngt += len(gts)
    S, Hh, C = np.array(allS), np.array(allH), np.array(allC)
    o = np.argsort(-S); S, Hh, C = S[o], Hh[o], C[o]
    tp = np.cumsum(Hh); fp = np.cumsum(~Hh)
    rec = tp / max(ngt, 1); prec = tp / np.maximum(tp + fp, 1)
    mprec = np.maximum.accumulate(prec[::-1])[::-1]
    ap = float(np.sum(np.diff(np.concatenate([[0], rec])) * mprec)) if len(rec) else 0.0
    def at(t):
        m = S >= t; tp_, tpc = int(Hh[m].sum()), int(C[m].sum()); n = int(m.sum())
        return {'threshold': t, 'detections': n, 'precision_iou50': tp_ / max(n, 1), 'recall_iou50': tp_ / max(ngt, 1),
                'precision_centre': tpc / max(n, 1), 'recall_centre': tpc / max(ngt, 1)}
    return {'images': len(items), 'objects': ngt, 'ap50': ap, 'curve': [at(t) for t in (0.2, 0.3, 0.4, 0.5, 0.6, 0.7)]}, (S, C)


def calibration(S, C, bins=(0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1.01)):
    out = []
    for lo, hi in zip(bins[:-1], bins[1:]):
        m = (S >= lo) & (S < hi)
        if m.sum(): out.append({'score': f'{lo:.1f}-{min(hi, 1):.1f}', 'n': int(m.sum()), 'share_on_real_litter': float(C[m].mean())})
    return out


def draw(img, d, thr, color=(255, 70, 40)):
    img = img.copy()
    for x1, y1, x2, y2, s in d[d[:, 4] >= thr]:
        cv2.rectangle(img, (int(x1) - 3, int(y1) - 3), (int(x2) + 3, int(y2) + 3), color, 2)
        cv2.putText(img, f'{s:.2f}', (int(x1), int(y1) - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.45, color, 1, cv2.LINE_AA)
    return img


def sheet(paths_imgs, out, cols=4, w=480):
    tiles = []
    for im in paths_imgs:
        k = w / im.shape[1]; tiles.append(cv2.resize(im, (w, int(im.shape[0] * k))))
    h = max(t.shape[0] for t in tiles)
    tiles = [np.pad(t, ((0, h - t.shape[0]), (0, 0), (0, 0)), constant_values=255) for t in tiles]
    while len(tiles) % cols: tiles.append(np.full_like(tiles[0], 255))
    rows = [np.concatenate(tiles[i:i + cols], 1) for i in range(0, len(tiles), cols)]
    cv2.imwrite(out, cv2.cvtColor(np.concatenate(rows, 0), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 85])


def main():
    run_dir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'run1')
    torch.set_num_threads(int(os.environ.get('EVAL_THREADS', '2')))
    model = DGNet(pretrained=False); model.load_state_dict(torch.load(f'{run_dir}/model.pt', map_location='cpu')); model.eval()
    val, vs = score_split(model, load_uav('val'))
    # Pick the working threshold on the validation batch (best centre F1), then report the test batches at it.
    best = max(val['curve'], key=lambda c: 2 * c['precision_centre'] * c['recall_centre'] / max(c['precision_centre'] + c['recall_centre'], 1e-9))
    thr = float(os.environ['EVAL_THR']) if os.environ.get('EVAL_THR') else best['threshold']
    test, (S, C) = score_split(model, load_uav('test'))
    res = {'threshold': thr, 'val': val, 'test': test, 'calibration_test': calibration(S, C)}
    # B. false alarms on unseen Al Dhafra wildlife footage with no litter
    neg = sorted(glob.glob(f'{ROOT}/bg/neg_test/*.jpg'))
    counts, shown, allc = [], [], []
    for i, p in enumerate(neg):
        img = cv2.cvtColor(cv2.imread(p), cv2.COLOR_BGR2RGB)
        d = run(model, img, width=1024)
        counts.append(int((d[:, 4] >= thr).sum()))
        allc.append([int((d[:, 4] >= t).sum()) for t in (0.3, 0.4, 0.5, 0.6)])
        if i % max(1, len(neg) // 8) == 0: shown.append(draw(img, d, thr))
    res['wildlife_no_litter'] = {'frames': len(neg), 'false_alarms_total': int(sum(counts)), 'frames_with_any': int(sum(c > 0 for c in counts)), 'per_frame': sum(counts) / max(len(neg), 1)}
    res['wildlife_no_litter']['per_frame_by_threshold'] = {str(t): sum(c[i] for c in allc) / max(len(neg), 1) for i, t in enumerate((0.3, 0.4, 0.5, 0.6))}
    res['threshold_picked_on_val'] = best['threshold']
    sheet(shown[:8], f'{run_dir}/sheet-wildlife.jpg')
    # C. unseen Al Dhafra litter footage, for a person to judge
    pos = sorted(glob.glob(f'{ROOT}/bg/pos_test/*.jpg'))
    picks = [pos[i] for i in np.linspace(0, len(pos) - 1, min(12, len(pos))).astype(int)]
    shown = []
    for p in picks:
        img = cv2.cvtColor(cv2.imread(p), cv2.COLOR_BGR2RGB)
        shown.append(draw(img, run(model, img, width=1024), thr))
    sheet(shown, f'{run_dir}/sheet-coast.jpg')
    # A. picture sheet of the held-out drone photos
    items = load_uav('test')[:8]
    shown = []
    for it in items:
        img, gts = read_scaled(it)
        im = img.copy()
        for x1, y1, x2, y2 in gts.astype(int): cv2.rectangle(im, (x1 - 5, y1 - 5), (x2 + 5, y2 + 5), (40, 200, 90), 2)
        shown.append(draw(im, run(model, img, width=img.shape[1]), thr))
    sheet(shown, f'{run_dir}/sheet-heldout.jpg')
    json.dump(res, open(f'{run_dir}/metrics.json', 'w'), indent=1)
    print(json.dumps({k: v for k, v in res.items() if k != 'val'}, indent=1))


if __name__ == '__main__':
    main()
