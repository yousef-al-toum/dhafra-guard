"""Dhafra Guard satellite analysis pipeline (Sentinel-2 L2A, public data).

What it does, per monitoring region:
  1. Finds Sentinel-2 L2A scenes in the public Microsoft Planetary Computer STAC catalogue.
  2. Reads the bands for the region through the Planetary Computer data API (clipped,
     resampled to a fixed lon/lat grid so every scene lines up pixel for pixel).
  3. Masks cloud, cloud shadow, cirrus, snow and no-data with the scene classification layer (SCL).
  4. Computes spectral indices: NDVI, SAVI, NDMI, NDWI, MNDWI and a bare soil index.
  5. Compares pass to pass: "now" is the newest clear pass (plus the one before it if it is at most
     6 days older, as a confirmation), "before" is the median of the clear passes in the 35 days
     before that. Sentinel-2 passes Al Dhafra every 2 to 5 days, so a change is measured in days.
  6. Flags pixels whose change is large in absolute terms AND unusual against the pass-to-pass
     spread of the "before" passes (normal variation: tide, haze, wet sabkha), then groups them.
  7. Scores each polygon: confidence (persistence, valid observations, magnitude), data quality,
     severity (size, magnitude, sensitivity of the place).
  8. Writes small cached outputs into data/satellite/ so the app works offline.

What it does not do: it cannot see a bottle, a net, an animal or a chemical. A flagged polygon is a
candidate for a person to check, never a confirmed incident.

Run:  python tools/satellite/pipeline.py [region ...]   (needs internet; caches raw reads on E:)
Only numpy, scipy, OpenCV, Pillow and requests are used.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import io
import json
import math
import os
import sys
import time
from pathlib import Path

import cv2
import numpy as np
import requests
from PIL import Image
from scipy import ndimage

API = "https://planetarycomputer.microsoft.com/api"
COLLECTION = "sentinel-2-l2a"
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "satellite"
CACHE = Path(os.environ.get("DG_SAT_CACHE", "E:/_scratch/tatweer/sat/cache"))
BANDS = ["B02", "B03", "B04", "B08", "B11", "B12", "SCL"]
# SCL classes kept as usable surface: 4 vegetation, 5 bare soil, 6 water, 7 unclassified.
# Class 2 (dark area) is dropped: next to clouds it is mostly cloud shadow.
SCL_OK = {4, 5, 6, 7}
MASK_GREY = (92, 98, 104)  # masked pixels in crops
CLOUD_BUFFER_PX = 2  # also drop pixels this close to a masked pixel: cloud and shadow edges
# Processing baseline 04.00+ (all scenes since 25 Jan 2022) stores reflectance with a +1000 offset.
BOA_OFFSET = 1000

REGIONS = {
    "mirfa_coast": {
        "name": "Al Mirfa coast",
        "bbox": [53.395, 24.055, 53.505, 24.135],
        "res_m": 10,
        "kind": "coast",
        "why": "Public beach, corniche, port and the desert edge behind the town: litter hotspots, coastline and land disturbance.",
        "sensitivity": 0.6,
    },
    "north_tidal_flats": {
        "name": "Tidal flats between Marawah and Al Mirfa",
        "bbox": [53.29, 24.21, 53.45, 24.33],
        "res_m": 20,
        "kind": "mangrove",
        "why": "Vegetated intertidal flats on the Marawah side, likely mangrove (to be confirmed on site); feeding grounds near a marine biosphere reserve.",
        "sensitivity": 0.9,
    },
    "mezairaa_farms": {
        "name": "Mezaira'a farms, Liwa",
        "bbox": [53.70, 23.10, 53.82, 23.20],
        "res_m": 10,
        "kind": "farms",
        "why": "Date-palm and fodder farms around Mezaira'a: crop vigour and water stress.",
        "sensitivity": 0.5,
    },
}

LOOKBACK_DAYS = 60     # how far back to search for clear passes
NOW_SPAN_DAYS = 6      # a second "now" pass confirms the change if it is at most this much older
BEFORE_DAYS = 35       # "before" = clear passes in this window before the "now" passes
BEFORE_MAX = 6


def grid(bbox, res_m):
    lon0, lat0, lon1, lat1 = bbox
    latc = (lat0 + lat1) / 2
    w = round((lon1 - lon0) * 111_320 * math.cos(math.radians(latc)) / res_m)
    h = round((lat1 - lat0) * 110_574 / res_m)
    return w, h


def search(bbox, start, end, max_cloud=20):
    body = {
        "collections": [COLLECTION], "bbox": bbox, "datetime": f"{start}/{end}", "limit": 200,
        "query": {"eo:cloud_cover": {"lt": max_cloud}}, "sortby": [{"field": "datetime", "direction": "desc"}],
    }
    r = requests.post(f"{API}/stac/v1/search", json=body, timeout=90)
    r.raise_for_status()
    feats = r.json()["features"]

    def covers(f):  # the scene footprint must contain the whole region
        b = f["bbox"]
        return b[0] <= bbox[0] and b[1] <= bbox[1] and b[2] >= bbox[2] and b[3] >= bbox[3]

    # One scene per date (overlapping orbits): keep the lowest cloud.
    by_day = {}
    for f in feats:
        if not covers(f):
            continue
        d = f["properties"]["datetime"][:10]
        if d not in by_day or f["properties"]["eo:cloud_cover"] < by_day[d]["properties"]["eo:cloud_cover"]:
            by_day[d] = f
    return sorted(by_day.values(), key=lambda f: f["properties"]["datetime"])


def read(item_id, bbox, w, h, bands=BANDS, tries=3):
    key = hashlib.sha1(f"{item_id}|{bbox}|{w}x{h}|{','.join(bands)}".encode()).hexdigest()[:16]
    path = CACHE / f"{item_id}_{key}.npy"
    if path.exists():
        return np.load(path)
    params = [("collection", COLLECTION), ("item", item_id)] + [("assets", b) for b in bands] + [("resampling", "nearest")]
    url = f"{API}/data/v1/item/bbox/{','.join(f'{v:.5f}' for v in bbox)}/{w}x{h}.npy"
    for attempt in range(tries):
        try:
            r = requests.get(url, params=params, timeout=300)
            r.raise_for_status()
            arr = np.load(io.BytesIO(r.content))
            CACHE.mkdir(parents=True, exist_ok=True)
            np.save(path, arr)
            return arr
        except Exception as e:  # network hiccup: retry, then give up loudly
            if attempt == tries - 1:
                raise RuntimeError(f"Could not read {item_id}: {e}") from e
            time.sleep(3 * (attempt + 1))


def to_layers(arr):
    """uint16 stack (bands + SCL + dataset mask) -> reflectance dict and a valid mask."""
    n = len(BANDS)
    refl = {b: (arr[i].astype(np.float32) - BOA_OFFSET) / 10_000 for i, b in enumerate(BANDS[:-1])}
    scl = arr[n - 1].astype(np.int16)  # SCL read with nearest-neighbour, so class values stay exact
    datamask = arr[n] > 0 if arr.shape[0] > n else np.ones(scl.shape, bool)
    valid = datamask & np.isin(scl, list(SCL_OK)) & (refl["B02"] > 0) & (refl["B02"] < 0.6)
    if CLOUD_BUFFER_PX and not valid.all():
        valid &= ~ndimage.binary_dilation(~valid, iterations=CLOUD_BUFFER_PX)
    return refl, valid


def nd(a, b):
    # Very dark pixels can go slightly negative after the offset; a ratio of them is meaningless, so drop it.
    s = a + b
    with np.errstate(invalid="ignore", divide="ignore"):
        v = np.where((s > 0.01) & (a > -0.01) & (b > -0.01), (a - b) / np.where(s > 0.01, s, 1), np.nan)
    return np.clip(v, -1, 1)


def indices(r):
    L = 0.5
    return {
        "ndvi": nd(r["B08"], r["B04"]),
        "savi": (1 + L) * (r["B08"] - r["B04"]) / np.maximum(r["B08"] + r["B04"] + L, 1e-4),
        "ndmi": nd(r["B08"], r["B11"]),
        "ndwi": nd(r["B03"], r["B08"]),
        "mndwi": nd(r["B03"], r["B11"]),
        "bsi": nd(r["B11"] + r["B04"], r["B08"] + r["B02"]),
        "bright": (r["B04"] + r["B08"] + r["B11"] + r["B12"]) / 4,
    }


def stack(scenes, bbox, w, h, label):
    """Read and index every scene; returns per-index arrays (n, h, w) with NaN where invalid."""
    out, kept, rgb = {}, [], []
    for f in scenes:
        try:
            arr = read(f["id"], bbox, w, h)
        except RuntimeError as e:
            print("  skip:", e)
            continue
        refl, valid = to_layers(arr)
        frac = float(valid.mean())
        if frac < 0.6:  # mostly cloud or outside the swath for this region
            print(f"  {label} {f['id'][:60]} usable {frac:.0%}: skipped")
            continue
        idx = indices(refl)
        for k, v in idx.items():
            out.setdefault(k, []).append(np.where(valid, v, np.nan))
        rgb.append(np.where(valid[..., None], np.dstack([refl["B04"], refl["B03"], refl["B02"]]), np.nan))
        kept.append({"id": f["id"], "date": f["properties"]["datetime"][:10],
                     "cloud_pct": round(f["properties"]["eo:cloud_cover"], 2), "usable_pct": round(frac * 100, 1)})
        print(f"  {label} {f['properties']['datetime'][:10]} usable {frac:.0%}")
    return {k: np.stack(v) for k, v in out.items()}, kept, np.stack(rgb) if rgb else None


def stretch(base_rgb):
    """One display gain per region, from the "before" passes' bright end, shared by every image so dates compare fairly."""
    m = np.nanmedian(base_rgb, axis=0).max(axis=-1)
    p = np.nanpercentile(m, 98) if np.isfinite(m).any() else 0.3
    return float(np.clip(0.95 / max(p, 1e-3), 1.6, 3.2))


def rgb_png(rgb, path, gain=3.2):
    img = np.nanmedian(rgb, axis=0)
    img = np.clip(np.nan_to_num(img) * gain, 0, 1) ** (1 / 1.25)
    Image.fromarray((img * 255).astype(np.uint8)).save(path, quality=86)


def ramp_png(values, path, vmin, vmax, stops, alpha_mask=None):
    """Colour a single-band array with a few colour stops; transparent where NaN or masked."""
    v = np.clip((values - vmin) / (vmax - vmin), 0, 1)
    v = np.nan_to_num(v, nan=0)
    xs = np.linspace(0, 1, len(stops))
    cols = np.array(stops, dtype=np.float32)
    rgb = np.stack([np.interp(v, xs, cols[:, c]) for c in range(3)], axis=-1)
    a = np.where(np.isnan(values), 0, 255).astype(np.uint8)
    if alpha_mask is not None:
        a = np.where(alpha_mask, a, 0).astype(np.uint8)
    Image.fromarray(np.dstack([rgb.astype(np.uint8), a]), "RGBA").save(path)


def pix_to_lonlat(x, y, bbox, w, h):
    return [round(bbox[0] + (x + 0.5) / w * (bbox[2] - bbox[0]), 6), round(bbox[3] - (y + 0.5) / h * (bbox[3] - bbox[1]), 6)]


RULES = {
    # kind: (label, explanation, what it could be)
    "vegetation_loss": ("Vegetation loss", "Green cover (NDVI) dropped well below its level in the previous passes.",
                        "Clearing, die-back, grazing, drought or a harvested field."),
    "moisture_stress": ("Crop water stress", "Vegetation is present but its moisture index (NDMI) fell sharply since the previous passes.",
                        "Irrigation failure, salinity or heat stress; needs a field check."),
    "water_change": ("Shoreline or water change", "Pixels switched between water and land (MNDWI) since the previous passes.",
                     "A wet salt flat (sabkha) after rain, reclamation, dredging, a new pond or channel, or a tide difference."),
    "surface_disturbance": ("New ground disturbance", "Bare ground changed brightness and texture beyond its normal variation.",
                            "Earthworks, new tracks, stockpiles or dumped material. Unverified until inspected."),
    "vegetation_gain": ("New green cover", "Green cover rose well above the previous passes.",
                        "New planting, a new farm or irrigation; informational."),
}


def detect(base, recent, region, w, h):
    res = region["res_m"]
    px_m2 = res * res
    med = {k: np.nanmedian(v, axis=0) for k, v in base.items()}
    sd = {k: np.nanstd(v, axis=0) for k, v in base.items()}
    rmed = {k: np.nanmedian(v, axis=0) for k, v in recent.items()}
    nb = np.sum(~np.isnan(base["ndvi"]), axis=0)
    nr = np.sum(~np.isnan(recent["ndvi"]), axis=0)
    enough = (nb >= 2) & (nr >= 1)
    d = {k: rmed[k] - med[k] for k in med}

    def z(k):
        return d[k] / np.maximum(sd[k], {"ndvi": 0.03, "ndmi": 0.03, "mndwi": 0.05, "bright": 0.015, "bsi": 0.02}.get(k, 0.03))

    water_base, water_now = med["mndwi"] > 0.1, rmed["mndwi"] > 0.1
    # Shoreline change only near the existing shoreline (about 300 m): far out at sea it is haze or shadow.
    near_shore = ndimage.distance_transform_edt(np.nan_to_num(water_base).astype(bool)) * res <= 300
    masks = {
        "vegetation_loss": enough & ~water_base & ~water_now & (med["ndvi"] >= 0.25) & (d["ndvi"] <= -0.12) & (z("ndvi") <= -2.5),
        "moisture_stress": enough & ~water_base & ~water_now & (rmed["ndvi"] >= 0.25) & (d["ndmi"] <= -0.10) & (z("ndmi") <= -2.5) & (d["ndvi"] > -0.12),
        "water_change": enough & near_shore & (water_base != water_now) & (np.abs(d["mndwi"]) >= 0.25) & (np.abs(z("mndwi")) >= 3),
        "surface_disturbance": enough & ~water_base & ~water_now & (med["ndvi"] < 0.15)
        & (np.abs(d["bright"]) >= 0.05) & (np.abs(z("bright")) >= 3.5) & (np.abs(d["bsi"]) >= 0.03),
        "vegetation_gain": enough & ~water_base & ~water_now & (med["ndvi"] < 0.15) & (d["ndvi"] >= 0.15) & (z("ndvi") >= 3),
    }
    min_px = max(4, int(round(1500 / px_m2)))  # at least about 0.15 ha
    kernel = np.ones((3, 3), np.uint8)
    feats = []
    for kind, m in masks.items():
        m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, kernel) if res <= 10 else m.astype(np.uint8)
        lab, n = ndimage.label(m)
        if n == 0:
            continue
        sizes = ndimage.sum(m, lab, range(1, n + 1))
        for i, s in enumerate(sizes, start=1):
            if s < min_px:
                continue
            comp = lab == i
            ys, xs = np.nonzero(comp)
            key = {"vegetation_loss": "ndvi", "moisture_stress": "ndmi", "water_change": "mndwi",
                   "surface_disturbance": "bright", "vegetation_gain": "ndvi"}[kind]
            # Persistence: share of the "now" passes (1 or 2) that individually show the change on this patch.
            per = []
            for j in range(recent[key].shape[0]):
                sc = recent[key][j][comp]
                if np.isnan(sc).mean() > 0.5:
                    continue
                delta = np.nanmedian(sc) - np.nanmedian(med[key][comp])
                per.append(abs(delta) >= 0.5 * abs(np.nanmedian(d[key][comp])) and np.sign(delta) == np.sign(np.nanmedian(d[key][comp])))
            persistence = float(np.mean(per)) if per else 0.0
            mag = float(np.nanmedian(d[key][comp]))
            zz = float(np.nanmedian(np.abs(z(key)[comp])))
            obs = float(np.median(nb[comp])), float(np.median(nr[comp]))
            q_obs = min(1.0, obs[0] / 4) * 0.5 + min(1.0, obs[1] / 2) * 0.5
            conf = round(0.45 * persistence + 0.35 * min(1.0, zz / 6) + 0.20 * q_obs, 2)
            area_ha = s * px_m2 / 10_000
            sev = round(min(1.0, 0.4 * min(1.0, area_ha / 5) + 0.3 * min(1.0, zz / 8) + 0.3 * region["sensitivity"]), 2)
            cnts, _ = cv2.findContours(comp.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            c = max(cnts, key=cv2.contourArea)
            c = cv2.approxPolyDP(c, 0.8, True)
            ring = [pix_to_lonlat(float(p[0][0]), float(p[0][1]), region["bbox"], w, h) for p in c]
            if len(ring) < 3:
                x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
                ring = [pix_to_lonlat(x0, y0, region["bbox"], w, h), pix_to_lonlat(x1, y0, region["bbox"], w, h),
                        pix_to_lonlat(x1, y1, region["bbox"], w, h), pix_to_lonlat(x0, y1, region["bbox"], w, h)]
            ring.append(ring[0])
            cy, cx = float(ys.mean()), float(xs.mean())
            label, why, could = RULES[kind]
            feats.append({
                "type": "Feature",
                "geometry": {"type": "Polygon", "coordinates": [ring]},
                "properties": {
                    "kind": kind, "label": label, "explanation": why, "could_be": could,
                    "centre": pix_to_lonlat(cx, cy, region["bbox"], w, h),
                    "area_ha": round(area_ha, 2), "pixels": int(s), "index": key,
                    "baseline": round(float(np.nanmedian(med[key][comp])), 3),
                    "recent": round(float(np.nanmedian(rmed[key][comp])), 3),
                    "change": round(mag, 3), "z": round(zz, 1),
                    "persistence": round(persistence, 2), "obs_baseline": int(obs[0]), "obs_recent": int(obs[1]),
                    "confidence": conf, "confidence_band": "high" if conf >= 0.7 else "medium" if conf >= 0.45 else "low",
                    "data_quality": round(q_obs, 2), "severity": sev,
                    "bbox_px": [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
                },
            })
    feats.sort(key=lambda f: -(f["properties"]["severity"] * f["properties"]["confidence"]))
    for n_, f in enumerate(feats, start=1):
        f["properties"]["id"] = f"SAT-{region['code']}-{n_:03d}"
    return feats, med, rmed, d


def write_crops(feats, base_rgb, rec_rgb, od, key, top=15, size=320, gain=3.2):
    """Before and after true-colour crops around the strongest candidates, used as case evidence."""
    cd = od / "crops"
    cd.mkdir(exist_ok=True)
    b_img = np.clip(np.nan_to_num(np.nanmedian(base_rgb, axis=0)) * gain, 0, 1) ** (1 / 1.25)
    r_img = np.clip(np.nan_to_num(np.nanmedian(rec_rgb, axis=0)) * gain, 0, 1) ** (1 / 1.25)
    H, W = b_img.shape[:2]
    for f in feats[:top]:
        p = f["properties"]
        x0, y0, x1, y1 = p["bbox_px"]
        side = max(48, int(max(x1 - x0, y1 - y0) * 2.2))
        cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
        sx0, sy0 = max(0, min(W - side, cx - side // 2)), max(0, min(H - side, cy - side // 2))
        sx1, sy1 = min(W, sx0 + side), min(H, sy0 + side)
        for tag, img, src in (("before", b_img, base_rgb), ("after", r_img, rec_rgb)):
            crop = (img[sy0:sy1, sx0:sx1] * 255).astype(np.uint8)
            masked = np.isnan(np.nanmedian(src[:, sy0:sy1, sx0:sx1], axis=0)).any(axis=-1)
            crop[masked] = MASK_GREY  # cloud or shadow in every pass: shown as neutral grey, never filled in
            Image.fromarray(crop).resize((size, size), Image.LANCZOS).save(cd / f"{p['id']}_{tag}.jpg", quality=88)
        cw, ch = sx1 - sx0, sy1 - sy0
        p["crop"] = {
            "before": f"data/satellite/{key}/crops/{p['id']}_before.jpg",
            "after": f"data/satellite/{key}/crops/{p['id']}_after.jpg",
            "box": [round((x0 - sx0) / cw, 3), round((y0 - sy0) / ch, 3), round((x1 - sx0) / cw, 3), round((y1 - sy0) / ch, 3)],
            "metres": round(cw * REGIONS[key]["res_m"]),
        }


def timeseries(region, w, h, start="2024-01-01"):
    """Regional trend on a coarse grid (about 60 m) for every clear scene since 2024."""
    bbox = region["bbox"]
    cw, ch = max(40, w // 6), max(30, h // 6)
    scenes = search(bbox, start, dt.date.today().isoformat(), max_cloud=10)
    rows = []
    for f in scenes:
        try:
            arr = read(f["id"], bbox, cw, ch)
        except RuntimeError as e:
            print("  ts skip", e)
            continue
        refl, valid = to_layers(arr)
        if valid.mean() < 0.7:
            continue
        ix = indices(refl)
        veg = valid & (ix["ndvi"] >= 0.2)
        water = valid & (ix["mndwi"] > 0.1)
        rows.append({
            "date": f["properties"]["datetime"][:10], "id": f["id"],
            "ndvi_veg": round(float(np.mean(ix["ndvi"][veg])), 3) if veg.sum() >= 5 else None,
            "ndmi_veg": round(float(np.mean(ix["ndmi"][veg])), 3) if veg.sum() >= 5 else None,
            "veg_ha": round(float(veg.sum()) * (region["res_m"] * w / cw) * (region["res_m"] * h / ch) / 10_000, 1),
            "water_pct": round(float(water.sum() / valid.sum() * 100), 1),
            "usable_pct": round(float(valid.mean() * 100), 1),
        })
    print(f"  trend: {len(rows)} clear scenes")
    return rows


def run(key):
    region = dict(REGIONS[key])
    region["code"] = {"mirfa_coast": "MRF", "north_tidal_flats": "TDF", "mezairaa_farms": "MZR"}[key]
    bbox, res = region["bbox"], region["res_m"]
    w, h = grid(bbox, res)
    today = dt.date.today()
    found = search(bbox, (today - dt.timedelta(days=LOOKBACK_DAYS)).isoformat(), today.isoformat())
    print(f"[{key}] {w}x{h} px at {res} m; {len(found)} passes in the last {LOOKBACK_DAYS} days")
    # Newest clear pass first; then an optional confirming pass, then the "before" window.
    clear_all = []
    for f in reversed(found):
        st_, kept_, rgb_ = stack([f], bbox, w, h, "pass")
        if kept_:
            clear_all.append((f, st_, kept_[0], rgb_))
        if len(clear_all) >= 2 + BEFORE_MAX:
            break
    if len(clear_all) < 3:
        raise SystemExit(f"{key}: only {len(clear_all)} clear passes in {LOOKBACK_DAYS} days. Nothing written.")
    d0 = dt.date.fromisoformat(clear_all[0][2]["date"])
    now_n = 2 if (d0 - dt.date.fromisoformat(clear_all[1][2]["date"])).days <= NOW_SPAN_DAYS else 1
    now_p = clear_all[:now_n]
    start_before = dt.date.fromisoformat(now_p[-1][2]["date"])
    before_p = [c for c in clear_all[now_n:] if (start_before - dt.date.fromisoformat(c[2]["date"])).days <= BEFORE_DAYS][:BEFORE_MAX]

    def merge(parts):
        parts = list(reversed(parts))  # oldest first
        st_ = {k: np.concatenate([p[1][k] for p in parts]) for k in parts[0][1]}
        return st_, [p[2] for p in parts], np.concatenate([p[3] for p in parts])
    if len(before_p) < 2:
        raise SystemExit(f"{key}: only {len(before_p)} clear passes before {start_before}. Nothing written.")
    base, base_kept, base_rgb = merge(before_p)
    recent, rec_kept, rec_kept_rgb = merge(now_p)
    rec_rgb = rec_kept_rgb
    base_s, base_e = base_kept[0]["date"], base_kept[-1]["date"]
    rec_s, rec_e = rec_kept[0]["date"], rec_kept[-1]["date"]
    print(f"[{key}] before {base_s}..{base_e} ({len(base_kept)} passes); now {rec_s}..{rec_e} ({len(rec_kept)})")
    feats, med, rmed, d = detect(base, recent, region, w, h)
    od = OUT / key
    od.mkdir(parents=True, exist_ok=True)
    gain = stretch(base_rgb)
    rgb_png(base_rgb, od / "baseline_rgb.jpg", gain)
    # Display the newest pass that is at least 95% clear; fill any masked pixels from the recent median.
    # Display: the newest pass that is at least 90% clear (else the clearest "now" pass); masked pixels are
    # filled from the other "now" pass, then from the "before" median, so the picture has no holes.
    clear = [i for i, x in enumerate(rec_kept) if x["usable_pct"] >= 90] or [max(range(len(rec_kept)), key=lambda i: rec_kept[i]["usable_pct"])]
    shown = clear[-1]
    filled = np.where(np.isnan(rec_rgb[shown]), np.nanmedian(rec_rgb, axis=0), rec_rgb[shown])
    filled = np.where(np.isnan(filled), np.nanmedian(base_rgb, axis=0), filled)
    rgb_png(filled[None], od / "latest_rgb.jpg", gain)
    rgb_png(rec_rgb, od / "recent_rgb.jpg", gain)
    ndvi_stops = [(166, 128, 82), (222, 205, 150), (170, 200, 110), (60, 140, 70), (16, 80, 45)]
    ramp_png(rmed["ndvi"], od / "ndvi_recent.png", -0.1, 0.7, ndvi_stops)
    ramp_png(med["ndvi"], od / "ndvi_baseline.png", -0.1, 0.7, ndvi_stops)
    ramp_png(rmed["ndmi"], od / "ndmi_recent.png", -0.4, 0.5, [(150, 90, 40), (230, 210, 160), (120, 190, 210), (20, 90, 160)])
    ramp_png(rmed["mndwi"], od / "mndwi_recent.png", -0.6, 0.8, [(230, 215, 180), (200, 200, 190), (110, 180, 210), (10, 70, 140)])
    write_crops(feats, base_rgb, rec_rgb, od, key, gain=gain)
    dv = d["ndvi"]
    ramp_png(dv, od / "ndvi_change.png", -0.3, 0.3, [(178, 34, 34), (240, 150, 120), (245, 245, 240), (130, 200, 140), (20, 110, 60)],
             alpha_mask=(np.abs(np.nan_to_num(dv)) >= 0.05) & (np.nan_to_num(med["mndwi"], nan=1) < 0) & (np.nan_to_num(rmed["mndwi"], nan=1) < 0))  # land only: over water, NDVI change is tide and turbidity
    old_ts = od / "timeseries.json"
    ts = json.loads(old_ts.read_text(encoding="utf-8")) if os.environ.get("DG_SAT_SKIP_TREND") and old_ts.exists() else timeseries(region, w, h)
    latest = rec_kept[shown]
    newest = rec_kept[-1]
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    manifest = {
        "region": key, "name": region["name"], "kind": region["kind"], "why": region["why"], "bbox": bbox,
        "grid": {"width": w, "height": h, "res_m": res, "crs": "EPSG:4326 (lon/lat grid, nearest-neighbour, so the class layer stays exact)"},
        "source": {"mission": "Copernicus Sentinel-2 (ESA), Level-2A surface reflectance",
                   "catalogue": "Microsoft Planetary Computer STAC, collection sentinel-2-l2a",
                   "licence": "Copernicus Sentinel data, free and open (contains modified Copernicus Sentinel data " + str(today.year) + ")"},
        "latest_acquisition": latest["date"], "latest_scene": latest["id"],
        "newest_pass": {"date": newest["date"], "id": newest["id"], "usable_pct": newest["usable_pct"]},
        "compare": "pass_to_pass",
        "previous_pass": base_kept[-1]["date"],
        "days_between": (dt.date.fromisoformat(rec_kept[0]["date"]) - dt.date.fromisoformat(base_kept[-1]["date"])).days,
        # "baseline" = the previous clear passes; "recent" = the newest pass (and its confirming pass).
        "baseline": {"window": [base_s, base_e], "scenes": base_kept},
        "recent": {"window": [rec_s, rec_e], "scenes": rec_kept},
        "method": [
            "Cloud, shadow, cirrus and no-data masked with the Sentinel-2 scene classification layer (SCL).",
            "Reflectance = (DN - 1000) / 10000 (processing baseline 04.00 and later).",
            "Indices: NDVI, SAVI (L=0.5), NDMI (B8, B11), NDWI (B3, B8), MNDWI (B3, B11), bare soil index.",
            "Before: per-pixel median of up to 6 clear passes in the 35 days before the newest; spread = their pass-to-pass standard deviation.",
            "Now: the newest clear pass, plus the pass before it when it is at most 6 days older (a confirmation).",
            "A pixel is flagged only if the change is large in absolute terms AND at least 2.5 to 3.5 times the pass-to-pass spread.",
            "Cloud and shadow masks are widened by 2 pixels; shoreline change is only flagged within about 300 m of the previous shoreline.",
            "Flagged pixels are cleaned (3x3 opening at 10 m), grouped, and kept if larger than about 0.15 ha.",
            "Confidence = 45% seen in both newest passes + 35% strength against the baseline spread + 20% number of clear observations.",
            "Severity = 40% size + 30% strength + 30% sensitivity of the place.",
        ],
        "limits": [
            f"Pixel size {res} m: objects smaller than a few pixels (bottles, nets, single animals) are invisible.",
            "Sentinel-2 passes every 2 to 5 days at about 11:00 UAE time and is processed about 3 hours later: change is measured in days, not hours. It is not a live feed.",
            "Tide state differs between passes, so shoreline flags on tidal flats need a second look.",
            "Satellite cannot tell dumped waste from construction or tracks; every flag is a candidate for inspection.",
            "Not validated in the field yet; a sample was reviewed visually against the true-colour images.",
        ],
        "generated_utc": now,
        "pipeline": "tools/satellite/pipeline.py",
        "counts": {k: sum(1 for f in feats if f["properties"]["kind"] == k) for k in RULES},
    }
    (od / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    (od / "anomalies.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": feats}, indent=1), encoding="utf-8")
    (od / "timeseries.json").write_text(json.dumps(ts, indent=1), encoding="utf-8")
    print(f"[{key}] {len(feats)} candidate areas: {manifest['counts']}")
    return manifest


if __name__ == "__main__":
    keys = sys.argv[1:] or list(REGIONS)
    t_start = time.time()
    started = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    done = [run(k) for k in keys]
    runs_path = OUT / "runs.json"
    runs = json.loads(runs_path.read_text(encoding="utf-8")) if runs_path.exists() else []
    runs.append({
        "started_utc": started, "seconds": round(time.time() - t_start), "regions": keys,
        "latest_acquisition": max(m["latest_acquisition"] for m in done),
        "scenes_read": sum(len(m["baseline"]["scenes"]) + len(m["recent"]["scenes"]) for m in done),
        "candidates": sum(sum(m["counts"].values()) for m in done),
        "trigger": os.environ.get("DG_SAT_TRIGGER", "manual"),
    })
    runs_path.write_text(json.dumps(runs[-50:], indent=1), encoding="utf-8")
    index_path = OUT / "index.json"
    idx = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {"regions": {}}
    for m in done:
        idx["regions"][m["region"]] = {"name": m["name"], "kind": m["kind"], "bbox": m["bbox"],
                                       "latest_acquisition": m["latest_acquisition"], "generated_utc": m["generated_utc"],
                                       "counts": m["counts"]}
    idx["regions"] = {k: idx["regions"][k] for k in REGIONS if k in idx["regions"]}
    index_path.write_text(json.dumps(idx, indent=1), encoding="utf-8")
