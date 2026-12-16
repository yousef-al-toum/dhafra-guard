// Exports the scenario's AI-generated aerial stills and their marked regions as a YOLO-format
// training set (synthetic v0). Every image here is synthetic (Magnific), so the manifest says so:
// it is for bootstrapping and testing the training pipeline, never field evidence.
// Run: node tools/export-training-set.mjs  ->  data/training/synthetic-v0/
import { mkdirSync, writeFileSync } from 'node:fs';
import { fixture } from '../data/fixtures/al-mirfa.js';

const OUT = 'data/training/synthetic-v0';
mkdirSync(`${OUT}/labels`, { recursive: true });
const assets = fixture.assets.filter((a) => a.src && a.regions?.length);
// Wildlife: a box around one animal and a box around a herd or flock are different targets.
// The sighting records how many animals each box holds; more than one makes it an animal_group.
const headCount = new Map();
for (const sg of fixture.sightings ?? []) for (const c of sg.candidates ?? []) headCount.set(`${sg.evidenceAssetId}/${c.regionRef}`, c.count ?? 1);
const kindOf = (a, r) => (r.kind === 'animal' && (headCount.get(`${a.id}/${r.id}`) ?? 1) > 1 ? 'animal_group' : r.kind);
const classes = [...new Set(assets.flatMap((a) => a.regions.map((r) => kindOf(a, r))))].sort();
const clip = (v) => Math.min(1, Math.max(0, v));
const items = [];
for (const a of assets) {
  const stem = a.src.split('/').pop().replace(/\.\w+$/, '');
  const lines = a.regions.map((r) => {
    // Clip boxes that run past the frame edge, keeping YOLO's centre / size form.
    const x0 = clip(r.x - r.w / 2), x1 = clip(r.x + r.w / 2), y0 = clip(r.y - r.h / 2), y1 = clip(r.y + r.h / 2);
    return [classes.indexOf(kindOf(a, r)), (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0].map((v, i) => (i ? v.toFixed(4) : v)).join(' ');
  });
  writeFileSync(`${OUT}/labels/${stem}.txt`, `${lines.join('\n')}\n`);
  const counts = a.regions.map((r) => headCount.get(`${a.id}/${r.id}`) ?? null);
  items.push({ image: a.src, labels: `labels/${stem}.txt`, ...(counts.some((c) => c) ? { animalsPerBox: counts } : {}), width: a.width ?? null, height: a.height ?? null, boxes: lines.length, assetClass: a.assetClass ?? null });
}
writeFileSync(`${OUT}/classes.txt`, `${classes.join('\n')}\n`);
writeFileSync(`${OUT}/manifest.json`, `${JSON.stringify({
  name: 'Dhafra Guard synthetic training set v0',
  format: 'YOLO (class cx cy w h, normalised)',
  synthetic: true,
  note: 'All images are AI-generated test imagery (Magnific). Use for pipeline tests and pre-training only; never as field evidence. Real training data: UAVVaste, TACO and our own flights.',
  images: items.length, boxes: items.reduce((n, i) => n + i.boxes, 0), classes, items,
}, null, 2)}\n`);
console.log(`${items.length} images, ${items.reduce((n, i) => n + i.boxes, 0)} boxes, ${classes.length} classes -> ${OUT}`);
