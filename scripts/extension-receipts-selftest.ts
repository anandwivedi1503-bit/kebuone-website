import assert from "node:assert/strict";
import { buildExtensionReceiptLedger } from "../src/lib/extensionReceiptLedger";

const ledger = buildExtensionReceiptLedger(
  [{ extensionId: "EXT-1", rentalAmount: 3450, mode: "Daily", units: 15 },
   { extensionId: "EXT-2", rentalAmount: 1393, mode: "Weekly", units: 1, kind: "PLAN_CHANGE", planName: "EVUDDY Pro" }],
  [{ transactionId: "CASH-1", paymentMethod: "Cash", rentalAmount: 1000,
     rentalExtensionAllocations: [{ extensionId: "EXT-1", amount: 750 }, { extensionId: "EXT-2", amount: 250 }] },
   { transactionId: "UPI-1", paymentMethod: "UPI", rentalAmount: 1200,
     rentalExtensionAllocations: [{ extensionId: "EXT-1", amount: 500 }] },
   { transactionId: "OLD", paymentMethod: "Cash", rentalAmount: 200 }]
);
assert.equal(ledger.extensionSummaries[0].paid, 1250);
assert.equal(ledger.extensionSummaries[0].remaining, 2200);
assert.equal(ledger.extensionSummaries[1].remaining, 1143);
assert.equal(ledger.extensionSummaries[1].kind, "PLAN_CHANGE");
assert.equal(ledger.extensionSummaries[1].planName, "EVUDDY Pro");
assert.equal(ledger.extensionReceipts.length, 3);
assert.equal(ledger.unassignedRentalReceipts.find(row => row.transactionId === "UPI-1")?.availableAmount, 700);
assert.equal(ledger.unassignedRentalReceipts.find(row => row.transactionId === "OLD")?.availableAmount, 200);
console.log("Extension receipt ledger self-test passed.");
