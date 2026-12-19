"""Thermal detector for drone infrared frames: people, vehicles and bicycles.

Same centre-point design as the litter detector (dgnet.py), with three heat classes.
Input is a white-hot greyscale frame (hotter is brighter), repeated to three channels, so the
app can feed it straight from the thermal camera's temperature grid.

Data: HIT-UAV (Suo et al., Scientific Data 10:227, 2023, CC BY 4.0), drone infrared frames at
60 to 130 m, day and night. Its own train / val / test split is kept: test never reaches training.

  python ml/thermal.py train <hit-uav-dir> <out-dir> [iters]
  python ml/thermal.py eval  <hit-uav-dir> <out-dir>
  python ml/thermal.py export <out-dir> models/dhafra-thermal-v1.onnx
"""
import glob, json, math, os, random, sys, time
import numpy as np, torch, torch.nn.functional as F
sys.path.insert(0, os.path.dirname(__file__))
from dgnet import DGNet, focal_loss, STRIDE

CLASSES = ['person', 'vehicle', 'bicycle']
# HIT-UAV names -> our classes. OtherVehicle joins vehicle; DontCare is ignored.
MAP = {'person': 0, 'car': 1, 'othervehicle': 1, 'other vehicle': 1, 'bicycle': 2}
LR = float(os.environ.get('TH_LR', '2e-3'))
CROP = int(os.environ.get('TH_CROP', '256'))
MEAN, STD = 0.45 * 255, 0.225 * 255  # one grey channel, repeated


def find_split(root, split):
    """COCO-style json for a split anywhere under root, and the folder its images live in."""
    js = [p for p in glob.glob(f'{root}/**/*.json', recursive=True) if split in os.path.basename(p).lower()]
    js = [p for p in js if 'rotate' not in p.lower()] or js
    if not js: raise SystemExit(f'no {split} json under {root}')
    d = json.load(open(js[0]))
    cats = {c['id']: MAP.get(c['name'].strip().lower()) for c in d['categories']}
    names = {im['id']: im.get('file_name') or im['filename'] for im in d['images']}
    imgs = {os.path.basename(p): p for p in glob.glob(f'{root}/**/*.jpg', recursive=True)}
    items = {}
    for a in d.get('annotations') or d['annotation']:
        c = cats.get(a['category_id'])
        if c is None: continue
        x, y, w, h = a['bbox']
        items.setdefault(a['image_id'], []).append([x, y, x + w, y + h, c])
    out = []
    for iid, fn in names.items():
        p = imgs.get(os.path.basename(fn))
        if p: out.append((p, np.array(items.get(iid, []), np.float32).reshape(-1, 5)))
    return out


def load_grey(p):
    import cv2
    g = cv2.imread(p, cv2.IMREAD_GRAYSCALE)
    return g


def augment(g, b):
    import cv2
    s = random.uniform(0.7, 1.4)
    g = cv2.resize(g, None, fx=s, fy=s, interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_LINEAR)
    b = b.copy(); b[:, :4] *= s
    H, W = g.shape
    if H < CROP or W < CROP:
        pad = np.zeros((max(H, CROP), max(W, CROP)), np.uint8) + int(g.mean()); pad[:H, :W] = g; g = pad; H, W = g.shape
    # Crop, biased towards boxes so the batch is not mostly empty ground.
    if len(b) and random.random() < 0.8:
        cx, cy = b[random.randrange(len(b)), :4].reshape(2, 2).mean(0)
        x0 = int(np.clip(cx - random.uniform(0.15, 0.85) * CROP, 0, W - CROP)); y0 = int(np.clip(cy - random.uniform(0.15, 0.85) * CROP, 0, H - CROP))
    else:
        x0, y0 = random.randint(0, W - CROP), random.randint(0, H - CROP)
    g = g[y0:y0 + CROP, x0:x0 + CROP].astype(np.float32)
    b[:, [0, 2]] -= x0; b[:, [1, 3]] -= y0
    cx = (b[:, 0] + b[:, 2]) / 2; cy = (b[:, 1] + b[:, 3]) / 2
    b = b[(cx >= 0) & (cx < CROP) & (cy >= 0) & (cy < CROP)]
    b[:, :4] = b[:, :4].clip(0, CROP)
    if random.random() < 0.5: g = g[:, ::-1]; b[:, [0, 2]] = CROP - b[:, [2, 0]]
    if random.random() < 0.5: g = g[::-1]; b[:, [1, 3]] = CROP - b[:, [3, 1]]
    if random.random() < 0.5: g = np.rot90(g).copy(); b = np.stack([b[:, 1], CROP - b[:, 2], b[:, 3], CROP - b[:, 0], b[:, 4]], 1) if len(b) else b
    # Gain, offset, gamma and sensor noise: different cameras, palettes and auto gain settings.
    g = g * random.uniform(0.7, 1.3) + random.uniform(-30, 30)
    g = 255 * (np.clip(g, 0, 255) / 255) ** random.uniform(0.7, 1.4)
    if random.random() < 0.5: g = g + np.random.randn(*g.shape) * random.uniform(1, 6)
    if random.random() < 0.3: g = cv2.GaussianBlur(g, (0, 0), random.uniform(0.5, 1.2))
    return np.clip(g, 0, 255).astype(np.float32), b


def targets(b):
    S = CROP // STRIDE
    hm = np.zeros((len(CLASSES), S, S), np.float32); wh = np.zeros((2, S, S), np.float32)
    off = np.zeros((2, S, S), np.float32); msk = np.zeros((S, S), np.float32)
    yy, xx = np.mgrid[0:S, 0:S]
    for x1, y1, x2, y2, c in b:
        w, h = x2 - x1, y2 - y1
        if w < 2 or h < 2: continue
        cx, cy = (x1 + x2) / 2 / STRIDE, (y1 + y2) / 2 / STRIDE
        ix, iy = min(int(cx), S - 1), min(int(cy), S - 1)
        sig = max(0.6, 0.15 * math.sqrt(w * h) / STRIDE)
        c = int(c)
        hm[c] = np.maximum(hm[c], np.exp(-((xx - ix) ** 2 + (yy - iy) ** 2) / (2 * sig ** 2))); hm[c, iy, ix] = 1
        wh[:, iy, ix] = np.log([w / STRIDE, h / STRIDE]); off[:, iy, ix] = [cx - ix, cy - iy]; msk[iy, ix] = 1
    return hm, wh, off, msk


class Stream(torch.utils.data.IterableDataset):
    def __init__(self, items): self.items = items
    def __iter__(self):
        import cv2; cv2.setNumThreads(1); torch.set_num_threads(1)
        wi = torch.utils.data.get_worker_info(); random.seed(99 + (wi.id if wi else 0) + int(time.time())); np.random.seed(random.randint(0, 2**31 - 1))
        cache = {}
        while True:
            p, b = random.choice(self.items)
            if p not in cache:
                if len(cache) > 600: cache.pop(next(iter(cache)))
                cache[p] = load_grey(p)
            g, bb = augment(cache[p], b)
            hm, wh, off, m = targets(bb)
            yield torch.from_numpy(np.ascontiguousarray(g))[None], torch.from_numpy(hm), torch.from_numpy(wh), torch.from_numpy(off), torch.from_numpy(m)


def net():
    return DGNet(classes=len(CLASSES))


def prep(g):  # (B,1,H,W) 0..255 -> normalised 3-channel
    return ((g - MEAN) / STD).repeat(1, 3, 1, 1)


def train(root, out, iters):
    os.makedirs(out, exist_ok=True)
    items = find_split(root, 'train')
    print('train images', len(items), 'boxes', sum(len(b) for _, b in items), flush=True)
    torch.set_num_threads(6)
    m = net()
    if os.environ.get('TH_INIT'): m.load_state_dict(torch.load(os.environ['TH_INIT'], map_location='cpu'))  # round 2: fine-tune
    for p in list(m.c2.parameters()) + list(m.c3.parameters()): p.requires_grad = False
    opt = torch.optim.AdamW([p for p in m.parameters() if p.requires_grad], lr=LR, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=LR, total_steps=iters, pct_start=0.08)
    dl = torch.utils.data.DataLoader(Stream(items), batch_size=int(os.environ.get('TH_BATCH', '12')), num_workers=2, persistent_workers=True, prefetch_factor=4)
    it = iter(dl); t0 = time.time(); log = open(f'{out}/log.txt', 'a'); m.train(); m.c2.eval(); m.c3.eval()
    for step in range(1, iters + 1):
        g, hm, wh, off, msk = next(it)
        p_hm, p_wh, p_off = m(prep(g))
        n = msk.sum().clamp(min=1)
        l_hm = focal_loss(p_hm, hm)
        l_wh = (F.l1_loss(p_wh, wh, reduction='none').sum(1) * msk).sum() / n
        l_off = (F.l1_loss(p_off, off, reduction='none').sum(1) * msk).sum() / n
        loss = l_hm + 0.5 * l_wh + l_off
        opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(m.parameters(), 10.0); opt.step(); sched.step()
        if step % 10 == 0:
            msg = f'{step} loss {loss.item():.3f} hm {l_hm.item():.3f} wh {l_wh.item():.3f} {(time.time() - t0) / step:.2f}s/it'
            print(msg, flush=True); log.write(msg + '\n'); log.flush()
        if step % 250 == 0 or step == iters: torch.save(m.state_dict(), f'{out}/model.pt')
    print('done', flush=True)


def detect(m, g, thr=0.3):
    """g: HxW uint8 -> list of [x1,y1,x2,y2,score,cls] in g's pixels (padded to /32)."""
    H, W = g.shape; H2, W2 = (H + 31) // 32 * 32, (W + 31) // 32 * 32
    x = torch.zeros(1, 1, H2, W2) + float(g.mean()); x[0, 0, :H, :W] = torch.from_numpy(g.astype(np.float32))
    with torch.no_grad(): hm, wh, off = m(prep(x))
    heat = torch.sigmoid(hm[0]); peak = F.max_pool2d(heat[None], 3, 1, 1)[0]
    cs, ys, xs = torch.nonzero((heat == peak) & (heat >= thr), as_tuple=True)
    out = []
    for c, y, x_ in zip(cs.tolist(), ys.tolist(), xs.tolist()):
        w = math.exp(wh[0, 0, y, x_]) * STRIDE; h = math.exp(wh[0, 1, y, x_]) * STRIDE
        cx = (x_ + float(off[0, 0, y, x_])) * STRIDE; cy = (y + float(off[0, 1, y, x_])) * STRIDE
        out.append([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2, float(heat[c, y, x_]), c])
    return out


def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0])); iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    i = ix * iy; u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i
    return i / u if u > 0 else 0


def evaluate(root, out):
    torch.set_num_threads(6)
    m = net(); m.load_state_dict(torch.load(f'{out}/model.pt', map_location='cpu')); m.eval()
    test = find_split(root, 'test')
    preds = []
    t0 = time.time()
    for i, (p, b) in enumerate(test):
        preds.append(detect(m, load_grey(p), 0.05))
    ms = (time.time() - t0) / len(test) * 1000
    res = {'images': len(test), 'ms_per_frame_cpu_640x512': round(ms), 'classes': {}, 'curve': []}
    # AP at IoU 0.5 per class (all-point interpolation).
    for c, name in enumerate(CLASSES):
        gts = [[g for g in b if int(g[4]) == c] for _, b in test]
        npos = sum(len(g) for g in gts)
        dets = sorted([(d[4], i, d) for i, ds in enumerate(preds) for d in ds if d[5] == c], key=lambda t: -t[0])
        used = [np.zeros(len(g), bool) for g in gts]; tp = []
        for s, i, d in dets:
            best, bj = 0, -1
            for j, g in enumerate(gts[i]):
                v = iou(d, g)
                if v > best: best, bj = v, j
            if best >= 0.5 and not used[i][bj]: used[i][bj] = True; tp.append(1)
            else: tp.append(0)
        tp = np.array(tp); ctp = np.cumsum(tp); rec = ctp / max(npos, 1); prec = ctp / np.arange(1, len(tp) + 1)
        mrec = np.concatenate([[0], rec, [1]]); mpre = np.concatenate([[0], prec, [0]])
        for k in range(len(mpre) - 2, -1, -1): mpre[k] = max(mpre[k], mpre[k + 1])
        ap = float(np.sum((mrec[1:] - mrec[:-1]) * mpre[1:]))
        res['classes'][name] = {'objects': int(npos), 'ap50': round(ap, 3)}
    # Precision and recall at fixed thresholds, all classes, IoU 0.5 with the right class.
    for thr in (0.2, 0.3, 0.4, 0.5):
        T = FP = FN = 0
        for (p, b), ds in zip(test, preds):
            ds = [d for d in ds if d[4] >= thr]; used = set()
            for d in sorted(ds, key=lambda d: -d[4]):
                hit = next((j for j, g in enumerate(b) if j not in used and int(g[4]) == d[5] and iou(d, g) >= 0.5), None)
                if hit is None: FP += 1
                else: used.add(hit); T += 1
            FN += len(b) - len(used)
        res['curve'].append({'threshold': thr, 'precision': round(T / max(T + FP, 1), 3), 'recall': round(T / max(T + FN, 1), 3)})
    res['map50'] = round(float(np.mean([v['ap50'] for v in res['classes'].values()])), 3)
    json.dump(res, open(f'{out}/metrics.json', 'w'), indent=1)
    print(json.dumps(res, indent=1))


def export(out, dst):
    m = net(); m.load_state_dict(torch.load(f'{out}/model.pt', map_location='cpu')); m.eval()

    class W(torch.nn.Module):
        """Takes one grey channel 0..255 (white-hot); returns per-class heat, its 3x3 peaks, size and offset."""
        def __init__(s, n): super().__init__(); s.n = n
        def forward(s, x):
            hm, wh, off = s.n(prep(x)); heat = torch.sigmoid(hm)
            return heat, F.max_pool2d(heat, 3, 1, 1), wh, off
    w = W(m).eval()
    x = torch.rand(1, 1, 320, 480) * 255
    torch.onnx.export(w, x, dst, input_names=['image'], output_names=['heat', 'peak', 'wh', 'off'], opset_version=17,
                      dynamic_axes={'image': {2: 'h', 3: 'w'}, 'heat': {2: 'h4', 3: 'w4'}, 'peak': {2: 'h4', 3: 'w4'}, 'wh': {2: 'h4', 3: 'w4'}, 'off': {2: 'h4', 3: 'w4'}}, dynamo=False)
    import onnxruntime as ort
    a = ort.InferenceSession(dst).run(None, {'image': x.numpy()})
    with torch.no_grad(): b = w(x)
    print('max diff', max(float(np.abs(p - q.numpy()).max()) for p, q in zip(a, b)), 'MB', round(os.path.getsize(dst) / 1e6, 2))


if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'train': train(sys.argv[2], sys.argv[3], int(sys.argv[4]) if len(sys.argv) > 4 else 1200)
    elif cmd == 'eval': evaluate(sys.argv[2], sys.argv[3])
    elif cmd == 'export': export(sys.argv[2], sys.argv[3])
