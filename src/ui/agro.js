// Farms (pilot): Liwa date-palm water budget with the soil probe.

import { html, pageHead } from './dom.js';
import { PARCELS, COEFF, budget } from '../domain/agro.js';

export function viewAgro() {
  const rows = PARCELS.map((p) => ({ p, b: budget(p) }));
  const fixed = rows.reduce((n, r) => n + r.b.fixedM3, 0);
  const smart = rows.reduce((n, r) => n + r.b.smartM3, 0);
  return html`${pageHead({ title: html`Farms and soil, Liwa <span class="kind-chip">Simulated pilot</span>`, sub: 'How much water date palms need today, worked out from the weather, and how a soil probe can cut over-watering.', about: html`<p>A module pilot with simulated data. Groundwater in Liwa is limited, so every cubic metre saved matters.</p>` })}
    <div class="kpis">
      <div class="card kpi"><div class="label">Crop water use (ETc)</div><div class="value">${rows[0].b.etc} mm</div><div class="hint">per day; ET0 ${rows[0].b.et0} mm × Kc ${COEFF.kc}</div></div>
      <div class="card kpi"><div class="label">Fixed schedule</div><div class="value">${fixed.toFixed(0)} m³</div><div class="hint">per day across ${rows.length} parcels</div></div>
      <div class="card kpi"><div class="label">Probe-guided</div><div class="value">${smart.toFixed(0)} m³</div><div class="hint">per day, same palms</div></div>
      <div class="card kpi ${fixed > smart ? '' : 'attn'}"><div class="label">Water saved</div><div class="value">${Math.round((1 - smart / fixed) * 100)}%</div><div class="hint">${(fixed - smart).toFixed(0)} m³ a day, an estimate</div></div>
    </div>
    <div class="card"><table class="grid"><thead><tr><th>Parcel</th><th class="num">Palms</th><th class="num">Soil moisture</th><th class="num">Need per palm</th><th class="num">Fixed per palm</th><th class="num">Probe-guided</th><th class="num">Saving</th><th>Root zone</th></tr></thead><tbody>
      ${rows.map(({ p, b }) => html`<tr><td><b>${p.name}</b><div class="small muted">${p.id} · ${p.areaHa} ha · ${p.probe ? `probe ${p.probe}` : 'probe value simulated'}</div></td>
        <td class="num">${p.palms}</td><td class="num">${b.vwc}%</td><td class="num">${b.needL} L</td><td class="num">${p.fixedLPerPalm} L</td><td class="num">${b.smartL} L</td>
        <td class="num"><b>${b.savingPct}%</b></td><td><span class="due ${b.state === 'stress' ? 'due-overdue' : b.state === 'wet' ? 'due-soon' : 'due-ok'}">${b.state === 'stress' ? 'Dry, water now' : b.state === 'wet' ? 'Wet, skip a cycle' : 'In range'}</span></td></tr>`)}
    </tbody></table></div>
    <div class="grid-2">
      <div class="card"><div class="card-h"><h3>How the number is made</h3></div><div class="card-b"><ol class="how-list">
        <li>Reference evapotranspiration (ET0) by the Hargreaves method from December air temperatures in Liwa (max ${COEFF.tmax} °C, min ${COEFF.tmin} °C).</li>
        <li>Date-palm water use ETc = Kc ${COEFF.kc} × ET0, over each palm's canopy area.</li>
        <li>Divide by drip efficiency (${Math.round(COEFF.dripEfficiency * 100)}%) to get litres to apply.</li>
        <li>Probe rule: above ${COEFF.fieldCapacity}% moisture skip 40%; below ${COEFF.stressAt}% add 15%.</li></ol></div></div>
      <div class="card"><div class="card-h"><h3>Limits</h3></div><div class="card-b"><ul class="how-list">
        <li>Simulated pilot: parcels and readings are scenario data. Coefficients are typical published values, not calibrated to these farms.</li>
        <li>A raw probe count is not moisture; the probe must be calibrated to the soil.</li>
        <li>Soil salinity (EC) is shown on the Sensors page; it is not a drinking-water measure.</li>
        <li>A farmer decides. The app shows the estimate and the reason, nothing switches pumps.</li></ul></div></div>
    </div>`;
}
