# Staged experiment: manual workflow (A) vs Dhafra Guard (B)

A controlled comparison on a marked plot with staged, safe items. It tests one question: from "someone looks at the ground" to "the plot is confirmed clean", does Dhafra Guard find as much, lose less and need less back-and-forth than the usual way of doing it by chat and a spreadsheet?

This is a **staged experiment**. It does not measure real litter, real clean-up results or the work of any agency. No drone is used: B uses phone photos.

**Commit this file before the first trial** (see [Pre-registered claim](#pre-registered-claim)).

## At a glance
| | |
|---|---|
| People | 3: spotter (S), controller (C), cleaner (K). A 4th helper is welcome as placer and referee |
| Plot | 20 m x 20 m of sand or a park lawn, marked at the corners |
| Items | 35 staged items, numbered, plus whatever natural lookalikes are already there |
| Design | 2 layouts, 4 trials in the order A, B, B, A (ABBA). Each layout is run once with A and once with B |
| Time | About 1 hour per trial including set-up and the check. 4 trials: about 4 to 4.5 hours |
| Reduced version | 2 trials (one pair) if time runs out. See [If time is short](#if-time-is-short) |

## Kit
- 4 corner pegs or stones, a 20 m rope or tape measure with a knot or mark every metre, a 5 m tape.
- The 35 items below, in one bag, each with its number written on a small piece of tape.
- 2 to 3 phones (charged, a power bank), the laptop with the repo, a phone hotspot.
- A stopwatch (a phone is fine). Gloves and a bin bag for the cleaner. Water, hats.
- A kitchen or luggage scale if you have one (optional).
- Printed or on-screen: this protocol, `inventory-sheet.csv`, `experiment-sheet.csv`.

## Staged items (35)
Clean, empty, safe to handle and easy to recover. Rinse food containers. Write the number on tape on each item.

| No. | Item | Material | Size (cm, about) |
|---|---|---|---|
| 1 to 3 | Water bottle, 500 ml, empty, cap on | PET plastic | 20 |
| 4 | Water bottle, crushed | PET plastic | 15 |
| 5 | Water bottle, label removed (clear, hard to see) | PET plastic | 20 |
| 6 | Large water bottle, 1.5 l | PET plastic | 30 |
| 7 to 8 | Drink can | Aluminium | 12 |
| 9 to 10 | Drink can, crushed flat | Aluminium | 10 |
| 11 to 12 | White shopping bag, knotted with a handful of sand inside so it does not blow away | LDPE plastic | 30 |
| 13 | Black bin bag, half full of sand, knotted | LDPE plastic | 40 |
| 14 | Clear bag, knotted with sand inside | LDPE plastic | 25 |
| 15 | Chips packet | Foil laminate | 20 |
| 16 | Chocolate bar wrapper | Plastic film | 12 |
| 17 | Biscuit wrapper | Plastic film | 15 |
| 18 | Ice cream wrapper | Plastic film | 15 |
| 19 to 20 | Paper coffee cup | Paper | 12 |
| 21 | Plastic cup | PP plastic | 10 |
| 22 | Cup lid | PS plastic | 9 |
| 23 to 24 | Bottle cap | Plastic | 3 |
| 25 | Rope piece, 1 m, coloured | Nylon | 100 |
| 26 | Cardboard piece | Cardboard | 30 x 20 |
| 27 | Takeaway food tub with lid | PP plastic | 15 |
| 28 | Foil ball | Aluminium | 6 |
| 29 | Plastic fork | PS plastic | 15 |
| 30 | Single flip-flop | Rubber | 25 |
| 31 | Empty cigarette packet (no butts) | Card and film | 9 |
| 32 | Juice carton, small | Carton | 10 |
| 33 | Plastic plate | PS plastic | 22 |
| 34 | Mesh fruit bag (stands in for a net fragment) | PE mesh | 30 |
| 35 | Tissue pack wrapper | Plastic film | 12 |

**Do not use:** glass, cigarette butts, fishing line or hooks, anything sharp, batteries, food waste, anything toxic or that breaks into pieces (foam).

**Natural lookalikes stay where they are:** shells, seaweed, sticks, palm fronds, stones, footprints, tyre tracks, shadows. Do not add or remove any. Note roughly how many are on each plot (for example "about 20 shells, 1 seaweed line") in `notes`.

## Ground truth
1. **Two layouts.** Before the day, make two lists of 35 positions, L1 and L2. In a spreadsheet: `=ROUND(RAND()*20,1)` for x and for y, in metres from the corner peg marked (0, 0). Keep 1 m between items. Copy them into `inventory-sheet.csv`: one row per item per layout (70 rows).
2. **Second run of a layout is mirrored.** When a layout is used the second time, place each item at x' = 20 - x (same y). Same difficulty, different positions, so the spotter cannot remember them.
3. **Placement photo.** After placing, the placer takes 2 to 4 photos of the whole plot from the corners, and a close-up of any item that is hard to see. No people in frame. Keep them in a private folder (not in the repo).
4. **Count in, count out.** The placer checks all 35 numbers are on the plot before "go", and all 35 are back in the bag after the trial.

## Roles
- **Spotter (S):** looks at the plot and reports. Stays the same person for all trials, so skill is the same for A and B. Must not see the placement or be told how many items there are.
- **Controller (C):** sits at least 30 m away, back to the plot (car, shade, café table). Logs, assigns and confirms using only what is reported. In B the controller also acts as the reviewer on the laptop (switch **Viewing as** between Khalid, Coastal reviewer and Mariam, Environment controller).
- **Cleaner (K):** waits away from the plot. Collects only what is reported to them (A: the message; B: the task and its photo).
- **Placer and referee:** the controller places the items before each trial, using the layout sheet (or the 4th helper, if you have one). After "verified clean", the placer walks the plot with the inventory and counts what is left.

The controller knows where items are if they placed them. Rule: act only on reports. Do not hint. Note in `notes` if this rule was broken.

## Method A: manual
1. **Go.** C starts the stopwatch and says "go" by message. S walks the plot: once around the edge, then two lines across (at 7 and 13 m). Spotting time limit: 15 minutes.
2. **Report.** For each item S sends one chat message in a group made for the trial (WhatsApp or similar): what it is and where, for example "Blue bottle, NE corner, 2 m from the peg". A photo is allowed but not required.
3. **Log.** C adds one row per report to a spreadsheet (item, where, time, status). When S is done, S sends "done spotting".
4. **Assign.** C sends K the list as one or more messages ("Collect: blue bottle NE corner, ...").
5. **Clean.** K collects each listed item into the bag and messages "done" when finished.
6. **Confirm by asking.** C asks K "all of them? anything left?" and marks the rows clean when K says yes. That moment is **verified clean**.
7. **Referee check.** Placer walks the plot with the inventory: what is still there, what was recovered.

## Method B: Dhafra Guard
**Set-up (once):** laptop and phones on the same phone hotspot. On the laptop: `python scripts/serve.py 8080 --lan`. Phones open `http://<laptop IP>:8080/field.html`. On S's phone pick *Visitor, Public reporter*; on K's phone pick *Saeed, Field crew lead* (Crew A). Over plain `http` on a hotspot the phone may not share its location: that is fine.

**Before each B trial:** in the command centre press **Reset** (top bar). Open **Operations agent** and set each step to *Ask me*, so every action in the trial is one you can see and count.

1. **Go.** C starts the stopwatch and says "go". S walks the same path as in A (edge, then two lines across). Spotting time limit: 15 minutes.
2. **Photograph.** The plot is split into 4 quadrants of 10 m x 10 m. For each quadrant S stands at the middle of its outer edge, raises the phone to about 2.5 m (arm up, or a stick), points it down at about 45 degrees and takes one photo that covers the quadrant.
3. **Report.** For each quadrant S sends one report in the field app: **Report an issue**, tap *Litter*, add that quadrant's photo, pick the amount, then on step 3 open *Add a note* and write the quadrant ("Quadrant NE"), tick consent, **Send report**. If an item is too small or hidden to show on a quadrant photo, S may send one extra report with a close-up photo for that item.
4. **Review with Smart Vision.** On the laptop, as Khalid (reviewer), open **Detections**, open each new report and press **Run Smart Vision**. Our litter detector marks possible items on the photo. Keep each box that is on an item, reject each box that is not (shells, seaweed, shadows). Use **Draw annotation** for items you can see on the photo that the detector missed. Then make a case from the accepted evidence and confirm the priority.
   - The **Smart Vision lab** page runs the same model on any photo, but it does not create cases. Use Run Smart Vision on the report for the trial.
5. **Assign.** Switch to Mariam (controller). Open **Cases**, assign each case to Crew A.
6. **Clean.** On K's phone: open the next task, **Accept**, mark *travelling*, then *arrived*. If the app says you are away from the site, write "Staged experiment plot, not at Al Mirfa" and mark arrived anyway. Start the clean-up, collect the items shown on the task photo, take the **after photo** from the same spot and angle as the before photo, record bags, **Complete**. Repeat for each task.
7. **Verify.** As Khalid, open each completed case, compare the before and after photos and verify it. Choose *Cleared* only if the after photo shows no item left; otherwise **Return to field** with what is missing. When the last case is verified *Cleared*, that moment is **verified clean**.
8. **Export.** As *Auditor*, open **Audit log** and **Export JSON**. Count the entries made during the trial: that is `system_actions`. Save the file in a private folder, not the repo. Then Reset before the next B trial.
9. **Referee check.** As in A.

## Schedule (ABBA)
| Trial | Pair | Layout | Method | Placement |
|---|---|---|---|---|
| T1 | P1 | L1 | A | L1 as listed |
| T2 | P2 | L2 | B | L2 as listed |
| T3 | P1 | L1 | B | L1 mirrored (x' = 20 - x) |
| T4 | P2 | L2 | A | L2 mirrored |

If you use two physical plots, keep L1 on plot 1 and L2 on plot 2. Starting and ending with A spreads practice and tiredness over both methods. If you have time for 8 trials, run a second block in the order B, A, A, B with new layouts L3 and L4 (pairs P3 and P4).

### If time is short
Run **T1 (A on L1) and T3 (B on L1 mirrored)** only. That is one pair. `analyse.py` labels it as a reduced version and applies the same rule to the one pair. Say "one pair" wherever you quote it.

## What to measure
All times are minutes from "go", from the stopwatch. Cross-check with chat timestamps (A) and the audit log (B). Write minutes as `4.5` or `4:30`.

| Column in `experiment-sheet.csv` | A manual | B Dhafra Guard |
|---|---|---|
| `items_found` | Staged items named in a chat message clearly enough to find (type plus place within about 2 m) | Staged items under a kept or drawn box, or in an extra report |
| `items_missed` | 35 minus found | 35 minus found |
| `false_reports` | Reports of things that are not staged items (a shell, seaweed) | Kept or drawn boxes on things that are not staged items |
| `t_first_report_min` | First item message reaches C | First report appears in the command centre |
| `t_all_reported_min` | C has logged the last row | Last case created |
| `t_assigned_min` | Last assignment message sent to K | Last case assigned to Crew A |
| `t_verified_clean_min` | C marks the last row clean after asking K | Last case verified *Cleared* |
| `messages` | Every chat message and call between people in the trial | Every chat message and call between people outside the app (start, "done" and so on) |
| `system_actions` | Spreadsheet edits (rows added, status changes) | Audit log entries during the trial |
| `items_recovered` | Staged items in K's bag | Staged items in K's bag |
| `items_left_on_plot` | Staged items the referee finds on the plot after "verified clean" | Same |
| `weight_recovered_g` | Weight of K's bag minus the bag (optional) | Same |
| `ai_boxes_kept`, `ai_boxes_rejected`, `boxes_drawn` | Leave empty | Smart Vision boxes kept, rejected, and boxes the reviewer drew by hand |

Also fill one inventory row per item per layout: `found_A`, `found_B`, `recovered_A`, `recovered_B` as 1 or 0. Match finds to item numbers after the trial with the placement photo. `weight_g` per item if you have a scale.

Use role codes, never names: `spotter`, `controller`, `cleaner` columns hold `R1`, `R2`, `R3`.

### Example rows (made up, do not copy into the sheets)
```
trial_id,pair_id,date,plot,layout,method,order_in_day,spotter,controller,cleaner,items_placed,items_found,items_missed,false_reports,t_first_report_min,t_all_reported_min,t_assigned_min,t_verified_clean_min,messages,system_actions,items_recovered,items_left_on_plot,weight_recovered_g,ai_boxes_kept,ai_boxes_rejected,boxes_drawn,notes
T1,P1,2026-12-19,Plot 1,L1,A,1,R1,R2,R3,35,28,7,2,3:10,16.5,17.0,34.0,26,30,27,8,1400,,,,"about 20 shells; light wind"
```
```
layout,item_no,type,material,size_cm,placed_x_m,placed_y_m,found_A,found_B,recovered_A,recovered_B,weight_g
L1,1,water bottle,PET,20,3.4,12.1,1,0,1,0,12
```

## Safety and leave no trace
- **Permission first.** Ask whoever manages the place (beach or park management, the landowner). If you cannot get a yes, use a private space you are allowed to use. Do not use a protected area, a nesting beach, dunes with plants or mangroves.
- **Safe items only** (see the list). Gloves for the cleaner. Stay above the waterline. Stop if it is too hot, too windy or the tide comes in.
- **Wind.** If an item blows off the plot, chase it, note it, and keep going. If more than 3 items blow away, stop the trial and record why.
- **Count in, count out.** All 35 items go home with you after every trial. Check the number before you leave.
- **Real litter.** Do not mix real litter with the staged items. If you find real litter on the plot before you start, collect it first, in a separate bag, and dispose of it properly. It is not counted.
- **Photos.** No faces and no car plates. If someone walks into frame, wait or retake. Do not post any photo during the test. Keep raw photos and chat logs out of the repo.
- **People.** Only the team takes part in the trials. Bystanders are not filmed or recorded.

## Pre-registered claim
Written and committed **before the first trial**, so we cannot change it after seeing the data:

```
git add docs/evidence/EXPERIMENT_PROTOCOL.md docs/evidence/experiment-sheet.csv docs/evidence/inventory-sheet.csv
git commit -m "Pre-register the staged A/B experiment and its decision rule"
```
Record that commit hash at the top of `RESULTS.md` when you publish results.

**Comparison.** Each pair is one A trial and one B trial on the same layout (the second run mirrored), same people, same day.

**Primary claim.** In every pair (or in at least 3 of 4 pairs if we run 8 trials):
- **P1, finds.** B finds at least as many staged items as A, minus 2. (`items_found_B >= items_found_A - 2`)
- **P2, closure.** After each method says "verified clean", the referee finds no more staged items left on the plot after B than after A. (`items_left_on_plot_B <= items_left_on_plot_A`)
- **P3, coordination.** B needs at most half the messages and calls between people that A needs. (`messages_B <= messages_A / 2`)

**Decision rule.** The primary claim **passes** only if P1, P2 and P3 all hold in the required number of pairs. If any one fails, the claim **fails**, and we say so in the results and in the pitch.

**Secondary prediction (reported, not part of the pass).**
- **S1, time.** B reaches verified clean faster than A in every pair. We are not sure of this: B adds photo upload, review and after photos, and the plot is small.
- We expect A to be **faster to the first report**, because a chat message is quicker than a photo report. We will report it either way.

**What we fix now and will not change:**
- The 35 items, the plot size, the walking path, the 15-minute spotting limit, the 4-quadrant photo rule.
- The detector threshold in the app (0.4), and the definitions in [What to measure](#what-to-measure).
- Which trials count. A trial may be dropped only for: a safety stop, more than 3 items blown away, or rain. Any dropped trial is listed with its reason. An app crash in B is **not** a reason to drop: it is recorded as a B result, with what was done until the crash.

**How we could lose.** The detector was trained mostly on drone photos from above, and the model card says it often misses large close-up items such as bags and food tubs. Phone photos at 45 degrees are not what it was trained on, so B may find fewer items than a person walking the plot. A person on a chat group may also be quicker than our app on a 20 m plot.

## After the trials
1. Fill `experiment-sheet.csv` (one row per trial) and `inventory-sheet.csv` the same day.
2. Run `python -P tools/experiment/analyse.py`. It writes `docs/evidence/RESULTS.md` and, if matplotlib is installed, `docs/evidence/results-chart.png`, and says whether the pre-registered rule passed.
3. Add the commit hash of the pre-registration to the top of `RESULTS.md`. Do not edit the numbers by hand.
4. In the pitch, call it a staged experiment and quote the rule result as it is, pass or fail.
