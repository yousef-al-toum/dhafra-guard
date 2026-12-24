# Third-party notices

Dhafra Guard's own code is MIT licensed (see `LICENSE`). Everything below keeps its own terms. Per-file detail, including every image and clip, is in [`docs/DATA_PROVENANCE.md`](docs/DATA_PROVENANCE.md).

## Code bundled in `vendor/`
| Component | Files | Licence |
|---|---|---|
| three.js r170 | `vendor/three/three.module.min.js`, `OrbitControls.js`, `loaders/GLTFLoader.js`, `loaders/DRACOLoader.js`, `loaders/RGBELoader.js`, `utils/BufferGeometryUtils.js` | MIT, see `vendor/three/LICENSE` |
| Draco decoder (Google) | `vendor/three/libs/draco/` | Apache 2.0, see `vendor/three/libs/draco/LICENSE.md` |
| Poppins font | `vendor/fonts/poppins/` | SIL Open Font License 1.1, see `vendor/fonts/poppins/OFL.txt` |

## Data and services used at runtime
| Source | Used for | Terms |
|---|---|---|
| OpenStreetMap tiles and data | Maps, coastline, twin | © OpenStreetMap contributors, ODbL; tile usage policy applies |
| EOX Sentinel-2 cloudless 2016 | Satellite imagery (aerial operations, twin, sensors) | CC BY 4.0, "Sentinel-2 cloudless by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016)" |
| EOX Sentinel-2 cloudless 2024 | Base map of the weather centre (live tiles, not stored) | CC BY-NC-SA 4.0, "Sentinel-2 cloudless 2024 by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024)". Non-commercial: a commercial deployment needs an EOX licence or our own mosaic. |
| Copernicus Sentinel-2 L2A | Satellite change analysis (`tools/satellite/pipeline.py`, via Microsoft Planetary Computer STAC) | Free and open Copernicus licence, "Contains modified Copernicus Sentinel data 2026" |
| Open-Meteo (forecast, marine, air quality) | Weather centre on the sensors screen (live, not stored) | CC BY 4.0 |
| RainViewer | Rain radar overlay | Free API, attribution shown in the app |

## 3D aircraft models
`assets/models/dji/*.glb` are DJI's own product models, downloaded from DJI's public product pages. **DJI has not licensed them to us**; they are not covered by this repository's MIT licence. Details and original URLs: [`assets/models/dji/NOTICE.md`](assets/models/dji/NOTICE.md). If a file is removed, the app falls back to its own code-built likenesses (`src/ui/dronemodels.js`).

## Brand
The Dhafra Guard name and logo (`assets/brand/kit/`) belong to the project founder. They are included so the prototype runs as designed; they are not MIT licensed. No government or DJI endorsement is implied.

## Media
Aerial and scene imagery in `assets/media/` is AI-generated for this prototype unless `docs/DATA_PROVENANCE.md` says otherwise; openly licensed photos and clips in `assets/media/open/` are credited in `assets/media/open/README.md`.

## Esri World Imagery and reference layers (loaded live, not stored)
Satellite imagery, roads and place names in the flight view, digital twin and operations wall are tiles from Esri's World Imagery, World Transportation and World Boundaries and Places services, shown with the credit "Esri, Maxar, Earthstar Geographics" (and HERE for roads) on screen.

## Microsoft Global ML Building Footprints (ODbL)
`data/geo/al-mirfa-buildings.json` contains building footprints around Al Mirfa derived from Microsoft's Global ML Building Footprints (Open Data Commons Open Database License) and from OpenStreetMap contributors (ODbL). Heights are estimates except where OpenStreetMap tags them.

## TensorFlow.js and COCO-SSD (loaded at runtime, not stored)
The neural layer of Smart Vision loads TensorFlow.js 4.22 and the COCO-SSD 2.2.3 model (MobileNet v2) from the jsDelivr CDN and Google's model storage. Both are Apache License 2.0 (Google LLC). Detection runs on the user's device.

## ONNX Runtime Web (loaded at runtime, not stored)
Smart Vision's litter detector runs in the browser with ONNX Runtime Web 1.31.1, loaded from the jsDelivr CDN. MIT License, Copyright (c) Microsoft Corporation.

## Dhafra Guard litter detector (models/dhafra-litter-v1.onnx)
Trained for this project with the code in `ml/`. Its backbone starts from torchvision's MobileNetV3-Large ImageNet weights (BSD 3-Clause License, Copyright (c) Soumith Chintala 2016, All rights reserved). Training used the UAVVaste dataset by Marek Kraft, Mateusz Piechocki, Bartosz Ptak and Krzysztof Walas (Poznan University of Technology), licensed CC BY 4.0: https://github.com/PUTvision/UAVVaste, https://doi.org/10.5281/zenodo.8214061. Paper: "Autonomous, Onboard Vision-Based Trash and Litter Detection in Low Altitude Aerial Images Collected by an Unmanned Aerial Vehicle", Remote Sensing 13(5):965, 2021. The dataset itself is not stored in this repository.
