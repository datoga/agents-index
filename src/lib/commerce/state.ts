import type { PaymentStatus } from "@/lib/commerce/types";

const transitions: Record<PaymentStatus, readonly PaymentStatus[]> = {
  pending_authorization: ["processing", "completed", "failed", "cancelled"],
  processing: ["completed", "failed", "cancelled"],
  completed: [],
  failed: [],
  cancelled: [],
};

export function canTransitionPayment(from: PaymentStatus, to: PaymentStatus): boolean {
  return from === to || transitions[from].includes(to);
}
