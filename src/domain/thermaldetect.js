// Thermal anomaly detector. It finds pixels much warmer than the rest of the frame,
// groups them into regions and names each region by its temperature, size and neighbours.
// It is a statistical detector with explicit rules, not a trained model: every flag says why it fired.
// Input: a temperature grid in °C (row-major, top-left origin). Output: regions in 0..1 frame units.

export const THERMAL_DETECTOR = { version: 'thermal-anomaly 1.0', kind: 'Statistical, rules-based (not trained)' };

export const THERMAL_CLASSES = {
  fire: { label: 'Hot spot or fire', tone: 'bad', action: 'Check now: possible fire, burning waste or hot debris.' },
  engine: { label: 'Warm engine or machinery', tone: 'warn', action: 'Compare with the visual view: a boat, car or generator.' },
  body: { label: 'Warm body: person or animal', tone: 'info', action: 'Compare with the visual view before any action. Wildlife: keep distance.' },
  group: { label: 'Group of warm bodies: roost or flock', tone: 'info', action: 'Count from the visual view; keep the aircraft high and do not disturb.' },
};

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

/**
 * @param {{w:number,h:number,T:Float32Array|number[]}} grid
 * @param {{k?:number, minDelta?:number, groupGap?:number}} [opt]
 */
export function detectThermalAnomalies(grid, { k = 4, minDelta = 6, groupGap = 0.11 } = {}) {
  const { w, h, T } = grid;
  const sample = [];
  for (let i = 0; i < T.length; i += 7) sample.push(T[i]);
  const bg = median(sample);
  const mad = median(sample.map((t) => Math.abs(t - bg))) * 1.4826;
  const thr = Math.max(bg + k * mad, bg + minDelta);
  // Connected regions above the threshold (4-neighbour flood fill).
  const seen = new Uint8Array(w * h), regions = [];
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || !(T[i] > thr)) continue;
    const stack = [i]; seen[i] = 1;
    let n = 0, sum = 0, peak = -Infinity, x0 = w, y0 = h, x1 = 0, y1 = 0;
    while (stack.length) {
      const j = stack.pop(), x = j % w, y = (j / w) | 0;
      n++; sum += T[j]; peak = Math.max(peak, T[j]);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const q of [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, y > 0 ? j - w : -1, y < h - 1 ? j + w : -1]) {
        if (q >= 0 && !seen[q] && T[q] > thr) { seen[q] = 1; stack.push(q); }
      }
    }
    regions.push({ x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h, cx: (x0 + x1 + 1) / 2 / w, cy: (y0 + y1 + 1) / 2 / h, area: n, peak, mean: sum / n });
  }
  // Small warm regions close together are one group (a roost, a flock, people together).
  const small = regions.filter((r) => r.peak < 45 && r.area <= 40);
  const parent = small.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < small.length; i++) for (let j = i + 1; j < small.length; j++) {
    if (Math.hypot(small[i].cx - small[j].cx, small[i].cy - small[j].cy) < groupGap) parent[find(i)] = find(j);
  }
  const groups = new Map();
  small.forEach((r, i) => { const g = find(i); groups.set(g, [...(groups.get(g) ?? []), r]); });
  const out = [];
  for (const members of groups.values()) {
    if (members.length >= 4) {
      const x0 = Math.min(...members.map((r) => r.x)), y0 = Math.min(...members.map((r) => r.y));
      const x1 = Math.max(...members.map((r) => r.x + r.w)), y1 = Math.max(...members.map((r) => r.y + r.h));
      out.push(finish({ cls: 'group', x: x0, y: y0, w: x1 - x0, h: y1 - y0, peak: Math.max(...members.map((r) => r.peak)), count: members.length, area: members.reduce((a, r) => a + r.area, 0) }));
    } else for (const r of members) out.push(finish({ cls: 'body', ...r }));
  }
  for (const r of regions) if (!small.includes(r)) out.push(finish({ cls: r.peak >= 70 ? 'fire' : r.peak >= 45 ? 'engine' : 'body', ...r }));
  function finish(r) {
    // Confidence grows with contrast above the background and with size; one pixel alone is weak.
    const contrast = Math.min(1, (r.peak - bg) / (thr - bg + 12));
    const size = Math.min(1, Math.sqrt(r.area) / 4);
    const confidence = Math.round(Math.min(0.97, 0.35 + 0.4 * contrast + 0.25 * size) * 100) / 100;
    const why = `${r.peak.toFixed(1)} °C peak, ${(r.peak - bg).toFixed(1)} °C above the ${bg.toFixed(1)} °C background${r.count ? `, ${r.count} warm points together` : ''}`;
    return { ...r, label: THERMAL_CLASSES[r.cls].label, tone: THERMAL_CLASSES[r.cls].tone, action: THERMAL_CLASSES[r.cls].action, confidence, why };
  }
  const order = { fire: 0, engine: 1, group: 2, body: 3 };
  out.sort((a, b) => order[a.cls] - order[b.cls] || b.peak - a.peak);
  return { background: bg, threshold: thr, spread: mad, anomalies: out.filter((r) => r.area >= 2 || r.peak >= 45) };
}
