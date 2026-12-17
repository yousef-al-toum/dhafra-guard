# DJI aircraft models

These GLB files are DJI's own 3D product models, downloaded on 15 Dec 2026 from the 3D viewers on DJI's public product pages. They are DJI's work and DJI's trademarks. They are **not** covered by this repository's licence, and DJI has not granted us a licence for them.

The project founder decided to include them in this open-source prototype for the Tatweer Hackathon 2026 and accepts that risk. If DJI or the hackathon organisers object, we will remove them; the app then falls back to its own code-built likenesses (`src/ui/dronemodels.js`, `buildDrone`).

| File | Aircraft | Source page | Original URL |
|---|---|---|---|
| `mavic-3.glb` | DJI Mavic 3 Classic. Shown for the Mavic 3E, 3T and 3M, which share the Mavic 3 airframe; the Enterprise cameras and RTK module differ | https://www.dji.com/mavic-3-classic | https://www-cdn.djiits.com/reactor/assets/_next/static/3d/d811e853-d9e6-42cf-86c0-664aa8ae093b.glb |
| `mini-4-pro.glb` | DJI Mini 4 Pro | https://www.dji.com/mini-4-pro | https://dji-official-fe.djicdn.com/reactor/assets/_next/static/3d/529a47d4-0f26-43b4-ba7c-fda1400b9114.glb |
| `mini-3.glb` | DJI Mini 3 (budget scout option from the drone reference pack) | https://www.dji.com/mini-3 | https://www-cdn.djiits.com/reactor/assets/_next/static/3d/92552ca9-3c1c-499a-b41d-2d52198b718c.glb |

**Optimised for the web (18 Dec 2026).** To load fast on a phone, each file was run through glTF-Transform `optimize`: textures resized to at most 1024 px and stored as WebP, parts merged, geometry lightly simplified and Draco-compressed (decoded with the vendored three.js Draco decoder). The three files went from 23.6 MB to 1.2 MB; the shape and colours are unchanged at the sizes the app shows.

No government or DJI endorsement is implied.
