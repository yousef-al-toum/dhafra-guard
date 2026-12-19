# Dhafra Guard: user guide

A short guide for staff using the command centre. Everything runs on scenario data in your browser; no aircraft, authority or provider is connected.

## Getting around
The left menu is grouped by job. Group names (Monitor, Respond, Aircraft and so on, and Detections and Drone fleet) are labels; click the pages listed under them.

- **Overview:** the day's numbers, the cases that need attention and a coast map. The line at the top is the daily brief.
- **Monitor:** the map, the digital twin, detections (with the Smart Vision lab), wildlife and sensors.
- **Respond:** cases and crews.
- **Aircraft:** the drone fleet, mission planning, the flight console and aerial operations.
- **Insight:** analytics and the audit log.

Use **Viewing as** in the top bar to switch role. What you can do depends on the role.

## Dhafra Intelligence
Open it with **Intelligence** in the top bar. On a phone it opens as a sheet from the bottom.

**Ask for a mission.** Type a request, for example "Thermal wildlife count at the East flats tomorrow at dawn", or tap a suggestion.
1. Read the summary first: *Ready for review* or the number of blocking items, and what to do next.
2. Under *Proposed corrections*, tap a fix to apply it (another aircraft, a lower altitude, a shorter window, a licensed pilot).
3. Check the fields. Each one is marked *From you*, *From app records*, *Simulated*, *Needs confirmation* or *Missing*. Change any of them in place.
4. Open *Documents*, *Risk assessment draft* and *All checks* when you need the detail.
5. Press **Save and run checks**, read what will be written, and **Approve** or **Reject**.
6. After saving you can open the record in Mission planning, or send it to the simulated provider (again after approval). The result is a simulation, not a permit.

**Suggestions.** *This page* shows suggestions for the page you are on; *All* shows every one. Each is labelled Monitor (information), Recommend (a suggestion) or Assist (it can prepare the change for you). Open *Evidence* to see why. *Dismiss* hides a suggestion, *Snooze* hides it for 4 hours, and both can be undone from the message that appears.

**Drafts.** Escalation notes open as editable text you can copy; nothing is sent. Closure reports open as a printable page with the before and after photos and the case history.

**Activity.** Every task the assistant prepared, with the time, who approved it and the result. The audit log records the same actions.

**What it will not do.** It cannot send anything to an authority, grant or fake an authorization, or start a flight. It uses written rules on this device, not a language model.

## Flying a mission (simulation)
Open **Mission planning**, choose a saved record, run the checks, fix what fails, and send it to the simulated provider. When it is approved, open the **Flight console**: take-off is allowed only inside the approved window, area and altitude. Landing closes the mission and produces the report.

## The official route (manual handoff)
No API to the UAE Drones platform is confirmed, so the hand-over is done by a person. On a mission's **Authorization** tab:
1. **Prepare and copy** puts the application details (operator, aircraft, pilot, purpose, date and time, altitude, area coordinates, weather, camera) on the clipboard as plain text.
2. **Open drones.gov.ae** and submit them there, signed in as the operator.
3. **Record the reference** the portal returns. Dhafra Guard stores it as entered and marks it unverified. Recording it does not change the mission's status and never counts as an approval.

## Responsible authority
Each case shows a **proposed** lead organisation with the reason: municipal public cleanliness for litter and dumping, waste collection for removal, the environmental authority for possible oil, lost nets near wildlife, protected areas and wildlife. It is a suggestion for a future pilot. Nothing is sent to any organisation.

## When a crew cannot do the job
In the field app, open the task and press **Report a problem**. Choose why (cannot reach the site, unsafe, more than the crew can handle, missing equipment, something else) and add a note. The supervisor gets an urgent alert and a **Crew needs a decision** card on the case; **Answer the crew** sends the decision back to the phone, and both steps are in the audit log.

