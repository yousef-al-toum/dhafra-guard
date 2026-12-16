// Line pictograms for the report categories (24 px grid, drawn with a stroke).
// The field app's tap targets and the beach poster use the same set.
export const CAT_ICON = {
  litter: '<path d="M8 7V5.5A1.5 1.5 0 0 1 9.5 4h5A1.5 1.5 0 0 1 16 5.5V7"/><path d="M4.5 7h15"/><path d="M6 7l1 12.5A1.5 1.5 0 0 0 8.5 21h7a1.5 1.5 0 0 0 1.5-1.5L18 7"/><path d="M10 11v6M14 11v6"/>',
  fishing_gear: '<path d="M3 6h18"/><circle cx="6" cy="6" r="1.4"/><circle cx="12" cy="6" r="1.4"/><circle cx="18" cy="6" r="1.4"/><path d="M4 9l11 11M10 9l10 10M16 9l4 4M20 9 9 20M14 9 4 19M8 9l-4 4"/>',
  hazard: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.3"/>',
  oil_sheen: '<path d="M12 3.5s6 6.6 6 10.8a6 6 0 0 1-12 0C6 10.1 12 3.5 12 3.5z"/><path d="M9.5 15a2.6 2.6 0 0 0 2.5 2.4"/>',
  wildlife: '<ellipse cx="12" cy="13.5" rx="5.5" ry="6"/><circle cx="12" cy="5" r="1.9"/><path d="M12 7.5v1.2M9.2 10.5h5.6M7.4 15h9.2M6.8 10.2 3.8 8.4M17.2 10.2l3-1.8M7.2 17.6l-2.4 2M16.8 17.6l2.4 2"/>',
  other: '<circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/>',
};

/** One category icon as an SVG string. */
export const categoryIcon = (key, { stroke = 1.8 } = {}) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CAT_ICON[key] ?? ''}</svg>`;
