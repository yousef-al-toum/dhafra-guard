"""Training data for the litter detector.

Two sources, mixed in every batch:
1. Real drone photos with litter boxes drawn by people (UAVVaste, CC BY 4.0).
2. Copy-paste sheets: real litter cut from the training photos onto clean Al Dhafra coast frames,
   so the model sees sand, water, mangrove and sabkha. Frames with no paste are hard negatives.
Test photos and test backgrounds never reach this code's training path.
"""
import glob, json, os, random, pickle
import numpy as np, cv2

ROOT = os.environ.get('DG_ML_ROOT', 'ml-data')
UAV = f'{ROOT}/uavvaste'
TEST_GROUPS = {'BATCH_d08', 'batch_05', 'BATCH_s03', 'batch_03'}
VAL_GROUPS = {'batch_s01'}
CROP = 320
STRIDE = 4


def group_of(name):
    return name.split('_img')[0] if '_img' in name else 'misc'


def load_uav(split):
    d = json.load(open(f'{UAV}/annotations.json'))
    anns = {}
    for a in d['annotations']: anns.setdefault(a['image_id'], []).append(a['bbox'])
    out = []
    for im in d['images']:
        p = f"{UAV}/images/{im['file_name']}"
        if not os.path.exists(p): continue
        g = group_of(im['file_name'])
        s = 'test' if g in TEST_GROUPS else 'val' if g in VAL_GROUPS else 'train'
        if s != split: continue
        out.append({'path': p, 'w': im['width'], 'boxes': np.array(anns.get(im['id'], []), np.float32).reshape(-1, 4)})
    return out


def read_scaled(item):
    """Image as RGB plus boxes [x1,y1,x2,y2] in that image's pixels (downloads are smaller than the originals)."""
    img = cv2.cvtColor(cv2.imread(item['path']), cv2.COLOR_BGR2RGB)
    k = img.shape[1] / item['w']
    b = item['boxes'].copy() * k
    b[:, 2:] += b[:, :2]
    return img, b


def make_cutouts(items, max_n=4000):
    """Cut each labelled litter item with a soft mask: pixels that differ from the box border colour."""
    cuts = []
    for it in items:
        img, boxes = read_scaled(it)
        lab = cv2.cvtColor(img, cv2.COLOR_RGB2LAB).astype(np.float32)
        H, W = img.shape[:2]
        for x1, y1, x2, y2 in boxes:
            bw, bh = x2 - x1, y2 - y1
            if bw < 5 or bh < 5: continue
            m = 0.25
            X1, Y1 = int(max(0, x1 - m * bw)), int(max(0, y1 - m * bh))
            X2, Y2 = int(min(W, x2 + m * bw)), int(min(H, y2 + m * bh))
            patch, pl = img[Y1:Y2, X1:X2], lab[Y1:Y2, X1:X2]
            if patch.shape[0] < 6 or patch.shape[1] < 6: continue
            border = np.concatenate([pl[0], pl[-1], pl[:, 0], pl[:, -1]])
            ref = np.median(border, 0)
            dist = np.linalg.norm(pl - ref, axis=2)
            thr = max(14.0, np.percentile(np.linalg.norm(border - ref, axis=1), 90) * 1.2)
            mask = (dist > thr).astype(np.uint8)
            inner = np.zeros_like(mask)
            inner[int(y1 - Y1):int(y2 - Y1), int(x1 - X1):int(x2 - X1)] = 1
            mask = cv2.morphologyEx(mask * inner, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
            if mask.sum() < 0.12 * bw * bh: continue  # no clear object: skip rather than paste a grass square
            alpha = cv2.GaussianBlur(mask.astype(np.float32), (3, 3), 0)
            ys, xs = np.nonzero(mask)
            cuts.append({'rgb': patch, 'a': alpha, 'tight': (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)})
            if len(cuts) >= max_n: return cuts
    return cuts


def color_jitter(img):
    img = img.astype(np.float32)
    img = img * random.uniform(0.75, 1.25) + random.uniform(-20, 20)
    hsv = cv2.cvtColor(np.clip(img, 0, 255).astype(np.uint8), cv2.COLOR_RGB2HSV).astype(np.float32)
    hsv[..., 1] *= random.uniform(0.7, 1.3); hsv[..., 0] = (hsv[..., 0] + random.uniform(-6, 6)) % 180
    img = cv2.cvtColor(np.clip(hsv, 0, 255).astype(np.uint8), cv2.COLOR_HSV2RGB)
    if random.random() < 0.25: img = cv2.GaussianBlur(img, (3, 3), random.uniform(0.3, 1.0))
    if random.random() < 0.3:
        ok, enc = cv2.imencode('.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, random.randint(35, 85)]); img = cv2.imdecode(enc, 1)
    return img


def random_crop(img, boxes, scale):
    img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR)
    boxes = boxes * scale
    H, W = img.shape[:2]
    if H < CROP or W < CROP:
        pad = np.zeros((max(H, CROP), max(W, CROP), 3), np.uint8); pad[:H, :W] = img; img = pad; H, W = img.shape[:2]
    # Aim at a box half of the time, so small litter is not crowded out by empty field.
    if len(boxes) and random.random() < 0.6:
        b = boxes[random.randrange(len(boxes))]
        cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        x0 = int(np.clip(cx - random.uniform(0.15, 0.85) * CROP, 0, W - CROP)); y0 = int(np.clip(cy - random.uniform(0.15, 0.85) * CROP, 0, H - CROP))
    else:
        x0, y0 = random.randint(0, W - CROP), random.randint(0, H - CROP)
    img = img[y0:y0 + CROP, x0:x0 + CROP]
    b = boxes - [x0, y0, x0, y0]
    if len(b):
        cx, cy = (b[:, 0] + b[:, 2]) / 2, (b[:, 1] + b[:, 3]) / 2
        b = b[(cx > 0) & (cx < CROP) & (cy > 0) & (cy < CROP)]
        b = np.clip(b, 0, CROP)
    return img, b


def paste(bg, cuts, n):
    boxes = []
    for _ in range(n):
        c = random.choice(cuts)
        tx1, ty1, tx2, ty2 = c['tight']
        size = max(tx2 - tx1, ty2 - ty1)
        big = random.random() < 0.3
        target = random.uniform(7, min(55, 1.25 * size)) if not big else random.uniform(30, min(120, 2.2 * size))  # mostly true size; some close-ups
        s = target / size
        rgb = cv2.resize(c['rgb'], None, fx=s, fy=s, interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_LINEAR)
        a = cv2.resize(c['a'], (rgb.shape[1], rgb.shape[0]))
        k = random.randint(0, 3)
        rgb, a = np.rot90(rgb, k).copy(), np.rot90(a, k).copy()
        if random.random() < 0.5: rgb, a = rgb[:, ::-1].copy(), a[:, ::-1].copy()
        h, w = a.shape
        if h >= CROP - 2 or w >= CROP - 2: continue
        x, y = random.randint(0, CROP - w - 1), random.randint(0, CROP - h - 1)
        region = bg[y:y + h, x:x + w].astype(np.float32)
        # soft shadow first, then the item, lit roughly like the scene
        sh = np.roll(np.roll(a, 2, 0), 2, 1)[..., None] * 0.25
        region = region * (1 - sh)
        light = np.clip(bg.mean() / max(rgb.mean(), 1), 0.75, 1.25)
        item = np.clip(rgb.astype(np.float32) * light, 0, 255)
        out = region * (1 - a[..., None]) + item * a[..., None]
        bg[y:y + h, x:x + w] = out.astype(np.uint8)
        ys, xs = np.nonzero(a > 0.5)
        if len(xs) < 3: continue
        boxes.append([x + xs.min(), y + ys.min(), x + xs.max() + 1, y + ys.max() + 1])
    return bg, np.array(boxes, np.float32).reshape(-1, 4)


def targets(boxes):
    S = CROP // STRIDE
    hm = np.zeros((1, S, S), np.float32); wh = np.zeros((2, S, S), np.float32)
    off = np.zeros((2, S, S), np.float32); msk = np.zeros((S, S), np.float32)
    yy, xx = np.mgrid[0:S, 0:S]
    for x1, y1, x2, y2 in boxes:
        w, h = x2 - x1, y2 - y1
        if w < 2 or h < 2: continue
        cx, cy = (x1 + x2) / 2 / STRIDE, (y1 + y2) / 2 / STRIDE
        ix, iy = int(cx), int(cy)
        if not (0 <= ix < S and 0 <= iy < S): continue
        sigma = max(0.6, 0.15 * np.sqrt(w * h) / STRIDE)
        g = np.exp(-((xx - ix) ** 2 + (yy - iy) ** 2) / (2 * sigma ** 2))
        hm[0] = np.maximum(hm[0], g); hm[0, iy, ix] = 1
        wh[:, iy, ix] = np.log([w / STRIDE, h / STRIDE]); off[:, iy, ix] = [cx - ix, cy - iy]; msk[iy, ix] = 1
    return hm, wh, off, msk


class Sampler:
    def __init__(self, seed=0):
        self.items = load_uav('train')
        self.bgs = sorted(glob.glob(f'{ROOT}/bg/train/*.jpg'))
        self.hard = sorted(glob.glob(f'{ROOT}/bg/hardneg/*.jpg'))  # wildlife with no litter: animals are not litter
        cache = f'{ROOT}/cutouts.pkl'
        if os.path.exists(cache): self.cuts = pickle.load(open(cache, 'rb'))
        else:
            self.cuts = make_cutouts(self.items); pickle.dump(self.cuts, open(cache, 'wb'))
        self.bg_cache = {}
        self.n = 0

    def bg(self, p):
        if p not in self.bg_cache: self.bg_cache[p] = cv2.cvtColor(cv2.imread(p), cv2.COLOR_BGR2RGB)
        return self.bg_cache[p]

    def sample(self):
        self.n += 1
        if self.n % 400 == 0: self.items = load_uav('train')  # photos still downloading join as they land
        r = random.random()
        if r < 0.5:
            img, b = read_scaled(random.choice(self.items))
            zoom = random.uniform(1.5, 3.0) if random.random() < 0.3 else random.uniform(0.6, 1.5)  # close-ups as well as survey height
            img, b = random_crop(img, b, zoom * 1024 / img.shape[1])
        elif r < 0.65 and self.hard:
            img, _ = random_crop(self.bg(random.choice(self.hard)), np.zeros((0, 4), np.float32), random.uniform(0.6, 1.8))
            img = np.ascontiguousarray(img)
            img, b = paste(img, self.cuts, 0 if random.random() < 0.6 else random.randint(1, 5))
        else:
            img, _ = random_crop(self.bg(random.choice(self.bgs)), np.zeros((0, 4), np.float32), random.uniform(0.7, 1.6))
            img = np.ascontiguousarray(img)
            n = 0 if random.random() < 0.3 else random.randint(1, 10)
            img, b = paste(img, self.cuts, n)
        k = random.randint(0, 3)
        for _ in range(k):  # rotate 90 deg: (x, y) -> (y, CROP - x)
            img = np.rot90(img).copy()
            if len(b): b = np.stack([b[:, 1], CROP - b[:, 2], b[:, 3], CROP - b[:, 0]], 1)
        if random.random() < 0.5:
            img = img[:, ::-1].copy()
            if len(b): b = np.stack([CROP - b[:, 2], b[:, 1], CROP - b[:, 0], b[:, 3]], 1)
        img = color_jitter(img)
        return img, b
