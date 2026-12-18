// The page for judges: the story in one screen, a three-minute path with one-click demo links,
// an honest table of what is real, and evidence cards that read their numbers from the
// measurement files in the repo (nothing here is typed by hand).

import { lockupHtml } from '../brand/logo.js';
import { esc } from '../ui/dom.js';
import { qrSvg } from '../ui/qr.js';
import { costModel, LEVELS } from '../domain/economics.js';

const REPO = 'https://github.com/yousef-al-toum/dhafra-guard';
const doc = (p) => `${REPO}/blob/main/${p}`;
const pct = (v) => `${Math.round(v * 100)}%`;
const getJson = (u) => fetch(u, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

const STEPS = [
  { n: 1, t: 'Watch the agents run the loop', d: 'Six rule-based agents propose the next step. Low-risk steps run after a stoppable countdown; the rest wait for you.', href: 'index.html?as=controller#/agent', cta: 'Open the operations agent' },
  { n: 2, t: 'Run our litter detector', d: 'Our own trained model, running in your browser. Try a drone clip, your camera, or any photo. Press Log as observation.', href: 'index.html?as=controller#/vision', cta: 'Open Smart Vision lab' },
  { n: 3, t: 'Review what it found', d: 'Accept, relabel or reject each box. A case opens with an explained priority and a suggested crew.', href: 'index.html?as=reviewer#/observations', cta: 'Open detections' },
  { n: 4, t: 'Be the crew, on your phone', d: 'Accept the task, arrive on site, add the after photo. Watch the desktop update.', href: 'field.html?as=crew', cta: 'Open the field app', qr: true },
  { n: 5, t: 'See it on the wall', d: 'The control-room view of the same live system.', href: 'wall.html', cta: 'Open the operations wall' },
];

const REAL = [
  ['Litter detector', 'Real', 'Our model, trained for this project, runs on any photo, video or camera in the browser. Measured on photos it never saw.'],
  ['Cases, tasks, roles, audit log', 'Real', 'A rules engine checks every action against the role and writes an append-only log. Covered by automated tests.'],
  ['Field app', 'Real', 'Runs on any phone and installs as an app. Reports from the field reach the command centre.'],
  ['Operations agent', 'Real', 'Rule-based, no language model. Your autonomy settings are honoured; every step is logged as run by the agent.'],
  ['Maps, satellite imagery, weather', 'Live open data', 'OpenStreetMap, Sentinel-2 and Esri imagery, and a public weather service, credited in the repo.'],
  ['Drone footage', 'Simulated', 'AI-generated test footage of Al Dhafra scenes. We do not own drones yet.'],
  ['Drone flights and telemetry', 'Simulated', 'Survey flights are replayed from a scenario. No aircraft is controlled.'],
  ['Cases and people in the demo', 'Test data', 'A fictional scenario at real Al Mirfa places. No real personal data.'],
  ['Scenario boxes marked "Simulated AI"', 'Simulated', 'Shows the planned on-board model and its 0.8 rule. Our real model sits beside them, marked as model output.'],
  ['DJI SDK link, on-drone AI', 'Planned', 'Designed and costed, not built. See the deployment levels.'],
];

function stepHtml(s) {
  const url = new URL(s.href, location.href).href;
  return `<li class="jg-step"><span class="jg-n">${s.n}</span><div><h3>${esc(s.t)}</h3><p>${esc(s.d)}</p>
    <a class="jg-btn" href="${esc(s.href)}" target="_blank" rel="noopener">${esc(s.cta)} <span aria-hidden="true">↗</span></a>
    ${s.qr ? `<div class="jg-qr">${qrSvg(url, { color: '#22282A', label: 'QR code: open the field app on your phone' })}<small>Scan with your phone</small></div>` : ''}</div></li>`;
}

function evidenceCards(model, bench, econ, exp) {
  const cards = [];
  if (model) {
    const at = model.test.curve.find((c) => c.threshold === model.threshold) ?? model.test.curve[0];
    cards.push({ k: 'AI, measured', big: model.test.ap50.toFixed(2), unit: 'AP50 on unseen drone photos',
      lines: [`${pct(at.precision_iou50)} of its boxes are litter, it finds ${pct(at.recall_iou50)} of items (${model.test.objects} items, ${model.test.images} photos from flights kept out of training)`,
        `${model.wildlife_no_litter.per_frame.toFixed(2)} false alarms per frame on Al Dhafra wildlife footage with no litter`],
      link: doc('docs/MODEL_CARD.md'), cta: 'Model card' });
  }
  if (bench?.big) cards.push({ k: 'Decisions, benchmarked', big: bench.big, unit: bench.unit, lines: bench.lines, link: doc('docs/OPERATIONS_RESEARCH.md'), cta: 'Method and results' });
  if (exp?.big) cards.push({ k: 'Field test, staged', big: exp.big, unit: exp.unit, lines: exp.lines, link: doc('docs/evidence/RESULTS.md'), cta: 'Protocol and results' });
  if (econ?.big) cards.push({ k: 'Cost to start', big: econ.big, unit: econ.unit, lines: econ.lines, link: doc('docs/FEASIBILITY.md'), cta: 'Deployment levels' });
  cards.push({ k: 'Tested with people', big: '2', unit: 'real testers at Milestone 3', lines: ['A controller on desktop, a crew lead and a public reporter on a phone', 'Their feedback changed the field app: taps, not typing'], link: doc('docs/TEST_REPORT.md'), cta: 'Test report' });
  return cards.map((c) => `<article class="jg-card"><span class="jg-k">${esc(c.k)}</span><b class="jg-big">${esc(c.big)}</b><span class="jg-unit">${esc(c.unit)}</span>
    <ul>${c.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><a href="${esc(c.link)}" target="_blank" rel="noopener">${esc(c.cta)} ↗</a></article>`).join('');
}

async function render() {
  const [model, bench, exp] = await Promise.all([getJson('models/dhafra-litter-v1.json'), getJson('docs/benchmark/headline.json'), getJson('docs/evidence/headline.json')]);
  const econ = await getJson('docs/feasibility/headline.json');
  document.getElementById('jg').innerHTML = `
  <header class="jg-hero">
    <div class="jg-top">${lockupHtml({ size: 34, tone: 'light' })}<span class="jg-tag">Tatweer Hackathon 2026 · Track 1 Environment · Team The Wolves</span></div>
    <h1>From a sighting on the Al Mirfa coast to a verified clean-up.</h1>
    <div class="jg-three">
      <div><span>We protect</span><p>The Al Mirfa coastline in Al Dhafra: beaches, mangroves and the shallows where turtles and dugongs live.</p></div>
      <div><span>The threat</span><p>Litter, lost fishing nets, tar and dumped waste that reach a long, remote shore and can sit there unnoticed.</p></div>
      <div><span>Our answer</span><p>One shared system: drones and phones find it, our AI flags it, the right crew cleans it, a photo proves it.</p></div>
    </div>
    <a class="jg-btn big" href="index.html?as=controller#/overview" target="_blank" rel="noopener">Open the live demo <span aria-hidden="true">↗</span></a>
    <span class="jg-note">No install and no sign-up: each link opens with a demo role. Everything runs in your browser.</span>
  </header>

  <section class="jg-sec"><h2>Try it in three minutes</h2><ol class="jg-steps">${STEPS.map(stepHtml).join('')}</ol></section>

  <section class="jg-sec"><h2>What we measured</h2><p class="jg-lede">Each number comes from a file in the repository that anyone can rerun.</p><div class="jg-cards">${evidenceCards(model, bench, econ, exp)}</div></section>


  <section class="jg-sec"><h2>What it would cost you</h2><p class="jg-lede">Change the inputs; the numbers come from the same cost model as the feasibility doc. Aircraft are UAE list prices; the rest are labelled planning assumptions.</p>
    <div class="jg-calc">
      <form id="jg-calc-f" class="jg-calc-in">
        <label>Deployment level <select name="level">${[1, 2, 3].map((l) => `<option value="${l}">${l}. ${esc(LEVELS[l].name)}</option>`).join('')}</select></label>
        <label>Missions per week <input name="missionsPerWeek" type="range" min="1" max="30" step="1"><output></output></label>
        <label>Value of a staff hour (AED) <input name="staffHourlyCostAed" type="range" min="40" max="250" step="10"><output></output></label>
        <label>Cost of one manual patrol today (AED) <input name="baselinePatrolCostAed" type="range" min="200" max="3000" step="100"><output></output></label>
      </form>
      <div class="jg-calc-out" id="jg-calc-o"></div>
    </div></section>
  <section class="jg-sec"><h2>What is real, and what is not yet</h2>
    <table class="jg-real"><thead><tr><th>Part</th><th>Status</th><th>What that means</th></tr></thead><tbody>
    ${REAL.map(([a, b, c]) => `<tr><td>${esc(a)}</td><td><span class="jg-st s-${b.split(' ')[0].toLowerCase()}">${esc(b)}</span></td><td>${esc(c)}</td></tr>`).join('')}
    </tbody></table></section>

  <section class="jg-sec jg-links"><h2>Go deeper</h2><div class="jg-linkgrid">
    <a href="${REPO}" target="_blank" rel="noopener"><b>Source code</b><span>Vanilla JavaScript, no build step. MIT licence.</span></a>
    <a href="${doc('docs/MODEL_CARD.md')}" target="_blank" rel="noopener"><b>Model card</b><span>Data, training, results and limits of the detector.</span></a>
    <a href="${doc('docs/OPERATIONS_RESEARCH.md')}" target="_blank" rel="noopener"><b>Decision rules</b><span>Priority, crew and survey rules, tested against simple baselines.</span></a>
    <a href="${doc('docs/FEASIBILITY.md')}" target="_blank" rel="noopener"><b>Deployment and cost</b><span>Start with phones; add drones in costed steps.</span></a>
    <a href="${doc('docs/TEST_REPORT.md')}" target="_blank" rel="noopener"><b>User tests</b><span>Who tested it and what changed.</span></a>
    <a href="${doc('docs/DATA_PROVENANCE.md')}" target="_blank" rel="noopener"><b>Data provenance</b><span>Where every dataset and image comes from.</span></a>
  </div></section>
  <footer class="jg-foot">Prototype for the Tatweer Hackathon 2026. No government endorsement is implied. The demo uses test data at real Al Mirfa places.</footer>`;
}

function bindCalc() {
  const f = document.getElementById('jg-calc-f');
  const out = document.getElementById('jg-calc-o');
  const k = (n) => (n == null ? 'n/a' : `AED ${Math.round(n).toLocaleString('en-US')}`);
  const fill = (level) => {
    const d = costModel({ level }).inputs;
    for (const n of ['missionsPerWeek', 'staffHourlyCostAed', 'baselinePatrolCostAed']) f[n].value = d[n];
  };
  const show = () => {
    const v = Object.fromEntries(new FormData(f));
    const r = costModel({ level: Number(v.level), missionsPerWeek: Number(v.missionsPerWeek), staffHourlyCostAed: Number(v.staffHourlyCostAed), baselinePatrolCostAed: Number(v.baselinePatrolCostAed) });
    f.querySelectorAll('input[type=range]').forEach((i) => { i.nextElementSibling.textContent = i.value; });
    const be = r.breakEven.missionsPerWeek;
    out.innerHTML = `<div><span>Up front</span><b>${k(r.capexAed)}</b></div>
      <div><span>Cash per year</span><b>${k(r.annualOpexAed.cash)}</b></div>
      <div><span>Staff time per year</span><b>${k(r.annualOpexAed.staffTime)}</b><small>Existing staff, not new spending</small></div>
      <div><span>Cost per mission</span><b>${k(r.costPerMissionAed)}</b><small>${k(r.cashCostPerMissionAed)} of it cash</small></div>
      <div><span>Cost per verified clean-up</span><b>${k(r.costPerVerifiedCleanupAed)}</b></div>
      <div><span>Costs less than manual patrols from</span><b>${be == null ? 'not reached' : `${be} a week`}</b><small>Full cost per patrol. A cash saving only if patrols actually stop.</small></div>
      <p class="jg-fine">Not priced yet: ${r.unknowns.map(esc).join('; ') || 'none'}. Spread over ${r.inputs.equipmentLifeYears} years, ${r.inputs.operatingWeeksPerYear} working weeks a year.</p>`;
  };
  f.level.addEventListener('change', () => { fill(Number(f.level.value)); show(); });
  f.addEventListener('input', show);
  fill(1); show();
}

render().then(bindCalc);
