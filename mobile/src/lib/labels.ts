/**
 * Human labels for the raw enum values the API returns. `Badge` renders its
 * children uppercased, so an unmapped value shows up on screen as `NO_SHOW`
 * or `MINDFULNESS`. Membership and Membership Card each kept their own copy of
 * PLAN_LABEL and drifted (the same plan was "Free Trial" on one screen,
 * "Complimentary Pass" on the other), so there is now one.
 */

export const PLAN_LABEL: Record<string, string> = {
  EVERYDAY_YOGA: "Everyday Yoga",
  YOGA_THERAPY: "Yoga Therapy",
  STARTER: "Starter",
  FAMILY: "Family",
  TRIAL: "Free Trial",
};

export const SUBSCRIPTION_LABEL: Record<string, string> = {
  ACTIVE: "Active",
  TRIAL: "Free trial",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
  PAUSED: "Paused",
};

export const PAYMENT_LABEL: Record<string, string> = {
  CREATED: "Started",
  PAID: "Paid",
  FAILED: "Failed",
  REFUNDED: "Refunded",
};

export const BOOKING_LABEL: Record<string, string> = {
  PENDING: "Pending",
  CONFIRMED: "Confirmed",
  COMPLETED: "Done",
  CANCELLED: "Cancelled",
  NO_SHOW: "Missed",
};
