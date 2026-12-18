// Camera sources for the flight console. The screen shows one picture at a time, from one of:
//   sim  - the simulated camera, rendered from satellite imagery of Al Mirfa and steered by the controls
//   rec  - a recorded mission: licensed aerial footage played back as it was filmed
//   live - a real aircraft's video stream. Nothing is connected in this demo, so it says so.
// Each source gives the console the same three things: an element to show, a frame for the
// detector, and an honest label. A paired aircraft (DJI Cloud API live streaming) would be one
// more source with the same shape, without changing the screen.

export const SOURCES = [
  { id: 'sim', label: 'Simulated', tag: 'SIM', title: 'Simulated camera over satellite imagery of Al Mirfa. Follows the sticks, gimbal and zoom.' },
  { id: 'rec', label: 'Recorded', tag: 'REC', title: 'Recorded mission: licensed aerial footage played as filmed. The sticks do not move it.' },
  { id: 'live', label: 'Live', tag: 'LIVE', title: 'Live video from a paired aircraft.' },
];

// Recorded missions. Files and licences are listed in assets/media/footage/MANIFEST.md.
// None of this footage was filmed by us or at Al Mirfa: where the source names a place we show it,
// otherwise it is labelled representative footage.
export const MISSIONS = [
  { id: 'patrol', title: 'Coastal patrol', file: 'coastal-redsea-mangrove-shore.mp4', where: 'Red Sea coast (source)', credit: 'IBRAHIM MSHEI / Pexels' },
  { id: 'beach', title: 'Beach litter inspection', file: 'beach-topdown-waves.mp4', where: 'representative footage', credit: 'Zetong Li / Pexels' },
  { id: 'mangrove', title: 'Mangrove monitoring', file: 'mangrove-coast-lush.mp4', where: 'representative footage', credit: 'Chris The Island / Pexels', end: 13 },
  { id: 'marine', title: 'Marine water check', file: 'marine-shallow-reefs.mp4', where: 'representative footage', credit: 'Aric Shelby / Pexels' },
  { id: 'desert', title: 'Desert and campsite route', file: 'desert-roads-dubai.mp4', where: 'Dubai desert (source)', credit: 'MART PRODUCTION / Pexels' },
].map((m) => ({ licence: 'Pexels License', ...m }));

/** Recorded mission playback on a <video>. */
export function recordedSource(video) {
  let mission = null;
  return {
    id: 'rec',
    get mission() { return mission; },
    load(m) {
      mission = m;
      video.src = `assets/media/footage/${m.file}`;
      video.loop = !m.end;
      video.ontimeupdate = m.end ? () => { if (video.currentTime >= m.end) video.currentTime = 0; } : null;
      video.play().catch(() => {});
    },
    start() { video.hidden = false; if (mission) video.play().catch(() => {}); },
    stop() { video.pause(); video.hidden = true; },
    /** Progress through the recording, 0..1, and the time in seconds. */
    progress() { const d = mission?.end ?? video.duration; return { t: video.currentTime || 0, f: d ? Math.min(1, video.currentTime / d) : 0, ready: video.readyState >= 2 }; },
    frame() { return Promise.resolve(video.readyState >= 2 ? video : null); },
  };
}

/** A live aircraft stream. Unavailable until an aircraft is really paired. */
export function liveSource(panel) {
  return {
    id: 'live',
    available: false,
    start() { panel.hidden = false; },
    stop() { panel.hidden = true; },
    frame() { return Promise.resolve(null); },
  };
}
