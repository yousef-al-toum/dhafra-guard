// Audience mode for the operations wall (wall.html?audience=1, or press A).
// A large code invites the room to report from their phones. Each public report
// that arrives is counted, named in a short line and pulsed on the map.
// Moderation: the wall shows category, zone and time only. Audience photos and
// notes never appear here; they wait for a reviewer in the command centre.
import { qrSvg } from '../ui/qr.js';
import { categoryIcon } from '../brand/category-icons.js';
import { REPORT_CATEGORIES } from '../domain/store.js';
import { esc } from '../ui/dom.js';

const SINCE_KEY = 'dhafra-guard.audience-since';
const SHORT = { litter: 'Litter', fishing_gear: 'Lost net', hazard: 'Hazard', oil_sheen: 'Oil sheen', wildlife: 'Injured animal', other: 'Report' };

export function createAudience({ host, map, getState }) {
  const params = new URLSearchParams(location.search);
  let on = params.get('audience') === '1';
  let since = Number(sessionStorage.getItem(SINCE_KEY)) || 0;
  let seen = null; // report ids already announced
  let shownCount = null;
  const el = document.createElement('aside');
  el.className = 'aud';
  el.setAttribute('aria-live', 'polite');
  el.hidden = true;
  host.appendChild(el);

  const reportLink = (zoneId) => {
    const u = new URL('field.html', location.href);
    u.searchParams.set('at', zoneId);
    u.searchParams.set('stage', '1');
    return u.href;
  };
  const fromAudience = (s) => s.observations.filter((o) => o.reportedById === 'usr_public' && Date.parse(o.ingestedAt) >= since);

  function start() {
    if (!since) { since = Date.now(); sessionStorage.setItem(SINCE_KEY, String(since)); }
  }

  function draw(s) {
    el.hidden = !on;
    document.body.classList.toggle('is-audience', on);
    if (!on) return;
    const zoneId = s.zones.some((z) => z.id === params.get('zone')) ? params.get('zone') : s.zones[0].id;
    const count = fromAudience(s).length;
    if (!el.firstChild) {
      el.innerHTML = `
        <div class="aud-qr">${qrSvg(reportLink(zoneId), { color: '#0E1A1F', label: 'QR code: send a report from your phone' })}</div>
        <div class="aud-txt">
          <p class="aud-cta">Scan. Tap what you saw. Send.</p>
          <p class="aud-sub">Then watch it land here.</p>
          <p class="aud-count"><b data-count>${count}</b><span>report${count === 1 ? '' : 's'} from the room</span></p>
          <ul class="aud-feed" data-feed></ul>
        </div>`;
    }
    const b = el.querySelector('[data-count]');
    if (shownCount !== null && count > shownCount) { b.classList.remove('roll'); void b.offsetWidth; b.classList.add('roll'); }
    b.textContent = String(count);
    b.nextElementSibling.textContent = `report${count === 1 ? '' : 's'} from the room`;
    shownCount = count;
  }

  function announce(s) {
    const list = fromAudience(s);
    if (seen === null) { seen = new Set(list.map((o) => o.id)); return; }
    for (const o of list) {
      if (seen.has(o.id)) continue;
      seen.add(o.id);
      if (!on) continue;
      const zone = s.zones.find((z) => z.id === o.zoneId);
      const li = document.createElement('li');
      li.innerHTML = `<span class="aud-ic">${categoryIcon(o.category, { stroke: 1.7 })}</span><span><b>New report · ${esc(SHORT[o.category] ?? REPORT_CATEGORIES[o.category]?.label ?? 'Report')}</b><em>${esc(zone?.name ?? '')} · just now</em></span>`;
      const feed = el.querySelector('[data-feed]');
      feed.prepend(li);
      while (feed.children.length > 3) feed.lastChild.remove();
      if (o.location?.coordinates) map.pulse(o.location.coordinates);
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'a' || e.ctrlKey || e.metaKey || e.altKey || /input|select|textarea/i.test(e.target.tagName)) return;
    on = !on;
    if (on) start();
    const u = new URL(location.href);
    if (on) u.searchParams.set('audience', '1'); else u.searchParams.delete('audience');
    history.replaceState(null, '', u);
    const s = getState();
    if (s) { draw(s); announce(s); }
  });
  if (on) start();

  return {
    update(s) { draw(s); announce(s); },
  };
}
