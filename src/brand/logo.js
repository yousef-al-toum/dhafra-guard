// Dhafra Guard logo: the approved blue-wave master (assets/brand/kit/00-approved-master.png,
// checksum in assets/brand/kit/SHA256.txt) and the raster crops the founder's identity
// pack derives from it. Never redrawn, recoloured or retyped in code. See docs/VISUAL_IDENTITY.md.
const KIT = 'assets/brand/kit/';
export const EMBLEM_URL = KIT + 'emblem-transparent.png';
export const HORIZONTAL_URL = KIT + 'horizontal-transparent.png';
export const PRIMARY_URL = KIT + 'primary-transparent.png';

/** The emblem alone (falcon, mangrove, dunes, blue sea). On dark backgrounds it sits on a white inset. */
export function markSvg({ size = 28, tone = 'dark', title = 'Dhafra Guard' } = {}) {
  const img = `<img class="dg-emblem" src="${EMBLEM_URL}" alt="${title}" width="${Math.round(size * 0.9)}" height="${size}" decoding="async">`;
  return tone === 'light' ? `<span class="dg-inset" style="--s:${size}px">${img}</span>` : img;
}

/** Header lockup: emblem plus the bilingual wordmark artwork. `sub` names the surface (Field, Coastal twin). */
export function lockupHtml({ size = 34, tone = 'dark', sub = '' } = {}) {
  const h = Math.round(size * 1.25);
  const art = `<span class="dg-lockup-art${tone === 'light' ? ' dg-inset-wide' : ''}"><img class="dg-lockup-full" src="${HORIZONTAL_URL}" alt="Dhafra Guard" height="${h}" width="${Math.round(h * 685 / 210)}" style="--lh:${h}px" decoding="async">`
    + `<img class="dg-lockup-mark" src="${EMBLEM_URL}" alt="Dhafra Guard" height="${size}" width="${Math.round(size * 0.9)}" decoding="async"></span>`;
  return `<span class="dg-lockup dg-lockup--${tone}">${art}${sub ? `<span class="dg-lockup-text"><span class="dg-tagline">${sub}</span></span>` : ''}</span>`;
}
