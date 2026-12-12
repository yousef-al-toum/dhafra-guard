// Al Mirfa "Clean Coast" demonstration scenario.
//
// EVERYTHING IN THIS FILE IS A DEMONSTRATION FIXTURE.
// - People, crews, observations and cases are fictional.
// - Locations are placed approximately near Al Mirfa town for the scenario
//   ("scenario_approximate"); they are not real incident locations.
// - Zone attributes (public exposure, habitat sensitivity) are scenario
//   assumptions until checked against a public GIS layer; see `sources`.
// - Evidence images are synthetic SVG scenes generated from `scene.debris`
//   (see src/ui/scene.js). Annotation boxes reuse the same coordinates.
//
// Stable IDs are used throughout; tests depend on them.

export const SCENARIO_ID = 'scn_al_mirfa_clean_coast';
export const FIXTURE_VERSION = 5;

export const fixture = {
  meta: {
    scenarioId: SCENARIO_ID,
    fixtureVersion: FIXTURE_VERSION,
    title: 'Al Mirfa Clean Coast',
    region: 'Al Dhafra, Abu Dhabi, UAE',
    // Fixture "now" anchors relative history; user actions use the real clock.
    anchorTime: '2026-12-13T07:30:00+04:00',
    disclaimer:
      'Demonstration scenario. People, observations and cases are fictional; images are synthetic.',
  },

  roles: {
    ENVIRONMENT_CONTROLLER: { label: 'Environment controller', short: 'Controller' },
    COASTAL_REVIEWER: { label: 'Coastal reviewer', short: 'Reviewer' },
    FIELD_CREW_LEAD: { label: 'Field crew lead', short: 'Crew lead' },
    FIELD_WORKER: { label: 'Field worker', short: 'Field worker' },
    AUDITOR_READONLY: { label: 'Auditor (read only)', short: 'Auditor' },
  },

  users: [
    { id: 'usr_controller', name: 'Mariam (demo)', role: 'ENVIRONMENT_CONTROLLER', crewId: null },
    { id: 'usr_reviewer', name: 'Khalid (demo)', role: 'COASTAL_REVIEWER', crewId: null },
    { id: 'usr_lead_a', name: 'Saeed (demo)', role: 'FIELD_CREW_LEAD', crewId: 'crw_mirfa_a' },
    { id: 'usr_lead_b', name: 'Aisha (demo)', role: 'FIELD_CREW_LEAD', crewId: 'crw_mirfa_b' },
    { id: 'usr_worker_a', name: 'Rashid (demo)', role: 'FIELD_WORKER', crewId: 'crw_mirfa_a' },
    { id: 'usr_auditor', name: 'Auditor (demo)', role: 'AUDITOR_READONLY', crewId: null },
  ],

  sources: [
    {
      id: 'src_demo_scene',
      name: 'Synthetic shoreline scene generator',
      mode: 'synthetic',
      provider: 'Dhafra Guard team (generated in code)',
      licence: 'Same licence as this repository',
      note: 'SVG scenes drawn from fixture debris coordinates. Not photographs. Not real Al Dhafra footage.',
    },
    {
      id: 'src_demo_report',
      name: 'Demonstration public/patrol reports',
      mode: 'synthetic',
      provider: 'Dhafra Guard scenario fixture',
      licence: 'Same licence as this repository',
      note: 'Fictional reports written for the scenario.',
    },
    {
      id: 'src_zone_assumptions',
      name: 'Zone attribute assumptions',
      mode: 'proposed',
      provider: 'Dhafra Guard team',
      licence: 'Same licence as this repository',
      note: 'Exposure and sensitivity values are scenario assumptions pending verification against public AD-SDI / EAD layers.',
    },
    {
      id: 'src_tide_window',
      name: 'Access window (scenario forecast)',
      mode: 'forecast',
      provider: 'Scenario fixture',
      licence: 'Same licence as this repository',
      note: 'Illustrative access windows. Not an official tide prediction.',
    },
    {
      id: 'src_osm_tiles',
      name: 'OpenStreetMap standard tiles',
      mode: 'published',
      provider: 'OpenStreetMap contributors',
      licence: 'ODbL 1.0 (data); tiles under OSMF tile usage policy',
      note: 'Basemap context only, loaded online. Offline: schematic fallback.',
    },
    {
      id: 'src_field_upload',
      name: 'Field crew uploads',
      mode: 'measured',
      provider: 'Field user of this app',
      licence: 'Uploaded by the user with consent',
      note: 'Photos and quantities captured in this app by a field user.',
    },
  ],

  zones: [
    {
      id: 'zn_mirfa_public_beach',
      name: 'Al Mirfa Public Beach',
      centre: [53.4433, 24.1006],
      publicExposure: 0.9,
      habitatSensitivity: 0.4,
      sourceId: 'src_zone_assumptions',
    },
    {
      id: 'zn_mirfa_corniche_west',
      name: 'Mirfa Corniche (west)',
      centre: [53.4302, 24.0968],
      publicExposure: 0.7,
      habitatSensitivity: 0.3,
      sourceId: 'src_zone_assumptions',
    },
    {
      id: 'zn_mirfa_east_flats',
      name: 'East tidal flats',
      centre: [53.4688, 24.0921],
      publicExposure: 0.3,
      habitatSensitivity: 0.85,
      sourceId: 'src_zone_assumptions',
    },
  ],

  crews: [
    {
      id: 'crw_mirfa_a',
      name: 'Crew A (Mirfa)',
      base: [53.4401, 24.0952],
      capacity: 2,
      onShift: true,
      leadUserId: 'usr_lead_a',
    },
    {
      id: 'crw_mirfa_b',
      name: 'Crew B (Mirfa)',
      base: [53.4555, 24.0899],
      capacity: 1,
      onShift: true,
      leadUserId: 'usr_lead_b',
    },
    {
      id: 'crw_mirfa_c',
      name: 'Crew C (night)',
      base: [53.4401, 24.0952],
      capacity: 2,
      onShift: false,
      leadUserId: null,
    },
  ],

  accessWindows: [
    { zoneId: 'zn_mirfa_public_beach', closesInHours: 30, sourceId: 'src_tide_window' },
    { zoneId: 'zn_mirfa_corniche_west', closesInHours: 48, sourceId: 'src_tide_window' },
    { zoneId: 'zn_mirfa_east_flats', closesInHours: 6, sourceId: 'src_tide_window' },
  ],

  assets: [
    {
      id: 'ast_obs001_before',
      kind: 'synthetic_scene',
      sourceId: 'src_demo_scene',
      assetClass: 'CODE_GENERATED_ILLUSTRATION',
      scene: {
        seed: 11,
        variant: 'beach',
        debris: [
          { id: 'd1', x: 0.18, y: 0.58, w: 0.1, h: 0.08, kind: 'bottles' },
          { id: 'd2', x: 0.46, y: 0.62, w: 0.16, h: 0.11, kind: 'mixed_cluster' },
          { id: 'd3', x: 0.74, y: 0.52, w: 0.07, h: 0.06, kind: 'net_fragment' },
          { id: 'd4', x: 0.83, y: 0.78, w: 0.05, h: 0.05, kind: 'shell_debris' },
        ],
      },
      caption: 'Synthetic shoreline scene (illustrative).',
    },
    {
      id: 'ast_obs002_before',
      kind: 'synthetic_scene',
      sourceId: 'src_demo_scene',
      assetClass: 'CODE_GENERATED_ILLUSTRATION',
      scene: {
        seed: 23,
        variant: 'beach',
        debris: [{ id: 'd1', x: 0.42, y: 0.6, w: 0.14, h: 0.1, kind: 'mixed_cluster' }],
      },
      caption: 'Synthetic shoreline scene (illustrative).',
    },
    {
      id: 'ast_obs003_before',
      kind: 'synthetic_scene',
      sourceId: 'src_demo_scene',
      assetClass: 'CODE_GENERATED_ILLUSTRATION',
      scene: {
        seed: 37,
        variant: 'flats',
        debris: [
          { id: 'd1', x: 0.3, y: 0.55, w: 0.12, h: 0.09, kind: 'bags' },
          { id: 'd2', x: 0.6, y: 0.66, w: 0.09, h: 0.07, kind: 'bottles' },
        ],
      },
      caption: 'Synthetic tidal-flat scene (illustrative).',
    },
    {
      id: 'ast_obs004_before',
      kind: 'synthetic_scene',
      sourceId: 'src_demo_scene',
      assetClass: 'CODE_GENERATED_ILLUSTRATION',
      scene: {
        seed: 41,
        variant: 'corniche',
        debris: [{ id: 'd1', x: 0.55, y: 0.6, w: 0.08, h: 0.07, kind: 'seaweed' }],
      },
      caption: 'Synthetic corniche scene (illustrative).',
    },
  ],

  observations: [
    {
      id: 'obs_001',
      title: 'Debris along high-tide line, public beach north',
      observationType: 'shoreline_litter',
      sourceId: 'src_demo_scene',
      sourceMode: 'synthetic',
      eventTime: '2026-12-13T06:50:00+04:00',
      ingestedAt: '2026-12-13T06:52:10+04:00',
      zoneId: 'zn_mirfa_public_beach',
      location: { coordinates: [53.4439, 24.1012], precision: 'scenario_approximate', uncertaintyM: 40 },
      evidenceAssetId: 'ast_obs001_before',
      reportedBy: 'Patrol report (demo)',
      qualityFlags: ['synthetic_scene', 'location_approximate'],
      status: 'NEW',
      notes: 'Demonstration observation. Not a real incident.',
    },
    {
      id: 'obs_002',
      title: 'Public report: rubbish near beach access path',
      observationType: 'shoreline_litter',
      sourceId: 'src_demo_report',
      sourceMode: 'synthetic',
      eventTime: '2026-12-13T07:05:00+04:00',
      ingestedAt: '2026-12-13T07:06:31+04:00',
      zoneId: 'zn_mirfa_public_beach',
      location: { coordinates: [53.4442, 24.1009], precision: 'reported_approximate', uncertaintyM: 120 },
      evidenceAssetId: 'ast_obs002_before',
      reportedBy: 'Public reporter (demo)',
      qualityFlags: ['synthetic_scene', 'public_report', 'location_approximate'],
      status: 'NEW',
      notes: 'Demonstration report. Likely the same site as obs_001.',
    },
    {
      id: 'obs_003',
      title: 'Bags and bottles on east tidal flats',
      observationType: 'shoreline_litter',
      sourceId: 'src_demo_scene',
      sourceMode: 'synthetic',
      eventTime: '2026-12-12T16:20:00+04:00',
      ingestedAt: '2026-12-12T16:21:00+04:00',
      zoneId: 'zn_mirfa_east_flats',
      location: { coordinates: [53.4679, 24.0927], precision: 'scenario_approximate', uncertaintyM: 60 },
      evidenceAssetId: 'ast_obs003_before',
      reportedBy: 'Patrol report (demo)',
      qualityFlags: ['synthetic_scene', 'location_approximate'],
      status: 'REVIEWED',
      notes: 'Demonstration observation already in progress at scenario start.',
    },
    {
      id: 'obs_004',
      title: 'Dark patch on corniche sand',
      observationType: 'shoreline_litter',
      sourceId: 'src_demo_scene',
      sourceMode: 'synthetic',
      eventTime: '2026-12-12T09:10:00+04:00',
      ingestedAt: '2026-12-12T09:12:00+04:00',
      zoneId: 'zn_mirfa_corniche_west',
      location: { coordinates: [53.4298, 24.0971], precision: 'scenario_approximate', uncertaintyM: 50 },
      evidenceAssetId: 'ast_obs004_before',
      reportedBy: 'Patrol report (demo)',
      qualityFlags: ['synthetic_scene', 'location_approximate'],
      status: 'REJECTED',
      notes: 'Reviewed as natural seaweed wrack, not litter.',
    },
  ],

  detections: [
    // obs_001: four human annotations awaiting review.
    { id: 'det_001_a', observationId: 'obs_001', debrisRef: 'd1', kind: 'illustrative_overlay', label: 'possible_bottles', score: null, modelId: null, modelVersion: null, reviewStatus: 'unreviewed', reviewerId: null, reviewReason: null },
    { id: 'det_001_b', observationId: 'obs_001', debrisRef: 'd2', kind: 'illustrative_overlay', label: 'possible_litter_cluster', score: null, modelId: null, modelVersion: null, reviewStatus: 'unreviewed', reviewerId: null, reviewReason: null },
    { id: 'det_001_c', observationId: 'obs_001', debrisRef: 'd3', kind: 'illustrative_overlay', label: 'possible_net_fragment', score: null, modelId: null, modelVersion: null, reviewStatus: 'unreviewed', reviewerId: null, reviewReason: null },
    { id: 'det_001_d', observationId: 'obs_001', debrisRef: 'd4', kind: 'illustrative_overlay', label: 'possible_litter', score: null, modelId: null, modelVersion: null, reviewStatus: 'unreviewed', reviewerId: null, reviewReason: null },
    // obs_002: one annotation.
    { id: 'det_002_a', observationId: 'obs_002', debrisRef: 'd1', kind: 'illustrative_overlay', label: 'possible_litter_cluster', score: null, modelId: null, modelVersion: null, reviewStatus: 'unreviewed', reviewerId: null, reviewReason: null },
    // obs_003: already reviewed.
    { id: 'det_003_a', observationId: 'obs_003', debrisRef: 'd1', kind: 'illustrative_overlay', label: 'plastic_bags', score: null, modelId: null, modelVersion: null, reviewStatus: 'accepted', reviewerId: 'usr_reviewer', reviewReason: 'Clear bag cluster', reviewedAt: '2026-12-12T16:40:00+04:00' },
    { id: 'det_003_b', observationId: 'obs_003', debrisRef: 'd2', kind: 'illustrative_overlay', label: 'bottles', score: null, modelId: null, modelVersion: null, reviewStatus: 'accepted', reviewerId: 'usr_reviewer', reviewReason: 'Bottles visible', reviewedAt: '2026-12-12T16:41:00+04:00' },
    // obs_004: rejected.
    { id: 'det_004_a', observationId: 'obs_004', debrisRef: 'd1', kind: 'illustrative_overlay', label: 'possible_litter', score: null, modelId: null, modelVersion: null, reviewStatus: 'rejected', reviewerId: 'usr_reviewer', reviewReason: 'Natural seaweed wrack', reviewedAt: '2026-12-12T09:40:00+04:00' },
  ],

  cases: [
    {
      id: 'cas_0007',
      ref: 'DG-0007',
      observationIds: ['obs_003'],
      zoneId: 'zn_mirfa_east_flats',
      status: 'ASSIGNED',
      createdAt: '2026-12-12T16:45:00+04:00',
      createdBy: 'usr_reviewer',
      priority: null, // computed at load by the priority engine
      priorityConfirmedBy: 'usr_reviewer',
      crewId: 'crw_mirfa_b',
      taskId: 'tsk_0007',
      verification: null,
      outcome: null,
    },
  ],

  tasks: [
    {
      id: 'tsk_0007',
      caseId: 'cas_0007',
      crewId: 'crw_mirfa_b',
      status: 'assigned',
      assignedAt: '2026-12-12T17:00:00+04:00',
      afterAssetIds: [],
      quantity: null,
      fieldNotes: '',
    },
  ],

  // Closed historical cases (fictional) used only for the recurrence factor.
  history: [
    { id: 'hist_01', zoneId: 'zn_mirfa_public_beach', closedAt: '2026-11-28T10:00:00+04:00' },
    { id: 'hist_02', zoneId: 'zn_mirfa_public_beach', closedAt: '2026-11-14T10:00:00+04:00' },
    { id: 'hist_03', zoneId: 'zn_mirfa_east_flats', closedAt: '2026-10-30T10:00:00+04:00' },
  ],

  activity: [
    { id: 'evt_seed_01', at: '2026-12-12T09:40:00+04:00', actorId: 'usr_reviewer', type: 'OBSERVATION_REJECTED', entity: 'obs_004', summary: 'Rejected obs_004: natural seaweed wrack.' },
    { id: 'evt_seed_02', at: '2026-12-12T16:45:00+04:00', actorId: 'usr_reviewer', type: 'CASE_CREATED', entity: 'cas_0007', summary: 'Created DG-0007 from obs_003.' },
    { id: 'evt_seed_03', at: '2026-12-12T17:00:00+04:00', actorId: 'usr_controller', type: 'CREW_ASSIGNED', entity: 'cas_0007', summary: 'Assigned DG-0007 to Crew B (Mirfa).' },
  ],
};
