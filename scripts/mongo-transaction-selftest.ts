import assert from "node:assert/strict";

import { isMongoTransactionUnsupported } from "../src/lib/mongoTransaction";

assert.equal(
  isMongoTransactionUnsupported(
    new Error("Transaction numbers are only allowed on a replica set member or mongos")
  ),
  true
);
assert.equal(isMongoTransactionUnsupported(new Error("Network timeout")), false);
console.log("Standalone Mongo transaction errors are detected for safe fallback.");
