# Staff & Sales Ops report email

Staff reports are saved in EVUDDY even when email is unavailable. A report is
marked `SENT` only after Resend accepts it; `FAILED` and `NOT_CONFIGURED` are
shown in the Reports tab so Helpdesk can retry or correct the setup.

## One-time mail setup

1. In Resend, verify a domain that EVUDDY controls and create an API key with
   permission to send email.
2. In GitHub, open **kebuone-website → Settings → Secrets and variables → Actions**.
3. Add these repository secrets:
   - `STAFF_REPORTS_RESEND_API_KEY`: the Resend API key.
   - `STAFF_REPORTS_FROM_EMAIL`: a single sender mailbox on the verified domain,
     for example `reports@your-verified-domain`.
4. Run **Deploy to EC2** once after adding the secrets. Future pushes to `main`
   also carry the settings to the server.

Dedicated report settings take priority, so reports can use a separate Resend
key and sender without changing booking and payment notifications. For an
existing deployment, Staff & Sales Ops falls back to `RESEND_API_KEY` and
`NOTIFY_FROM_EMAIL` if the dedicated values are absent.

## Recipient routing

- Set each employee's **Reporting manager email** in Team Access. For Sales
  accounts, set it in **Staff & Sales Ops → Sales team**.
- Add optional CC addresses in the profile's CC field. Invalid CC entries are
  ignored; duplicates are removed.
- On submission, the report and any uploaded PDF are emailed to the manager.
  Sales reports also attach the gig-worker leads PDF for that report period.
- Managers can review and forward reports along their own reporting route.
  Helpdesk can retry a saved report from its **Forward to reporting manager**
  action.

## Verify before the team uses it

1. In Staff & Sales Ops, Helpdesk checks the report email setup status at the
   top of the dashboard.
2. Confirm the employee's reporting manager email and optional CC list.
3. Submit a small daily test report and confirm it appears in the Reports list
   with status `SENT`; check the manager's inbox and spam folder for the message
   and PDF attachments.
4. If it is `FAILED`, Helpdesk checks the server log entry beginning
   `STAFF REPORT EMAIL FAILED`, corrects the sender/key/domain, and retries by
   forwarding the saved report.

The setup indicator confirms that the required settings reached the app
server. It cannot verify a sender domain until Resend accepts a real message.
