import type { OrderStatus } from "../orders/index.ts";

/** A payment received at the payment provider. Provider-neutral; amounts are integer cents. */
export interface PaymentRecord {
  readonly id: string;
  readonly amount: number;
  /** Total the provider reports as refunded for this payment. */
  readonly amountRefunded: number;
  /** The provider's checkout session id, null for a direct transfer. */
  readonly sessionId: string | null;
  /** The merchant reference the session was created with (your order id), null when unknown. */
  readonly orderRef: string | null;
  /** Unix seconds. */
  readonly created: number;
}

/** One order as far as reconciliation needs it. */
export interface OrderRecord {
  readonly id: string;
  /** Any status of the orders module, or your own `expired` and `failed`. */
  readonly status: OrderStatus | "expired" | "failed";
  readonly gross: number;
  readonly sessionId: string | null;
  readonly paymentId: string | null;
  /** Orders whose method equals `options.manualMethod` are settled by hand and never compared with payments. */
  readonly paymentMethod: string | null;
  /** Unix seconds. */
  readonly created: number;
}

/** A refund the shop recorded itself. */
export interface RefundRecord {
  readonly orderId: string;
  readonly amount: number;
}

export type FindingKind =
  | "paid_not_fulfilled" | "payment_without_order" | "order_paid_without_payment" | "amount_mismatch"
  | "double_payment" | "refund_mismatch" | "stale_pending" | "overdue_bank_transfer";

export type Severity = "low" | "medium" | "high";

export type SuggestedAction = "refulfil" | "refund_duplicate" | "expire_order" | "investigate" | "remind_or_cancel";

/** One discrepancy between the payment provider and the shop's own records. */
export interface Finding {
  /** Stable identity (kind plus the ids involved): the same problem has the same key in every run. */
  readonly key: string;
  readonly kind: FindingKind;
  readonly severity: Severity;
  readonly orderId: string | null;
  readonly paymentIds: readonly string[];
  readonly sessionId: string | null;
  /** What the shop expected, in cents (null when not applicable). */
  readonly expectedAmount: number | null;
  /** What the provider shows, in cents (null when not applicable). */
  readonly actualAmount: number | null;
  readonly action: SuggestedAction;
  readonly detail: string;
}

export interface ReconcileOptions {
  /** Current time in unix seconds. */
  readonly now: number;
  /** A pending order older than this many seconds is stale. */
  readonly staleAfterSeconds: number;
  /** A pending manual order is overdue this many seconds after it was placed. */
  readonly bankTransferDueSeconds: number;
  /** The `paymentMethod` value of orders settled by hand, default "bank_transfer". */
  readonly manualMethod?: string;
}
