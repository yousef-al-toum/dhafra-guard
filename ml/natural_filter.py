"""Second layer after the litter detector: is this box litter, or something that belongs on a beach?

The detector proposes boxes. This classifier looks at each box (with some context around it)
and answers litter, or names the natural thing it is: shell, rock, seaweed, driftwood, coral,
crab, mangrove, or bare ground. Natural boxes are dropped from the final result and kept,
greyed, for the reviewer to see.

Training data:
- litter: boxes people drew on real drone photos (UAVVaste, CC BY 4.0), training flights only;
- natural objects: openly licensed photos from Wikimedia Commons (CC0 / CC BY / CC BY-SA, credits
  in natural/CREDITS.json), shrunk and blurred to drone resolution;
- ground: clean Al Dhafra coast frames (training set only).
Held out: UAVVaste test flights, 1 in 5 Commons photos (by page id), and the coast test frames.

  python ml/natural_filter.py train <ml-root> <natural-dir> <out-dir> [iters]
  python ml/natural_filter.py eval  <ml-root> <natural-dir> <out-dir>
  python ml/natural_filter.py export <out-dir> models/dhafra-natural-v1.onnx
"""
import glob, json, os, random, sys, time
import numpy as np, cv2, torch, torch.nn as nn, torch.nn.functional as F, torchvision

CLASSES = ['litter', 'shell', 'rock', 'seaweed', 'wood', 'coral', 'crab', 'mangrove', 'ground']
NATURAL = CLASSES[1:-1]
S = 96
MEAN = torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1) * 255
STD = torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1) * 255


def held_out(path):  # 1 in 5 Commons photos, fixed by page id
    return int(os.path.splitext(os.path.basename(path))[0]) % 5 == 0


def load_sets(ml_root, nat_dir, split):
    os.environ['DG_ML_ROOT'] = ml_root
    sys.path.insert(0, os.path.dirname(__file__))
    import importlib, data; importlib.reload(data)
    litter = []
    for it in data.load_uav('test' if split == 'test' else 'train'):
        img, boxes = data.read_scaled(it)
        img = cv2.resize(img, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
        for b in boxes * 0.5:
            if (b[2] - b[0]) * (b[3] - b[1]) >= 16: litter.append(context_crop(img, b, 0.35))
    nat = {c: [] for c in NATURAL}
    for c in NATURAL:
        for p in sorted(glob.glob(f'{nat_dir}/{c}/*.jpg')):
            if held_out(p) != (split == 'test'): continue
            im = cv2.imread(p)
            if im is None: continue
            nat[c].append(cv2.cvtColor(im, cv2.COLOR_BGR2RGB))
    ground = []
    for p in sorted(glob.glob(f"{ml_root}/bg/{'neg_test' if split == 'test' else 'train'}/*.jpg")):
        im = cv2.imread(p)
        if im is not None: ground.append(cv2.cvtColor(cv2.resize(im, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB))
    return litter, nat, ground


def context_crop(img, b, margin):
    """Square crop centred on the box, margin added on each side (what the app also sends)."""
    x1, y1, x2, y2 = b[:4]
    s = max(x2 - x1, y2 - y1) * (1 + 2 * margin)
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    H, W = img.shape[:2]
    X1, Y1, X2, Y2 = int(cx - s / 2), int(cy - s / 2), int(cx + s / 2), int(cy + s / 2)
    pad = cv2.copyMakeBorder(img, max(0, -Y1), max(0, Y2 - H), max(0, -X1), max(0, X2 - W), cv2.BORDER_REFLECT)
    ox, oy = max(0, -X1), max(0, -Y1)
    return pad[Y1 + oy:Y2 + oy, X1 + ox:X2 + ox]


def drone_look(c, train=True):
    """Make any crop look like a small object seen from a drone: few pixels, soft, varied light."""
    if train:
        px = random.choice([12, 16, 20, 24, 32, 40, 56, 72, 96])  # how many pixels the object really had
        c = cv2.resize(c, (px, px), interpolation=cv2.INTER_AREA)
        if random.random() < 0.4: c = cv2.GaussianBlur(c, (0, 0), random.uniform(0.3, 0.9))
        if random.random() < 0.5:
            q = random.randint(35, 90)
            c = cv2.imdecode(cv2.imencode('.jpg', c, [cv2.IMWRITE_JPEG_QUALITY, q])[1], 1)
    c = cv2.resize(c, (S, S), interpolation=cv2.INTER_LINEAR).astype(np.float32)
    if train:
        c = c * random.uniform(0.75, 1.25) + random.uniform(-25, 25)
        c = c * np.random.uniform(0.9, 1.1, 3)
        if random.random() < 0.5: c = c[:, ::-1]
        c = np.rot90(c, random.randint(0, 3))
    return np.clip(c, 0, 255)


def natural_crop(im, train=True):
    """Commons photos are close-ups with the object near the centre: crop around the middle."""
    H, W = im.shape[:2]
    f = random.uniform(0.45, 1.0) if train else 0.8
    s = int(min(H, W) * f)
    cx = W / 2 + (random.uniform(-0.15, 0.15) * W if train else 0); cy = H / 2 + (random.uniform(-0.15, 0.15) * H if train else 0)
    x0 = int(np.clip(cx - s / 2, 0, W - s)); y0 = int(np.clip(cy - s / 2, 0, H - s))
    return im[y0:y0 + s, x0:x0 + s]


def on_ground(obj, ground, train=True):
    """Paste a natural object onto Al Dhafra ground framed like a detector box with its context margin,
    so natural and litter crops differ by what the object is, not by how it is framed."""
    o = random.choice([14, 18, 24, 32, 44, 60]) if train else 28
    obj = cv2.resize(obj, (o, o), interpolation=cv2.INTER_AREA).astype(np.float32)
    side = int(round(o * (1 + 2 * 0.35)))
    g = random.choice(ground); H, W = g.shape[:2]
    x, y = random.randint(0, W - side), random.randint(0, H - side)
    bg = g[y:y + side, x:x + side].astype(np.float32).copy()
    yy, xx = np.mgrid[0:o, 0:o]
    r = np.sqrt(((xx - o / 2) / (o / 2)) ** 2 + ((yy - o / 2) / (o / 2)) ** 2)
    a = np.clip((1.0 - r) / 0.35, 0, 1)[..., None] * (random.uniform(0.85, 1.0) if train else 1.0)
    j = (side - o) // 2 + (random.randint(-2, 2) if train else 0); j = max(0, min(side - o, j))
    bg[j:j + o, j:j + o] = bg[j:j + o, j:j + o] * (1 - a) + obj * a
    return bg.clip(0, 255).astype(np.uint8)


def litter_core(c):
    """The litter item itself, without the context margin added by context_crop."""
    h, w = c.shape[:2]; k = max(4, int(min(h, w) / 1.7)); y, x = (h - k) // 2, (w - k) // 2
    return c[y:y + k, x:x + k]


def ground_crop(im):
    H, W = im.shape[:2]; s = random.randint(16, min(140, H, W))
    x, y = random.randint(0, W - s), random.randint(0, H - s)
    return im[y:y + s, x:x + s]


def sample(sets, train=True):
    litter, nat, ground = sets
    r = random.random()
    if r < 0.45:
        c = random.choice(litter)
        # Half the litter is pasted exactly like the natural objects, so pasting is never a clue.
        if random.random() < 0.5: c = on_ground(litter_core(c), ground, train)
        return drone_look(c, train), 0
    if r < 0.88:
        ks = [k for k in NATURAL if nat[k]]
        k = random.choice(ks)
        c = natural_crop(random.choice(nat[k]), train)
        if random.random() < 0.5: c = on_ground(c, ground, train)
        return drone_look(c, train), CLASSES.index(k)
    return drone_look(ground_crop(random.choice(ground)), train), CLASSES.index('ground')


def net(pretrained=True):
    m = torchvision.models.mobilenet_v3_large(weights='IMAGENET1K_V1' if pretrained else None)
    m.classifier[3] = nn.Linear(m.classifier[3].in_features, len(CLASSES))
    return m


def to_t(batch):
    x = torch.from_numpy(np.ascontiguousarray(np.stack(batch))).permute(0, 3, 1, 2).float()
    return (x - MEAN) / STD


def train(ml_root, nat_dir, out, iters):
    os.makedirs(out, exist_ok=True)
    torch.set_num_threads(int(os.environ.get('NF_THREADS', '3')))
    random.seed(7); np.random.seed(7)
    sets = load_sets(ml_root, nat_dir, 'train')
    print('litter crops', len(sets[0]), {k: len(v) for k, v in sets[1].items()}, 'ground frames', len(sets[2]), flush=True)
    m = net(); m.train()
    for p in m.features[:7].parameters(): p.requires_grad = False
    opt = torch.optim.AdamW([p for p in m.parameters() if p.requires_grad], lr=1e-3, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=1e-3, total_steps=iters, pct_start=0.1)
    # Litter is the class that must not be lost: weigh it up a little so doubtful boxes stay.
    w = torch.ones(len(CLASSES)); w[0] = 1.5
    t0 = time.time(); log = open(f'{out}/log.txt', 'a')
    for step in range(1, iters + 1):
        xs, ys = zip(*[sample(sets) for _ in range(48)])
        loss = F.cross_entropy(m(to_t(xs)), torch.tensor(ys), weight=w, label_smoothing=0.05)
        opt.zero_grad(); loss.backward(); opt.step(); sched.step()
        if step % 20 == 0:
            msg = f'{step} loss {loss.item():.3f} {(time.time() - t0) / step:.2f}s/it'; print(msg, flush=True); log.write(msg + '\n'); log.flush()
        if step % 200 == 0 or step == iters: torch.save(m.state_dict(), f'{out}/model.pt')
    print('done', flush=True)


def evaluate(ml_root, nat_dir, out, thr=0.7):
    """Held-out crops only. The number that matters most: how much real litter the filter would wrongly drop."""
    torch.set_num_threads(4)
    m = net(False); m.load_state_dict(torch.load(f'{out}/model.pt', map_location='cpu')); m.eval()
    litter, nat, ground = load_sets(ml_root, nat_dir, 'test')
    random.seed(3); np.random.seed(3)

    def probs(crops):
        out_ = []
        for i in range(0, len(crops), 64):
            with torch.no_grad(): out_.append(F.softmax(m(to_t(crops[i:i + 64])), 1))
        return torch.cat(out_).numpy() if out_ else np.zeros((0, len(CLASSES)))
    # Litter at its real drone size; natural photos shrunk to the sizes the detector sees (16 to 48 px).
    L = probs([drone_look(c, False) for c in litter])
    res = {'threshold_natural': thr, 'litter_boxes': len(litter)}
    res['litter_wrongly_dropped'] = round(float(np.mean(1 - L[:, 0] >= thr)), 4)
    per = {}
    for k in NATURAL:
        if not nat[k]: continue
        crops = []
        for im in nat[k]:
            for px in (16, 24, 32, 48):
                c = on_ground(natural_crop(im, False), ground, False)
                c = cv2.resize(c, (int(px * 1.7), int(px * 1.7)), interpolation=cv2.INTER_AREA); crops.append(drone_look(c, False))
        P = probs(crops)
        per[k] = {'photos': len(nat[k]), 'crops': len(crops), 'filtered_as_natural': round(float(np.mean(1 - P[:, 0] >= thr)), 3),
                  'named_right': round(float(np.mean(P.argmax(1) == CLASSES.index(k))), 3)}
    res['natural'] = per
    G = probs([drone_look(ground_crop(random.choice(ground)), False) for _ in range(400)]) if ground else np.zeros((0, len(CLASSES)))
    res['ground_filtered'] = round(float(np.mean(1 - G[:, 0] >= thr)), 3) if len(G) else None
    tot = sum(v['crops'] for v in per.values())
    res['natural_filtered_overall'] = round(sum(v['filtered_as_natural'] * v['crops'] for v in per.values()) / max(tot, 1), 3)
    res['sweep'] = []
    for t in (0.5, 0.6, 0.7, 0.8, 0.9):
        random.seed(11)
        nat_all = np.concatenate([probs([drone_look(cv2.resize(on_ground(natural_crop(im, False), ground, False), (40, 40), interpolation=cv2.INTER_AREA), False) for im in nat[k]]) for k in NATURAL if nat[k]])
        res['sweep'].append({'threshold': t, 'litter_wrongly_dropped': round(float(np.mean(1 - L[:, 0] >= t)), 4), 'natural_filtered_at_24px_object': round(float(np.mean(1 - nat_all[:, 0] >= t)), 3)})
    json.dump(res, open(f'{out}/metrics.json', 'w'), indent=1)
    print(json.dumps(res, indent=1))


def export(out, dst):
    m = net(False); m.load_state_dict(torch.load(f'{out}/model.pt', map_location='cpu')); m.eval()

    class W(nn.Module):
        """RGB 0..255 crops, N x 3 x 96 x 96 -> class probabilities."""
        def __init__(s, n): super().__init__(); s.n = n; s.register_buffer('mean', MEAN.clone()); s.register_buffer('std', STD.clone())
        def forward(s, x): return F.softmax(s.n((x - s.mean) / s.std), 1)
    w = W(m).eval(); x = torch.rand(4, 3, S, S) * 255
    torch.onnx.export(w, x, dst, input_names=['crops'], output_names=['probs'], opset_version=17, dynamic_axes={'crops': {0: 'n'}, 'probs': {0: 'n'}}, dynamo=False)
    import onnxruntime as ort
    a = ort.InferenceSession(dst).run(None, {'crops': x.numpy()})[0]
    with torch.no_grad(): b = w(x).numpy()
    print('max diff', float(np.abs(a - b).max()), 'MB', round(os.path.getsize(dst) / 1e6, 2))


if __name__ == '__main__':
    c = sys.argv[1]
    if c == 'train': train(sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5]) if len(sys.argv) > 5 else 600)
    elif c == 'eval': evaluate(sys.argv[2], sys.argv[3], sys.argv[4])
    elif c == 'export': export(sys.argv[2], sys.argv[3])
