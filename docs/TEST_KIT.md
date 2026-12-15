# Tester kit

For the Milestone 3 tests: at least two real people from outside the team use the core themselves. Record roles only, never names. Each session takes about 15 minutes.

## Before the session
1. Start the app: `python scripts/serve.py` (demo mode). The command centre and field app open on a sign-in screen; testers pick their role under **Try the demo**. Press **Reset** in the command centre before each session.
2. Choose how the tester joins:
   - **In person, laptop:** they use the command centre on your machine.
   - **In person, phone:** run `python scripts/serve.py 8080 --lan` on a Wi-Fi you trust; they open `http://<your IP>:8080/field.html` on their own phone.
   - **Video call:** share your screen and give them remote control, so they click themselves.
3. Read them the consent line: *"This is a prototype with simulated data. We'll note what you do and say, and your role, but not your name. You can stop at any time."* Note their yes.
4. Personas 1, 2 and 3 build on each other (case, crew, field task). For a single tester, run them in that order or press Reset between personas.
5. Give the task script for their persona. Don't explain the screens first; watch where they look.

## While they work
- Don't help unless they're stuck for more than a minute. Note where they hesitated.
- Note every place they say "what does this mean" or click the wrong thing.
- Time each task roughly.

## Persona 1: Coastal reviewer (desktop)
*Who fits:* someone who checks evidence or reports at work: an inspector, a QA lead, an analyst.
On the sign-in screen pick *Khalid, Coastal reviewer* (or set **Viewing as** to him).

1. Find the detections waiting for review and open the first one.
2. Decide on each marked region: keep it, relabel it, or reject it. Say why out loud.
3. Make a case from the accepted evidence.
4. Read the priority score. Tell us in your own words why it is that high or low.
5. Confirm the priority.

*Done when:* a new case exists with a confirmed priority.
*Ask after:* Did you trust the score? What would you need to see before acting on it?

## Persona 2: Environment controller (desktop, then the wall)
*Who fits:* someone who dispatches people or plans work: operations, logistics, facilities.
On the sign-in screen pick *Mariam, Environment controller* (or set **Viewing as** to her).

1. Find the case that needs a crew.
2. Compare the crew options and assign one. Say why you picked it.
3. Open the operations wall (left menu, *Operations wall*). Find the case you just assigned.
4. Tell us which case you would worry about next, and why.

*Done when:* the case shows a crew and appears on the wall as assigned.
*Ask after:* What was missing to make the choice? Would this work on a big screen in a control room?

## Persona 3: Field crew lead (own phone)
*Who fits:* anyone who works outdoors or on shifts and uses a phone for work.
On the field app's sign-in screen pick *Saeed, Field crew lead* (Crew A).

1. Find your most urgent task.
2. Accept it, then mark that you're travelling and that you've arrived.
3. Start the clean-up. Take or choose an after photo.
4. Record the bags collected and finish the task.

*Done when:* the task shows Completed and is waiting for the reviewer.
*Ask after:* Could you do this with gloves on, in the sun? What would you skip?
*Then* (you, on the laptop): as the reviewer, verify and close the case so the tester sees the result arrive on their phone.

## Persona 4: Public reporter, then auditor
*Who fits:* any resident or beach visitor for part A; someone who audits, checks compliance or works in governance for part B.

**A. Report (phone).** On the field app's sign-in screen pick *Visitor, Public reporter*.
1. Report something you saw on the beach: a short title, a category, a photo if you like.
2. Find your report afterwards and check what happens to it next.

**B. Audit (desktop).** On the sign-in screen pick *Auditor*.
1. Find who closed the last case, and when.
2. Try to change something. Notice what the app lets you do.
3. Export the audit log.

*Done when:* the report has a receipt, and the auditor has found the closing entry and exported the log.
*Ask after:* Would you report again? Would this record convince you that the work was really done?

## After the session
Fill in one row per tester in `docs/TEST_REPORT.md` the same day: role, how they joined, persona, tasks finished, time, what confused them, what they said, and what we changed or will change.
