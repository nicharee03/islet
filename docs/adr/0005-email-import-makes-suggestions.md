---
status: accepted
---

# Email import makes Suggestions, read by Claude, without storing email

Email import reads a user's Gmail when they ask, and turns job emails into Suggestions: new Items, Stage changes, Closes and Tasks. It never changes Trackers by itself. Milestones are earned when a Suggestion is accepted, and Progression never decays, so one misread email that applied itself would leave growth that can't honestly be taken back.

Keyword rules alone can't reliably match an email to an Item or read an interview date, so emails go to the Claude API. To keep cost down and send less personal mail out, a Gmail search filter and simple rules from the Template pick likely emails first, and only those go to Claude. The user agrees to this once, before their first import.

Islet stores only each email's Gmail ID, subject, sender, date and link, never its body. The ID stops an email being suggested twice, and the link lets the user trace a change back to its email.

## Considered options

- **Applying changes automatically**: rejected because Milestones can't be undone fairly.
- **Rules only**: rejected because they're too weak at matching emails to Items and reading dates.
- **Storing email bodies**: rejected. It would hold a copy of personal mail for little gain.

## Consequences

- Gmail access uses the restricted `gmail.readonly` scope in Google's Testing mode: at most 100 named test users, who must reconnect every 7 days. A public launch would need Google's review and a yearly security assessment.
- Job-specific email hints live in Template data (ADR-0002). A Template without them has no Email import.
