# Media and data provenance

| Set | Files | Origin | Licence | Shown as |
|---|---|---|---|---|
| Al Mirfa scenario stills | `assets/media/stills/beach-*, corniche-*, mangrove-*, coast-golden-*, crew-cleanup-*` | Generated in the founder's Magnific account. The first 10 stills and 3 of 4 seed clips were made through the Magnific MCP before 13 Dec (CANON 43 now requires Chrome); everything after was made in Chrome | Founder's Magnific plan (see BLOCKERS) | Scenario imagery, disclosed in footer and Sources |
| After images | `*-clean.jpg` (3) | Magnific Retouch in Chrome, from the matching before still | As above | Reference after image |
| Al Dhafra places and wildlife | `khor-al-bazam-channels, mugheirah-bay-sunrise, moreeb-dune-rise, wildlife-*` (6) | Magnific image generation in Chrome, prompts in the team shot list | As above | Planned patrol areas |
| Marine Watch | `sheen-nadir, sheen-oblique`, `video/sheen-survey-long.mp4` | Magnific in Chrome; clip built locally with ffmpeg | As above | Candidate sheen, never confirmed oil |
| Drone clips | `video/*-long.mp4` | 5 s seed clips plus stills, cut and moved locally with ffmpeg | As above | Feed tiles |
| Open real media | `assets/media/open/` | EOX Sentinel-2 cloudless 2016, NASA, Wikimedia Commons | CC BY 4.0, PD, CC0, CC BY, CC BY-SA; one row per file in `MANIFEST.json` | Real places with attribution |
| Geodata | `data/geo/*.geojson` | OpenStreetMap via Overpass | ODbL 1.0 | Twin and maps |
| Drone model | `assets/models/drone.glb` (7.2 MB, 50k triangles) | Founder's own Magnific generation (image to 3D with Tripo, decimated), from the founder's LevelUp project, 9 Dec 2026 | Founder's Magnific plan; cleared for this public repo by the founder on 13 Dec | Planned survey drone in the twin |
| Twin textures and sky | `assets/twin/textures/*` (5 JPG, 1024 px), `assets/twin/env/kloofendal_43d_clear_puresky_1k.hdr`; about 2.6 MB | Poly Haven (Rob Tuytel, Greg Zaal), via the Poly Haven API; one row per file in `assets/twin/MANIFEST.json`. Buildings, palms, mangroves, shrubs, boats and umbrellas are built in code, no model files. HDR loading uses the vendored three.js r170 `RGBELoader` (MIT) | CC0 1.0 | Sand detail, ripples and sky lighting in the coastal twin |
| Fonts and 3D | `vendor/fonts/poppins`, `vendor/three` (core, OrbitControls, GLTFLoader, BufferGeometryUtils) | Google Fonts, three.js r170 | OFL 1.1, MIT | n/a |

Prompts for every generated shot: the team's media shot list. Raw downloads are kept outside the repo.
