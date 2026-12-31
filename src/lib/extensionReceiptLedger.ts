import { money } from "./gst";

type Extension = { extensionId?: unknown; rentalAmount?: unknown; mode?: unknown; units?: unknown;
  startsAt?: unknown; endsAt?: unknown; paymentSchedule?: unknown; kind?: unknown; planName?: unknown };
type Receipt = { transactionId?: unknown; paymentMethod?: unknown; rentalAmount?: unknown; createdAt?: unknown; remarks?: unknown;
  rentalExtensionAllocations?: Array<{ extensionId?: unknown; amount?: unknown }> };

/** Only explicitly allocated rental portions count toward a particular extension. */
export function buildExtensionReceiptLedger(extensions: Extension[], receipts: Receipt[]) {
  const allocated = new Map<string, number>();
  const extensionReceipts: Array<{ extensionId: string; transactionId: string; paymentMethod: string; amount: number; createdAt: unknown }> = [];
  const unassignedRentalReceipts = receipts.map(row => {
    const method = String(row.paymentMethod || "");
    const paymentMethod = method === "UPI" && /kotak/i.test(String(row.remarks || "")) ? "Kotak UPI" : method;
    const allocations = Array.isArray(row.rentalExtensionAllocations) ? row.rentalExtensionAllocations : [];
    for (const item of allocations) {
      const id = String(item.extensionId || "");
      if (!id) continue;
      const amount = money(item.amount);
      allocated.set(id, money((allocated.get(id) || 0) + amount));
      extensionReceipts.push({ extensionId: id, transactionId: String(row.transactionId || ""),
        paymentMethod, amount, createdAt: row.createdAt });
    }
    const assigned = allocations.reduce((sum, item) => sum + money(item.amount), 0);
    return { transactionId: String(row.transactionId || ""), paymentMethod,
      createdAt: row.createdAt, availableAmount: money(money(row.rentalAmount) - assigned) };
  }).filter(row => row.availableAmount > 0.009);
  const extensionSummaries = extensions.map(extension => {
    const extensionId = String(extension.extensionId || "");
    const rentalAmount = money(extension.rentalAmount);
    const paid = allocated.get(extensionId) || 0;
    return { extensionId, rentalAmount, paid, remaining: money(rentalAmount - paid),
      mode: extension.mode, units: extension.units, startsAt: extension.startsAt, endsAt: extension.endsAt,
      paymentSchedule: extension.paymentSchedule, kind: extension.kind, planName: extension.planName };
  });
  return { extensionSummaries, extensionReceipts, unassignedRentalReceipts };
}
