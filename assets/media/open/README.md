# Open media for Dhafra Guard

Real, openly licensed imagery and geodata of Al Dhafra (Abu Dhabi, UAE). Every file here is listed in
`MANIFEST.json` with its source page, author, licence, licence link, attribution line, retrieval date and notes.

## Rules for this folder

- Only files with a licence that allows reuse in a public open-source repo: CC0, public domain, CC BY, CC BY-SA
  (photos and video), CC BY 4.0 (satellite) and ODbL (OpenStreetMap data).
- Sources are limited to EOX Sentinel-2 cloudless, NASA (via Wikimedia Commons), Wikimedia Commons and
  OpenStreetMap through the Overpass API. No Google, Bing or Esri imagery.
- Show the attribution wherever a file is displayed (an image caption, a credits panel or the About page is fine).
- CC BY-SA files stay CC BY-SA when edited (cropped, resized, re-encoded). Share any changed version under the same licence.
- OpenStreetMap extracts are under ODbL: keep "(c) OpenStreetMap contributors" visible on any map that uses them.
- Photos were chosen to avoid identifiable private individuals. Wildlife coordinates are region level on purpose.
- Images were resized to at most 1920 px and saved as JPEG q80 with EXIF and other metadata removed.
  Satellite mosaics are JPEG q82, at most 3000 px wide.
- Some items are species or habitat references from outside Al Dhafra (Abu Dhabi city mangroves, Al Wathba
  flamingo, Red Sea dugong). The `place` and `notes` fields say so; do not caption them as Al Dhafra.
- Raw downloads and the scripts that made these files are kept outside the repo.
- This folder is a reference library: only some files are shown in the app. Credit each file as listed here wherever it is shown.

## Satellite mosaics

Layer `s2cloudless_3857` (year 2016) from `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg`,
Web Mercator (EPSG:3857). The 2016 layer is CC BY 4.0. The 2018 and later layers are CC BY-NC-SA 4.0 (non-commercial),
so they were not used. The 2017 layer is CC BY 4.0 but has no coverage over Al Dhafra at these zooms.
The bbox of each mosaic is in `MANIFEST.json`, so the images can be placed on a map as image overlays.
The imagery is a 2016 composite, so newer buildings and roads are missing.

Attribution line: Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)

- `satellite-al-mirfa-s2cloudless-2016.jpg` (CC BY 4.0): Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)
- `satellite-ruwais-jebel-dhanna-s2cloudless-2016.jpg` (CC BY 4.0): Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)
- `satellite-sir-bani-yas-s2cloudless-2016.jpg` (CC BY 4.0): Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)
- `satellite-marawah-region-s2cloudless-2016.jpg` (CC BY 4.0): Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)
- `satellite-liwa-mezairaa-s2cloudless-2016.jpg` (CC BY 4.0): Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)
- `satellite-madinat-zayed-s2cloudless-2016.jpg` (CC BY 4.0): Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)
- `satellite-dalma-island-s2cloudless-2016.jpg` (CC BY 4.0): Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)

## Photos

- `photo-al-mirfa-beach-pier.jpg` (CC BY 3.0): "Al Marfa Beach Adnoc pump 1 - panoramio.jpg" by Rizwan Ullah Wazir, CC BY 3.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Al_Marfa_Beach_Adnoc_pump_1_-_panoramio.jpg)
- `photo-al-mirfa-shoreline.jpg` (CC BY 3.0): "Al Marfa Beach Adnoc pump 3 - panoramio.jpg" by Rizwan Ullah Wazir, CC BY 3.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Al_Marfa_Beach_Adnoc_pump_3_-_panoramio.jpg)
- `photo-al-mirfa-pier.jpg` (CC BY 3.0): "Al Marfa Beach Adnoc pump 8 - panoramio.jpg" by Rizwan Ullah Wazir, CC BY 3.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Al_Marfa_Beach_Adnoc_pump_8_-_panoramio.jpg)
- `photo-al-mirfa-town-roundabout.jpg` (CC BY 3.0): "Al Marfa Tamm center UAE 10 - panoramio.jpg" by Rizwan Ullah Wazir, CC BY 3.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Al_Marfa_Tamm_center_UAE_10_-_panoramio.jpg)
- `photo-ruwais-beach.jpg` (CC BY 3.0): "Ruwais Beach - panoramio.jpg" by greeeen2008, CC BY 3.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Ruwais_Beach_-_panoramio.jpg)
- `photo-sir-bani-yas-arabian-oryx.jpg` (CC BY-SA 3.0): "Sir Bani Yas -Arabisk oryx.JPG" by Losttraveller, CC BY-SA 3.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Sir_Bani_Yas_-Arabisk_oryx.JPG)
- `photo-sir-bani-yas-oryx-shade.jpg` (CC BY-SA 4.0): "SirBaniYas Island UAE 03.jpg" by OasisTravelCruise, CC BY-SA 4.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:SirBaniYas_Island_UAE_03.jpg)
- `photo-sir-bani-yas-hill.jpg` (CC BY-SA 3.0): "Sir Bani Yas - bergstopp.JPG" by Losttraveller, CC BY-SA 3.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Sir_Bani_Yas_-_bergstopp.JPG)
- `photo-sir-bani-yas-panorama.jpg` (CC BY-SA 3.0): "Sir Bani Yas Island Panorama.jpg" by Ismail.alghussein, CC BY-SA 3.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Sir_Bani_Yas_Island_Panorama.jpg)
- `photo-sir-bani-yas-iss.jpg` (Public domain (NASA)): "Sir Bani Yas Island, United Arab Emirates.jpg" by Image taken by the NASA Expedition 22 crew., public domain (NASA), via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Sir_Bani_Yas_Island,_United_Arab_Emirates.jpg)
- `photo-marawah-bu-tinah-island.jpg` (CC BY-SA 4.0): "Bu tinah Island.jpg" by Sami Ullah Majeed, CC BY-SA 4.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Bu_tinah_Island.jpg)
- `photo-marawah-dugongs.jpg` (CC BY-SA 4.0): "Dugongs.jpg" by Sami Ullah Majeed, CC BY-SA 4.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Dugongs.jpg)
- `photo-marawah-region-iss-1.jpg` (Public domain (NASA)): "ISS023-E-17559 - View of United Arab Emirates.jpg" by Earth Science and Remote Sensing Unit, Lyndon B. Johnson Space Center, public domain (NASA), via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:ISS023-E-17559_-_View_of_United_Arab_Emirates.jpg)
- `photo-al-mirfa-region-iss.jpg` (Public domain (NASA)): "ISS039-E-2002 - View of United Arab Emirates.jpg" by Earth Science and Remote Sensing Unit, Lyndon B. Johnson Space Center, public domain (NASA), via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:ISS039-E-2002_-_View_of_United_Arab_Emirates.jpg)
- `photo-liwa-palms-and-dunes.jpg` (CC BY-SA 4.0): "Liwa Oasis palm trees with the desert view.jpg" by Josephyousry, CC BY-SA 4.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Liwa_Oasis_palm_trees_with_the_desert_view.jpg)
- `photo-liwa-fort.jpg` (CC BY-SA 4.0): "Liwa Forts.jpg" by Fkhouri1, CC BY-SA 4.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Liwa_Forts.jpg)
- `photo-liwa-desert-sand.jpg` (CC BY-SA 3.0): "Liwa Desert.JPG" by Jc8136, CC BY-SA 3.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Liwa_Desert.JPG)
- `photo-liwa-tal-moreeb-dune-range.jpg` (CC BY 2.0): "Dune ranges (4184948167).jpg" by Peter Dowley from Dubai, United Arab Emirates, CC BY 2.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Dune_ranges_(4184948167).jpg)
- `photo-liwa-tal-moreeb-dunes.jpg` (CC BY 2.0): "Dunes at Tal Moreb (4185684030).jpg" by Peter Dowley from Dubai, United Arab Emirates, CC BY 2.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Dunes_at_Tal_Moreb_(4185684030).jpg)
- `photo-madinat-zayed-desert-fog.jpg` (CC BY-SA 4.0): "Desert on the way to Madinat Zayed.jpg" by Mathew.k.scaria, CC BY-SA 4.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Desert_on_the_way_to_Madinat_Zayed.jpg)
- `photo-ghayathi-rainy-day.jpg` (CC BY 3.0): "Ghayathi - rainy day - panoramio.jpg" by greeeen2008, CC BY 3.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Ghayathi_-_rainy_day_-_panoramio.jpg)
- `photo-dalma-from-ferry.jpg` (CC BY-SA 4.0): "Landscape view of Dalma island from a ferry.jpg" by Clintonrebeiro, CC BY-SA 4.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Landscape_view_of_Dalma_island_from_a_ferry.jpg)
- `photo-abu-dhabi-mangroves-avicennia.jpg` (CC BY-SA 4.0): "Abu Dhabi Mangroves 3.jpg" by Tam Muthu, CC BY-SA 4.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Abu_Dhabi_Mangroves_3.jpg)
- `photo-abu-dhabi-mangrove-roots.jpg` (CC BY 4.0): "White Mangrove Roots Mangroves Abu Dhabi 2024.jpg" by Sobiarahim, CC BY 4.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:White_Mangrove_Roots_Mangroves_Abu_Dhabi_2024.jpg)
- `photo-greater-flamingo-al-wathba.jpg` (CC BY-SA 4.0): "Walking on Water!! Make Impossible into I M Possible.jpg" by Wildtalesimages, CC BY-SA 4.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Walking_on_Water!!_Make_Impossible_into_I_M_Possible.jpg)
- `photo-dugong-red-sea.jpg` (CC0): "Dugong dugon in Egypt 168378319.jpg" by Jean-Paul Boerekamps, CC0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Dugong_dugon_in_Egypt_168378319.jpg)

## Video

- `video-liwa-annular-eclipse-2019-timelapse.mp4` (CC BY-SA 4.0): "2019-12-26 Annular Solar Eclipse, Liwa, Abu Dhabi, UAE.webm" by Kamranki, CC BY-SA 4.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:2019-12-26_Annular_Solar_Eclipse,_Liwa,_Abu_Dhabi,_UAE.webm)
- `video-dugong-red-sea-clip.mp4` (CC BY-SA 4.0): "Dugong. Seekuh. Дюгонь. Rotes Meerб Ägypten DSCF1102.webm" by Kora27, CC BY-SA 4.0, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Dugong._Seekuh._%D0%94%D1%8E%D0%B3%D0%BE%D0%BD%D1%8C._Rotes_Meer%D0%B1_%C3%84gypten_DSCF1102.webm)

## Geodata (in `data/geo/`)

- `al-mirfa-osm.geojson` (ODbL 1.0): (c) OpenStreetMap contributors, ODbL. https://www.openstreetmap.org/copyright
- `ruwais-osm.geojson` (ODbL 1.0): (c) OpenStreetMap contributors, ODbL. https://www.openstreetmap.org/copyright
- `sir-bani-yas-osm.geojson` (ODbL 1.0): (c) OpenStreetMap contributors, ODbL. https://www.openstreetmap.org/copyright
