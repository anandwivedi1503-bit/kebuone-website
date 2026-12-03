import assert from "node:assert/strict";
import { resolveBookingActor } from "../src/lib/bookingActor";

assert.deepEqual(
  resolveBookingActor({
    hasAdminSession: true,
    adminCanWriteBookings: false,
    riderAuthenticated: true,
  }),
  { actor: "rider", error: null },
  "a CRM cookie without booking access must not block an authenticated rider",
);

assert.deepEqual(
  resolveBookingActor({
    hasAdminSession: true,
    adminCanWriteBookings: false,
    riderAuthenticated: false,
  }),
  { actor: null, error: "forbidden" },
  "an unauthorized staff session must still be rejected without rider auth",
);

assert.deepEqual(
  resolveBookingActor({
    hasAdminSession: false,
    adminCanWriteBookings: false,
    riderAuthenticated: true,
  }),
  { actor: "rider", error: null },
  "a rider without an admin cookie must keep booking access",
);

assert.deepEqual(
  resolveBookingActor({
    hasAdminSession: true,
    adminCanWriteBookings: true,
    riderAuthenticated: false,
  }),
  { actor: "admin", error: null },
  "a staff session with explicit booking permission remains authorized",
);

console.log("Booking actor authorization checks passed.");
