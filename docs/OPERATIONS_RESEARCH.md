# Operations research: do the Dhafra Guard rules beat simple baselines?

This page explains how we test our dispatch and survey rules against simple alternatives, and what we found. Everything here is a simulation on the Al Mirfa scenario with stated assumptions. It is not a field result, and it makes no claim that any time, distance or cost was saved in Al Dhafra.

Rerun it yourself from the repo root:

```
node tools/benchmark/run.mjs
```

It takes a few seconds, uses seeds 1 to 200, and writes `docs/benchmark/results.json` and `docs/benchmark/RESULTS.md`. The same command gives byte-identical files. The numbers below are copied from `RESULTS.md`.

Code: `src/domain/benchmark.js` (generator, policies, simulator, metrics, statistics), `tools/benchmark/run.mjs` (runner), `tests/benchmark.test.mjs` (determinism and sanity tests). The rules under test are imported from the product code, not copied: `computePriority` (priority.js), `dueFor` (attention.js), `crewSuggestions` (store.js), `survey` (agent.js), `healthOf` and `canFly` (fleet.js), `travelEstimateMin` and `distanceM` (geo.js).

## 1. The priority index (from `src/domain/priority.js`)

Each case gets a score from 0 to 100: the sum of six factors, each scaled to 0 to 1 and multiplied by a weight.

| Factor | Weight | How the 0 to 1 value is set |
|---|---|---|
| Estimated extent | 25 | 0.6 x min(regions / 4, 1) + 0.4 x min(box area share / 0.06, 1) |
| Public exposure | 20 | Zone value from the fixture (for example Public Beach 0.9, Sabkha 0.2) |
| Habitat sensitivity | 20 | Zone value from the fixture (for example East tidal flats 0.85, nearshore 0.8) |
| Evidence quality | 15 | By source: measured 1.0, human annotation 0.9, model output 0.6, synthetic 0.5, and lower |
| Recurrence | 10 | Closed cases in the same zone in the last 90 days, divided by 3, capped at 1 |
| Access window | 10 | (72 - hours until the tide closes access) / 66, capped to 0 to 1 |

Bands: HIGH from 70, MEDIUM from 45, LOW below. Due times come from `dueFor` in attention.js: 6 h for HIGH, 24 h for MEDIUM, 72 h for LOW, or earlier if the tide window closes first.

**These weights, thresholds and service levels are design choices by the team, not established science.** They are not fitted to data and the score is not a calibrated risk probability. The zone exposure and sensitivity values are scenario assumptions pending a check against public GIS layers. The benchmark tests what these choices do in simulation; it does not prove they are the right choices.

## 2. The crew choice (from `crewSuggestions` in `src/domain/store.js`)

For a case, every crew is checked in this order: has the skill (only the Marine Sampling Team takes possible oil, and it does no clean-ups), is on shift, has a free slot under its capacity. Crews that pass are ranked by straight-line distance to the site, nearest first. Free slots and shift are filters, not weights in a score. The DHAFRA policy calls this function unchanged.

One difference from the app: the app measures distance from the crew's base, because it does not track crews live. In the simulator the crew is placed where it will be after its queued work, for all policies alike. That is an assumption that the field app would know where the crew is.

## 3. The dispatch simulator

A small discrete-event simulation of one day at Al Mirfa, run to 48 hours so night and next-morning work is counted.

**Scenario (seeded with mulberry32).** N incidents arrive at random between 06:00 and 22:00. All of the following are assumptions:

- Mix: litter 50%, campsite waste 20%, nets 20%, possible oil 10%. Campsite waste goes to the beach, corniche or sabkha; nets to the pier, nearshore, flats or beach; possible oil to the nearshore, pier or flats; litter to any zone. Zones are the six real fixture zones; each item is placed up to about 400 m from the zone centre.
- Size: small 50%, medium 35%, large 15%, turned into 1, 2 to 3, or 4 to 6 reviewed regions for the extent factor.
- Evidence source: measured 20%, human annotation 40%, model output 30%, synthetic 10%.
- Recurrence: 0 to 3 closed cases per zone in the past 90 days.
- Tide: the access window for East tidal flats, Public Beach and Corniche (west) closes at a random time 8 to 40 hours after midnight.
- Load: 15, 25 (main case) and 35 incidents a day.

**Crews.** The four fixture crews with their real capacity and skills. Shift hours are assumptions: crews marked on shift work 06:00 to 18:00; Crew C (night) works 18:00 to 02:00. A crew works its tasks one after another; capacity is how many tasks it may hold at once (working plus queued), as in the app. Work already started or queued continues after the shift ends and is counted as overtime.

**Time.** Travel time is `travelEstimateMin` from geo.js: straight-line distance x 1.4 detour at 30 km/h. The boat uses the same estimate (an assumption). Time on site is an assumption: small 30 min, medium 60 min, large 120 min; nets take 1.5 times as long; a possible-oil sampling visit takes 90 min. Review and confirmation are assumed instant, and the time a person takes to approve a guarded dispatch (HIGH, sensitive habitat, oil) is not modelled. Return trips to base are not counted.

**Policies.** Every policy obeys the same hard limits (skill, shift, capacity), and none waits for a crew that is busy if another item can be served.

| Policy | Order of waiting items | Crew chosen |
|---|---|---|
| FCFS | Arrival order | The free crew with the fewest active tasks |
| NEAREST | Arrival order | The nearest free crew |
| RANDOM | Random (seeded) | A random free crew |
| DHAFRA | Priority index, then earliest due time, then arrival | `crewSuggestions`: first crew that passes the filters, nearest first |

**Metrics.** Response time is from the report to the crew arriving on site. Missed due time counts items finished after their due time or not finished. Sensitive-habitat exposure adds up, for every item in a zone with habitat sensitivity 0.7 or more, the hours from report to finished clean-up. Utilisation is busy time (travel and work) as a share of shift time on day 1; it is reported but no winner is declared, because doing the same work with less travel lowers it.

**Statistics.** For each metric we give the mean over seeds, the standard deviation and a 95% interval of the mean (normal approximation). DHAFRA is compared with each baseline on the same seed: wins, losses and ties, and the mean paired difference with its 95% interval. We call a result better or worse only when that interval leaves zero. HIGH-priority items do not occur in every seed, so that metric uses 125, 159 and 178 seeds at the three loads.

## 4. Dispatch results

Main case, 25 incidents a day, 200 seeds (mean across seeds):

| Metric | FCFS | NEAREST | RANDOM | DHAFRA |
|---|---|---|---|---|
| Mean response time (h) | 1.31 | 1.35 | 1.38 | 1.45 |
| p90 response time (h) | 3.50 | 3.53 | 3.65 | 4.13 |
| Mean response, HIGH priority (h) | 1.06 | 1.08 | 1.21 | 0.81 |
| Mean response, sensitive habitat (h) | 1.55 | 1.55 | 1.62 | 1.53 |
| Items missing their due time | 0.95 | 0.99 | 1.02 | 0.88 |
| Total crew travel (km) | 69.41 | 63.65 | 70.16 | 63.16 |
| Sensitive-habitat exposure (item-hours) | 21.56 | 21.58 | 22.19 | 21.38 |
| Crew utilisation, day 1 | 62.0% | 61.6% | 62.1% | 61.5% |

Surge case, 35 incidents a day:

| Metric | FCFS | NEAREST | RANDOM | DHAFRA |
|---|---|---|---|---|
| Mean response time (h) | 2.72 | 2.77 | 2.75 | 3.12 |
| p90 response time (h) | 7.19 | 7.21 | 7.82 | 9.47 |
| Mean response, HIGH priority (h) | 2.14 | 2.20 | 2.28 | 1.09 |
| Items missing their due time | 2.50 | 2.50 | 2.37 | 1.77 |
| Total crew travel (km) | 97.51 | 93.80 | 97.12 | 90.16 |
| Sensitive-habitat exposure (item-hours) | 45.59 | 46.02 | 45.66 | 43.96 |

Standard deviations, intervals, the light load (15 a day) and every win/loss row are in `docs/benchmark/RESULTS.md`.

**Where DHAFRA wins (interval leaves zero).**
- HIGH-priority items reach a crew sooner: at 25 a day, 0.25 h sooner than FCFS and 0.27 h sooner than NEAREST; at 35 a day, about 1.1 h sooner than every baseline (roughly half the wait).
- Fewer missed due times: at 25 a day, 0.08 fewer per day than FCFS and 0.12 fewer than NEAREST; at 35 a day, about 0.7 fewer than FCFS and NEAREST.
- Less travel than FCFS and RANDOM at every load (about 6 to 7 km a day at 25 a day). Against NEAREST travel is the same at 15 and 25 a day, and 3.65 km lower at 35 a day.

**Where DHAFRA loses, plainly.**
- **Mean and p90 response time for all items.** At 25 a day the average item waits 0.14 h longer than under FCFS and 0.10 h longer than under NEAREST, and the slowest 10% wait about 0.6 h longer. At 35 a day the gap grows to about 0.4 h on the mean and 2.3 h on the p90. This is the cost of putting important items first: low-priority items (often small litter on the sabkha track, with a 72 h service level) are passed over while the queue is long. They still mostly meet their due time, which is why missed due times fall even as average response rises. If a manager cares most about the average report, FCFS is the better rule on these assumptions.
- **Even at a light load (15 a day)** DHAFRA is slightly slower on mean and p90 response than FCFS (0.04 h and 0.14 h), and the HIGH-priority gain is not clear against FCFS (it is against NEAREST and RANDOM). When there is almost no queue, ordering hardly matters, and FCFS's habit of spreading work to the least-loaded crew helps a little.

**Where there is no clear difference.**
- Sensitive-habitat exposure and response at 25 a day: DHAFRA is not clearly better than FCFS or NEAREST. The index gives public exposure the same weight as habitat sensitivity (20 each) and extent the largest weight (25), so a large pile on the public beach outranks a small net on the tidal flats. At 35 a day DHAFRA is better than NEAREST on sensitive exposure (2.06 item-hours less) but not clearly better than FCFS. If the operator wants habitat protection first, that is a weight change; it is a policy decision, not something this benchmark can settle.
- Crew overtime is about the same under DHAFRA, FCFS and NEAREST at every load; DHAFRA is slightly lower than RANDOM at 15 and 25 a day.

## 5. Survey planning benchmark

Fourteen days, 200 seeds. Litter appears in each zone at a seeded random rate that rises with public exposure; 40% of items are reported by the public (the rule can count those; the rest are found only by a survey). Each zone's last survey is 0 to 48 h before the start. Both policies get the same budget: two flights a day at 07:00. Each flight uses the drone type's planning sortie time from aircraft.js and wears its best pack by 0.1 health points (assumptions). Drones on charge at the start are assumed charged; the grounded drones in the fixture stay grounded.

- **ROUND_ROBIN:** two zones a day in a fixed cycle through all six zones; drones in rotation among those that `canFly` allows.
- **DHAFRA:** the fleet agent's own rule (`survey` in agent.js): zones not surveyed for 24 h; any zone at 72 h or more first (the coverage limit), then those with the most open reports and cases, then the longest unsurveyed; the healthiest ready drone (no grounded drone, more than 1 h to service, every pack at 70% or more).

| Metric (mean) | ROUND_ROBIN | DHAFRA |
|---|---|---|
| Longest time any zone went unsurveyed (h) | 87.32 | 84.63 |
| Mean gap between surveys, busiest zone (h) | 61.67 | 62.68 |
| Hours from an item appearing to a survey of its zone | 33.65 | 32.84 |
| Flights on a pack under 70% or within 1 h of service | 4.00 | 0.00 |
| Weakest-pack health at take-off (%) | 81.71 | 88.37 |
| Share of flights on the most-used drone | 28.6% | 50.0% |

**DHAFRA wins** on the coverage gap (about 2.7 h shorter, better on 113 of 200 seeds), on how fast new litter is seen (about 0.8 h sooner) and on battery safety: round-robin flies the Mavic 3M with a 68% pack four times in two weeks; the rule never does.

**What the benchmark changed.** The first version of the rule chased reports only. The benchmark showed the quietest zone could go about 6 days unsurveyed (149 h, worse than round-robin on 199 of 200 seeds), because a zone nobody reports from waits. We added a coverage limit: any zone at 72 h or more goes first. The longest gap fell to 85 h, now slightly better than round-robin. The price: the busiest zone is flown about 1 h less often (62.7 h against 61.7 h, worse on 39 seeds).

**DHAFRA still loses** on spreading wear: it puts half of all flights on the healthiest drone, where round-robin spreads them. A rotation tie-break among equally healthy drones is the next change to test.

## 6. Limits

- Simulated scenarios, not field results. No claim is made that savings happened in Al Dhafra or anywhere else.
- Arrival rates, sizes, incident mix, clean-up times, speeds, shift hours, tide windows and pack wear are our assumptions, stated above. Different assumptions can change the results; the runner makes it cheap to try.
- Travel is straight line x 1.4 at 30 km/h, not a routed road or sea time.
- Review, priority confirmation and human approval of guarded dispatches are treated as instant. In the product, HIGH, sensitive-habitat and oil dispatches always wait for a person, which adds time we do not model.
- One day of incidents at one site. No weather, breakdowns, crew breaks or heat limits.
- The priority weights and service levels are design choices. The benchmark shows their effect, not their correctness.
- The baselines are simple on purpose. A skilled dispatcher using judgement may do better than any of them.

## 7. Incidents first, then the best feasible response (added 23 Dec)

Sections 1 to 6 test dispatch rules over many simulated days. This layer answers a different question for the live state: given everything observed right now, what should each crew and aircraft do?

1. **Fusion** (`src/domain/incidents.js`). Observations from satellite, drone, phone and sensors are grouped into incidents. A phone point joins a satellite candidate only if it lies inside the candidate's polygon: a 10 m pixel cannot place a bottle. Point observations join when closer than their combined location uncertainty and of a compatible kind, within 7 days (45 with a satellite pass). A zone-level location never joins anything on its own. The same photo (same SHA-256) counts once. Two cases a person kept apart stay apart. A new incident near a case closed in the last 180 days is marked as a recurrence.
2. **Assessment.** Seven separate scores: severity, habitat sensitivity, extent, urgency, evidence quality, confidence and need for verification. Confidence is not severity: an unconfirmed oil sheen scores high on severity and low on confidence. All are stated rules, marked provisional until calibrated on real outcomes.
3. **Allocation** (`src/domain/allocate.js`). An exact branch-and-bound search chooses one option per incident: keep watching or queue for a crew, ask the public for a photo, a crew, or a drone look. Hard constraints are removed before the search, each with its reason: crew shift, skill, capacity, the UAE summer midday break; aircraft capability, readiness, registration, Remote ID, bookings, a licensed pilot, battery health and reserve, wind and the 40 °C ceiling, and the deployment mode. A drone is offered only when the evidence is not yet enough. Nearby sites (3 km, up to 3) share one deployment, each on its own battery. People approve every assignment and every flight.

On the Al Mirfa fixture (`createInitialState`, 23 Dec 10:00 UTC), the comparison the test "plan: exact, deterministic..." in `tests/operations.test.mjs` runs:

| | Flights | Crew trips | Crew km | Planning cost, AED |
|---|---|---|---|---|
| This plan | 1 | 1 | 7.1 | 1,207 |
| A drone and a crew to every observation | 5 | 5 | 21.3 | 5,947 |

9 live observations (the fixture's tenth is rejected and left out) became 7 incidents (2 merged), 4 of which needed a decision. The one flight is for the unconfirmed oil sheen; confirmed litter goes to a crew or waits for the next free crew. Same assumptions on both rows; simulated, planning costs, not field results. The search is exact (61 nodes here); it stays fast for tens of incidents. For a region with hundreds a day, the same model moves to a solver such as OR-Tools CP-SAT.

Limits: the scores and the value weights are design choices, not fitted. Pilots are counted, not scheduled. Travel is straight line x 1.4. Inspectors, volunteers and vehicles are not yet separate resource types.
