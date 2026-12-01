# EVUDDY staff and sales operations

This guide describes the staff portal added to the website CRM. It uses the same CRM login and database as the website dashboards. It does not use the un-deployed Apps Script project.

## Admin setup before inviting staff

1. Open **Team Access** and create one login for each employee. Give each person their own login; do not share accounts.
2. Set **Department** to `Sales` for field sales employees, `Helpdesk` for the helpdesk/admin operator, and the actual department for other employees.
3. Assign **Staff & Sales Operations** to the Sales and Helpdesk accounts and to employees who need attendance and reports. Super admins already have access.
4. Confirm the Helpdesk account can open the operations dashboard and map. The map also needs the website's Google Maps browser key configured.
5. Keep staff accounts active only while they are employed. Deactivating the account prevents further portal access.
6. In each staff profile, set **Employee email**, **Reporting manager email**, and optional **Report CC emails**. For example, set a designer’s manager to the IT lead and add HR as CC; set the IT lead’s manager to the GM; set the GM’s manager to the CEO. A direct manager can forward a subordinate’s report upward from the Reports tab.
7. Set the Resend API key and a verified sender address in the production environment. Without these, reports remain saved in the CRM but email delivery is marked as not configured or failed.

## Employee daily routine

1. Sign in to the EVUDDY website with the employee's own login.
2. Open **Staff & Sales Operations** and select **Attendance**.
3. At the start of work, press **Start shift**. At the end, press **End shift**. The portal records the server timestamp in India time and prevents two active shifts for the same account. Sales accounts are prompted for a one-time attendance location snapshot at both start and end; attendance still records if location permission is declined or GPS is unavailable.
4. Submit the required daily, weekly, or monthly report in **Reports**. If Helpdesk requests a correction, edit and resubmit that report.

### Sales employees

- In **Gig-worker leads**, enter one gig worker and press **Save gig worker**. The form clears so the employee can enter the next worker. Vehicle type is set to EV Scooter automatically; platform suggestions are available but other platform names can be typed. Enter the worker’s own locality separately from the assigned sales area.
- Sales employees can search their own lead records, set lead status and follow-up date, call the worker, and download their accessible records as PDF or Excel-compatible CSV. Saved lead cards stay compact until **View gig-worker details** is opened.
- Helpdesk assigns the Sales employee’s work area in **Sales team**. The gig-worker form stores this assigned area separately, and saves the worker locality, India-local submission date, and salesperson automatically.
- When a Sales employee submits a daily, weekly, or monthly report, the portal counts their gig-worker records created during that date window and attaches a PDF of those records to the configured reporting-manager email and CC recipients. They can also download that period’s PDF directly from the report form. Email delivery requires the reporting route and verified Resend configuration above; the portal shows whether email was sent, failed, or is not configured.
- On shift start, Sales employees may separately opt in to continuous location sharing. Only opted-in Sales locations appear to the super admin or Helpdesk account. Sharing stops at **End shift**.
- Helpdesk can call employees from their phone link or send text and recorded voice notes to their portal inbox. The message inbox requires the employee to sign into the portal; direct SMS/WhatsApp/voice-call delivery requires a separate communications-provider integration.

### Other employees

- Non-Sales employees use attendance and reports. The website does not offer them location sharing or gig-worker lead entry.

## Helpdesk/admin routine

- Open **Staff & Sales Operations** using the Helpdesk login.
- Review **All sales leads**, expand records for worker locality and other details, update status/follow-up, call the relevant person, or export all leads as PDF or Excel-compatible CSV.
- Review the team attendance and reports. Mark a report reviewed or request changes with a note.
- Create and disable Sales logins, set their assigned work area and report routing, and download attendance or reports as CSV. Accounts are disabled instead of deleted so historical bookings, reports, and attendance remain attributable.
- Check the **Attendance** tab for server-recorded check-in and check-out date/time in IST, plus the location snapshot when the Sales employee shared it. There is no separate manual attendance marking step for Helpdesk.
- Send a text or recorded voice note to an active Sales employee from **Messages**.
- Use **Sales live map** to see the latest on-shift GPS point for each Sales employee who opted in. Check the point timestamp and stale indicator; a map marker is not proof of a live position.

## Location limitation of the website version

The browser version collects location only while the employee has granted browser permission and the page can run. A browser may pause location when the page is backgrounded or the phone is locked. Do not use this browser version as guaranteed locked-screen tracking.

Reliable Android tracking while the phone is locked requires a separate staff-only Android app that starts a user-visible location foreground service at shift start, shows an ongoing notification, stops at shift end, and sends authenticated points to this CRM. Android permission prompts, employee disclosure/consent, Play policy review if distributed through Play, and real-device testing are required. No app can guarantee updates if the phone is force-stopped, has location/data disabled, loses connectivity, or runs out of power.

Continuous GPS points and check-in/check-out snapshots expire automatically after 30 days through MongoDB TTL indexes. Keep the database's TTL monitor enabled and review the employee location notice before enabling location collection.
