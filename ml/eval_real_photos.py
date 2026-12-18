"""Test the litter detector on your own real photos.

Runs models/dhafra-litter-v1.onnx on CPU with onnxruntime, with the same preprocessing and decoding as the
app (src/ui/litternet.js): the photo is resized so its width is 1024 and both sides are rounded to a
multiple of 32, fed as RGB 0..255 floats in CHW order, and a find is kept where heat >= threshold and
heat >= peak (the 3x3 max pool done inside the model). Box size is exp(wh) * 4, centre is (cell + off) * 4.

Two ways to label (see docs/evidence/REAL_PHOTO_TEST.md):
  a. counts CSV (required): filename,litter_count[,notes]. One row per photo. 0 means clean ground.
  b. YOLO boxes (optional): a folder of <photo name>.txt files, one line per item: "0 cx cy w h" (0..1).
     If a photo has a .txt file, its boxes are used for precision and recall by centre hit.

Usage:
  python -P ml/eval_real_photos.py --photos PHOTO_DIR --labels labels.csv [--boxes BOX_DIR] [--out OUT_DIR]
         [--threshold 0.4] [--width 1024]

Writes OUT_DIR/results.json, OUT_DIR/results.md and OUT_DIR/contact-sheet.jpg. Default OUT_DIR is
PHOTO_DIR/_eval. Needs: numpy, onnxruntime, pillow.
"""
import argparse, csv, json, math, os, sys, time
import numpy as np
from PIL import Image, ImageDraw, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
MODEL = os.path.join(REPO, 'models', 'dhafra-litter-v1.onnx')
META = os.path.join(REPO, 'models', 'dhafra-litter-v1.json')
STRIDE = 4
EXTS = ('.jpg', '.jpeg', '.png', '.webp')
SWEEP = (0.3, 0.4, 0.5, 0.6)


def load_photo(path):
    """RGB image the way a browser shows it (EXIF rotation applied)."""
    im = Image.open(path)
    im = ImageOps.exif_transpose(im)
    return im.convert('RGB')


def detect(sess, im, width=1024, floor=0.2, max_items=60):
    """Same maths as detectLitter() in src/ui/litternet.js. Returns rows [x1, y1, x2, y2, score] in photo pixels."""
    sw, sh = im.size
    k = width / sw
    w = max(32, int(round(sw * k / 32)) * 32)
    h = max(32, int(round(sh * k / 32)) * 32)
    x = np.asarray(im.resize((w, h), Image.BILINEAR, reducing_gap=2.0), dtype=np.float32)
    x = np.ascontiguousarray(x.transpose(2, 0, 1)[None])
    heat, peak, wh, off = sess.run(['heat', 'peak', 'wh', 'off'], {'image': x})
    heat, peak, wh, off = heat[0, 0], peak[0, 0], wh[0], off[0]
    ys, xs = np.nonzero((heat >= floor) & (heat >= peak))
    out = []
    for y, xx in zip(ys, xs):
        bw = math.exp(float(wh[0, y, xx])) * STRIDE
        bh = math.exp(float(wh[1, y, xx])) * STRIDE
        cx = (xx + float(off[0, y, xx])) * STRIDE
        cy = (y + float(off[1, y, xx])) * STRIDE
        box = [max(0.0, (cx - bw / 2) / w), max(0.0, (cy - bh / 2) / h), min(1.0, (cx + bw / 2) / w), min(1.0, (cy + bh / 2) / h)]
        out.append([box[0] * sw, box[1] * sh, box[2] * sw, box[3] * sh, float(heat[y, xx])])
    out.sort(key=lambda r: -r[4])
    return np.array(out[:max_items], dtype=np.float32).reshape(-1, 5)


def read_counts(path):
    rows = {}
    with open(path, newline='', encoding='utf-8-sig') as f:
        for r in csv.DictReader(line for line in f if line.strip() and not line.lstrip().startswith('#')):
            name = (r.get('filename') or '').strip()
            if not name:
                continue
            try:
                rows[name] = int(str(r.get('litter_count', '')).strip())
            except ValueError:
                sys.exit(f'Bad litter_count for {name} in {path}: use a whole number, 0 for clean ground.')
    return rows


def read_yolo(path, W, H):
    boxes = []
    for line in open(path, encoding='utf-8'):
        p = line.split()
        if len(p) < 5:
            continue
        cx, cy, bw, bh = (float(v) for v in p[1:5])
        boxes.append([(cx - bw / 2) * W, (cy - bh / 2) * H, (cx + bw / 2) * W, (cy + bh / 2) * H])
    return np.array(boxes, dtype=np.float32).reshape(-1, 4)


def centre_hits(dets, gts):
    """Greedy by score, as in ml/evaluate.py: a find is right when its centre lands inside an unused labelled box."""
    used = np.zeros(len(gts), bool)
    hit = np.zeros(len(dets), bool)
    for i in np.argsort(-dets[:, 4]):
        x1, y1, x2, y2, _ = dets[i]
        cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
        inside = (gts[:, 0] <= cx) & (cx <= gts[:, 2]) & (gts[:, 1] <= cy) & (cy <= gts[:, 3]) & ~used if len(gts) else np.zeros(0, bool)
        if inside.any():
            hit[i] = True
            used[int(np.argmax(inside))] = True
    return hit


def count_metrics(per, thr):
    pairs = [(p['true_count'], int((np.array(p['scores']) >= thr).sum())) for p in per]
    litter = [(t, n) for t, n in pairs if t > 0]
    clean = [(t, n) for t, n in pairs if t == 0]
    err = [n - t for t, n in pairs]
    return {
        'threshold': thr,
        'photos': len(pairs),
        'photos_with_litter': len(litter),
        'clean_photos': len(clean),
        'true_items_total': sum(t for t, _ in pairs),
        'finds_total': sum(n for _, n in pairs),
        'mean_abs_count_error': round(float(np.mean(np.abs(err))), 2) if err else None,
        'mean_count_error': round(float(np.mean(err)), 2) if err else None,
        'litter_photos_flagged': sum(n > 0 for _, n in litter),
        'litter_photo_hit_rate': round(sum(n > 0 for _, n in litter) / len(litter), 3) if litter else None,
        'clean_photos_with_any_find': sum(n > 0 for _, n in clean),
        'false_alarms_per_clean_photo': round(sum(n for _, n in clean) / len(clean), 2) if clean else None,
    }


def box_metrics(per, thr):
    tp = n = ngt = 0
    clean_fp = clean_n = 0
    for p in per:
        if p.get('gt_boxes') is None:
            continue
        d = np.array(p['dets'], dtype=np.float32).reshape(-1, 5)
        d = d[d[:, 4] >= thr]
        g = np.array(p['gt_boxes'], dtype=np.float32).reshape(-1, 4)
        h = centre_hits(d, g)
        tp += int(h.sum()); n += len(d); ngt += len(g)
        if len(g) == 0:
            clean_n += 1; clean_fp += len(d)
    if n == 0 and ngt == 0 and clean_n == 0:
        return None
    return {'threshold': thr, 'labelled_items': ngt, 'finds': n, 'correct_finds': tp,
            'precision_centre': round(tp / n, 3) if n else None, 'recall_centre': round(tp / ngt, 3) if ngt else None,
            'false_alarms_per_clean_photo': round(clean_fp / clean_n, 2) if clean_n else None}


def contact_sheet(per, photo_dir, out, thr, cols=4, tile_w=480):
    tiles = []
    for p in per:
        im = load_photo(os.path.join(photo_dir, p['filename']))
        k = tile_w / im.width
        im = im.resize((tile_w, max(1, int(im.height * k))), Image.BILINEAR)
        g = ImageDraw.Draw(im)
        for b in p.get('gt_boxes') or []:
            g.rectangle([b[0] * k, b[1] * k, b[2] * k, b[3] * k], outline=(40, 200, 90), width=2)
        for x1, y1, x2, y2, s in p['dets']:
            if s >= thr:
                g.rectangle([x1 * k - 2, y1 * k - 2, x2 * k + 2, y2 * k + 2], outline=(255, 70, 40), width=2)
                g.text((x1 * k, max(0, y1 * k - 12)), f'{s:.2f}', fill=(255, 70, 40))
        n = sum(1 for d in p['dets'] if d[4] >= thr)
        g.rectangle([0, 0, tile_w, 16], fill=(0, 0, 0))
        g.text((4, 2), f"{p['filename'][:40]}  true {p['true_count']}  found {n}", fill=(255, 255, 255))
        tiles.append(im)
    if not tiles:
        return
    th = max(t.height for t in tiles)
    rows = math.ceil(len(tiles) / cols)
    sheet = Image.new('RGB', (cols * tile_w, rows * th), (255, 255, 255))
    for i, t in enumerate(tiles):
        sheet.paste(t, ((i % cols) * tile_w, (i // cols) * th))
    sheet.save(out, quality=85)


def fmt(v, pct=False):
    if v is None:
        return 'n/a'
    return f'{v * 100:.0f}%' if pct else str(v)


def markdown(res):
    c = res['counts']
    L = ['# Real photo test: litter detector v1', '',
         f"Model `{res['model']}`, threshold {res['threshold']}, width {res['width']} px, run {res['run_at']}.",
         'Photos taken and labelled by the team. Counts are what the team saw; boxes (if any) were drawn by the team.', '',
         '## Count labels', '', '| Measure | Value |', '|---|---|',
         f"| Photos | {c['photos']} ({c['photos_with_litter']} with litter, {c['clean_photos']} clean) |",
         f"| Items counted by people | {c['true_items_total']} |",
         f"| Finds by the model | {c['finds_total']} |",
         f"| Litter photos with at least one find | {c['litter_photos_flagged']} of {c['photos_with_litter']} ({fmt(c['litter_photo_hit_rate'], True)}) |",
         f"| Clean photos with any find | {c['clean_photos_with_any_find']} of {c['clean_photos']} |",
         f"| False alarms per clean photo | {fmt(c['false_alarms_per_clean_photo'])} |",
         f"| Mean count error per photo (found minus true) | {fmt(c['mean_count_error'])} |",
         f"| Mean absolute count error per photo | {fmt(c['mean_abs_count_error'])} |", '']
    b = res.get('boxes')
    if b:
        L += ['## Box labels (centre hit, as in ml/evaluate.py)', '', '| Measure | Value |', '|---|---|',
              f"| Photos with box labels | {res['photos_with_boxes']} |",
              f"| Labelled items | {b['labelled_items']} |",
              f"| Precision (finds whose centre is on a labelled item) | {fmt(b['precision_centre'], True)} |",
              f"| Recall (labelled items found) | {fmt(b['recall_centre'], True)} |",
              f"| False alarms per clean photo | {fmt(b['false_alarms_per_clean_photo'])} |", '']
    L += ['## Other thresholds', '', '| Threshold | Litter photos flagged | False alarms per clean photo | Mean count error |' + (' Precision | Recall |' if b else ''),
          '|---|---|---|---|' + ('---|---|' if b else '')]
    for s in res['sweep']:
        row = f"| {s['counts']['threshold']} | {s['counts']['litter_photos_flagged']} of {s['counts']['photos_with_litter']} | {fmt(s['counts']['false_alarms_per_clean_photo'])} | {fmt(s['counts']['mean_count_error'])} |"
        if b and s.get('boxes'):
            row += f" {fmt(s['boxes']['precision_centre'], True)} | {fmt(s['boxes']['recall_centre'], True)} |"
        L.append(row)
    L += ['', '## Per photo', '', '| Photo | True count | Found | Top score |', '|---|---|---|---|']
    for p in res['per_photo']:
        L.append(f"| {p['filename']} | {p['true_count']} | {p['found']} | {p['top_score'] if p['top_score'] is not None else '-'} |")
    L += ['', 'Contact sheet: `contact-sheet.jpg` (red: model finds with score; green: boxes drawn by the team).',
          'Small sample, one team, one place and day: read these as a first check, not a benchmark.', '']
    return '\n'.join(L)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--photos', required=True, help='folder with the photos')
    ap.add_argument('--labels', required=True, help='CSV with filename,litter_count')
    ap.add_argument('--boxes', help='optional folder of YOLO .txt box files')
    ap.add_argument('--out', help='output folder (default PHOTO_DIR/_eval)')
    ap.add_argument('--model', default=MODEL)
    ap.add_argument('--threshold', type=float, default=None, help='default: the app threshold from the model json (0.4)')
    ap.add_argument('--width', type=int, default=1024, help='working width; the app uses 1024 for photos')
    a = ap.parse_args()

    import onnxruntime as ort
    thr = a.threshold
    if thr is None:
        try:
            thr = float(json.load(open(META, encoding='utf-8')).get('threshold', 0.4))
        except (OSError, ValueError):
            thr = 0.4
    out = a.out or os.path.join(a.photos, '_eval')
    os.makedirs(out, exist_ok=True)
    counts = read_counts(a.labels)
    files = {f for f in os.listdir(a.photos) if f.lower().endswith(EXTS)}
    missing = sorted(set(counts) - files)
    unlabelled = sorted(files - set(counts))
    if missing:
        print(f'Warning: {len(missing)} labelled photos not found, skipped: {", ".join(missing[:5])}')
    if unlabelled:
        print(f'Warning: {len(unlabelled)} photos have no row in the labels CSV, skipped: {", ".join(unlabelled[:5])}')
    names = sorted(set(counts) & files)
    if not names:
        sys.exit('No photo has a label. Check the filename column matches the file names exactly.')

    sess = ort.InferenceSession(a.model, providers=['CPUExecutionProvider'])
    floor = min(SWEEP + (thr,))
    per, t0 = [], time.time()
    for i, name in enumerate(names, 1):
        im = load_photo(os.path.join(a.photos, name))
        d = detect(sess, im, width=a.width, floor=floor)
        p = {'filename': name, 'true_count': counts[name], 'width': im.width, 'height': im.height,
             'dets': [[round(float(v), 1) for v in r[:4]] + [round(float(r[4]), 3)] for r in d],
             'scores': [float(r[4]) for r in d], 'gt_boxes': None}
        if a.boxes:
            bp = os.path.join(a.boxes, os.path.splitext(name)[0] + '.txt')
            if os.path.exists(bp):
                p['gt_boxes'] = read_yolo(bp, im.width, im.height).round(1).tolist()
        p['found'] = sum(s >= thr for s in p['scores'])
        p['top_score'] = round(max(p['scores']), 2) if p['scores'] else None
        per.append(p)
        print(f'[{i}/{len(names)}] {name}: true {p["true_count"]}, found {p["found"]}')

    res = {'model': os.path.relpath(a.model, REPO).replace('\\', '/'), 'threshold': thr, 'width': a.width,
           'run_at': time.strftime('%Y-%m-%d %H:%M'), 'seconds': round(time.time() - t0, 1),
           'counts': count_metrics(per, thr), 'photos_with_boxes': sum(p['gt_boxes'] is not None for p in per),
           'boxes': box_metrics(per, thr),
           'sweep': [{'counts': count_metrics(per, t), 'boxes': box_metrics(per, t)} for t in sorted(set(SWEEP + (thr,)))],
           'per_photo': [{k: v for k, v in p.items() if k != 'scores'} for p in per]}
    json.dump(res, open(os.path.join(out, 'results.json'), 'w', encoding='utf-8'), indent=1)
    open(os.path.join(out, 'results.md'), 'w', encoding='utf-8').write(markdown(res))
    contact_sheet(per, a.photos, os.path.join(out, 'contact-sheet.jpg'), thr)
    c = res['counts']
    print(f"\nThreshold {thr}: litter photos flagged {c['litter_photos_flagged']} of {c['photos_with_litter']}, "
          f"false alarms per clean photo {fmt(c['false_alarms_per_clean_photo'])}, mean count error {fmt(c['mean_count_error'])}")
    if res['boxes']:
        b = res['boxes']
        print(f"Boxes: precision {fmt(b['precision_centre'], True)}, recall {fmt(b['recall_centre'], True)}")
    print(f'Wrote {out}/results.json, results.md, contact-sheet.jpg')


if __name__ == '__main__':
    main()
