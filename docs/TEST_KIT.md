# Tester kit

Kit for all three test rounds (15, 18 and 19 Dec 2026); the Round 2 part starts below. Round 1: at least two real people from outside the team use the core themselves. Record roles only, never names. Each session takes about 15 minutes.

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

## Round 2 (18 to 19 Dec)
More testers, shorter sessions, timed tasks and the same five questions for everyone. Use the same set-up as above (`python scripts/serve.py`, **Reset** before each session). Each persona takes about 10 minutes plus 3 minutes for the survey. Record results in `docs/TEST_REPORT.md` under a new "Round 2" heading, and the scores in `docs/evidence/survey-round2.csv`.

**Consent line (read it, note the answer):** *"This is a prototype for the Tatweer Hackathon, with simulated data. We are asking for your feedback to improve it and to report, without names, how people used it. We'll note what you do and say and your role at work, but not your name, phone, email or ID. You can stop at any time. May we quote what you say, without your name?"* Note: yes or no to taking part, yes or no to quotes.

**Keep it anonymous (organizer rule):** collect no names, phone numbers, emails or ID numbers, on paper or in the repo. Testers are "Tester 3", "Tester 4" and so on. Adults only: do not test with anyone under 18. If you share the survey online, the same rules apply and the post must say what it is for.

**What to time (all personas):** start the stopwatch when you hand over the device. Write down the time when each task is done, every place they stop for more than 10 seconds, and every wrong click. A task they cannot finish in 3 minutes counts as not finished; help them and move on.

### Reviewer (desktop, 10 minutes)
Sign in as *Khalid, Coastal reviewer*.
1. Find a detection waiting for review and open it. *(time it)*
2. Press **Run Smart Vision**. Keep the boxes on litter, reject the rest. Say why for one of each. *(time it)*
3. Make a case and confirm the priority. *(time it)*
4. Open **Smart Vision lab**, pick *Your own file* and try a photo from your phone or one we give you. Say whether you would trust what it marks.

### Controller (desktop, 10 minutes)
Sign in as *Mariam, Environment controller*.
1. Find the case that needs a crew and assign one. Say why that crew. *(time it)*
2. Open **Operations agent**. Find one step it proposes and decide: accept or not. Say why. *(time it)*
3. Open the **Operations wall** and find the case you assigned. *(time it)*
4. Tell us which case you would deal with next.
5. Open **Drone fleet** and send a drone on a survey of one zone, without steering it. *(time it)*

### Crew lead (own phone, 10 minutes)
Field app, sign in as *Saeed, Field crew lead*.
1. Open your next task and accept it. *(time it)*
2. Mark travelling and arrived. *(time it)*
3. Add an after photo and the bags collected, and complete the task. *(time it)*
4. Then, on the laptop, you verify and close the case while they watch the result arrive on their phone.

### Public reporter (own phone, 10 minutes)
Field app, sign in as *Visitor, Public reporter*.
1. Report a bottle on the beach, with a photo. *(time it, from the home screen to the receipt)*
2. Find your report and say what happens to it next. *(time it)*
3. Report something else of your choice without help. *(time it)*

### Post-task survey (all personas)
Ask after the tasks, before you explain anything. Scale 1 to 5: 1 = strongly disagree, 5 = strongly agree.
1. It was easy to finish the tasks.
2. I understood what to do next at each step.
3. I trust the AI suggestions enough to act on them after checking.
4. I understood which parts are real and which are simulated.
5. I would use this in my work (or, for a public reporter: I would report with this again).

Open question: *What is the one thing you would change first?*
