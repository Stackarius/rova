export type Tone = "neutral" | "success" | "danger" | "warn" | "outline" | "dark";

export function ticketStatus(status: string): { label: string; tone: Tone } {
  switch (status) {
    case "ACTIVE":
      return { label: "Active", tone: "success" };
    case "IN_USE":
      return { label: "In use", tone: "warn" };
    case "REDEEMED":
      return { label: "Redeemed", tone: "neutral" };
    case "CANCELLED":
      return { label: "Cancelled", tone: "danger" };
    case "EXPIRED":
      return { label: "Expired", tone: "danger" };
    default:
      return { label: status, tone: "outline" };
  }
}

export function paymentStatus(status: string): { label: string; tone: Tone } {
  switch (status) {
    case "SUCCESSFUL":
      return { label: "Paid", tone: "success" };
    case "PENDING":
      return { label: "Pending", tone: "warn" };
    case "FAILED":
      return { label: "Failed", tone: "danger" };
    case "ABANDONED":
      return { label: "Abandoned", tone: "neutral" };
    default:
      return { label: status, tone: "outline" };
  }
}

export function vehicleStatus(status: string): { label: string; tone: Tone; available: boolean } {
  switch (status) {
    case "AT_HOME_STATION":
      return { label: "At home", tone: "success", available: true };
    case "BOARDING":
      return { label: "Boarding", tone: "warn", available: true };
    case "FULL":
      return { label: "Full", tone: "warn", available: true };
    case "IN_TRANSIT":
      return { label: "In transit", tone: "neutral", available: false };
    case "TEMPORARILY_DEPLOYED":
      return { label: "Deployed", tone: "dark", available: false };
    case "RETURNING_HOME":
      return { label: "Returning", tone: "warn", available: false };
    case "OUT_OF_SERVICE":
      return { label: "Out of service", tone: "danger", available: false };
    default:
      return { label: status, tone: "outline", available: false };
  }
}

export function deploymentStatus(status: string): { label: string; tone: Tone } {
  switch (status) {
    case "PROPOSED":
      return { label: "Proposed", tone: "warn" };
    case "APPROVED":
      return { label: "Approved", tone: "dark" };
    case "DISPATCHED":
      return { label: "Dispatched", tone: "dark" };
    case "SERVING":
      return { label: "Serving", tone: "success" };
    case "RETURNING":
      return { label: "Returning", tone: "warn" };
    case "COMPLETED":
      return { label: "Completed", tone: "neutral" };
    case "REJECTED":
      return { label: "Rejected", tone: "danger" };
    case "CANCELLED":
      return { label: "Cancelled", tone: "neutral" };
    default:
      return { label: status, tone: "outline" };
  }
}

export function freshnessTone(freshness: string): Tone {
  switch (freshness) {
    case "RECENT":
      return "success";
    case "AGING":
      return "warn";
    case "STALE":
      return "danger";
    default:
      return "outline";
  }
}

export const deploymentNextAction: Record<string, { action: string; label: string }> = {
  PROPOSED: { action: "approve", label: "Approve" },
  APPROVED: { action: "dispatch", label: "Dispatch bus" },
  DISPATCHED: { action: "serve", label: "Mark serving" },
  SERVING: { action: "return", label: "Initiate return" },
  RETURNING: { action: "complete", label: "Confirm return home" }
};
