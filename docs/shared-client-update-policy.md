# EVUDDY shared client update policy

## Client and API ownership

| Capability | Shared server API | Website surface | Android app surface |
| --- | --- | --- | --- |
| Registration/payment rules | `/api/client-contract`, rider and Razorpay routes | Reads the API contract and server responses | Reads the same API contract and server responses |
| Rental prices and public plan copy | `/api/home-catalog`; booking creation revalidates prices from the managed catalogue | Home plans and Book EV read the same catalogue | The app refreshes and caches the same catalogue; existing plan IDs and response fields remain stable |
| Hubs and bookable vehicles | `/api/hubs`, `/api/vehicles` | Reads live service data | Reads live service data |
| Seasonal campaign content | `/api/festive-today`, `/api/brand-today` | Website campaign components | App Brand Calendar and ribbon |
| Payment authorization and ride custody | Booking, payment and ride API routes | Uses server-issued state and server checks | Uses server-issued state and server checks |

The website and app are separate clients. They share business rules and data through APIs; they do not share UI code or release pipelines.

## What can change without a Play Store build

- The super-admin Rental Catalogue desk can publish hourly and the four existing tier rates, plus the Rent to Own promotional visibility flag.
- A published catalogue increments a revision and writes an audit entry. The admin write endpoint requires a super-admin session and an expected revision, so stale edits cannot silently overwrite a newer change.
- The public catalogue keeps the existing fields and plan IDs. The booking API uses the same server-loaded values for new reservations. Existing bookings retain their stored totals.
- The mobile app refreshes the catalogue from `/api/home-catalog` and keeps a last-known-good local copy for offline/fetch failure. The current client contract version is additive; unknown fields remain safe for older clients.
- Super-admin campaign content is already server-managed through Brand Calendar. Campaign controls do not change native app code.

Changes to screen structure, native permissions, payment SDKs, background location, or a new plan identifier need client code and may require a Play Store release. A backend-only API change is safe only when it remains compatible with clients already in use.

The deposit target/minimum, first-ride eligibility, payment verification, booking exclusivity, and ride custody remain server-enforced code rules. They are intentionally excluded from this public catalogue editor.

## Compatibility and release checks

- `npm test` validates catalogue values, plan IDs, and the allowed remote flag.
- `npm run typecheck` checks the API and dashboard changes.
- `npm run api-compat-smoke -- --read-only` checks public health/catalogue/vehicle contracts without making POST requests.
- The deploy workflow runs quality checks before SSH deployment, then performs health and catalogue GET checks with retries.
- For a client-affecting change, verify the released Android version against the candidate API before widening rollout. API changes must preserve the current schema or be introduced as a new additive schema version.

## Safe change sequence

1. Update server defaults/config and keep the current public shape.
2. Run backend unit/self-tests, typecheck, and client compatibility checks.
3. Deploy to the server; the deployment workflow waits for health and catalogue checks.
4. Monitor errors and the live catalogue revision. If behavior regresses, revert the code deployment or republish the last known-good catalogue values.
5. Use a Play Store release only for app code, native integrations, or schema support that the installed client does not already have.
