# Nexular IoT setup for EVUDDY

## Configure the server credential

Add `NEXULAR_API_KEY` to the production server's private environment (`.env.local` on the EVUDDY EC2 host). Preserve the key exactly as issued, including its `s:` prefix, then restart the website service so the server loads it. Never put this credential in a `NEXT_PUBLIC_*` variable, browser code, a committed file, or a chat message.

The API key is tenant-scoped and is used only by EVUDDY server routes. The dashboard reports whether the server has a key without returning it; the scheduled job status reports whether the provider accepted the last sync.

## Link the physical tracker to its scooter

After the provider confirms which EVUDDY scooter the tracker is installed on:

1. Open **Vehicle Management → Nexular device mapping**.
2. Select that scooter. Confirm the EVUDDY scooter ID and registration against the provider's installation record; do not guess this mapping.
3. Enter the exact Nexular device ID and choose **Verify & link**.
4. EVUDDY verifies the device with Nexular before it saves the link and current readings. A failed verification does not change the link.
5. Open **IoT** to see the saved readings and the scooter's ongoing status. Nexular reports voltage, not the scooter traction battery's state of charge, so EVUDDY does not infer a battery percentage from it.

An old or held GPS fix remains visible in grey as last-known GPS; it is not presented as a fresh location. Rider phone GPS remains a separate data source from scooter tracker GPS.

## Keep linked trackers synchronized

The production deployment installs an idempotent EC2 host cron that calls EVUDDY's authenticated sync route every five minutes. It reads `CRON_SECRET` from the server's private `.env.local`, requires the server-side `NEXULAR_API_KEY`, and uses `flock` to prevent overlapping host runs. A compact result or failure is appended to `nexular-iot-sync.log`; no credentials are written to the cron entry or log. Deployment fails visibly if the host cannot install this scheduler or the required server credentials are missing. GitHub Actions workflow `Sync Nexular IoT telemetry` remains available through **Run workflow** for operator-triggered recovery; it is not the automatic scheduler.

The job processes at most 1,800 linked devices per run, subject to a four-minute safety budget, and selects the least recently attempted devices first. Later host runs continue the queue, so a fleet larger than one batch will take more than five minutes to cycle through. Each tracker currently requires a separate Nexular GraphQL request; the dashboard checks the EVUDDY database every 15 seconds, but this does not mean every tracker is polled every 15 seconds.

The poller uses eight workers and spaces request starts by at least 125 ms to avoid an uncontrolled burst. Do not raise those limits based on guesswork: the real ceiling depends on Nexular's tenant quota, response time, and fleet size. Before promising near-real-time updates for thousands of trackers, obtain Nexular's confirmed request quota and ask whether the tenant supports bulk telemetry queries or push/webhook delivery. If provider limits or response times are below the needed throughput, the safe result is a growing, visible queue rather than silently dropping devices.

The open dashboard checks the EVUDDY server for changed rows every 15 seconds and reloads the full authorized fleet every five minutes. The map waits until it is near the visible screen before loading Google Maps and clusters nearby markers to reduce initial page work. Nexular telemetry remains poll-only: the provider says GPS is reported every 30 seconds while ignition is on and power voltage hourly, but EVUDDY's scheduled server sync and provider limits determine when those readings reach the database. The dashboard distinguishes a fresh GPS fix from a saved last-known location and does not call a cached fix live. The sync status also exposes failed vehicle IDs and error categories to help identify bad mappings or provider/authentication failures.

## Remote lock safety

EVUDDY sends Nexular lock commands only from the authenticated IoT dashboard. A queued request is shown as pending; EVUDDY marks it successful only after Nexular reports `COMPLETED` and a fresh `lock.current` value matches the requested state. For a ride in progress, locking is allowed only after the rider returns, the outstanding fare is paid, and the ride-end OTP is verified. Unlocking a vehicle for a booking requires the pickup OTP to have been verified. Do not use a demo tracker to exercise a physical lock command.

No provider preview or sample readings are displayed as fleet vehicles. A linked scooter appears in EVUDDY only after its real vehicle record and tracker ID are mapped; confirm with Nexular that each physical tracker is installed, assigned to the intended scooter, reporting GPS while moving, and reading scooter power correctly before relying on its telemetry or remote lock.
