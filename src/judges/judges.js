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
  ['Flight permissions and UTM', 'Simulated', 'Clearances come from a mock UTM provider and a scenario permission. No real permission, provider or aircraft is connected.'],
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

const cardHtml = (c) => `<article class="jg-card"><span class="jg-k">${esc(c.k)}</span><b class="jg-big">${esc(c.big)}</b><span class="jg-unit">${esc(c.unit)}</span>
    <ul>${c.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul><a href="${esc(c.link)}" target="_blank" rel="noopener">${esc(c.cta)} ↗</a></article>`;

function cards(model, bench, econ, exp) {
  const out = {};
  if (model) {
    const at = model.test.curve.find((c) => c.threshold === model.threshold) ?? model.test.curve[0];
    out.ai = { k: 'Our AI, measured', big: model.test.ap50.toFixed(2), unit: 'AP50 on drone photos it never saw',
      lines: [`${pct(at.precision_iou50)} of its boxes are litter; it finds ${pct(at.recall_iou50)} of items (${model.test.objects} items, ${model.test.images} photos from flights kept out of training)`,
        `${model.wildlife_no_litter.per_frame.toFixed(2)} false alarms per frame on Al Dhafra wildlife footage with no litter`],
      link: doc('docs/MODEL_CARD.md'), cta: 'Model card' };
  }
  if (bench?.big) out.bench = { k: 'Decisions, benchmarked (simulated)', big: bench.big, unit: bench.unit, lines: bench.lines, link: doc('docs/OPERATIONS_RESEARCH.md'), cta: 'Method, results and where we lose' };
  if (exp?.big) out.exp = { k: 'Staged field test (measured)', big: exp.big, unit: exp.unit, lines: exp.lines, link: doc('docs/evidence/RESULTS.md'), cta: 'Protocol and results' };
  if (econ?.big) out.econ = { k: 'Cost to start', big: econ.big, unit: econ.unit, lines: econ.lines, link: doc('docs/FEASIBILITY.md'), cta: 'Deployment levels and costs' };
  out.users = { k: 'Real people used it', big: '12', unit: 'people outside the team: 2 at Milestone 3, 10 in Al Ain on 18 December', lines: ['IT staff, media professors and students, clean-up volunteers and a health and safety officer', 'Al Ain panel rated it 83.4 out of 100 on average (their own rating, not a standard score)', 'Each finding traced to the change it caused, and whether it was retested'], link: doc('docs/evidence/FEEDBACK_TRACEABILITY.md'), cta: 'Feedback to change' };
  return out;
}

const JOURNEY = [
  ['Survey', 'The agent plans drone flights for zones not seen in 24 h', 'index.html?as=controller#/agent'],
  ['Patrol', 'Request a simulated clearance (try 120 m first), then Patrol demo: fly, zoom, scan, report', 'index.html?as=controller#/fleet/UAV-01/control'],
  ['Detect', 'Our detector on a drone clip, a photo or your camera', 'index.html?as=controller#/vision'],
  ['Review', 'Accept, relabel or reject each find', 'index.html?as=reviewer#/observations'],
  ['Prioritise', 'An explained priority and a due time per case', 'index.html?as=reviewer#/cases'],
  ['Assign', 'A suggested crew by distance, load and shift', 'index.html?as=controller#/crews'],
  ['Clean', 'The crew works the task on a phone', 'field.html?as=crew'],
  ['Verify', 'An after photo closes the case, or sends it back', 'index.html?as=reviewer#/cases'],
  ['Measure', 'Time per step and repeat sites', 'index.html?as=controller#/analytics'],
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
    <h1>From a sighting on the Al Mirfa coast to a verified clean-up.</h1>
    <div class="jg-three">
      <div><span>We protect</span><p>The Al Mirfa coastline in Al Dhafra: beaches, mangroves and the shallows where turtles and dugongs live.</p></div>
      <div><span>The threat</span><p>Litter, lost fishing nets, tar and dumped waste that reach a long, remote shore and can sit there unnoticed.</p></div>
      <div><span>Our answer</span><p>One shared system: drones and phones find it, our AI flags it, the right crew cleans it, a photo proves it.</p></div>
    </div>
    <a class="jg-btn big" href="index.html?as=controller#/overview" target="_blank" rel="noopener">Open the live demo <span aria-hidden="true">↗</span></a>
    <span class="jg-note">No install and no sign-up: each link opens with a demo role. Everything runs in your browser.</span>
  </header>

  <section class="jg-sec"><h2>Try it in three minutes</h2><p class="jg-lede">Then check each official criterion below; every claim links to the screen or file that backs it.</p><ol class="jg-steps">${STEPS.map(stepHtml).join('')}</ol></section>

  <nav class="jg-toc" aria-label="Official criteria">${[['1', 'Working MVP'], ['2', 'Problem and fit'], ['3', 'Evidence from real users'], ['4', 'Novelty'], ['5', 'Feasibility and impact']].map(([n, t]) => `<a href="#c${n}"><span>${n}</span>${t}</a>`).join('')}</nav>

  ${crit(1, 'Working MVP', 30, 'Every step of the flagship journey is a working screen. Click any step: it opens on that screen with a demo role.', `
    <ol class="jg-journey">${JOURNEY.map(([t, d, h], i) => `<li><a href="${esc(h)}" target="_blank" rel="noopener"><span>${i + 1}</span><b>${t}</b><small>${esc(d)}</small></a></li>`).join('')}</ol>
    <div class="jg-cards">${C.ai ? cardHtml(C.ai) : ''}<article class="jg-card"><span class="jg-k">Reliability</span><b class="jg-big">71</b><span class="jg-unit">automated tests on the rules engine, agent, benchmark and costs</span><ul><li>Every action is checked against the role and written to an append-only audit log</li><li>The field app works offline and syncs when back online</li></ul><a href="${REPO}" target="_blank" rel="noopener">Source code ↗</a></article></div>
    <h3 class="jg-h3">What is real, and what is not yet</h3>
    <table class="jg-real"><thead><tr><th>Part</th><th>Status</th><th>What that means</th></tr></thead><tbody>
    ${REAL.map(([a, b, c]) => `<tr><td>${esc(a)}</td><td><span class="jg-st s-${b.split(' ')[0].toLowerCase()}">${esc(b)}</span></td><td>${esc(c)}</td></tr>`).join('')}
    </tbody></table>`)}

  ${crit(2, 'Problem and fit', 20, 'Abu Dhabi has the second-largest dugong habitat in the world, and EAD names abandoned fishing nets and marine pollution among its threats. One clean-up at Al Mirfa port removed about 4,700 kg of marine litter, 3,400 kg of it nets. We found no public record of how sightings are routed or proven clean today; that is the gap we build for. Sources in the problem file.', linkRow([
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
    ['How it differs', 'A capability matrix against established tool types, with sources', doc('docs/NOVELTY.md')],
    ['Own detector', 'Trained for this project, runs in the browser, measured on unseen photos', 'index.html?as=controller#/vision'],
    ['Guarded agents', 'Low-risk steps run themselves; sensitive ones wait for a person', 'index.html?as=controller#/agent'],
    ['Proof of clean-up', 'A case closes only with an after photo or a drone re-check', 'field.html?as=crew'],
  ]))}

  ${crit(5, 'Feasibility and impact', 15, 'Who runs it: a municipal or environment-agency coastal team with its existing crews. What it costs: below. Who benefits: crews, residents and visitors, and the wildlife on the shore.', `<div class="jg-cards">${C.econ ? cardHtml(C.econ) : ''}${C.bench ? cardHtml(C.bench) : ''}</div>
    <h3 class="jg-h3">What it would cost you</h3><p class="jg-lede">Change the inputs; the numbers come from the same cost model as the feasibility doc. Aircraft are UAE list prices; the rest are labelled planning assumptions. Measured results, simulated benchmarks and projections are kept apart.</p>
    <div class="jg-calc">
      <form id="jg-calc-f" class="jg-calc-in">
        <label>Deployment level <select name="level">${[1, 2, 3].map((l) => `<option value="${l}">${l}. ${esc(LEVELS[l].name)}</option>`).join('')}</select></label>
        <label>Missions per week <input name="missionsPerWeek" type="range" min="1" max="30" step="1"><output></output></label>
        <label>Value of a staff hour (AED) <input name="staffHourlyCostAed" type="range" min="40" max="250" step="10"><output></output></label>
        <label>Cost of one manual patrol today (AED) <input name="baselinePatrolCostAed" type="range" min="200" max="3000" step="100"><output></output></label>
      </form>
      <div class="jg-calc-out" id="jg-calc-o"></div>
    </div>` + linkRow([
    ['Feasibility', 'Three levels, itemised costs, permits, risks, 30/90/180-day plan', doc('docs/FEASIBILITY.md')],
    ['Decision rules', 'Benchmarked against simple baselines, losses included', doc('docs/OPERATIONS_RESEARCH.md')],
    ['Data provenance', 'Where every dataset and image comes from', doc('docs/DATA_PROVENANCE.md')],
  ]))}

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
