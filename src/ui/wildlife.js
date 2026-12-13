// Biodiversity and drone missions for the desktop console.
// Wildlife locations stay at region level: no coordinates are shown or exported.

import { html, raw, fmtTime, fmtAgo, humanise } from './dom.js';
import { byId } from '../domain/store.js';
import { can } from '../domain/permissions.js';
import { assetMedia, mediaBoxStyle, statusChip } from './components.js';

const MISSION_LABEL = { PLANNED: 'Planned', BLOCKED_PERMISSION: 'Needs permit', APPROVED: 'Approved', FLOWN: 'Flown', COMPLETE: 'Complete', CANCELLED: 'Cancelled' };
const SIGHTING_LABEL = { NEW: 'To review', RECORDED: 'Recorded', REJECTED: 'Not wildlife' };

function sightingViewer(s, sg) {
  const asset = byId(s.assets, sg.evidenceAssetId);
  const boxes = sg.candidates.map((c) => {
    const r = asset?.regions?.find((x) => x.id === c.regionRef);
    if (!r) return '';
    const sp = byId(s.species, c.speciesId);
    const style = `left:${(r.x - r.w / 2) * 100}%;top:${(r.y - r.h / 2) * 100}%;width:${r.w * 100}%;height:${r.h * 100}%`;
    return html`<span class="box k-wildlife r-${sg.status === 'NEW' ? 'unreviewed' : 'accepted'}" style="${style}"><span class="tag">${sp ? `${sp.common}?` : humanise(c.label)} · ${c.count}</span></span>`;
  });
  return html`<div class="evidence"><div class="media" style="${mediaBoxStyle(asset)}">${assetMedia(asset)}<div class="ov">${boxes}</div></div>
    <div class="evidence-bar"><span class="mono">${asset?.feed ?? ''}</span><span class="small muted">Automated wildlife detection on this frame (scenario replay). A specialist confirms the species.</span></div></div>
    ${asset?.video ? html`<details class="survey-clip"><summary>Play the survey clip (${asset.feed})</summary><video src="${asset.video}" poster="${asset.video.replace('.mp4', '.jpg')}" controls muted loop playsinline preload="none"></video></details>` : ''}`;
}

const sv = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const EYE = sv('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>');
const PAW = sv('<circle cx="7" cy="9" r="1.8"/><circle cx="12" cy="6.5" r="1.8"/><circle cx="17" cy="9" r="1.8"/><path d="M8 17c0-3 1.8-5 4-5s4 2 4 5c0 1.5-1.5 2.5-4 2.5S8 18.5 8 17z"/>');
const LEAF = sv('<path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15"/><path d="M5 19c3-4 6-6 10-8"/>');
const SHIELD = sv('<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/>');
const GROUP_ICON = {
  'Marine reptile': '<path d="M12 5c3.5 0 6 2.8 6 6.5S15.5 18 12 18s-6-2.8-6-6.5S8.5 5 12 5z"/><path d="M12 5V3M7 8L4.5 6.5M17 8l2.5-1.5M7 15l-2.5 1.5M17 15l2.5 1.5M12 18v2.5M9 9.5l3 2 3-2M12 11.5V15"/>',
  'Marine mammal': '<path d="M3 13c3-4 8-5 13-3l4-3-1 5c0 3-4 5-9 5-3 0-5-1.5-7-4z"/><circle cx="15" cy="11.5" r=".6"/>',
  'Terrestrial mammal': '<path d="M5 4l3 4h8l3-4v8c0 4-3 7-7 7s-7-3-7-7z"/><circle cx="9.5" cy="12" r=".7"/><circle cx="14.5" cy="12" r=".7"/><path d="M11 15h2l-1 1z"/>',
  Bird: '<path d="M3 12c4-1 6-4 9-4 2 0 3 1 4 2l5-1-3 3c0 4-3 6-7 6-3 0-6-2-8-6z"/>',
};

export function viewWildlife(s, id, user) {
  const list = s.sightings.slice().sort((a, b) => (a.status === 'NEW' ? -1 : 0) - (b.status === 'NEW' ? -1 : 0) || Date.parse(b.eventTime) - Date.parse(a.eventTime));
  const sg = byId(s.sightings, id) ?? list[0];
  const area = sg && byId(s.protectedAreas, sg.areaId);
  const mission = sg && byId(s.missions, sg.missionId);
  const canReview = can(user, 'REVIEW_SIGHTING', s.roles);
  const totals = s.species.map((sp) => ({ sp, n: s.sightings.filter((x) => x.status === 'RECORDED' && x.review?.speciesId === sp.id).reduce((a, x) => a + (x.review.count ?? 1), 0) }));

  return html`<div class="page-head"><div><div class="eyebrow">Biodiversity</div><h1>Wildlife</h1>
      <div class="sub">Candidate sightings from authorised surveys. A person confirms the species, marks it unknown, or rejects it. Locations are kept at protected-area level so nests, dens and animals cannot be traced.</div></div></div>
    <section class="dstats card wstats">
      <div class="ds"><span class="ki sea">${raw(EYE)}</span><div><b>${s.sightings.filter((x) => x.status === 'NEW').length}</b><span>Sightings to review</span></div></div>
      <div class="ds"><span class="ki green">${raw(PAW)}</span><div><b>${totals.reduce((a, t) => a + t.n, 0)}</b><span>Animals recorded</span></div></div>
      <div class="ds"><span class="ki gold">${raw(LEAF)}</span><div><b>${s.species.length}</b><span>Species in the register</span></div></div>
      <div class="ds"><span class="ki crit">${raw(SHIELD)}</span><div><b>${s.protectedAreas.length}</b><span>Protected areas, permit needed</span></div></div>
    </section>
    <div class="review">
      <div class="card queue"><div class="filters"><b>Sightings</b><span class="muted small" style="margin-left:auto">${s.sightings.filter((x) => x.status === 'NEW').length} to review</span></div>
        ${list.map((x) => { const a = byId(s.assets, x.evidenceAssetId); return html`<a class="queue-item" href="#/wildlife/${x.id}" aria-current="${x.id === sg?.id}">${a?.src ? html`<img class="qi" src="${a.src}" alt="">` : html`<span class="qi"></span>`}<span><div class="t">${x.title}</div><div class="m"><span class="mono">${x.id}</span>${statusChip(x.status === 'NEW' ? 'NEW' : x.status === 'REJECTED' ? 'REJECTED' : 'CLOSED', SIGHTING_LABEL[x.status])}<span>${byId(s.protectedAreas, x.areaId)?.name ?? ''}</span></div></span></a>`; })}</div>
      ${sg ? html`<div class="stack">
        <div class="card"><div class="card-h"><h2>${sg.title}</h2><span class="meta mono">${sg.id}</span></div><div class="card-b" style="padding:10px">${sightingViewer(s, sg)}</div></div>
        <div class="card"><div class="card-h"><h3>Where and how</h3></div><div class="card-b"><dl class="kv">
          <dt>Area</dt><dd><b>${area?.name}</b> <span class="muted small">· ${area?.region}</span><div class="note small" style="margin-top:6px">Exact location restricted. Region level only, to protect wildlife.</div></dd>
          <dt>Survey</dt><dd>${mission ? html`<a href="#/aerial">${mission.ref}</a> · ${mission.title} · ${mission.uav}${mission.permit ? html` · permit ${mission.permit.ref}` : ''}` : 'Unknown'}</dd>
          <dt>Seen</dt><dd>${fmtTime(sg.eventTime)}</dd>
          <dt>Candidates</dt><dd>${sg.candidates.map((c) => html`<div>${byId(s.species, c.speciesId)?.common ?? humanise(c.label)} · ${c.count} counted on this frame</div>`)}</dd>
          <dt>Notes</dt><dd>${sg.notes}</dd>
        </dl><div class="why">Detection confidence and species confidence are separate: a box says "an animal is here"; only a person (or a validated model) says which species.</div></div></div>
      </div>
      <div class="stack side">
        <div class="card"><div class="card-h"><h3>Decision</h3></div><div class="card-b" style="display:grid;gap:10px">
          ${sg.status === 'NEW' ? (canReview.ok ? html`
            <button class="btn primary" data-action="sighting-confirm" data-id="${sg.id}">Confirm species…</button>
            <button class="btn" data-action="sighting-unknown" data-id="${sg.id}">Unknown animal…</button>
            <button class="btn danger" data-action="sighting-reject" data-id="${sg.id}">Not wildlife…</button>`
            : html`<div class="why">${canReview.reason} ${canReview.suggestion}</div>`)
          : html`<dl class="kv"><dt>Recorded as</dt><dd>${sg.review.decision === 'confirm' ? byId(s.species, sg.review.speciesId)?.common : sg.review.decision === 'unknown' ? 'Unknown animal' : 'Not wildlife'}${sg.review.count !== null ? ` · ${sg.review.count}` : ''}</dd>
              <dt>By</dt><dd>${byId(s.users, sg.review.by)?.name} · ${fmtAgo(sg.review.at)}</dd>${sg.review.reason ? html`<dt>Reason</dt><dd>${sg.review.reason}</dd>` : ''}</dl>`}
          <div class="small muted">No case is opened for a healthy animal. An injured or dead animal reported from the field goes to the wildlife team.</div>
        </div></div>
        <div class="card"><div class="card-h"><h3>Recorded this season</h3></div><div class="card-b">${totals.filter((t) => t.n).length ? html`<div class="tally">${totals.filter((t) => t.n).sort((a, b) => b.n - a.n).map((t, _, arr) => html`<div><span>${t.sp.common}</span><b class="num">${t.n}</b><i style="width:${(t.n / arr[0].n * 100).toFixed(0)}%"></i></div>`)}</div>` : html`<div class="small muted">Nothing recorded yet. Confirm a sighting to start the tally.</div>`}</div></div>
      </div>` : html`<div class="empty"><strong>No sightings yet.</strong></div>`}
    </div>

    <div class="card" style="margin-top:18px"><div class="card-h"><h3>Species register</h3><span class="meta">From the team's wildlife pack, citing EAD factsheets and reports</span></div>
      <div class="card-b"><div class="species">${s.species.map((sp) => html`<article class="sp">
        <div class="sp-img ${sp.photo ? '' : 'noimg'}">${sp.photo ? html`<img src="${sp.photo}" alt="${sp.common}" loading="lazy">` : html`<span class="sp-ph">${raw(`<svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${GROUP_ICON[sp.group] ?? GROUP_ICON.Bird}</svg>`)}<small>No licensed photo yet</small></span>`}${sp.managed ? html`<em class="sp-flag">Managed herd photo</em>` : ''}<span class="sp-pri p-${sp.priority}">${sp.priority}</span></div>
        <div class="sp-b"><b>${sp.common}</b><i>${sp.scientific}</i><span class="sp-tags"><em>${sp.group}</em><em class="c-${sp.confidence}">Evidence ${sp.confidence.toLowerCase()}</em></span><p>${sp.evidence}</p><span class="sp-meta">${sp.method}</span>${sp.photoCredit ? html`<span class="sp-credit">Photo: ${sp.photoCredit}</span>` : ''}</div></article>`)}</div></div></div>

    <div class="card" style="margin-top:18px"><div class="card-h"><h3>Protected areas</h3><span class="meta">Drone flights need a permit</span></div>
      <div class="card-b"><div class="pareas">${s.protectedAreas.map((p) => html`<article class="parea">
        <div class="pa-h"><span class="ki green">${raw(SHIELD)}</span><div><b>${p.name}</b><span>${p.region}</span></div></div>
        <div class="pa-hab">${String(p.habitats).split(/,\s*|;\s*/).filter(Boolean).map((h) => html`<em>${h}</em>`)}</div>
        <div class="pa-rule"><b>Drone rule</b>${p.droneRule}</div></article>`)}</div></div></div>`;
}

/** Missions table for Aerial operations, with plan, permit and progress actions. */
export function missionsCard(s, user) {
  const canPlan = can(user, 'PLAN_MISSION', s.roles).ok;
  const canPermit = can(user, 'RECORD_PERMIT', s.roles).ok;
  const where = (m) => (m.target.kind === 'zone' ? byId(s.zones, m.target.id)?.name : byId(s.protectedAreas, m.target.id)?.name) ?? m.target.id;
  const rows = s.missions.slice().sort((a, b) => Date.parse(b.plannedAt) - Date.parse(a.plannedAt));
  const STEP = { PLANNED: 1, BLOCKED_PERMISSION: 1, APPROVED: 2, FLOWN: 3, COMPLETE: 4, CANCELLED: 0 };
  const counts = ['BLOCKED_PERMISSION', 'APPROVED', 'COMPLETE'].map((k) => rows.filter((m) => m.status === k).length);
  return html`<section class="card msn" style="margin-top:18px">
    <div class="gal-h"><div><h2>Missions</h2><span>Plan, permit, fly, review. ${counts[0]} waiting for a permit, ${counts[1]} approved, ${counts[2]} complete.</span></div>
      ${canPlan ? html`<button class="btn primary" data-action="plan-mission">Plan mission</button>` : ''}</div>
    <div class="msn-grid">${rows.map((m) => {
      const prot = m.target.kind === 'protected_area';
      const at = STEP[m.status] ?? 0;
      const steps = [['Plan', true], ['Permit', prot ? !!m.permit : null], ['Fly', at >= 3], ['Review', at >= 4]];
      return html`<article class="msn-card s-${m.status}">
        <div class="msn-top"><div><b>${m.ref}</b><span>${m.title}</span></div><span class="mstat m-${m.status}">${MISSION_LABEL[m.status] ?? m.status}</span></div>
        <ol class="msn-track">${steps.map(([l, done], i) => html`<li class="${done === null ? 'skip' : done ? 'done' : (m.status === 'BLOCKED_PERMISSION' && l === 'Permit') ? 'block' : ''}"><i></i><span>${l}${done === null ? ' (not needed)' : ''}</span></li>`)}</ol>
        <dl><dt>Where</dt><dd>${where(m)}${prot ? html` <span class="prot">Protected</span>` : ''}</dd>
          <dt>Drone</dt><dd class="mono">${m.uav}${m.mode === 'replayed' ? html` <span class="muted">· replay</span>` : ''}</dd>
          <dt>Purpose</dt><dd>${m.purpose}</dd>
          <dt>Permit</dt><dd>${m.permit ? m.permit.ref : prot ? html`<span class="warn-t">Required before flight</span>` : html`<span class="muted">Not needed</span>`}</dd>
          <dt>Outputs</dt><dd>${m.outputs.length ? m.outputs.map((o) => html`<a href="${o.startsWith('sgt_') ? `#/wildlife/${o}` : `#/observations/${o}`}">${o}</a> `) : html`<span class="muted">None yet</span>`}</dd></dl>
        ${m.status === 'BLOCKED_PERMISSION' && canPermit ? html`<button class="btn sm primary" data-action="mission-permit" data-id="${m.id}">Record permit…</button>`
          : m.status === 'APPROVED' && canPlan ? html`<button class="btn sm" data-action="mission-advance" data-id="${m.id}" data-to="FLOWN">Mark flown</button>`
          : m.status === 'FLOWN' && canPlan ? html`<button class="btn sm" data-action="mission-advance" data-id="${m.id}" data-to="COMPLETE">Complete</button>` : ''}
      </article>`; })}</div>
    <p class="fl-fine" style="margin:12px 2px 0">Flights are scenario replays in this prototype; no aircraft is controlled from here. Missions over protected areas stay blocked until the controller records the permit.</p>
  </section>`;
}
