/** Shapes of the FranzPay API objects the kit uses (a subset of the Stripe-shaped answers). Amounts are integer cents. */
export interface LineItem {
  readonly name: string;
  readonly unit_amount: number;
  readonly quantity: number;
}

export interface CheckoutSession {
  readonly id: string;
  readonly url: string | null;
  readonly status: "open" | "complete" | "expired";
  readonly payment_status: "unpaid" | "paid";
  readonly amount_total: number;
  readonly client_reference_id: string | null;
  /** Id of the payment (`pi_...`) once paid, otherwise null. */
  readonly payment: string | null;
  readonly metadata: Readonly<Record<string, string>>;
}

export interface Refund {
  readonly id: string;
  readonly payment: string;
  readonly amount: number;
  readonly status: string;
}

export interface FranzPayEvent {
  readonly id: string;
  readonly type: string;
  readonly created?: number;
  readonly data: { readonly object: { readonly id: string } & Readonly<Record<string, unknown>> };
}

export interface Payment {
  readonly id: string;
  readonly status: string;
  readonly amount: number;
  readonly amount_refunded: number;
  readonly checkout_session: string | null;
  readonly created: number;
  readonly to_account: string;
}

/** FranzPay list envelope. */
export interface Page<T> {
  readonly data: readonly T[];
  readonly has_more: boolean;
}

export interface CreateCheckoutSessionInput {
  readonly lineItems: readonly LineItem[];
  readonly successUrl: string;
  readonly cancelUrl: string;
  readonly clientReferenceId: string;
  readonly metadata?: Readonly<Record<string, string>>;
  /** Same key = same session on a retry. Use something stable per order. */
  readonly idempotencyKey?: string;
}

export interface CreateRefundInput {
  readonly payment: string;
  /** Integer cents; omit to refund what is left. */
  readonly amount?: number;
  readonly reason?: string;
  readonly idempotencyKey?: string;
}

export interface ListEventsInput {
  /** Cursor: only events AFTER this event id, oldest first. Without it: newest first. */
  readonly after?: string;
  readonly limit?: number;
  readonly type?: string;
}

export interface ListPaymentsInput {
  /** Paging back: payments older than this payment id. */
  readonly startingAfter?: string;
  readonly limit?: number;
}
