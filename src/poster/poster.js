// Printable beach and campsite poster. One scan opens the public report in the
// field app with this zone already filled in (field.html?at=<zone>).
import { fixture } from '../../data/fixtures/al-mirfa.js';
import { qrSvg } from '../ui/qr.js';
import { categoryIcon } from '../brand/category-icons.js';
import { lockupHtml } from '../brand/logo.js';
import { esc } from '../ui/dom.js';

const $ = (sel) => document.querySelector(sel);
const params = new URLSearchParams(location.search);
const zones = fixture.zones;
const CATS = [['litter', 'Litter'], ['fishing_gear', 'Lost net'], ['oil_sheen', 'Oil sheen'], ['wildlife', 'Injured animal']];
const STEPS = [['Scan', 'Your camera opens the report.'], ['Tap what you saw', 'Add a photo if you can.'], ['Send', 'No name needed.']];

const zoneSel = $('#zone');
zoneSel.innerHTML = zones.map((z) => `<option value="${z.id}">${esc(z.name)}</option>`).join('');
zoneSel.value = zones.some((z) => z.id === params.get('zone')) ? params.get('zone') : zones[0].id;
$('#format').value = params.get('format') === 'a5' ? 'a5' : 'a4';
$('#stage').checked = params.get('stage') === '1';
// Printed codes must open on any phone: never a local address.
const PUBLIC_APP = 'https://abood.media/tatweer/demo/field.html';
const isLocal = (href) => { try { return /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(new URL(href).hostname) || new URL(href).protocol === 'file:'; } catch { return true; } };
const here = new URL('field.html', location.href).href;
$('#base').value = params.get('base') ?? (isLocal(here) ? PUBLIC_APP : here);

function reportLink() {
  const u = new URL($('#base').value || 'field.html', location.href);
  u.searchParams.set('at', zoneSel.value);
  if ($('#stage').checked) u.searchParams.set('stage', '1');
  return u.href;
}
// The typed fallback: the app address only. The zone can be picked in the form.
const shortLink = (href) => { const u = new URL(href); return `${u.host.replace(/^www\./, '')}${u.pathname}`; };

function face({ zone, link, withSteps = true, withHead = true, back = false }) {
  const qr = qrSvg(link, { color: '#22282A', label: `QR code: report from ${zone.name}` });
  return `
    <header class="pp-top">${lockupHtml({ size: 30 })}<span class="pp-zone-tag">${esc(zone.name)}</span></header>
    ${back ? '<h1 class="pp-head">Saw something? <span>Scan it.</span></h1>' : ''}
    ${withHead ? `<h1 class="pp-head"><span class="pp-keep">Saw something</span> <span class="pp-keep">on the shore?</span> <span class="pp-teal">Scan it.</span></h1>
    <p class="pp-sub">Report litter, a lost net, an oil sheen or an injured animal. It goes straight to the team that handles it.</p>` : ''}
    <ul class="pp-cats" aria-label="What you can report">${CATS.map(([k, l]) => `<li><span class="pp-cat-ic">${categoryIcon(k, { stroke: 1.6 })}</span>${l}</li>`).join('')}</ul>
    <div class="pp-qr-block">
      <div class="pp-qr">${qr}</div>
      <p class="pp-qr-zone">Zone: <b>${esc(zone.name)}</b></p>
      <p class="pp-qr-url">Or open ${esc(shortLink(link))}</p>
    </div>
    ${withSteps ? `<ol class="pp-steps">${STEPS.map(([t, d], i) => `<li><i>${i + 1}</i><b>${t}</b><span>${d}</span></li>`).join('')}</ol>` : ''}
    <p class="pp-trust">No app. No sign-in. Your location is used for this report only.</p>
    ${$('#stage').checked ? '<span class="pp-demo-tag">Demo day</span>' : ''}`;
}

function render() {
  const zone = zones.find((z) => z.id === zoneSel.value);
  const link = reportLink();
  const a5 = $('#format').value === 'a5';
  document.body.dataset.format = a5 ? 'a5' : 'a4';
  $('#sheet').innerHTML = a5
    ? `<section class="pp-face pp-a5">${face({ zone, link, withSteps: false })}</section>
       <section class="pp-face pp-a5 pp-back">${face({ zone, link, withHead: false, back: true })}</section>`
    : `<section class="pp-face pp-a4">${face({ zone, link })}</section>`;
  const q = new URLSearchParams({ zone: zone.id, format: a5 ? 'a5' : 'a4', ...($('#stage').checked ? { stage: '1' } : {}) });
  history.replaceState(null, '', `?${q}`);
  document.title = `Beach poster · ${zone.name} · Dhafra Guard`;
}

$('#controls').addEventListener('input', render);
$('#controls').addEventListener('submit', (e) => e.preventDefault());
$('#print').addEventListener('click', () => {
  if (isLocal(reportLink())) { alert('This code points to a local address, so phones cannot open it. Set "Link to" to the public app address first.'); return; }
  window.print();
});
window.addEventListener('beforeprint', () => { if (isLocal(reportLink())) document.body.classList.add('pp-blocked'); });
window.addEventListener('afterprint', () => document.body.classList.remove('pp-blocked'));
render();
