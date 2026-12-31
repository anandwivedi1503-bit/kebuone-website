import { downloadHtmlFile } from "@/lib/dashboardExport";
import { transactionCgst, transactionSgst } from "@/lib/gst";

type ReceiptBooking = {
  bookingId?: string;
  riderId?: string;
  vehicleId?: string;
  vehicleNumber?: string;
  rentalMode?: string;
  rentalPlanName?: string;
  rentalUnits?: number;
  rentalHours?: number;
  rentToOwnMonths?: number;
  rentalStartDate?: string;
  rentalEndDate?: string;
  bookingDate?: string;
  securityDeposit?: number;
  securityDepositCollected?: number;
  securityDepositHeld?: number;
  securityDepositRequired?: number;
  securityDepositCarried?: number;
  depositAppliedToPayment?: number;
  rateApplied?: number;
  totalAmount?: number;
  gstAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  receivedAmount?: number;
  pendingAmount?: number;
  paymentStatus?: string;
  rideStatus?: string;
};

type ReceiptTransaction = {
  transactionId: string;
  bookingId?: string;
  userId?: string;
  userName?: string;
  amount?: number;
  securityDepositAmount?: number;
  rentalAmount?: number;
  paymentAllocation?: "AUTO" | "DEPOSIT" | "RENT";
  gstAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  paymentMethod?: string;
  invoiceNumber?: string;
  invoiceGenerated?: boolean;
  transactionType?: string;
  transactionSource?: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
  remarks?: string;
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  gatewayResponseCode?: string;
  refundStatus?: string;
  refundAmount?: number;
  refundReason?: string;
  collectedBy?: string;
  collectedAt?: string;
  cashHandoverStatus?: string;
  handedOverAt?: string;
  handedOverBy?: string;
  handoverNotes?: string;
  bookingDetails?: ReceiptBooking | null;
};

function escapeHtml(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] || character);
}

function money(value: unknown) {
  const number = Number(value || 0);
  return `₹${(Number.isFinite(number) ? number : 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function istDate(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
    : "—";
}

function row(label: string, value: unknown) {
  return `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value || "—")}</td></tr>`;
}

export function downloadTransactionInvoice(txn: ReceiptTransaction) {
  const invoice = txn.invoiceNumber ||
    (String(txn.transactionType || "").toLowerCase() === "refund"
      ? `INV-RF-${txn.transactionId.replace(/^RF-/, "")}`
      : `INV-${txn.transactionId}`);
  const amount = Math.max(0, Number(txn.amount || 0));
  const gst = Math.max(0, Number(txn.gstAmount || 0));
  const cgst = Math.max(0, transactionCgst(txn));
  const sgst = Math.max(0, transactionSgst(txn));
  const type = String(txn.transactionType || "");
  const depositApplied = type === "Booking Payment" && txn.bookingDetails
    ? Math.min(amount, Math.max(0, Number(txn.bookingDetails.depositAppliedToPayment || 0)))
    : 0;
  const splitDeposit = Math.max(0, Number(txn.securityDepositAmount || 0));
  const splitRent = Math.max(0, Number(txn.rentalAmount || 0));
  const recordedSplit = splitDeposit + splitRent > 0.009;
  const taxableFare = Math.max(0, amount - gst - (recordedSplit ? splitDeposit : depositApplied));
  const paymentBreakdown = [
    type === "Security Deposit" || type === "Security Deposit Refund"
      ? row("Security deposit", money(amount))
      : type === "Refund"
        ? row("Refund amount", money(amount))
        : type === "Wallet Recharge"
          ? row("Wallet credit", money(amount))
          : row("Rental charge before GST", money(taxableFare)),
    gst > 0 ? row("GST", money(gst)) : "",
    cgst > 0 ? row("CGST", money(cgst)) : "",
    sgst > 0 ? row("SGST", money(sgst)) : "",
    recordedSplit
      ? row("Refundable security deposit recorded", money(splitDeposit))
      : depositApplied > 0 ? row("Refundable security deposit held", money(depositApplied)) : "",
    recordedSplit ? row("Rental portion recorded (including GST)", money(splitRent)) : "",
    recordedSplit ? row("Payment allocation", txn.paymentAllocation || "AUTO") : "",
    row("Total transaction amount", money(amount)),
  ].join("");

  const details = [
    row("Invoice number", invoice),
    row("Transaction ID", txn.transactionId),
    row("Booking ID", txn.bookingId),
    row("Customer", txn.userName),
    row("Rider / user ID", txn.userId),
    row("Transaction type", type),
    row("Payment method", txn.paymentMethod),
    row("Status", txn.status),
    row("Payment source", txn.transactionSource),
    row("Razorpay order ID", txn.razorpayOrderId),
    row("Razorpay payment ID", txn.razorpayPaymentId),
    row("Gateway response code", txn.gatewayResponseCode),
    row("Refund status", txn.refundStatus),
    row("Refund amount", txn.refundAmount ? money(txn.refundAmount) : "—"),
    row("Refund reason", txn.refundReason),
    row("Cash collected by", txn.collectedBy),
    row("Cash collected at (IST)", istDate(txn.collectedAt)),
    row("Cash handover status", txn.cashHandoverStatus),
    row("Handed over by", txn.handedOverBy),
    row("Handed over at (IST)", istDate(txn.handedOverAt)),
    row("Created at (IST)", istDate(txn.createdAt)),
    row("Last updated (IST)", istDate(txn.updatedAt)),
  ].join("");
  const booking = txn.bookingDetails;
  const rentalMode = String(booking?.rentalMode || "");
  const rentalUnits = Number(booking?.rentalUnits || booking?.rentalHours || 0);
  const rentalUnit = rentalMode === "Hourly"
    ? "hours"
    : rentalMode === "Daily"
      ? "days"
      : rentalMode === "Weekly"
        ? "weeks"
        : rentalMode === "Monthly"
          ? "months"
          : "units";
  const rentalPlan = [
    rentalMode,
    rentalUnits > 0 ? `${rentalUnits} ${rentalUnit}` : "",
    booking?.rentToOwnMonths ? `${booking.rentToOwnMonths} months` : "",
  ].filter(Boolean).join(" · ");
  const bookingBreakdown = booking
    ? [
        row("Rental plan", [booking.rentalPlanName, rentalPlan].filter(Boolean).join(" · ")),
        row("Vehicle", [booking.vehicleNumber, booking.vehicleId].filter(Boolean).join(" · ")),
        row("Booking status", booking.rideStatus),
        row("Booking payment status", booking.paymentStatus),
        row("Booking created (IST)", istDate(booking.bookingDate)),
        row("Rental starts (IST)", istDate(booking.rentalStartDate)),
        row("Rental ends (IST)", istDate(booking.rentalEndDate)),
        row("Rental charge before GST", money(booking.rateApplied)),
        row("Booking GST", money(booking.gstAmount)),
        row("Rental including GST", money(Number(booking.rateApplied ?? booking.totalAmount ?? 0) + Number(booking.gstAmount || 0))),
        row("Required security deposit", money(booking.securityDepositRequired ?? booking.securityDeposit)),
        row("Security deposit held", money(booking.securityDepositHeld ?? booking.securityDepositCollected)),
        booking.securityDepositCarried ? row("Deposit carried forward", money(booking.securityDepositCarried)) : "",
        row("Paid to date", money(booking.receivedAmount)),
        row("Balance due", money(booking.pendingAmount)),
      ].join("")
    : "";

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(invoice)}</title>
<style>
*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;padding:32px;color:#102039;max-width:800px;margin:0 auto;background:#f7faf9}.sheet{background:#fff;border:1px solid #dce7e2;border-radius:18px;padding:36px;box-shadow:0 12px 40px #10203912}.brand{color:#087f50;font-weight:800;letter-spacing:.08em;font-size:13px}.heading{display:flex;justify-content:space-between;gap:20px;align-items:flex-start;border-bottom:2px solid #e6f3ed;padding-bottom:20px;margin:18px 0 24px}h1{font-size:26px;margin:0 0 6px}.muted{color:#64748b;font-size:13px}.total{font-size:20px;font-weight:800;color:#087f50;text-align:right}.section{font-size:15px;margin:26px 0 8px}table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #edf1f0;padding:10px 8px;text-align:left;vertical-align:top;font-size:13px}th{font-weight:700;width:38%;color:#475569}.breakdown td:last-child{text-align:right;font-variant-numeric:tabular-nums}.notes{white-space:pre-wrap;background:#f8fafc;border-radius:10px;padding:14px;font-size:13px;color:#475569}@media print{body{background:#fff;padding:0}.sheet{box-shadow:none;border:0;padding:0;border-radius:0}.no-print{display:none!important}}
</style></head><body><main class="sheet">
<div class="brand">EVUDDY · SMART ELECTRIC MOBILITY</div>
<div class="heading"><div><h1>Payment receipt</h1><div class="muted">Keep this receipt for your records.</div></div><div><div class="muted">TOTAL</div><div class="total">${money(amount)}</div></div></div>
<h2 class="section">Amount breakdown</h2><table class="breakdown">${paymentBreakdown}</table>
${bookingBreakdown ? `<h2 class="section">Linked booking breakdown</h2><table>${bookingBreakdown}</table>` : ""}
<h2 class="section">Transaction details</h2><table>${details}</table>
${txn.handoverNotes ? `<h2 class="section">Cash handover notes</h2><div class="notes">${escapeHtml(txn.handoverNotes)}</div>` : ""}
${txn.remarks ? `<h2 class="section">Remarks</h2><div class="notes">${escapeHtml(txn.remarks)}</div>` : ""}
<p class="muted" style="margin-top:28px">This receipt reflects the transaction record currently stored in EVUDDY. Print this page or choose “Save as PDF” in your browser’s print dialog.</p>
<button class="no-print" onclick="window.print()" style="border:0;border-radius:9px;background:#087f50;color:white;padding:11px 18px;font-weight:700;cursor:pointer">Print / Save as PDF</button>
</main></body></html>`;
  downloadHtmlFile(`EVUDDY-receipt-${invoice}.html`, html);
}
