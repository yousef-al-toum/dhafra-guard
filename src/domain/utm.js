// UTM adapter: one interface for talking to an unmanned traffic management service, so the console
// does not change when a real, authorised provider is connected.
//
// Two implementations:
//   MockUtmProvider     - for the demo. Decides from the scenario's simulated permission. Every answer
//                         is marked simulated.
//   ExternalUtmProvider - the place for a future authorised integration. It holds no endpoints or
//                         credentials and fails closed: every call reports "not connected".
//
// Capabilities: airspace and restrictions, flight request, authorisation status, amendment,
// revocation and suspension, aircraft identification, telemetry, traffic advisories, emergency
// notices, and mission completion.

import { validateMission, fingerprint } from './flightauth.js';

export class UtmUnavailable extends Error {}

export class MockUtmProvider {
  constructor({ clock = () => new Date().toISOString(), permissions = {} } = {}) {
    this.name = 'Mock UTM (simulation)';
    this.simulated = true;
    this.clock = clock;
    this.permissions = permissions; // uav -> scenario permission
    this.requests = new Map();
    this.n = 0;
    this.listeners = new Set();
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(ev) { for (const fn of this.listeners) fn(ev); }
  airspace() {
    return { ok: true, simulated: true, source: 'Scenario airspace (simulated)', fetchedAt: this.clock(), status: 'No active restriction in the scenario area', restrictions: [] };
  }
  identify(uav) {
    const p = this.permissions[uav];
    return p ? { uav, registration: p.registration, remoteId: p.remoteId, status: 'Registered (simulated)' } : { uav, status: 'Not registered' };
  }
  /** Submit a flight request. Decided at once against the scenario permission. */
  submit(mission, { others = [] } = {}) {
    const perm = this.permissions[mission.uav];
    const issues = validateMission(mission, perm, { now: this.clock(), others, airspace: this.airspace() });
    this.n += 1;
    const r = {
      ref: `SIM-FR-${String(this.n).padStart(4, '0')}`,
      simulated: true,
      uav: mission.uav,
      startUtc: mission.startUtc,
      endUtc: mission.endUtc,
      fingerprint: fingerprint(mission),
      status: issues.length ? 'REJECTED' : 'APPROVED',
      reasons: issues.map((i) => i.msg),
      decidedAt: this.clock(),
      history: [],
    };
    r.history.push({ at: r.decidedAt, status: r.status });
    this.requests.set(r.ref, r);
    return r;
  }
  status(ref) { return this.requests.get(ref) ?? null; }
  /** An amended plan is a new decision on the changed plan. */
  amend(ref, mission, opts) {
    const old = this.requests.get(ref);
    const r = this.submit(mission, opts);
    if (old) { old.status = 'SUPERSEDED'; old.history.push({ at: this.clock(), status: 'SUPERSEDED', by: r.ref }); }
    if (r.status === 'APPROVED') r.status = 'AMENDED';
    return r;
  }
  setStatus(ref, status, reason) {
    const r = this.requests.get(ref);
    if (!r) return null;
    r.status = status;
    r.history.push({ at: this.clock(), status, reason });
    this.emit({ type: 'status', ref, status, reason, simulated: true });
    return r;
  }
  revoke(ref, reason = 'Revoked by the provider (simulated)') { return this.setStatus(ref, 'REVOKED', reason); }
  suspend(ref, reason = 'Airspace closed at short notice (simulated)') { return this.setStatus(ref, 'SUSPENDED', reason); }
  /** The approver ends one flight; the pilot must acknowledge (as in the UAE operator manual's termination notice). */
  terminate(ref, reason = 'Flight terminated by the approver (simulated)') { return this.setStatus(ref, 'TERMINATED', reason); }
  resume(ref) { return this.setStatus(ref, 'APPROVED', 'Suspension lifted (simulated)'); }
  telemetry() { return { accepted: true, simulated: true }; }
  advisories() { return []; }
  emergency(ref, kind) { this.emit({ type: 'emergency', ref, kind, simulated: true }); return { sent: false, simulated: true, note: 'Shown in the console only. Real emergencies follow approved operating procedures.' }; }
  complete(ref, report) { const r = this.requests.get(ref); if (r) { r.status = 'COMPLETED'; r.history.push({ at: this.clock(), status: 'COMPLETED' }); r.report = report; } return r; }
}

/** A future authorised provider. No endpoints or credentials live here; every call fails closed. */
export class ExternalUtmProvider {
  constructor() { this.name = 'External UTM provider (not connected)'; this.simulated = false; }
  #closed() { throw new UtmUnavailable('Not connected: needs an approved integration and credentials issued by the provider.'); }
  on() { return () => {}; }
  airspace() { return { ok: false, reason: 'No connection to an authorised UTM service, so flights stay closed.' }; }
  identify() { this.#closed(); }
  submit() { this.#closed(); }
  status() { this.#closed(); }
  amend() { this.#closed(); }
  revoke() { this.#closed(); }
  suspend() { this.#closed(); }
  terminate() { this.#closed(); }
  telemetry() { this.#closed(); }
  advisories() { this.#closed(); }
  emergency() { this.#closed(); }
  complete() { this.#closed(); }
}
