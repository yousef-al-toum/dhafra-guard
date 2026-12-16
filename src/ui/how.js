// "How it works": the end-to-end loop as a diagram, plus what is real and what is scenario.

import { html, raw } from './dom.js';

const STAGES = [
  ['Detect', 'Drones scan the shore on patrol and the on-board AI detects litter, nets, oil sheen and wildlife live, and raises an alert.', '#/aerial'],
  ['Check', 'Only when the AI is unsure (confidence below 0.8). Anyone can also raise, correct or add to a detection.', '#/observations'],
  ['Dispatch', 'Confident detections become cases on their own, with an explained priority, a due time from the tide and a suggested crew.', '#/cases'],
  ['Clean', 'The people on the ground: the crew navigates to the site, works through a checklist and adds the after photo.', 'field.html'],
  ['Verify', 'A drone re-flies the site from the same angle and the AI compares before and after. A person signs off only when it is unclear.', '#/cases/cas_0007'],
  ['Learn', 'Analytics on each step, recurring zones, fleet and sensor health feed the next patrol plan.', '#/analytics'],
];

function diagram() {
  const W = 1080; const H = 250; const bw = 150; const gap = (W - 40 - bw * 6) / 5;
  const x = (i) => 20 + i * (bw + gap);
  const boxes = STAGES.map(([t], i) => `
    <g><rect x="${x(i)}" y="60" width="${bw}" height="74" rx="14" class="hw-box ${i === 1 || i === 3 ? 'human' : ''}"/>
    <text x="${x(i) + bw / 2}" y="92" class="hw-t">${i + 1}. ${t}</text>
    <text x="${x(i) + bw / 2}" y="114" class="hw-s">${['drone AI, live alerts', 'only when unsure', 'automatic case and crew', 'crews on the ground', 'drone re-check, AI compare', 'measures, patterns'][i]}</text></g>`).join('');
  const arrows = STAGES.slice(1).map((_, i) => `<line x1="${x(i) + bw + 4}" y1="97" x2="${x(i + 1) - 6}" y2="97" class="hw-a" marker-end="url(#hwArrow)"/>`).join('');
  const loop = `<path d="M ${x(5) + bw / 2} 134 C ${x(5) + bw / 2} 215, ${x(0) + bw / 2} 215, ${x(0) + bw / 2} 140" class="hw-loop" marker-end="url(#hwArrow)"/>
    <text x="${W / 2}" y="232" class="hw-s">Recurring zones and fleet or sensor alerts plan the next patrol</text>`;
  const human = `<text x="${x(1) + bw / 2}" y="48" class="hw-k">people, if needed</text><text x="${x(3) + bw / 2}" y="48" class="hw-k">people</text>`;
  return raw(`<svg class="hw" viewBox="0 0 ${W} ${H}" role="img" aria-label="The Dhafra Guard loop: detect, check when unsure, dispatch, clean, verify, learn, and back to patrol.">
    <defs><marker id="hwArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" class="hw-head"/></marker></defs>
    ${human}${boxes}${arrows}${loop}</svg>`);
}

export function viewHow() {
  return html`<div class="page-head"><div><div class="eyebrow">Trust</div><h1>How it works</h1>
      <div class="sub">One loop from a sighting to a verified clean coast. People make every decision that changes the coast; software prepares, checks and remembers.</div></div></div>
    <div class="card" style="margin-bottom:14px"><div class="card-b">${diagram()}</div></div>
    <div class="grid-2" style="margin:0 0 14px">
      <figure class="card how-clip"><video src="assets/media/video/crew-pickup-long.mp4" poster="assets/media/video/crew-pickup-long.jpg" muted autoplay loop playsinline></video><figcaption><b>Act</b> A crew bags the litter and loads the pickup (training footage).</figcaption></figure>
      <figure class="card how-clip"><video src="assets/media/video/beach-before-after-long.mp4" poster="assets/media/video/beach-before-after-long.jpg" muted autoplay loop playsinline></video><figcaption><b>Verify</b> The drone re-check from the same angle: litter gone, seaweed left in place (training footage).</figcaption></figure>
    </div>
    <div class="how-grid">${STAGES.map(([t, d, href], i) => html`<a class="card how" href="${href}" ${raw(href.startsWith('field') ? 'target="_blank" rel="noopener"' : '')}><span class="how-n">${i + 1}</span><b>${t}</b><p>${d}</p><span class="how-go">Open</span></a>`)}</div>
    <div class="grid-2">
      <div class="card"><div class="card-h"><h3>Real in this prototype</h3></div><div class="card-b"><ul class="how-list">
        <li>The workflow and its rules: roles, reviews, priorities, due times, options, closures, audit log.</li>
        <li>Shared state across devices through the local service; offline field app.</li>
        <li>Road routing on OpenStreetMap data, geofences, GPS distance on crew photos, photo fingerprints.</li>
        <li>The on-device detector and its measured results (see the model card on Sources).</li>
        <li>Al Mirfa coastline and roads (OpenStreetMap), Sentinel-2 imagery, licensed real photos.</li></ul></div></div>
      <div class="card"><div class="card-h"><h3>Scenario in this prototype</h3></div><div class="card-b"><ul class="how-list">
        <li>Drone footage and stills are generated training footage of places like Al Mirfa.</li>
        <li>People, cases, crews, fleet records and permits are fictional.</li>
        <li>Sensor readings are replayed or simulated, and labelled as such.</li>
        <li>Flights are replays; nothing here controls an aircraft.</li>
        <li>An image never confirms oil: sheens always go to water sampling.</li></ul></div></div>
    </div>`;
}
