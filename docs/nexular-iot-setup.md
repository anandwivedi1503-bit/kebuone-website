# Nexular IoT setup for EVUDDY

## Configure the server credential

Add the GitHub Actions repository secret `NEXULAR_API_KEY` with the exact issued value, including its `s:` prefix. The main deployment workflow copies it into the EC2 host's private `.env.local` and restarts the website. Never put this credential in a `NEXT_PUBLIC_*` variable, browser code, a committed file, or a chat message.

The API key is tenant-scoped and is used only by EVUDDY server routes. The dashboard reports whether it is configured without returning the key.

## Preview the provider's test data

1. In the CRM, open **IoT Live Dashboard → Nexular connection → Preview Nexular demo data**.
2. Paste the device ID supplied by Nexular and choose **Fetch provider data**.
3. EVUDDY calls Nexular from its server and shows tracker and vehicle status, GPS, GPS quality, speed/heading, voltage, and lock readings. This one-time preview does not attach the demo device to a scooter and does not write telemetry to a vehicle record.

## Link the physical tracker to its scooter

After the provider confirms which EVUDDY scooter the tracker is installed on:

1. In **IoT Live Dashboard → Link an installed tracker**, choose the scooter and enter the device ID.
2. Select that scooter. Confirm the EVUDDY scooter ID and registration against the provider's installation record; do not guess this mapping.
3. Confirm the device is physically installed on that scooter and choose **Verify and link**.
4. EVUDDY verifies the device with Nexular before it saves the link and current readings. A failed verification does not change the link.
5. Open **IoT** to see the saved readings and the scooter's ongoing status. Nexular reports voltage, not the scooter traction battery's state of charge, so EVUDDY does not infer a battery percentage from it.

An old or held GPS fix remains labeled as cached in the vehicle table and is omitted from the live map. Rider phone GPS remains a separate data source from scooter tracker GPS.

## Keep linked trackers synchronized

The scheduled GitHub Actions workflow is `Sync Nexular IoT telemetry`. It posts to the authenticated EVUDDY server job every five minutes. Configure the repository Actions secret `CRON_SECRET`; the deployment workflow copies it to the server, and the sync workflow sends the same value to authenticate. Set the repository Actions variable `NEXULAR_IOT_SYNC_ENABLED=true` to enable the schedule. `SITE_URL` is optional; the workflow defaults to `https://www.evuddy.com`. A manual workflow dispatch can be used for an operator initiated sync, but still needs the matching cron secret and the server Nexular key.

Nexular telemetry is poll-only. The provider says GPS is reported every 30 seconds while ignition is on and power voltage hourly; EVUDDY's five-minute server sync cannot create a new reading if the tracker has not reported one. `ONLINE` or `SLEEPING` status is kept distinct from GPS-fix freshness.

## Remote lock safety

EVUDDY sends Nexular lock commands only from the authenticated IoT dashboard. A queued request is shown as pending; EVUDDY marks it successful only after Nexular reports `COMPLETED` and a fresh `lock.current` value matches the requested state. For a ride in progress, locking is allowed only after the rider returns, the outstanding fare is paid, and the ride-end OTP is verified. Unlocking a vehicle for a booking requires the pickup OTP to have been verified. Do not use a demo tracker to exercise a physical lock command.

## What a dummy-data check proves

Successfully previewing the provider's dummy device proves that EVUDDY's server credential, tenant access, GraphQL query, field parsing, and dashboard preview work for that device. It does not prove that a physical tracker is installed, assigned to the intended scooter in Nexular, reporting live GPS while moving, reading scooter power correctly, or actuating that scooter's lock. Confirm those items with the provider after installation before linking it to an operating scooter or relying on live operations.
