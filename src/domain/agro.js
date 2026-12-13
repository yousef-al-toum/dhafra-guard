// Agro and soil pilot (Liwa date-palm parcels): a simple FAO-56 style water budget.
// ET0 by Hargreaves from air temperature, crop water use ETc = Kc x ET0, drip efficiency,
// then compare a fixed schedule with irrigation triggered by the calibrated soil probe.
// Simulated pilot: parcel and probe values are scenario data; coefficients are published typical values.

import { valueAt } from './sensors.js';

export const PARCELS = [
  { id: 'P-01', name: 'Mezaira\'a farm, north block', palms: 420, areaHa: 3.1, canopyM2: 30, fixedLPerPalm: 150, probe: 'SOIL-01' },
  { id: 'P-02', name: 'Mezaira\'a farm, young palms', palms: 260, areaHa: 1.6, canopyM2: 14, fixedLPerPalm: 110, probe: null },
  { id: 'P-03', name: 'Hamim road farm', palms: 610, areaHa: 4.4, canopyM2: 28, fixedLPerPalm: 160, probe: null },
];
export const COEFF = { kc: 0.9, dripEfficiency: 0.9, raMmDec: 10.2, tmax: 26, tmin: 12, fieldCapacity: 26, stressAt: 12 };

/** Reference evapotranspiration (mm/day), Hargreaves, for December in Liwa. */
export function et0Hargreaves({ tmax = COEFF.tmax, tmin = COEFF.tmin, ra = COEFF.raMmDec } = {}) {
  const tmean = (tmax + tmin) / 2;
  return 0.0023 * (tmean + 17.8) * Math.sqrt(Math.max(0, tmax - tmin)) * ra;
}

/** Water budget for one parcel at time t. */
export function budget(parcel, t = Date.now()) {
  const et0 = et0Hargreaves();
  const etc = COEFF.kc * et0; // mm/day = L per m2 per day
  const needL = (etc * parcel.canopyM2) / COEFF.dripEfficiency; // L per palm per day
  const vwc = valueAt(parcel.probe ?? 'SOIL-SIM', 'vwc', t) + (parcel.probe ? 0 : parcel.palms % 7);
  // Moisture-triggered: skip watering while the root zone is above field capacity, top up below.
  const factor = vwc >= COEFF.fieldCapacity ? 0.6 : vwc <= COEFF.stressAt ? 1.15 : 1;
  const smartL = needL * factor;
  const fixedDay = parcel.fixedLPerPalm * parcel.palms;
  const smartDay = smartL * parcel.palms;
  return {
    et0: Math.round(et0 * 10) / 10, etc: Math.round(etc * 10) / 10, needL: Math.round(needL), smartL: Math.round(smartL), vwc: Math.round(vwc * 10) / 10,
    fixedM3: Math.round(fixedDay / 100) / 10, smartM3: Math.round(smartDay / 100) / 10,
    savingPct: Math.max(0, Math.round((1 - smartDay / fixedDay) * 100)),
    state: vwc <= COEFF.stressAt ? 'stress' : vwc >= COEFF.fieldCapacity ? 'wet' : 'ok',
  };
}
