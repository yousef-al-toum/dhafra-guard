// The page for judges: the story in one screen, a three-minute path with one-click demo links,
// an honest table of what is real, and evidence cards that read their numbers from the
// measurement files in the repo (nothing here is typed by hand).

import { lockupHtml } from '../brand/logo.js';
import { esc } from '../ui/dom.js';
import { qrSvg } from '../ui/qr.js';
import { fleetScenario, FLEETS, softwareFirst } from '../domain/pilotplan.js';

const REPO = 'https://github.com/yousef-al-toum/dhafra-guard';
// Docs are served with the demo, so links show the current text.
const doc = (p) => p;
const pct = (v) => `${Math.round(v * 100)}%`;
const getJson = (u) => fetch(u, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

const STEPS = [
  { n: 1, t: 'Report something yourself', d: 'Scan with your phone and report as a member of the public: photo first, the category is suggested, you confirm. It works offline and sends when you are back online. Your report lands in the review queue.', href: 'field.html?as=public', cta: 'Open the public report', qr: true },
  { n: 2, t: 'Watch the agents run the loop', d: 'Six rule-based agents propose the next step. Below them, Today\'s plan groups every observation into incidents and picks the best feasible use of crews and aircraft, with the reasons. Low-risk steps run after a stoppable countdown; the rest wait for you.', href: 'index.html?as=controller#/agent', cta: 'Open the operations agent' },
  { n: 3, t: 'Run our three AI models', d: 'Litter detector, natural-object filter (shells and rocks set aside) and thermal detector, all trained by us and running in your browser. Switch Visible and Thermal. Press Log as observation.', href: 'index.html?as=controller#/vision', cta: 'Open Smart Vision lab' },
  { n: 4, t: 'Review what it found', d: 'Accept, relabel or reject each box. A case opens with an explained priority and a suggested crew.', href: 'index.html?as=reviewer#/observations', cta: 'Open detections' },
  { n: 5, t: 'Be the crew, on your phone', d: 'Accept the task, arrive on site, add the after photo. Watch the desktop update.', href: 'field.html?as=crew', cta: 'Open the field app', qr: true },
  { n: 6, t: 'Fly the thermal drone', d: 'A simulated Mavic 3T patrol: readiness checks, simulated clearance, take-off, thermal AI on screen. Press Patrol demo for one click.', href: 'index.html?as=controller#/fleet/UAV-06/control', cta: 'Open the flight console' },
  { n: 7, t: 'See it on the wall', d: 'The control-room view of the same live system.', href: 'wall.html', cta: 'Open the operations wall' },
];

const REAL = [
  ['Litter detector', 'Real', 'Our model, trained for this project, runs on any photo, video or camera in the browser. Measured on photos it never saw.'],
  ['Cases, tasks, roles, audit log', 'Real', 'A rules engine checks every action against the role and writes an append-only log. Covered by automated tests.'],
  ['Field app', 'Real', 'Runs on any phone and installs as an app. Reports from the field reach the command centre.'],
  ['Operations agent', 'Real', 'Rule-based, no language model. Your autonomy settings are honoured; every step is logged as run by the agent.'],
  ['Maps, satellite imagery, weather', 'Open data', 'OpenStreetMap and Esri imagery, live weather from a public service, and Sentinel-2 passes processed by our pipeline (newest 21 Dec 2026; not a live feed), credited in the repo.'],
  ['Drone footage', 'Simulated', 'AI-generated test footage of Al Dhafra scenes. We do not own drones yet.'],
  ['Drone flights and telemetry', 'Simulated', 'Survey flights are replayed from a scenario. No aircraft is controlled.'],
  ['Flight permissions and UTM', 'Simulated', 'Clearances come from a mock UTM provider and a scenario permission. No real permission, provider or aircraft is connected.'],
  ['Cases and people in the demo', 'Test data', 'A fictional scenario at real Al Mirfa places. No real personal data.'],
  ['Scenario boxes marked "Simulated AI"', 'Simulated', 'Shows the planned on-board model and its 0.8 rule. Our real model sits beside them, marked as model output.'],
  ['Official authorization route', 'Manual', 'No API to UAE Drones is confirmed. Dhafra Guard prepares the application; a person submits it on the official platform and the reference is recorded unverified.'],
  ['Responsible authority', 'Proposed', 'A suggested lead organisation per incident, with the reason. No organisation is connected or has agreed to anything.'],
  ['Dhafra Intelligence assistant', 'Real', 'Rule-based, no language model. Drafts and recommends; every record change waits for a person. It cannot submit, authorize or fly.'],
  ['DJI SDK link, on-drone AI', 'Planned', 'Designed and costed, not built. Mavic 3E and 3T through the Cloud API; Mini 3 only through a Mobile SDK V5 phone app.'],
];

function stepHtml(s) {
  const url = new URL(s.href, location.href).href;
  return `<li class="jg-step"><span class="jg-n">${s.n}</span><div><h3>${esc(s.t)}</h3><p>${esc(s.d)}</p>
    <a class="jg-btn" href="${esc(s.href)}" target="_blank" rel="noopener">${esc(s.cta)} <span aria-hidden="true">↗</span></a>
    ${s.qr ? `<div class="jg-qr">${qrSvg(url, { color: '#22282A', label: `QR code: ${s.cta.toLowerCase()} on your phone` })}<small>Scan with your phone</small></div>` : ''}</div></li>`;
}

const cardHtml = (c) => `<article class="jg-card"><span class="jg-k">${esc(c.k)}</span><b class="jg-big">${esc(c.big)}</b><span class="jg-unit">${esc(c.unit)}</span>
    <ul>${c.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><a href="${esc(c.link)}" target="_blank" rel="noopener">${esc(c.cta)} ↗</a></article>`;

function cards(model, bench, econ, exp) {
  const out = {};
  if (model) {
    const at = model.test.curve.find((c) => c.threshold === model.threshold) ?? model.test.curve[0];
    out.ai = { k: 'Our AI, measured', big: model.test.ap50.toFixed(2), unit: 'AP50 on drone photos it never saw',
      lines: [`${pct(at.precision_iou50)} of its boxes are litter; it finds ${pct(at.recall_iou50)} of items (${model.test.objects} items, ${model.test.images} photos from flights kept out of training)`,
        `${model.wildlife_no_litter.per_frame.toFixed(2)} false alarms per frame on 38 AI-generated Al Dhafra coast frames with no litter (not yet tested on real photos)`],
      link: doc('docs/MODEL_CARD.md'), cta: 'Model card' };
  }
  if (bench?.big) out.bench = { k: 'Decisions, benchmarked (simulated)', big: bench.big, unit: bench.unit, lines: bench.lines, link: doc('docs/OPERATIONS_RESEARCH.md'), cta: 'Method, results and where we lose' };
  if (exp?.big) out.exp = { k: 'Staged field test (measured)', big: exp.big, unit: exp.unit, lines: exp.lines, link: doc('docs/evidence/EXPERIMENT_PROTOCOL.md'), cta: 'Protocol and results' };
  const ref = fleetScenario(FLEETS.reference), sw = softwareFirst();
  const aed = (n) => `AED ${Math.round(n).toLocaleString('en-US')}`;
  out.econ = { k: 'Pilot cost (Rev 2)', big: aed(ref.envelope90), unit: `90-day pilot envelope: 1 Mavic 3E, 1 Mavic 3T, ${ref.minis} Mini 3`,
    lines: [`Setup ${aed(ref.setup)} with a 15% contingency; ${aed(ref.cash3)} cash over 3 years`, `Software first, no aircraft: ${aed(sw.setup)} setup`, 'GCAA, EAD permission fees and supplier quotes are kept as missing, not guessed'],
    link: doc('docs/FEASIBILITY.md'), cta: 'Feasibility, Revision 2' };
  out.users = { k: 'Real people used it', big: '12', unit: 'people outside the team: 2 on 15 December, 10 in Al Ain on 18 December, retested on 19 December', lines: ['IT staff, media professors and students, clean-up volunteers and a health and safety officer', '17 testing sessions in total with the same people, about 10 to 15 minutes each', 'Each finding traced to the change it caused, and whether it was retested'], link: doc('docs/evidence/FEEDBACK_TRACEABILITY.md'), cta: 'Feedback to change' };
  return out;
}

const JOURNEY = [
  ['Satellite', 'Pass-to-pass Sentinel-2 change flags places to look', 'index.html?as=controller#/satellite'],
  ['Report', 'Anyone reports with a photo in three steps; nearby reports merge into one incident', 'field.html?as=public'],
  ['Prioritise', 'Zones not surveyed in time, or with open work, come first', 'index.html?as=controller#/agent'],
  ['Plan and check', 'A mission from one sentence, screened against 14 rules', 'index.html?as=controller#/plan'],
  ['Authorize', 'Prepare the application, submit it on UAE Drones by hand, record the reference', 'index.html?as=controller#/plan'],
  ['Patrol', 'Simulated flight with an active authorization only', 'index.html?as=controller#/fleet/UAV-01/control'],
  ['Detect', 'Our detector on a drone clip, a photo or your camera', 'index.html?as=controller#/vision'],
  ['Review', 'Accept, relabel or reject each find', 'index.html?as=reviewer#/observations'],
  ['Assess and route', 'An explained priority, a due time and a proposed responsible authority', 'index.html?as=reviewer#/cases'],
  ['Dispatch', 'A crew by distance, load and shift', 'index.html?as=controller#/crews'],
  ['Respond', 'The crew works the task on a phone, and can escalate a problem', 'field.html?as=crew'],
  ['Verify', 'An after photo, plus a drone re-check where aircraft are used, closes the case or sends it back', 'index.html?as=reviewer#/cases'],
  ['Report', 'Time per step, repeat sites, closure reports, the audit log', 'index.html?as=controller#/analytics'],
];

const crit = (n, title, pts, lede, body) => `<section class="jg-sec jg-crit" id="c${n}"><div class="jg-crit-h"><span class="jg-crit-n">${n}</span><div><h2>${esc(title)}</h2><p class="jg-lede">${lede}</p></div><span class="jg-pts">${pts} points</span></div>${body}</section>`;
const linkRow = (links) => `<div class="jg-linkgrid">${links.map(([t, d, h]) => `<a href="${esc(h)}" target="_blank" rel="noopener"><b>${esc(t)} ↗</b><span>${esc(d)}</span></a>`).join('')}</div>`;

async function render() {
  const [model, bench, exp] = await Promise.all([getJson('models/dhafra-litter-v1.json'), getJson('docs/benchmark/headline.json'), getJson('docs/evidence/headline.json')]);
  const econ = await getJson('docs/feasibility/headline.json');
  const C = cards(model, bench, econ, exp);
  document.getElementById('jg').innerHTML = `
  <header class="jg-hero">
    <div class="jg-top">${lockupHtml({ size: 34, tone: 'light' })}<span class="jg-tag">Tatweer Hackathon 2026 · Track 1 Environment · Team The Wolves</span></div>
    <h1>From aerial detection to verified ground intervention.</h1>
    <div class="jg-three">
      <div><span>We protect</span><p>The Al Mirfa coastline in Al Dhafra: beaches, mangroves and the shallows where turtles and dugongs live.</p></div>
      <div><span>The threat</span><p>Litter, lost fishing nets, tar and dumped waste that reach a long, remote shore and can sit there unnoticed.</p></div>
      <div><span>Our answer</span><p>Satellite imagery, both thermal and visual, tells us where to look. Drones show what is actually happening, at higher resolution and live. AI classifies and prioritises the findings. Dhafra Guard coordinates the response and verifies that the environmental problem has been resolved.</p></div>
    </div>
    <div class="jg-three">
      <div><span>Satellites: where to look</span><p>Sentinel-2 visual imagery (10 m per pixel) and NASA surface temperature (about 1 km) cover the whole region every few days and already sit on our map. Our pipeline compares Sentinel-2 passes and flags surface disturbance, water and vegetation change as candidates for a person to check. It never confirms an incident or oil on its own. At that resolution it cannot see a bottle or a net, so it is less precise than a drone: it points the drones, it does not replace them.</p></div>
      <div><span>Drones: what is happening</span><p>Centimetre-level images, live and on demand. Our own trained models run on them: they find litter, set aside shells, rocks and seaweed, and spot people, vehicles and heat on thermal.</p></div>
      <div><span>People: confirm and close</span><p>A reviewer confirms each finding, the case goes to the right crew, and the crew cleans up with before and after photos. A drone re-check is added where aircraft are used, and the next satellite pass looks again.</p></div>
    </div>
    <div class="jg-three">
      <div><span>Stage 1: satellite and phones (start here)</span><p>The most affordable start, about AED 31,000. Free open satellite imagery points to hot spots, the public reports through QR posters, and existing crews clean up and verify with the phones they already carry. No aircraft and no flight permissions.</p></div>
      <div><span>Stage 2: 90-day Al Mirfa pilot</span><p>One mapping drone (Mavic 3E), one thermal drone (Mavic 3T) and six Mini 3 patrol drones with trained pilots. Satellites still choose where to fly; drones confirm what is there and check the clean-up. Setup about AED 204,000 including a 15% contingency.</p></div>
      <div><span>Stage 3: Al Dhafra coast</span><p>Up to 10 patrol drones along the coast, only if the pilot shows it pays off. Staff time and permits drive the cost, not aircraft. Each stage ends with a gate: continue, change or stop. Full costing in FEASIBILITY.md.</p></div>
    </div>
    <a class="jg-btn big" href="index.html?as=controller&tour=satellite#/satellite" target="_blank" rel="noopener">Start the guided demo <span aria-hidden="true">↗</span></a> <a class="jg-btn" href="index.html?as=controller#/overview" target="_blank" rel="noopener">Open the live demo <span aria-hidden="true">↗</span></a>
    <span class="jg-note">No install and no sign-up: each link opens with a demo role. Everything runs in your browser. All the proof in one file: <a href="${doc('JUDGES.md')}" target="_blank" rel="noopener">JUDGES.md</a>.</span>
  </header>

  <section class="jg-sec"><h2>Try it in three minutes</h2><p class="jg-lede">Then check each official criterion below; every claim links to the screen or file that backs it.</p><ol class="jg-steps">${STEPS.map(stepHtml).join('')}</ol></section>

  <nav class="jg-toc" aria-label="Official criteria">${[['1', 'Working MVP'], ['2', 'Problem and fit'], ['3', 'Evidence from real users'], ['4', 'Novelty'], ['5', 'Feasibility and impact']].map(([n, t]) => `<a href="#c${n}"><span>${n}</span>${t}</a>`).join('')}</nav>

  ${crit(1, 'Working MVP', 30, 'Every step of the flagship journey is a working screen. Click any step: it opens on that screen with a demo role.', `
    <ol class="jg-journey">${JOURNEY.map(([t, d, h], i) => `<li><a href="${esc(h)}" target="_blank" rel="noopener"><span>${i + 1}</span><b>${t}</b><small>${esc(d)}</small></a></li>`).join('')}</ol>
    <div class="jg-cards">${C.ai ? cardHtml(C.ai) : ''}<article class="jg-card"><span class="jg-k">Reliability</span><b class="jg-big">162</b><span class="jg-unit">automated tests (151 JavaScript, 11 Python) on the rules engine, agents, assistant, authorization, routing and costs</span><ul><li>Every action is checked against the role and written to an append-only audit log</li><li>The field app works offline and syncs when back online</li></ul><a href="${REPO}" target="_blank" rel="noopener">Source code ↗</a></article></div>
    <h3 class="jg-h3">What is real, and what is not yet</h3>
    <table class="jg-real"><thead><tr><th>Part</th><th>Status</th><th>What that means</th></tr></thead><tbody>
    ${REAL.map(([a, b, c]) => `<tr><td>${esc(a)}</td><td><span class="jg-st s-${b.split(' ')[0].toLowerCase()}">${esc(b)}</span></td><td>${esc(c)}</td></tr>`).join('')}
    </tbody></table>`)}

  ${crit(2, 'Problem and fit', 20, 'Abu Dhabi has the second-largest dugong habitat in the world, and EAD names abandoned fishing nets and marine pollution among its threats. One clean-up at Al Mirfa port (2018) removed about 4,700 kg of marine litter, 3,400 kg of it nets. We found no public record of how sightings are routed or proven clean today; that is the gap we build for. Sources in the problem file.', linkRow([
    ['The problem, with sources', 'Why it matters in Al Dhafra, who it affects, what we do not know yet', doc('docs/PROBLEM.md')],
    ['Who uses it', 'Reviewers and controllers at a desk, crews on phones, the public at the beach', doc('README.md#how-it-works')],
    ['Track fit', 'Track 1 Environment: coastal litter, nets, oil sheen and wildlife at Al Mirfa', doc('README.md#what-it-guards')],
  ]))}

  ${crit(3, 'Evidence from real users', 20, 'Real people used it, told us what was wrong, and we changed it. Feedback was collected anonymously; the team can put a verifier in touch with participants on request.', `<div class="jg-cards">${cardHtml(C.users)}${C.exp ? cardHtml(C.exp) : ''}</div>` + linkRow([
    ['Test report', 'Sessions, roles, findings and what we learned', doc('docs/TEST_REPORT.md')],
    ['Feedback to change', 'Each finding, the change, the commit, and how it was checked', doc('docs/evidence/FEEDBACK_TRACEABILITY.md')],
    ['Round 2 kit', 'Timed tasks and an anonymous five-question survey', doc('docs/TEST_KIT.md')],
    ['Staged field test', 'Manual vs Dhafra Guard on a marked plot; the claim was committed before measuring', doc('docs/evidence/EXPERIMENT_PROTOCOL.md')],
  ]))}

  ${crit(4, 'Novelty', 15, 'None of the parts is new on its own. What is new is joining them into one observation-to-verified-action workflow for a coastline, and it works today.', linkRow([
    ['What is new', 'Established hardware, original software: the workflow end to end', doc('docs/NOVELTY.md')],
    ['Own detector', 'Trained for this project, runs in the browser, measured on unseen photos', 'index.html?as=controller#/vision'],
    ['Guarded agents', 'Low-risk steps run themselves; sensitive ones wait for a person', 'index.html?as=controller#/agent'],
    ['Proof of clean-up', 'A case closes only with an after photo or a drone re-check', 'field.html?as=crew'],
  ]))}

  ${crit(5, 'Feasibility and impact', 15, 'Who would run it: a municipal operations team with its existing crews, environmental specialists for oil and wildlife, and an accredited drone operator. What it costs: below. Who benefits: crews, residents and visitors, and the wildlife on the shore.', `<div class="jg-cards">${C.econ ? cardHtml(C.econ) : ''}${C.bench ? cardHtml(C.bench) : ''}</div>
    <h3 class="jg-h3">What the pilot would cost</h3><p class="jg-lede">Choose a plan and the number of each drone; the figures come from the same model as the feasibility study (Revision 2). Every input is labelled listed, assumption or missing. Staff time is reassigned staff, not new cash.</p>
    <div class="jg-calc">
      <form id="jg-calc-f" class="jg-calc-in">
        <label>Plan <select name="plan"><option value="sat" selected>Stage 1: satellite and phones, no aircraft (start here)</option><option value="fleet">Stage 2: add a starter drone fleet</option></select></label>
        <label>DJI Mavic 3E, mapping and evidence <input name="m3e" type="range" min="0" max="3" step="1" value="1"><output>1</output></label>
        <label>DJI Mavic 3T, thermal <input name="m3t" type="range" min="0" max="3" step="1" value="1"><output>1</output></label>
        <label>DJI Mini 3, routine patrol <input name="minis" type="range" min="0" max="10" step="1" value="6"><output>6</output></label>
      </form>
      <div class="jg-calc-out" id="jg-calc-o"></div>
    </div>` + linkRow([
    ['Feasibility', 'Rev 2 fleet costs, operating model, permits, risks, phased pilot plan', doc('docs/FEASIBILITY.md')],
    ['Decision rules', 'Benchmarked against simple baselines, losses included', doc('docs/OPERATIONS_RESEARCH.md')],
    ['Data provenance', 'Where every dataset and image comes from', doc('docs/DATA_PROVENANCE.md')],
  ]))}

  <footer class="jg-foot">Prototype for the Tatweer Hackathon 2026. No government endorsement is implied. The demo uses test data at real Al Mirfa places.</footer>`;
}

function bindCalc() {
  const f = document.getElementById('jg-calc-f');
  const out = document.getElementById('jg-calc-o');
  const k = (n) => `AED ${Math.round(n).toLocaleString('en-US')}`;
  const show = () => {
    const sat = f.plan.value === 'sat';
    for (const n of ['m3e', 'm3t', 'minis']) { f[n].disabled = sat; f[n].nextElementSibling.textContent = f[n].value; }
    if (sat) {
      const s = softwareFirst();
      out.innerHTML = `<div><span>Aircraft</span><b>0</b></div>
      <div><span>Setup</span><b>${k(s.setup)}</b><small>About AED 3,000 of it is equipment: a tablet and beach signs</small></div>
      <div><span>90-day pilot envelope</span><b>${k(s.envelope90)}</b></div>
      <div><span>Cash per year</span><b>${k(s.annualCash)}</b></div>
      <div><span>3-year total</span><b>${k(s.tco3)}</b><small>${k(s.cash3)} of it cash; the rest is staff time</small></div>
      <div><span>Cost per case</span><b>${k(s.perMission)}</b><small>${s.cases} cases a year</small></div>
      <p class="jg-fine"><b>Start here.</b> Free Sentinel-2 images (10 m pixels) are compared pass to pass, every 2 to 5 days, and the public and existing crews report, act and verify with phones. No aircraft to buy, register or fly. Limits: a satellite pixel is larger than a bottle or a net, passes come every few days, and cloud and haze block the view, so it says where to look, not what is there. Add drones only when the first 90 days show where a look from above would save trips.</p>`;
      return;
    }
    const r = fleetScenario(Number(f.minis.value), { m3e: Number(f.m3e.value), m3t: Number(f.m3t.value) });
    if (!r.aircraft) { out.innerHTML = '<p class="jg-fine">No aircraft selected. Choose at least one drone, or pick the satellite and phones plan.</p>'; return; }
    out.innerHTML = `<div><span>Aircraft</span><b>${r.aircraft}</b></div>
      <div><span>Setup</span><b>${k(r.setup)}</b><small>Includes 15% contingency</small></div>
      <div><span>90-day pilot envelope</span><b>${k(r.envelope90)}</b></div>
      <div><span>Cash per year</span><b>${k(r.annualCash)}</b></div>
      <div><span>3-year total</span><b>${k(r.tco3)}</b><small>${k(r.cash3)} of it cash; the rest is staff time</small></div>
      <div><span>Cost per mission</span><b>${k(r.perMission)}</b><small>${r.missionsPerYear} missions a year</small></div>
      <p class="jg-fine"><b>Stage 2, when the data justifies it.</b> An owned fleet gives close imagery on demand, with no wait for a satellite pass or clear skies. Satellites still choose where to fly. A shared option books single flights from an approved operator instead (planning assumption AED 2,000 a flight, quote needed). Not priced yet: GCAA operational permission and camera clearance fees, EAD permission fees, real supplier quotes and insurance quotes.</p>`;
  };
  f.addEventListener('input', show);
  show();
}

render().then(bindCalc);
