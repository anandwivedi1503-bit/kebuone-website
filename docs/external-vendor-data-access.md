# External vendor data access

EVUDDY has no vendor data-sharing access by default. The Nexular API key is an inbound telemetry credential and is not accepted by the separate outgoing vendor-data API.

Only a super admin can record a vendor request, approve requested scopes, issue its time-limited bearer token, or revoke access. Approval is per vendor, expires within at most 90 days, and the token is shown once. EVUDDY stores only a SHA-256 hash. Every request is rate-limited and audited before data is returned; audit failure blocks the response.

The API is `GET /api/integrations/evuddy-data?scope=<scope>&limit=50&after=<cursor>` with `Authorization: Bearer <issued-token>`. Supported scopes are `fleet.read`, `telemetry.read`, `battery.read`, and `battery-swaps.read`. Each request can return up to 100 rows. Rider names, phone numbers, location history tied to a rider, KYC, payment, wallet, and agreement records are not available through this API.

Telemetry includes precise vehicle GPS coordinates, so it should only be approved where the vendor has a documented operational need. Revoke a vendor grant to invalidate its token immediately. Use the Audit Logs dashboard to review approvals and vendor data reads.
