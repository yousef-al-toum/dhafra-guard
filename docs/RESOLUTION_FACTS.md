# Resolution facts used in the app and the pitch

Used by the "Why we send a drone" panel on the Satellite page (`src/ui/resolution.js`) and the final pitch.
Each figure is the sensor's ground sampling distance (pixel size on the ground). It is not detection accuracy.

| Sensor | Pixel size | Revisit and cost | Source |
|---|---|---|---|
| MODIS (Terra, Aqua) | 250 m (bands 1-2), 500 m (3-7), 1 km (others) | Daily, free | NASA MODIS specifications, modis.gsfc.nasa.gov |
| Landsat 8 and 9 | 30 m optical (OLI), 15 m panchromatic; thermal (TIRS) 100 m native, delivered resampled to 30 m | 8 days with both satellites, free | USGS Landsat 8 and 9 mission pages, usgs.gov |
| Sentinel-2 A/B/C | 10 m (blue, green, red, near infrared), 20 m (red edge, SWIR), 60 m (atmospheric) | About 5 days, free | ESA Sentinel-2 User Handbook, sentinels.copernicus.eu |
| Premium commercial optical | About 30 cm for selected products | Tasked, paid per image, needs clear sky | Vendor product sheets (checked as a class, no vendor named) |
| DJI Mavic 3 Enterprise (Mavic 3E) | About 2.7 cm at 100 m altitude (DJI: GSD = H / 36.5 cm). We use 5 cm as a conservative figure | On demand, needs a flight permission | DJI Mavic 3E specifications, enterprise.dji.com |

Arithmetic: 10 m / 5 cm = 200 times finer along each side, 200 × 200 = 40,000 drone samples inside one Sentinel-2 pixel.

## The demonstration image
`assets/media/stills/beach-tideline-a.jpg` is an AI-generated illustrative top-down beach frame (see DATA_PROVENANCE.md).
Its width is estimated at about 6 m from the drink bottles in it (about 25 cm long, about 80 px of 1920). The panel
averages it down to each pixel size in the browser. It shows what each sensor could physically record. It is not
satellite data, and the satellite views in the panel are simulated by downsampling.

## What resolution does not tell you
- A finer pixel makes a detection possible; it does not make it right. Our detector accuracy is reported separately (MODEL_CARD).
- Sharpening, digital zoom and AI upscaling cannot recover detail the sensor never recorded. They can only guess it.
- Sentinel-2 can show that an area changed (green cover, moisture, water, bare ground). It cannot show a bottle, a bag or a net.

Check the links before the final; figures are from the agencies' and maker's published specifications.
