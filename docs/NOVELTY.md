# Novelty: how Dhafra Guard compares with existing tools

Many good tools already cover parts of coastal litter work. This page compares Dhafra Guard with established categories of tools, using one or two well-known examples of each. Every cell is based only on what the vendor's or project's own public pages say. We read them on 18 Dec 2026.

- **Yes**: the page states it.
- **Partly**: the page states something close, or only part of it.
- **Not stated**: we did not see it on the pages we read. The product may still do it, or do it with setup or add-ons.
- **No**: it is outside what the tool is (for example, a dataset has no crew assignment).

## The matrix

Columns: (1) detects litter in imagery; (2) public reporting; (3) a person reviews AI finds; (4) explainable priority; (5) crew assignment with capacity and shift; (6) field app with after-photo verification; (7) a case closes only on evidence; (8) audit log; (9) drone survey planning with battery health; (10) works with zero drones.

| Category and example | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Citizen litter app: **Litterati** | Partly (a) | Yes | Partly (a) | Not stated | Not stated | Not stated | Not stated | Not stated | No | Yes |
| Drone fleet platform: **DJI FlightHub 2** | Partly (b) | Not stated | Partly (b) | Not stated | Not stated | Not stated | Not stated | Not stated | Partly (c) | No |
| GIS field and dashboard apps: **Esri ArcGIS Survey123, Dashboards, Workforce** | Partly (d) | Yes (e) | Not stated | Not stated | Partly (f) | Partly (g) | Not stated | Not stated | Not stated | Yes |
| Open litter datasets and models: **TACO**, **UAVVaste** | Yes (h) | No | No | No | No | No | No | No | No | Not applicable |
| Municipal service requests (311): **SeeClickFix 311 CRM (CivicPlus)** | Not stated | Yes | Not stated | Not stated | Partly (i) | Not stated | Not stated | Not stated | Not stated | Yes |
| Field service management: **Salesforce Field Service** | Not stated | Not stated | Not stated | Partly (j) | Yes (k) | Partly (l) | Not stated | Not stated | Not stated | Yes |
| Case and ticketing tools: **Jira Service Management** | Not stated | Partly (m) | Not stated | Partly (n) | Not stated | Not stated | Not stated | Yes (o) | Not stated | Yes |
| **Dhafra Guard** (this repo) | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes |

Notes on the cells:

- (a) Litterati: "If the LitterAI is active, you will see tag suggestions from our AI-based litter recognition model." The user takes the photo and confirms or adds tags. This tags a phone photo; it does not find items in aerial imagery.
- (b) FlightHub 2: onboard AI recognition shows "recognized targets" live, with default visible light and infrared detection algorithms and target alerts. Litter is not named as a target. DJI's manual also says recognized items can be converted into annotations by hand (seen in a search result from fh.dji.com only).
- (c) FlightHub 2: flight route planning, low-battery alerts in the cockpit, and dock battery statuses including "maintenance required" (the last seen in a release-notes search result only). We did not see per-pack battery health used to decide which aircraft may fly a survey.
- (d) Survey123: "AI-powered image, text, and audio analysis (beta)". Litter detection is not named.
- (e) Survey123: "Complete publicly shared surveys without signing in to ArcGIS".
- (f) Workforce: dispatchers "create assignments and send them to mobile workers". Capacity and shift rules are not stated.
- (g) Survey123: forms can capture photos and work offline. An after-photo step that verifies a clean-up would be a form the customer designs.
- (h) TACO: "an open image dataset for litter detection and segmentation" (1,500 images, 4,784 annotations). UAVVaste: 772 aerial images with 3,716 hand-labelled annotations, built for onboard detection on drones. These are research datasets and models, not operating tools.
- (i) SeeClickFix: "Integrate request and work order management". Assignment rules are not described.
- (j) Salesforce: the optimizer builds schedules from "scheduling policies that define your organizational priorities and constraints". A per-case explanation of priority is not stated.
- (k) Salesforce: resources by skills, location and availability, capacity-based resources (for example "four service appointments a day") and shift templates.
- (l) Salesforce: an "offline-first" mobile app. An after-photo verification step is not stated.
- (m) Jira Service Management: customers raise requests through request types. It is built for service desks, not public litter reports from a beach.
- (n) Jira Service Management: queues are usually sorted by SLA, with a clock to the next target. This is a due time, not a priority built from stated factors.
- (o) Jira Service Management: audit log events exist; some categories need a higher coverage level.

## What we claim, and what we do not

**None of the parts is new on its own.** Litter detection models, public reporting apps, drone fleet platforms, crew scheduling, offline field apps and audit logs all exist, as the matrix shows.

**What we claim is the combination.** Dhafra Guard joins these steps into one workflow for one coastline, from observation to verified action: a drone or phone observation, a person's review of what the AI is unsure of, an explained priority and due time, a crew picked by capacity, distance and shift, offline field work with an after photo, a case that closes only on evidence, and an audit log of every step. Drone survey planning checks aircraft and battery health first, and the same workflow runs with no drones at all from public and crew reports. Wildlife sightings are stored at zone level only.

**Search scope.** We searched the public web and the vendor and project pages listed below, across the seven categories in the matrix, on 18 Dec 2026. In that search we did not find one tool that does all of these. We do not claim that no similar system exists anywhere: a customer could assemble much of this from several products with integration work, and products change.

**It is built and working.** On test data, in this repository:

- Judges' three-minute path: [judges.html](../judges.html)
- Smart Vision lab, where a detection becomes an observation: [index.html#/vision](../index.html#/vision)
- Operations agent, which proposes next steps and writes each one to the audit log: [index.html#/agent](../index.html#/agent)
- Field app for crews and the public, offline: [field.html](../field.html)
- Rules in code: priority in `src/domain/priority.js`, crew suggestions by capacity and shift in `src/domain/store.js`, the evidence rule for closing a case in `src/domain/store.js`, aircraft and battery health in `src/domain/fleet.js`, wildlife privacy in `src/ui/wildlife.js`.

Limits: the drone link in the demo is a simulation and no commands reach an aircraft. Cases, crews and sensor readings are test records. Detector accuracy is in [MODEL_CARD.md](MODEL_CARD.md), and the dispatch results in [OPERATIONS_RESEARCH.md](OPERATIONS_RESEARCH.md) are simulated.

## Sources

All accessed 18 Dec 2026.

- Litterati, App FAQs: https://www.litterati.org/app-faqs
- DJI FlightHub 2, product page: https://enterprise.dji.com/flighthub-2
- DJI FlightHub 2 user manual, Virtual Cockpit: https://fh.dji.com/user-manual/en/real-time-project-information/virtual-cockpit.html
- DJI FlightHub 2 user manual, Annotation Management: https://fh.dji.com/user-manual/en/annotation-management.html
- DJI FlightHub 2 user manual, release notes (seen as a search result only): https://fh.dji.com/user-manual/en/release-notes/release-notes-public.html
- DJI FlightHub 2 user manual, Device Management (seen as a search result only): https://fh.dji.com/user-manual/en/organization-management/device-management.html
- Esri, ArcGIS Survey123 overview: https://www.esri.com/en-us/arcgis/products/arcgis-survey123/overview
- Esri, ArcGIS Dashboards overview: https://www.esri.com/en-us/arcgis/products/arcgis-dashboards/overview
- Esri, ArcGIS Workforce overview: https://www.esri.com/en-us/arcgis/products/arcgis-workforce/overview
- Proença and Simões, "TACO: Trash Annotations in Context for Litter Detection", arXiv, 2020: https://arxiv.org/abs/2003.06975
- Kraft, Piechocki, Ptak and Walas, "Autonomous, Onboard Vision-Based Trash and Litter Detection in Low Altitude Aerial Images Collected by an Unmanned Aerial Vehicle", Remote Sensing 13(5) 965, MDPI, 2021 (introduces UAVVaste): https://www.mdpi.com/2072-4292/13/5/965
- CivicPlus, SeeClickFix 311 CRM: https://www.civicplus.com/seeclickfix-311-crm/
- Salesforce, Field Service Key Concepts and Glossary (seen as a search result only): https://help.salesforce.com/s/articleView?id=sf.fs_key_concepts.htm&language=en_US&type=5
- Salesforce, Field Service Management Software (seen as a search result only): https://www.salesforce.com/service/field-service-management/
- Salesforce, Field Service Implementation Handbook, shift templates (seen as a search result only): https://www.salesforce.com/in/blog/salesforce-field-service-implementation-guide/
- Atlassian, What are queues? (seen as a search result only): https://support.atlassian.com/jira-service-management-cloud/docs/what-are-queues/
- Atlassian, Audit log events in Jira Service Management (seen as a search result only): https://confluence.atlassian.com/security/audit-log-events-in-jira-service-management-1402421250.html
