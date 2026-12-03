export type BookingActor = "admin" | "rider";

export type BookingActorDecision =
  | { actor: BookingActor; error: null }
  | { actor: null; error: "forbidden" | "unauthorized" };

/**
 * Prefer the booking-scoped admin session only when it has the required
 * permission. A CRM cookie without booking access must not shadow a rider's
 * valid Firebase session in the same browser.
 */
export function resolveBookingActor(input: {
  hasAdminSession: boolean;
  adminCanWriteBookings: boolean;
  riderAuthenticated: boolean;
}): BookingActorDecision {
  if (input.hasAdminSession && input.adminCanWriteBookings) {
    return { actor: "admin", error: null };
  }

  if (input.riderAuthenticated) {
    return { actor: "rider", error: null };
  }

  return {
    actor: null,
    error: input.hasAdminSession ? "forbidden" : "unauthorized",
  };
}
