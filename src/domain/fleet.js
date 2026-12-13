// Drone fleet health: readiness from service hours, open issues, battery health and firmware.

export const STATUS_LABEL = { READY: 'Ready', IN_FLIGHT: 'In flight', CHARGING: 'Charging', MAINTENANCE: 'In maintenance', GROUNDED: 'Grounded' };

/** { state: 'ok'|'caution'|'grounded', reasons: [...], hoursToService, batteryMin } for one aircraft. */
export function healthOf(fleet, a) {
  const packs = a.batteries.map((id) => fleet.batteries.find((b) => b.id === id)).filter(Boolean);
  const batteryMin = packs.length ? Math.min(...packs.map((b) => b.health)) : 0;
  const usable = packs.filter((b) => b.health >= 70);
  const hoursToService = Math.round((a.serviceEveryH - (a.flightHours - a.lastServiceH)) * 10) / 10;
  const reasons = [];
  let state = 'ok';
  const critical = a.issues.filter((i) => i.severity === 'critical');
  if (critical.length) { state = 'grounded'; reasons.push(critical[0].text); }
  if (hoursToService <= 0) { state = 'grounded'; reasons.push(`Service overdue by ${Math.abs(hoursToService)} flight hours.`); }
  if (!usable.length) { state = 'grounded'; reasons.push('No battery pack above 70% health.'); }
  if (state !== 'grounded') {
    if (hoursToService <= 10) { state = 'caution'; reasons.push(`Service due in ${hoursToService} flight hours.`); }
    if (packs.some((b) => b.health < 80)) { state = 'caution'; reasons.push(`${packs.filter((b) => b.health < 80).length} battery pack(s) below 80% health.`); }
    if (a.firmware !== fleet.latestFirmware) { state = 'caution'; reasons.push(`Firmware ${a.firmware}; ${fleet.latestFirmware} available.`); }
    if (a.issues.length) { state = 'caution'; reasons.push(a.issues[0].text); }
  }
  return { state, reasons, hoursToService, batteryMin, packs };
}

/** Can this aircraft take a mission now? */
export function canFly(fleet, uavId) {
  const a = fleet?.aircraft.find((x) => x.id === uavId);
  if (!a) return { ok: true };
  const h = healthOf(fleet, a);
  if (h.state === 'grounded' || a.status === 'MAINTENANCE' || a.status === 'GROUNDED') return { ok: false, reason: `${uavId} is grounded: ${h.reasons[0] ?? STATUS_LABEL[a.status]}` };
  return { ok: true, caution: h.state === 'caution' ? h.reasons : [] };
}
