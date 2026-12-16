import { test } from 'node:test';
import assert from 'node:assert/strict';
import { qrMatrix, qrSvg } from '../src/ui/qr.js';

const finderAt = (m, r0, c0) => {
  for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
    const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
    if (m[r0 + r][c0 + c] !== (ring !== 2)) return false;
  }
  return true;
};

test('QR: a poster link fits, with three finder patterns and the dark module', () => {
  const m = qrMatrix('https://example.org/field.html?at=zn_mirfa_public_beach&stage=1');
  const n = m.length;
  assert.equal((n - 17) % 4, 0, 'size is 17 + 4 x version');
  assert.ok(finderAt(m, 0, 0) && finderAt(m, 0, n - 7) && finderAt(m, n - 7, 0));
  assert.equal(m[n - 8][8], true, 'dark module');
});

test('QR: too long a text is refused, and the SVG keeps a quiet zone', () => {
  assert.throws(() => qrMatrix('x'.repeat(400)));
  const svg = qrSvg('hello');
  assert.match(svg, /viewBox="0 0 29 29"/);
});
