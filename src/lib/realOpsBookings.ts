/**
 * CRM reports include the full booking history, including legacy records and
 * cancelled attempts. Only records explicitly marked deleted are hidden.
 */
export const REAL_OPS_BOOKING_FILTER = {
  isDeleted: { $ne: true },
};
