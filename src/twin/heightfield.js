// Pre-sampled grid of the land model so draping and lookups stay cheap.

import { sample } from './land.js';
import { TILE, TILE_W, TILE_D } from './geo.js';

export function buildHeightField(cols = 301, rows = 201) {
  const h = new Float32Array(cols * rows);
  const meta = new Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    const n = TILE.north - (j / (rows - 1)) * TILE_D;
    for (let i = 0; i < cols; i++) {
      const e = TILE.west + (i / (cols - 1)) * TILE_W;
      const sm = sample(e, n);
      h[j * cols + i] = sm.h;
      meta[j * cols + i] = sm;
    }
  }

  /** Bilinear height (modelled metres) at local e / n; clamps to the tile. */
  function at(e, n) {
    const fx = Math.max(0, Math.min(cols - 1.0001, ((e - TILE.west) / TILE_W) * (cols - 1)));
    const fy = Math.max(0, Math.min(rows - 1.0001, ((TILE.north - n) / TILE_D) * (rows - 1)));
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const tx = fx - i;
    const ty = fy - j;
    const a = h[j * cols + i];
    const b = h[j * cols + i + 1];
    const c = h[(j + 1) * cols + i];
    const d = h[(j + 1) * cols + i + 1];
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  }

  return { cols, rows, h, meta, at };
}
