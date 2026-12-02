import assert from "node:assert/strict";

import { NOT_DELETED_FILTER } from "../src/lib/notDeleted";

assert.deepEqual(NOT_DELETED_FILTER, { isDeleted: { $ne: true } });

const composed = {
  ...NOT_DELETED_FILTER,
  $or: [{ rideStatus: "In Ride" }, { rideStatus: "Ready For Pickup" }],
};

assert.deepEqual(composed, {
  isDeleted: { $ne: true },
  $or: [{ rideStatus: "In Ride" }, { rideStatus: "Ready For Pickup" }],
});
console.log("Soft-delete filter composes with business $or filters.");
