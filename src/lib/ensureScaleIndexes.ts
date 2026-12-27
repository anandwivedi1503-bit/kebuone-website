import Booking from "@/models/Booking";
import Battery from "@/models/Battery";
import BatterySwap from "@/models/BatterySwap";
import BatterySwapAuthorization from "@/models/BatterySwapAuthorization";
import Refund from "@/models/Refund";
import Rider from "@/models/Rider";
import Ticket from "@/models/Ticket";
import Vehicle from "@/models/Vehicle";
import Wallet from "@/models/Wallet";
import Review from "@/models/Review";
import iot from "@/models/IoT";
import Partner from "@/models/Partner";
import Transaction from "@/models/Transaction";
import Hub from "@/models/Hub";
import WalletTransaction from "@/models/WalletTransaction";
import AuditLog from "@/models/AuditLog";
import PhoneBookingLead from "@/models/PhoneBookingLead";
import AdminStaff from "@/models/AdminStaff";
import StaffLead from "@/models/StaffLead";
import StaffLocationPing from "@/models/StaffLocationPing";
import StaffLocationSnapshot from "@/models/StaffLocationSnapshot";
import StaffMessage from "@/models/StaffMessage";
import StaffReport from "@/models/StaffReport";
import StaffShift from "@/models/StaffShift";
import ExternalDataAccess from "@/models/ExternalDataAccess";

type ScaleIndexStatus = {
  state: "pending" | "checking" | "ready" | "failed";
  failed: string[];
};

let indexInitialization: Promise<void> | null = null;
let indexState: ScaleIndexStatus["state"] = "pending";
const failedIndexes = new Set<string>();
let lastIndexAttemptAt = 0;
const INDEX_RETRY_DELAY_MS = 5 * 60 * 1000;

async function createIndexSafe(
  create: () => Promise<unknown>,
  label: string
) {
  try {
    await create();
  } catch (error) {
    failedIndexes.add(label);
    console.error(`SCALE INDEX SKIPPED (${label}):`, error);
  }
}

export function getScaleIndexStatus(): ScaleIndexStatus {
  return { state: indexState, failed: Array.from(failedIndexes) };
}

export function ensureScaleIndexes(): Promise<ScaleIndexStatus> {
  const retryDue =
    indexState !== "ready" &&
    Date.now() - lastIndexAttemptAt >= INDEX_RETRY_DELAY_MS;

  if (!indexInitialization && (indexState === "pending" || retryDue)) {
    lastIndexAttemptAt = Date.now();
    failedIndexes.clear();
    indexState = "checking";
    indexInitialization = createScaleIndexes().then(() => {
      indexState = failedIndexes.size ? "failed" : "ready";
    }).catch((error) => {
      failedIndexes.add("index initialization");
      indexState = "failed";
      console.error("SCALE INDEX INITIALIZATION FAILED:", error);
    }).finally(() => {
      indexInitialization = null;
    });
  }

  return indexInitialization
    ? indexInitialization.then(getScaleIndexStatus)
    : Promise.resolve(getScaleIndexStatus());
}

async function createScaleIndexes() {

  await createIndexSafe(async () => {
    try {
      await Vehicle.collection.createIndex(
        { currentBookingId: 1 },
        {
          unique: true,
          name: "unique_active_vehicle_booking",
          partialFilterExpression: {
            currentBookingId: { $type: "string", $gt: "" },
          },
          background: true,
        }
      );
    } catch (error) {
      await Vehicle.collection.createIndex(
        { currentBookingId: 1 },
        { background: true }
      );
      throw error;
    }
  }, "vehicle currentBookingId");

  await createIndexSafe(async () => {
    try {
      await Vehicle.collection.createIndex(
        { nexularDeviceId: 1 },
        {
          unique: true,
          name: "unique_nexular_device",
          partialFilterExpression: {
            nexularDeviceId: { $type: "string", $gt: "" },
          },
          background: true,
        }
      );
    } catch (error) {
      await Vehicle.collection.createIndex(
        { nexularDeviceId: 1 },
        { background: true, name: "nexular_device_lookup" }
      );
      throw error;
    }
  }, "vehicle Nexular device mapping");

  await createIndexSafe(
    () =>
      Vehicle.collection.createIndex(
        { nexularLastAttemptAt: 1, _id: 1 },
        {
          background: true,
          name: "nexular_sync_oldest_attempt",
          partialFilterExpression: {
            nexularDeviceId: { $type: "string", $gt: "" },
          },
        }
      ),
    "vehicle Nexular sync queue"
  );

  await createIndexSafe(async () => {
    try {
      await Rider.collection.createIndex(
        { currentBookingId: 1 },
        {
          unique: true,
          name: "unique_active_rider_booking",
          partialFilterExpression: {
            currentBookingId: { $type: "string", $gt: "" },
          },
          background: true,
        }
      );
    } catch (error) {
      await Rider.collection.createIndex(
        { currentBookingId: 1 },
        { background: true }
      );
      throw error;
    }
  }, "rider currentBookingId");

  const activeRideStatuses = {
    rideStatus: {
      $in: [
        "Booked",
        "Reserved",
        "Payment Pending",
        "Ready For Pickup",
        "In Ride",
      ],
    },
    // MongoDB partial indexes accept $or/equality but not $ne. A null
    // equality also includes legacy records where isDeleted is missing.
    $or: [{ isDeleted: false }, { isDeleted: null }],
  };

  const activeBookingIdentityFilter = (field: "vehicleId" | "riderId") => ({
    ...activeRideStatuses,
    [field]: { $type: "string", $gt: "" },
  });

  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { vehicleId: 1 },
        {
          unique: true,
          name: "one_active_booking_per_vehicle",
          partialFilterExpression: activeBookingIdentityFilter("vehicleId"),
          background: true,
        }
      ),
    "booking vehicle active"
  );

  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { riderId: 1 },
        {
          unique: true,
          name: "one_active_booking_per_rider",
          partialFilterExpression: activeBookingIdentityFilter("riderId"),
          background: true,
        }
      ),
    "booking rider active"
  );

  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { razorpayPaymentId: 1 },
        {
          unique: true,
          name: "unique_razorpay_payment",
          partialFilterExpression: {
            razorpayPaymentId: { $type: "string", $gt: "" },
          },
          background: true,
        }
      ),
    "booking razorpayPaymentId"
  );

  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { currentHub: 1, createdAt: -1 },
        { background: true, name: "booking_hub_created" }
      ),
    "booking hub createdAt"
  );
  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { startHub: 1, createdAt: -1 },
        { background: true, name: "booking_start_hub_created" }
      ),
    "booking startHub createdAt"
  );
  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { rentalMode: 1, currentHub: 1, createdAt: -1, _id: -1 },
        { background: true, name: "booking_rto_hub_created_cursor" }
      ),
    "booking RTO hub cursor"
  );
  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { rentalMode: 1, startHub: 1, createdAt: -1, _id: -1 },
        { background: true, name: "booking_rto_start_hub_created_cursor" }
      ),
    "booking RTO start-hub cursor"
  );
  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { rentalMode: 1, ownershipTransferred: 1, remainingRentToOwnDays: 1, rtoNextInstallmentAt: 1 },
        { background: true, name: "booking_rto_due_schedule" }
      ),
    "booking RTO due schedule"
  );

  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { pickupCity: 1, createdAt: -1 },
        { background: true, name: "booking_city_created" }
      ),
    "booking city createdAt"
  );

  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { lastGpsAt: -1 },
        { background: true, name: "booking_lastGpsAt" }
      ),
    "booking lastGpsAt"
  );

  // Ops Eva / command-center search at thousands of bookings / day
  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { paymentStatus: 1, createdAt: -1 },
        { background: true, name: "ops_booking_payment_created" }
      ),
    "ops booking paymentStatus"
  );
  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { rideStatus: 1, createdAt: -1 },
        { background: true, name: "ops_booking_ride_created" }
      ),
    "ops booking rideStatus"
  );
  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { userPhone: 1, createdAt: -1 },
        { background: true, name: "ops_booking_phone_created" }
      ),
    "ops booking userPhone"
  );
  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { riderId: 1, createdAt: -1, _id: -1 },
        { background: true, name: "rider_booking_history_cursor" }
      ),
    "rider booking history cursor"
  );
  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { bookingId: 1 },
        { background: true, name: "ops_booking_id" }
      ),
    "ops bookingId"
  );
  await createIndexSafe(
    () =>
      Rider.collection.createIndex(
        { phone: 1 },
        { background: true, name: "ops_rider_phone" }
      ),
    "ops rider phone"
  );
  await createIndexSafe(
    () =>
      Rider.collection.createIndex(
        { approvalStatus: 1, createdAt: -1 },
        { background: true, name: "ops_rider_kyc_created" }
      ),
    "ops rider approvalStatus"
  );
  await createIndexSafe(
    () =>
      Vehicle.collection.createIndex(
        { vehicleStatus: 1, updatedAt: -1 },
        { background: true, name: "ops_vehicle_status_updated" }
      ),
    "ops vehicle status"
  );
  await createIndexSafe(
    () =>
      Ticket.collection.createIndex(
        { status: 1, createdAt: -1 },
        { background: true, name: "ops_ticket_status_created" }
      ),
    "ops ticket status"
  );
  await createIndexSafe(
    () =>
      Ticket.collection.createIndex(
        { bookingId: 1, status: 1, createdAt: -1 },
        { background: true, name: "ops_ticket_booking_status" }
      ),
    "ops ticket booking status"
  );
  await createIndexSafe(
    () =>
      Ticket.collection.createIndex(
        { isDeleted: 1, createdAt: -1 },
        { background: true, name: "ops_ticket_deleted_created" }
      ),
    "ops ticket deleted"
  );
  await createIndexSafe(
    () =>
      Ticket.collection.createIndex(
        { createdAt: -1, _id: -1 },
        { background: true, name: "ops_ticket_created_id_cursor" }
      ),
    "ops ticket cursor"
  );
  await createIndexSafe(
    () =>
      Rider.collection.createIndex(
        { kycStatus: 1, createdAt: -1 },
        { background: true, name: "ops_rider_kycStatus_created" }
      ),
    "ops rider kycStatus"
  );
  await createIndexSafe(
    () =>
      Rider.collection.createIndex(
        { createdAt: -1, _id: -1 },
        { background: true, name: "ops_rider_created_id_cursor" }
      ),
    "ops rider createdAt cursor"
  );
  await createIndexSafe(
    () =>
      Refund.collection.createIndex(
        { refundStatus: 1, createdAt: -1 },
        { background: true }
      ),
    "ops refund status"
  );
  await createIndexSafe(
    () =>
      Refund.collection.createIndex(
        { createdAt: -1, _id: -1 },
        { background: true, name: "ops_refund_created_id_cursor" }
      ),
    "ops refund cursor"
  );
  await createIndexSafe(
    () =>
      Transaction.collection.createIndex(
        { bookingId: 1, createdAt: -1 },
        { background: true, name: "ops_txn_booking_created" }
      ),
    "ops transaction booking"
  );
  await createIndexSafe(
    () =>
      Transaction.collection.createIndex(
        { createdAt: -1, _id: -1 },
        { background: true, name: "ops_transaction_created_id_cursor" }
      ),
    "ops transaction cursor"
  );
  await createIndexSafe(
    () =>
      Vehicle.collection.createIndex(
        { currentHub: 1, vehicleStatus: 1, updatedAt: -1 },
        { background: true, name: "ops_vehicle_hub_status" }
      ),
    "ops vehicle hub status"
  );
  await createIndexSafe(
    () =>
      Vehicle.collection.createIndex(
        { createdAt: -1, _id: -1 },
        { background: true, name: "ops_vehicle_created_id_cursor" }
      ),
    "ops vehicle createdAt cursor"
  );
  await createIndexSafe(
    () =>
      Vehicle.collection.createIndex(
        { updatedAt: -1, _id: -1 },
        { background: true, name: "iot_updated_at_cursor" }
      ),
    "IoT vehicle updatedAt cursor"
  );
  await createIndexSafe(
    () =>
      Vehicle.collection.createIndex(
        { currentHub: 1, createdAt: -1, _id: -1 },
        { background: true, name: "ops_vehicle_hub_created_id_cursor" }
      ),
    "ops vehicle hub cursor"
  );
  await createIndexSafe(
    () =>
      Battery.collection.createIndex(
        { hubId: 1, status: 1 },
        { background: true, name: "ops_battery_hub_status" }
      ),
    "ops battery hub"
  );
  await createIndexSafe(
    () =>
      Battery.collection.createIndex(
        { createdAt: -1, _id: -1 },
        { background: true, name: "ops_battery_created_id_cursor" }
      ),
    "ops battery cursor"
  );
  await createIndexSafe(
    () =>
      Battery.collection.createIndex(
        { hubId: 1, createdAt: -1, _id: -1 },
        { background: true, name: "ops_battery_hub_cursor" }
      ),
    "ops battery hub cursor"
  );
  await createIndexSafe(
    () =>
      Battery.collection.createIndex(
        { vehicleId: 1 },
        { background: true }
      ),
    "ops battery vehicle"
  );
  await createIndexSafe(
    () =>
      BatterySwap.collection.createIndex(
        { hubId: 1, createdAt: -1 },
        { background: true, name: "ops_swap_hub_created" }
      ),
    "ops swap hub"
  );
  await createIndexSafe(
    () =>
      BatterySwap.collection.createIndex(
        { createdAt: -1, _id: -1 },
        { background: true, name: "ops_swap_created_id_cursor" }
      ),
    "ops swap cursor"
  );
  await createIndexSafe(
    () =>
      BatterySwap.collection.createIndex(
        { hubId: 1, createdAt: -1, _id: -1 },
        { background: true, name: "ops_swap_hub_created_id_cursor" }
      ),
    "ops swap hub cursor"
  );
  await createIndexSafe(
    () => BatterySwapAuthorization.collection.createIndex({ authorizationId: 1 }, { unique: true }),
    "swap authorization id unique"
  );
  await createIndexSafe(
    () => BatterySwapAuthorization.collection.createIndex({ tokenHash: 1 }, { unique: true }),
    "swap authorization token unique"
  );
  await createIndexSafe(
    () => BatterySwapAuthorization.collection.createIndex(
      { bookingId: 1, dayKey: 1, activeSlot: 1 },
      { unique: true, name: "one_open_swap_authorization_per_booking_day", partialFilterExpression: { activeSlot: "ACTIVE" } }
    ),
    "one open swap authorization per booking day"
  );
  await createIndexSafe(
    () =>
      Wallet.collection.createIndex(
        { status: 1, updatedAt: -1 },
        { background: true, name: "ops_wallet_status" }
      ),
    "ops wallet status"
  );
  await createIndexSafe(
    () =>
      Wallet.collection.createIndex(
        { createdAt: -1, _id: -1 },
        { background: true, name: "ops_wallet_created_id_cursor" }
      ),
    "ops wallet cursor"
  );
  await createIndexSafe(
    () =>
      WalletTransaction.collection.createIndex(
        { createdAt: -1, _id: -1 },
        { background: true, name: "ops_wallet_txn_created_id_cursor" }
      ),
    "ops wallet transaction cursor"
  );
  await createIndexSafe(
    () =>
      iot.collection.createIndex(
        { vehicleId: 1 },
        { unique: true, background: true, name: "unique_iot_vehicle" }
      ),
    "iot vehicleId unique"
  );
  await createIndexSafe(
    () =>
      iot.collection.createIndex(
        { gpsStatus: 1, updatedAt: -1 },
        { background: true }
      ),
    "iot gpsStatus updatedAt"
  );
  await createIndexSafe(
    () =>
      iot.collection.createIndex(
        { alertType: 1, updatedAt: -1 },
        { background: true }
      ),
    "iot alertType updatedAt"
  );
  await createIndexSafe(
    () =>
      Partner.collection.createIndex(
        { phone: 1, partnerType: 1 },
        { unique: true, background: true, name: "unique_partner_phone_type" }
      ),
    "partner phone type"
  );
  await createIndexSafe(
    () =>
      Transaction.collection.createIndex(
        { razorpayPaymentId: 1 },
        {
          unique: true,
          name: "unique_txn_razorpay_payment",
          partialFilterExpression: {
            razorpayPaymentId: { $type: "string", $gt: "" },
          },
          background: true,
        }
      ),
    "transaction razorpayPaymentId"
  );
  await createIndexSafe(
    () =>
      Booking.collection.createIndex(
        { createdAt: -1, _id: -1 },
        { background: true, name: "booking_created_id_cursor" }
      ),
    "booking createdAt _id cursor"
  );
  await createIndexSafe(
    () =>
      Hub.collection.createIndex(
        { status: 1, city: 1, createdAt: -1 },
        { background: true, name: "hub_status_city_created" }
      ),
    "hub status city"
  );
  await createIndexSafe(
    () =>
      Review.collection.createIndex(
        { bookingId: 1 },
        {
          unique: true,
          background: true,
        }
      ),
    "review bookingId unique"
  );
  await createIndexSafe(
    () =>
      Review.collection.createIndex(
        { status: 1, createdAt: -1 },
        { background: true }
      ),
    "review status created"
  );
  await createIndexSafe(
    () =>
      Review.collection.createIndex(
        { createdAt: -1, _id: -1 },
        { background: true, name: "ops_review_created_id_cursor" }
      ),
    "ops review cursor"
  );
  await createIndexSafe(
    () =>
      AuditLog.collection.createIndex(
        { createdAt: -1, _id: -1 },
        { background: true, name: "ops_audit_created_id_cursor" }
      ),
    "ops audit cursor"
  );
  await createIndexSafe(
    () =>
      PhoneBookingLead.collection.createIndex(
        { createdAt: -1, _id: -1 },
        { background: true, name: "ops_phone_lead_created_id_cursor" }
      ),
    "ops phone lead cursor"
  );
  await createIndexSafe(
    () =>
      Refund.collection.createIndex(
        { bookingId: 1, refundSource: 1 },
        {
          unique: true,
          name: "unique_open_refund_source",
          partialFilterExpression: {
            bookingId: { $type: "string", $gt: "" },
            refundSource: { $type: "string", $gt: "" },
            refundStatus: { $in: ["PENDING", "APPROVED", "PROCESSING"] },
          },
          background: true,
        }
      ),
    "refund booking source unique"
  );

  // Ensure the new staff-operations collections have their pagination,
  // uniqueness, manager lookup, and retention indexes in production too.
  await createIndexSafe(() => AdminStaff.createIndexes(), "staff manager routing");
  await createIndexSafe(() => StaffLead.createIndexes(), "staff gig-worker leads");
  await createIndexSafe(() => StaffShift.createIndexes(), "staff attendance shifts");
  await createIndexSafe(() => StaffLocationPing.createIndexes(), "staff location retention");
  await createIndexSafe(() => StaffLocationSnapshot.createIndexes(), "staff attendance location retention");
  await createIndexSafe(() => StaffReport.createIndexes(), "staff reports");
  await createIndexSafe(() => StaffMessage.createIndexes(), "staff messages");
  await createIndexSafe(() => ExternalDataAccess.createIndexes(), "external vendor data access");
}
