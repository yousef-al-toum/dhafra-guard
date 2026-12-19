# Dhafra Guard: deployment feasibility and economics

This note covers what it would take to run Dhafra Guard on the Al Mirfa coast in Al Dhafra, what it would cost, and what still needs permission or proof. All figures come from the cost model in `src/domain/economics.js`. The tables below were printed by `node tools/economics/table.mjs` and pasted in unchanged. Change an input in the model and run the script again to update them.

**No endorsement.** Dhafra Guard has no government endorsement, procurement, contract or partnership. No authority has reviewed this plan. Names of authorities appear only because their rules or permissions apply.

## Revision 2 (19 Dec 2026): thermal-enabled initial fleet

Revision 2 replaces the fleet in the plan. The sections after this one are **Revision 1 (18 Dec)** and stay as the historical baseline. The Rev 2 figures come from `src/domain/pilotplan.js` and are checked by `tests/pilotplan.test.mjs`; each input is labelled listed, assumption, calculated or missing.

**Fleet.** 1 DJI Mavic 3E (mapping, RTK option), 1 DJI Mavic 3T (thermal: wildlife counts, night and heat work) and 5 to 10 DJI Mini 3 for routine RGB patrol. The reference pilot uses 6 Mini 3, so 8 aircraft. The app's fleet page and the mission assistant use this fleet.

| Scenario | Aircraft | Setup (AED) | 3-year total cost (AED) | 90-day pilot envelope (AED) | Cost per mission (AED) |
|---|---|---|---|---|---|
| Initial: 5 Mini 3 | 7 | 201,572 | 1,788,503 | 254,096 | 864 |
| Reference: 6 Mini 3 | 8 | 204,275 | 1,796,186 | 257,214 | 868 |
| Expanded: 10 Mini 3 | 12 | 215,085 | 1,826,916 | 269,684 | 883 |

- Setup includes a 15% contingency. The 3-year total includes staff time at AED 100 per hour (322,000 a year), which is reassigned staff, not new cash. Cash only over 3 years: 822,503 / 830,186 / 860,916.
- Adding Mini 3 scouts is cheap: going from 5 to 10 adds AED 13,513 of setup. Staff time and permits drive the cost, not aircraft.
- Cost per mission assumes 690 missions a year. The manual patrol comparator is AED 900 (planning assumption), so the drone service is close to break-even on cost alone; the case for it is coverage, evidence and verified clean-ups, not a cash saving.
- **Software first, no aircraft:** setup AED 31,000 and AED 69,700 cash in year one. A software-only offer (AED 45,000 setup, AED 48,000 a year) breaks even if it saves 1.16 staff hours per case on 690 cases a year. We have not measured that saving; the pilot is how it gets measured.
- **Missing:** GCAA operational permission and camera clearance fees, EAD permission fees and real supplier quotes. The model keeps them as missing rather than guessing.

## How to read the numbers

- Every line item has a basis. **List price**: a public price, with the source URL and the date we read it (18 Dec 2026). **Planning assumption**: our own estimate, with the reasoning in the model. **Unknown**: a cost we could not find published, left out of the totals and listed. **Quote**: none exist yet, so none are used.
- Prices are AED including 5% VAT. Retail prices change and stock was low on the day we checked; a real purchase needs supplier quotes.
- **Staff time is a cost, not a saving.** The model values staff hours at AED 100 per hour (a planning assumption) and shows them apart from cash, because existing crews and staff are reassigned rather than hired. Nothing here claims money saved.
- **Cost per mission** spreads CAPEX over the equipment life (3 years by default) and adds all yearly costs, staff time included. **Cash cost per mission** leaves staff time out.
- **Break-even** is the number of missions per week at which our full cost per mission equals the cost of one manual shoreline patrol. The default patrol cost is AED 900 (2 staff for 4 hours plus vehicle use), a planning assumption the user should replace with the authority's own figure. Break-even means the costs match. It becomes a cash saving only if manual patrols actually stop.

### Verified list prices and assumptions

| Price | Basis | Source |
|---|---|---|
| DJI Mavic 3 Enterprise, AED 13,545 | List price, UAE retailer | djistores.ae, read 18 Dec 2026. Other UAE listings that day ranged from about AED 11,800 to 14,900 |
| DJI Mini 4 Pro base kit, AED 2,399.25 | List price, UAE retailer | djistores.ae, read 18 Dec 2026 (shown out of stock) |
| GCAA operator accreditation, AED 5,000 on issue and AED 5,000 each year | Published fee as reported | Cabinet Decision No. 58 of 2024, reported by Gulf Today. The official fee table was not checked |
| GCAA pilot certificate, AED 100 every 5 years | Published fee as reported | Same source |
| Sentinel-1 and Sentinel-2 satellite data, free | List price | Copernicus Data Space |
| Mini 4 Pro battery, about AED 382 | Planning assumption | DJI store list price USD 99 (US region) at the AED peg plus 5% VAT; no UAE price found |
| Mavic 3E battery kit (3 packs and hub), AED 2,399 | Planning assumption | Seen in UAE search results; the page could not be opened to confirm |
| Controllers, phones, chargers, field kit, hosting, data, insurance, training, maintenance, loss reserve, aircraft registration | Planning assumptions | Reasons are in `PRICES` in the model |
| GCAA operational permission and camera security clearance; EAD permission for protected areas | Unknown | No published fee found |

The two aircraft prices are higher than the planning costs written earlier in `src/domain/aircraft.js` (AED 11,800 and 2,700 were planning figures; the Mini figure there is for an RC 2 kit). The model uses the retailer prices.

## Why software-first works with zero drones

Most of the value in Dhafra Guard is the workflow, not the aircraft: a report comes in, a reviewer checks it, a case opens with a priority, a crew gets a task, the crew sends an after photo, and the case closes only when the clean-up is verified. That loop runs on phones.

At level 1 the inputs are public reports through QR posters and the field app, crew photos taken on the phones they already carry, and free Sentinel-2 imagery for context. The existing clean-up crews do the work they already do, with a queue, a map and a record. The cash cost is mainly hosting and software upkeep. This level tests the hardest question first: will reviewers and crews use the workflow? Aircraft are added only when that answer is yes and the data shows where coverage is missing.

## The three levels

- **Level 1, software-first.** Phones, posters, public satellite data, existing crews. No aircraft, no flight permissions.
- **Level 2, controlled pilot.** One Mavic 3 Enterprise and two Mini 4 Pro scouts at Al Mirfa, two trained pilots, one GCAA operator accreditation. Equipment lands near the earlier planning allowance of AED 20,000 to 30,000.
- **Level 3, regional hybrid.** Two Mavic 3 Enterprise and five to ten Mini 4 Pro scouts across the Al Dhafra coast, four pilots. With six scouts the equipment sits inside the earlier allowance of AED 48,000 to 75,000; with ten scouts it goes above it (see the last table). Thermal (Mavic 3T) and multispectral (Mavic 3M) aircraft are later options and are not costed.

### Summary (default inputs, cloud hosting, 3-year equipment life)

| Level | Fleet | Equipment | CAPEX | Annual cash OPEX | Annual staff time | Annual cost (incl. CAPEX / 3) | Missions per year | Cost per mission | Cash cost per mission | Cost per verified clean-up | Break-even vs manual patrol |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1. Software-first | None | AED 3,000 | AED 3,000 | AED 25,800 | AED 52,900 | AED 79,700 | 230 | AED 347 | AED 117 | AED 578 | 1.3 missions per week |
| 2. Controlled pilot | 1 Mavic 3E, 2 Mini 4 Pro | AED 30,171 | AED 42,121 | AED 56,000 | AED 138,000 | AED 208,040 | 276 | AED 754 | AED 254 | AED 1,508 | 4.2 missions per week |
| 3. Regional hybrid | 2 Mavic 3E, 6 Mini 4 Pro | AED 65,568 | AED 84,968 | AED 91,255 | AED 322,000 | AED 441,578 | 690 | AED 640 | AED 173 | AED 1,280 | 7.2 missions per week |

### Level 1: Software-first

Phones, QR posters, public satellite data and existing clean-up crews. No aircraft. Inputs: 5 missions per week over 46 weeks, 1.5 staff hours per mission, 4 review hours per week, AED 100 per staff hour, cloud hosting, 3-year equipment life, 0.6 verified clean-ups per mission.

| Item | Type | Qty | Unit | Amount | Basis |
|---|---|---|---|---|---|
| Supervisor tablet | CAPEX | 1 | AED 1,500 | AED 1,500 | planning assumption |
| QR posters and weatherproof signs for public reports | CAPEX | 1 | AED 1,500 | AED 1,500 | planning assumption |
| Crew and reviewer training on the app | CAPEX | 1 | AED 0 | AED 0 | planning assumption |
| Public satellite data (Sentinel-2, Sentinel-1) | OPEX per year | 1 | AED 0 | AED 0 | list price |
| Cloud hosting (12 months) | OPEX per year | 12 | AED 250 | AED 3,000 | planning assumption |
| Mobile data, 1 device(s) x 12 months | OPEX per year | 12 | AED 100 | AED 1,200 | planning assumption |
| Software maintenance, 12 h per month | OPEX per year | 144 | AED 150 | AED 21,600 | planning assumption |
| Crew time: 230 missions x 1.5 h | Staff time per year | 345 | AED 100 | AED 34,500 | planning assumption |
| Review and dispatch time: 4 h x 46 weeks | Staff time per year | 184 | AED 100 | AED 18,400 | planning assumption |
| **CAPEX total** | | | | **AED 3,000** | |
| **Annual OPEX, cash** | | | | **AED 25,800** | |
| **Annual staff time (not new spending)** | | | | **AED 52,900** | |

Sensitivity, cost per mission (cash cost per mission in brackets):

| Missions per week | 0.75 staff h per mission | 1.5 staff h per mission | 2.25 staff h per mission |
|---|---|---|---|
| 3 | AED 403 (AED 194) | AED 478 (AED 194) | AED 553 (AED 194) |
| 5 | AED 272 (AED 117) | AED 347 (AED 117) | AED 422 (AED 117) |
| 10 | AED 173 (AED 58) | AED 248 (AED 58) | AED 323 (AED 58) |

### Level 2: Controlled pilot

One Mavic 3 Enterprise and two Mini 4 Pro scouts at Al Mirfa, two trained pilots. Inputs: 6 missions per week over 46 weeks, 4 staff hours per mission, 6 review hours per week, AED 100 per staff hour, cloud hosting, 3-year equipment life, 0.5 verified clean-ups per mission.

| Item | Type | Qty | Unit | Amount | Basis |
|---|---|---|---|---|---|
| DJI Mavic 3 Enterprise (Universal Edition) | CAPEX | 1 | AED 13,545 | AED 13,545 | list price |
| DJI Mini 4 Pro (base kit, RC-N2 controller) | CAPEX | 2 | AED 2,399 | AED 4,799 | list price |
| Mavic 3 Enterprise battery kit (3 batteries and 100 W charging hub) | CAPEX | 1 | AED 2,399 | AED 2,399 | planning assumption |
| Spare Mini 4 Pro batteries (2 per scout) | CAPEX | 4 | AED 382 | AED 1,528 | planning assumption |
| Mini 4 Pro two-way charging hub and 65 W charger | CAPEX | 2 | AED 350 | AED 700 | planning assumption |
| DJI RC Pro Enterprise controller | CAPEX | 1 | AED 0 | AED 0 | planning assumption |
| DJI RC-N2 controller | CAPEX | 2 | AED 0 | AED 0 | planning assumption |
| Android phone for the RC-N2 and our app | CAPEX | 2 | AED 1,200 | AED 2,400 | planning assumption |
| Supervisor tablet | CAPEX | 1 | AED 1,500 | AED 1,500 | planning assumption |
| Field kit per aircraft (hard case, landing pad, filters, sun shade) | CAPEX | 3 | AED 600 | AED 1,800 | planning assumption |
| QR posters and weatherproof signs for public reports | CAPEX | 1 | AED 1,500 | AED 1,500 | planning assumption |
| Remote pilot course at a GCAA-accredited centre, per pilot | CAPEX | 2 | AED 3,000 | AED 6,000 | planning assumption |
| GCAA drone pilot certificate, per pilot | CAPEX | 2 | AED 100 | AED 200 | list price |
| GCAA operator accreditation, issuance | CAPEX | 1 | AED 5,000 | AED 5,000 | list price |
| GCAA aircraft registration, per aircraft | CAPEX | 3 | AED 250 | AED 750 | planning assumption |
| GCAA operational permission and security clearance for camera use | CAPEX | 1 | unknown | unknown | unknown |
| EAD permission for flights over protected areas (for example Marawah) | CAPEX | 1 | unknown | unknown | unknown |
| Public satellite data (Sentinel-2, Sentinel-1) | OPEX per year | 1 | AED 0 | AED 0 | list price |
| Cloud hosting (12 months) | OPEX per year | 12 | AED 450 | AED 5,400 | planning assumption |
| Mobile data, 4 device(s) x 12 months | OPEX per year | 48 | AED 100 | AED 4,800 | planning assumption |
| Software maintenance, 16 h per month | OPEX per year | 192 | AED 150 | AED 28,800 | planning assumption |
| Pilot and observer time: 276 missions x 4 h | Staff time per year | 1104 | AED 100 | AED 110,400 | planning assumption |
| Review and dispatch time: 6 h x 46 weeks | Staff time per year | 276 | AED 100 | AED 27,600 | planning assumption |
| Annual refresher and procedures drill per pilot | OPEX per year | 2 | AED 1,000 | AED 2,000 | planning assumption |
| GCAA pilot certificate renewal (1/5 per year) | OPEX per year | 2 | AED 20 | AED 40 | list price |
| Maintenance and repairs (10% of aircraft and battery value) | OPEX per year | 1 | AED 2,227 | AED 2,227 | planning assumption |
| Hull insurance (5% of aircraft value) | OPEX per year | 1 | AED 917 | AED 917 | planning assumption |
| Third-party liability insurance per year (fleet policy) | OPEX per year | 1 | AED 2,500 | AED 2,500 | planning assumption |
| GCAA operator accreditation, annual renewal | OPEX per year | 1 | AED 5,000 | AED 5,000 | list price |
| Replacement Mavic 3E battery (1 per aircraft per year) | OPEX per year | 1 | AED 800 | AED 800 | planning assumption |
| Replacement Mini 4 Pro battery (1 per scout per year) | OPEX per year | 2 | AED 382 | AED 764 | planning assumption |
| Aircraft loss reserve (15% of aircraft value per year) | OPEX per year | 1 | AED 2,752 | AED 2,752 | planning assumption |
| **CAPEX total** | | | | **AED 42,121** | |
| **Annual OPEX, cash** | | | | **AED 56,000** | |
| **Annual staff time (not new spending)** | | | | **AED 138,000** | |
| **Not priced (unknown)** | | | | 2 item(s) | unknown |

Sensitivity, cost per mission (cash cost per mission in brackets):

| Missions per week | 2 staff h per mission | 4 staff h per mission | 6 staff h per mission |
|---|---|---|---|
| 3 | AED 908 (AED 508) | AED 1,108 (AED 508) | AED 1,308 (AED 508) |
| 6 | AED 554 (AED 254) | AED 754 (AED 254) | AED 954 (AED 254) |
| 12 | AED 377 (AED 127) | AED 577 (AED 127) | AED 777 (AED 127) |

### Level 3: Regional hybrid

Two Mavic 3 Enterprise and five to ten Mini 4 Pro scouts across the Al Dhafra coast, four pilots. Inputs: 15 missions per week over 46 weeks, 4 staff hours per mission, 10 review hours per week, AED 100 per staff hour, cloud hosting, 3-year equipment life, 0.5 verified clean-ups per mission.

| Item | Type | Qty | Unit | Amount | Basis |
|---|---|---|---|---|---|
| DJI Mavic 3 Enterprise (Universal Edition) | CAPEX | 2 | AED 13,545 | AED 27,090 | list price |
| DJI Mini 4 Pro (base kit, RC-N2 controller) | CAPEX | 6 | AED 2,399 | AED 14,396 | list price |
| Mavic 3 Enterprise battery kit (3 batteries and 100 W charging hub) | CAPEX | 2 | AED 2,399 | AED 4,798 | planning assumption |
| Spare Mini 4 Pro batteries (2 per scout) | CAPEX | 12 | AED 382 | AED 4,584 | planning assumption |
| Mini 4 Pro two-way charging hub and 65 W charger | CAPEX | 6 | AED 350 | AED 2,100 | planning assumption |
| DJI RC Pro Enterprise controller | CAPEX | 2 | AED 0 | AED 0 | planning assumption |
| DJI RC-N2 controller | CAPEX | 6 | AED 0 | AED 0 | planning assumption |
| Android phone for the RC-N2 and our app | CAPEX | 4 | AED 1,200 | AED 4,800 | planning assumption |
| Supervisor tablet | CAPEX | 1 | AED 1,500 | AED 1,500 | planning assumption |
| Field kit per aircraft (hard case, landing pad, filters, sun shade) | CAPEX | 8 | AED 600 | AED 4,800 | planning assumption |
| QR posters and weatherproof signs for public reports | CAPEX | 1 | AED 1,500 | AED 1,500 | planning assumption |
| Remote pilot course at a GCAA-accredited centre, per pilot | CAPEX | 4 | AED 3,000 | AED 12,000 | planning assumption |
| GCAA drone pilot certificate, per pilot | CAPEX | 4 | AED 100 | AED 400 | list price |
| GCAA operator accreditation, issuance | CAPEX | 1 | AED 5,000 | AED 5,000 | list price |
| GCAA aircraft registration, per aircraft | CAPEX | 8 | AED 250 | AED 2,000 | planning assumption |
| GCAA operational permission and security clearance for camera use | CAPEX | 1 | unknown | unknown | unknown |
| EAD permission for flights over protected areas (for example Marawah) | CAPEX | 1 | unknown | unknown | unknown |
| Public satellite data (Sentinel-2, Sentinel-1) | OPEX per year | 1 | AED 0 | AED 0 | list price |
| Cloud hosting (12 months) | OPEX per year | 12 | AED 900 | AED 10,800 | planning assumption |
| Mobile data, 7 device(s) x 12 months | OPEX per year | 84 | AED 100 | AED 8,400 | planning assumption |
| Software maintenance, 24 h per month | OPEX per year | 288 | AED 150 | AED 43,200 | planning assumption |
| Pilot and observer time: 690 missions x 4 h | Staff time per year | 2760 | AED 100 | AED 276,000 | planning assumption |
| Review and dispatch time: 10 h x 46 weeks | Staff time per year | 460 | AED 100 | AED 46,000 | planning assumption |
| Annual refresher and procedures drill per pilot | OPEX per year | 4 | AED 1,000 | AED 4,000 | planning assumption |
| GCAA pilot certificate renewal (1/5 per year) | OPEX per year | 4 | AED 20 | AED 80 | list price |
| Maintenance and repairs (10% of aircraft and battery value) | OPEX per year | 1 | AED 5,087 | AED 5,087 | planning assumption |
| Hull insurance (5% of aircraft value) | OPEX per year | 1 | AED 2,074 | AED 2,074 | planning assumption |
| Third-party liability insurance per year (fleet policy) | OPEX per year | 1 | AED 2,500 | AED 2,500 | planning assumption |
| GCAA operator accreditation, annual renewal | OPEX per year | 1 | AED 5,000 | AED 5,000 | list price |
| Replacement Mavic 3E battery (1 per aircraft per year) | OPEX per year | 2 | AED 800 | AED 1,599 | planning assumption |
| Replacement Mini 4 Pro battery (1 per scout per year) | OPEX per year | 6 | AED 382 | AED 2,292 | planning assumption |
| Aircraft loss reserve (15% of aircraft value per year) | OPEX per year | 1 | AED 6,223 | AED 6,223 | planning assumption |
| **CAPEX total** | | | | **AED 84,968** | |
| **Annual OPEX, cash** | | | | **AED 91,255** | |
| **Annual staff time (not new spending)** | | | | **AED 322,000** | |
| **Not priced (unknown)** | | | | 2 item(s) | unknown |

Sensitivity, cost per mission (cash cost per mission in brackets):

| Missions per week | 2 staff h per mission | 4 staff h per mission | 6 staff h per mission |
|---|---|---|---|
| 8 | AED 650 (AED 325) | AED 850 (AED 325) | AED 1,050 (AED 325) |
| 15 | AED 440 (AED 173) | AED 640 (AED 173) | AED 840 (AED 173) |
| 30 | AED 320 (AED 87) | AED 520 (AED 87) | AED 720 (AED 87) |

### On-premise hosting instead of cloud

| Level | CAPEX (cloud) | CAPEX (on-premise) | Annual cash OPEX (cloud) | Annual cash OPEX (on-premise) | Cost per mission (cloud) | Cost per mission (on-premise) |
|---|---|---|---|---|---|---|
| 1 | AED 3,000 | AED 12,000 | AED 25,800 | AED 24,000 | AED 347 | AED 352 |
| 2 | AED 42,121 | AED 51,121 | AED 56,000 | AED 51,800 | AED 754 | AED 749 |
| 3 | AED 84,968 | AED 98,968 | AED 91,255 | AED 81,655 | AED 640 | AED 633 |

### Scouts plus a few enterprise aircraft, against enterprise aircraft only (level 3 inputs)

| Fleet (8 aircraft) | Aircraft, batteries and chargers | Total CAPEX | Annual cash OPEX | Cash cost per mission | Cost per mission |
|---|---|---|---|---|---|
| 2 Mavic 3E, 6 Mini 4 Pro | AED 52,968 | AED 84,968 | AED 91,255 | AED 173 | AED 640 |
| 8 Mavic 3E, 0 Mini 4 Pro | AED 127,552 | AED 159,552 | AED 114,804 | AED 243 | AED 710 |

### Level 3 with 10 scouts

2 Mavic 3E and 10 Mini 4 Pro: CAPEX AED 102,421, annual cash OPEX AED 98,367, cost per mission AED 659 at 15 missions per week.

## Why scouts plus a few enterprise aircraft cost less

Most routine flights are a first look: is there litter at this report, has the tide line changed, did the crew finish. A Mini 4 Pro does that with a 48 MP camera, weighs 249 g and costs about a sixth of a Mavic 3E. The Mavic 3E is kept for the work that needs it: mapping with a mechanical shutter, zoom for distant checks, RTK when an area must be measured, and evidence for verification.

The comparison table above holds everything equal except the fleet. With level 3 inputs, an all-enterprise fleet of the same size costs far more in equipment and more in cash per mission, because hull insurance, maintenance and the loss reserve all scale with aircraft value. Small scouts are also the aircraft most likely to be lost over water, and a lost scout costs about AED 2,400 rather than AED 13,500.

The trade-offs are real. The Mini 4 Pro has a lower wind limit (10.7 m/s against 12 m/s), no zoom, no RTK, and consumer-class build. On windy shamal days the enterprise aircraft fly and the scouts stay grounded.

## Why commercial aircraft and SDKs lower the risk

- The aircraft are certified products with obstacle sensing, return to home, geofencing and published limits. We do not build or maintain airframes.
- Both connection paths are published by the manufacturer: DJI Cloud API for the Mavic 3E (telemetry, live video and media upload through DJI Pilot 2) and DJI Mobile SDK V5 for the Mini 4 Pro (our own phone app). The pilot always keeps flight authority.
- Spare parts, batteries and repair come through UAE retailers.
- Our risk is in software we control: the workflow, the review queue and the detector.

**What is not integrated yet.** The app simulates flights today. No command reaches an aircraft. No DJI SDK code runs in the repository. The Cloud API path for the Mavic 3M is not confirmed for current firmware. The litter detector has not been calibrated on real drone photos from Al Dhafra. These are the first engineering tasks of the 90-day pilot.

## Operating model
Dhafra Guard is designed around existing authorities and teams. Who would do what in a pilot (proposed; nothing is agreed):

| Role | Proposed owner | What they do in Dhafra Guard |
|---|---|---|
| Sponsor and operations centre | Al Dhafra Region Municipality | Sets priorities, watches the board, verifies clean-ups, answers crew escalations |
| Environmental specialists | EAD | Reviews possible oil, wildlife and protected-area cases; owns permits for protected areas |
| Drone operator | An accredited operator (in-house or contracted) | Plans missions, submits applications on the UAE Drones platform, flies, maintains aircraft and batteries |
| Collection crews | Municipal teams or the waste-collection contractor | Take tasks on the phone app, clean, add evidence |
| Platform | Dhafra Guard team | Hosting in an approved environment, model updates, training, support |

- **Maintenance:** aircraft service hours, battery health and grounding are tracked in the fleet module; spare parts and repairs come through DJI's existing service network.
- **Training:** GCAA-accredited pilot training is in the cost model (4 courses); crew training on the phone app is part of Phase 0.
- **Governance:** every AI suggestion, override and approval is in the audit log; model updates are versioned and reviewed before use; data ownership stays with the sponsor.

## Regulation and permissions

- **GCAA.** Professional drone work in the UAE needs an accredited operator, registered aircraft, pilots trained at a GCAA-accredited centre, and permission for each operation through the UAE Drones platform. Camera use can need a security clearance. Earlier planning notes cite about three weeks for operator authorisation and 14 working days for operational permission; confirm both with GCAA. Rules have changed often (individual drone use was restricted until January 2025, and planning notes mention a 2026 safety decision on drone flights that we have not verified), so check the current status before any flight.
- **EAD.** Flights over or near protected areas such as the Marawah Marine Biosphere Reserve need Environment Agency Abu Dhabi permission. We found no published fee or timeline. Level 1 needs no flight permission at all.
- **Privacy of imagery.** Beaches and the corniche have people on them. Plan flights away from crowds and homes, blur faces and number plates before sharing, keep images on authorised hosting, set a retention period, and follow the UAE personal data law (Federal Decree-Law No. 45 of 2021) and the authority's own rules. If data must stay in the UAE, host it there (cloud region or on-premise).
- **Wildlife disturbance.** Dugongs, turtles and nesting seabirds react to aircraft. Agree minimum heights, buffer distances and closed seasons with EAD; avoid hovering over animals; keep sighting locations at protected-area level in the app, as it does today.

## Government pilot roadmap: a baseline, then three phases

Each stage ends with a gate. If the gate is not met, the pilot stops or stays at the current level.

**Phase 0, days 0 to 30: requirements and baseline**
- Agree the use case, sponsor and operational owner; map the stakeholders (municipality, waste services, EAD, GCAA, community).
- Count the baseline: reports per week, time from report to clean-up, crew hours, and how clean-ups are verified today.
- Choose the pilot sites around Al Mirfa; start GCAA and, if needed, EAD applications; agree privacy and retention rules.
- Run level 1 with a small group of reviewers and crews.
- **Gate:** baseline recorded, permissions route known, level 1 in use by real staff.

**Phase 1, days 31 to 90: initial regional pilot**
- Start with the Rev 2 reference fleet: the Mavic 3E for mapping, the Mavic 3T for thermal wildlife work and 6 Mini 3 for routine patrol. Grow toward 10 Mini 3 only if the patrol data shows a coverage gap.
- Fly approved equipment only (level 2) with trained, certified pilots, after permissions are issued.
- Run the detector in shadow mode: it suggests, people decide, and every suggestion is compared against field truth.
- Calibrate the detector on Al Dhafra photos and record false positives and misses by class, tide and light.
- Test the workflow end to end: report, review, task, clean-up, verified close. Track cost per verified clean-up with the model.
- **Gate:** measured time and cost against the baseline, an acceptable false-positive rate agreed with the reviewers, no safety or privacy incidents.

**Phase 2, alongside and after Phase 1: operational validation**
- Measure what the pilot claims, against the Phase 0 baseline: detection precision and recall on Al Dhafra flights, false positives per patrol, coverage per week, time from sighting to verified clean-up, cost per verified clean-up, operator and crew workload, and usability with the real teams.
- Check regulatory readiness: every flight with a recorded official reference, no airspace or privacy incident, Remote ID and registration in order.
- **Gate:** the measures meet targets agreed with the sponsor before the pilot starts, or the pilot changes or stops.

**Phase 3, days 91 to 180 and later: regional expansion**
- Add aircraft or sites only where the pilot data shows a gap (level 3 if justified).
- Integrate with authorised systems (incident, GIS, asset) through their approved interfaces, and move hosting to the authority's approved environment.
- Write standard operating procedures, a training plan and a maintenance schedule.
- Set governance: data ownership, audit of every AI suggestion and override, model update rules, and review of this cost model with real quotes.
- **Gate:** a decision by the authority, on the evidence, whether to continue, change or stop.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Permissions take longer than planned or are refused | Level 1 needs none; start applications on day 1; keep flights inside approved areas |
| Summer heat above the 40 °C aircraft limit, shamal wind | Fly at dawn; the model assumes 46 working weeks; scouts ground first, enterprise aircraft fly in higher wind |
| Detector errors on real coast photos | Shadow mode, calibration on Al Dhafra photos, people confirm low-confidence detections |
| Aircraft loss over water | Loss reserve in the model, cheap scouts for routine flights, return-home settings, spare batteries |
| Privacy complaints | Flight planning away from crowds, blurring, retention limits, authorised hosting |
| Wildlife disturbance | Heights, buffers and closed seasons agreed with EAD; no hovering over animals |
| Staff do not adopt the workflow | Start at level 1, train in short sessions, measure use before buying aircraft |
| Prices and fees differ from this note | Replace planning assumptions with supplier quotes and the official fee table before any budget request |
| Vendor dependence on one manufacturer | Ingest by open formats (images with location metadata, GeoJSON), so other aircraft can be added |

## Not covered

Vehicles, salaries of new hires, commercial high-resolution satellite imagery, thermal and multispectral aircraft, drone docks, and integration work with government systems are not in the model. Each would need its own estimate.
