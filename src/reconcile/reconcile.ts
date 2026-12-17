import { fail } from "../errors/index.ts";
import type {
  Finding, FindingKind, OrderRecord, PaymentRecord, ReconcileOptions, RefundRecord, Severity, SuggestedAction,
} from "./types.ts";

const PAID_STATUSES: ReadonlySet<string> = new Set(["paid", "fulfilled", "partially_refunded", "refunded"]);
const UNPAID_STATUSES: ReadonlySet<string> = new Set(["pending", "awaiting_payment"]);
const SEVERITY: Readonly<Record<FindingKind, Severity>> = {
  paid_not_fulfilled: "high", payment_without_order: "high", order_paid_without_payment: "high",
  amount_mismatch: "high", double_payment: "high", refund_mismatch: "medium", stale_pending: "low",
  overdue_bank_transfer: "medium",
};

interface Draft {
  readonly kind: FindingKind;
  readonly action: SuggestedAction;
  readonly detail: string;
  readonly orderId?: string | null;
  readonly paymentIds?: readonly string[];
  readonly sessionId?: string | null;
  readonly expected?: number | null;
  readonly actual?: number | null;
}

const finding = (draft: Draft): Finding => {
  const paymentIds = draft.paymentIds ?? [];
  const orderId = draft.orderId ?? null;
  return {
    key: [draft.kind, orderId ?? "-", ...paymentIds].join(":"), kind: draft.kind, severity: SEVERITY[draft.kind],
    orderId, paymentIds, sessionId: draft.sessionId ?? null, expectedAmount: draft.expected ?? null,
    actualAmount: draft.actual ?? null, action: draft.action, detail: draft.detail,
  };
};

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

const remaining = (payment: PaymentRecord): number => payment.amount - payment.amountRefunded;

/** The payment that belongs to the order's own checkout session (or the payment id the order recorded). */
const primaryOf = (order: OrderRecord, payments: readonly PaymentRecord[]): PaymentRecord | undefined =>
  payments.find((p) => p.sessionId !== null && p.sessionId === order.sessionId) ??
  payments.find((p) => p.id === order.paymentId);

const byCreated = (a: PaymentRecord, b: PaymentRecord): number => a.created - b.created || a.id.localeCompare(b.id);

/** Only when one payment covers the whole order is another one a duplicate; parts of a split payment need a person. */
const duplicateFinding = (order: OrderRecord, duplicates: readonly PaymentRecord[], covered: boolean): Finding | undefined => {
  const open = duplicates.filter((p) => remaining(p) > 0);
  if (open.length === 0) return undefined;
  return finding({ kind: "double_payment", action: covered ? "refund_duplicate" : "investigate", orderId: order.id,
    paymentIds: open.map((p) => p.id), expected: 0, actual: sum(open.map(remaining)),
    detail: `Order ${order.id} was paid ${open.length + 1} times; ${open.length} extra payment(s)${covered ? " can be refunded" : ", none covers the total alone"}.` });
};

const primaryFindings = (order: OrderRecord, payment: PaymentRecord, refunds: readonly RefundRecord[]): Finding[] => {
  const base = { orderId: order.id, paymentIds: [payment.id], sessionId: payment.sessionId };
  const found: Finding[] = [];
  if (payment.amount !== order.gross) {
    found.push(finding({ ...base, kind: "amount_mismatch", action: "investigate", expected: order.gross,
      actual: payment.amount, detail: `Order total ${order.gross} but payment ${payment.id} is ${payment.amount}.` }));
  } else if (UNPAID_STATUSES.has(order.status)) {
    found.push(finding({ ...base, kind: "paid_not_fulfilled", action: "refulfil", expected: order.gross,
      actual: payment.amount, detail: `Payment ${payment.id} is received but the order is still pending.` }));
  } else if (!PAID_STATUSES.has(order.status)) {
    found.push(finding({ ...base, kind: "paid_not_fulfilled", action: "investigate", expected: order.gross,
      actual: payment.amount, detail: `Payment ${payment.id} is received but the order is '${order.status}'.` }));
  }
  const ours = sum(refunds.filter((r) => r.orderId === order.id).map((r) => r.amount));
  if (ours !== payment.amountRefunded || payment.amountRefunded > payment.amount) {
    found.push(finding({ ...base, kind: "refund_mismatch", action: "investigate", expected: ours,
      actual: payment.amountRefunded, detail: `Provider refunded ${payment.amountRefunded}, shop recorded ${ours}.` }));
  }
  return found;
};

const strayPaymentFinding = (order: OrderRecord, earliest: PaymentRecord): Finding =>
  finding({ kind: "paid_not_fulfilled", action: "investigate", orderId: order.id, paymentIds: [earliest.id],
    sessionId: earliest.sessionId, expected: order.gross, actual: earliest.amount,
    detail: `Payment ${earliest.id} belongs to order ${order.id} but to a different checkout session than the order's.` });

const withPayments = (order: OrderRecord, payments: readonly PaymentRecord[], refunds: readonly RefundRecord[]): Finding[] => {
  const sorted = [...payments].sort(byCreated);
  const primary = primaryOf(order, sorted);
  const stray = primary === undefined && !PAID_STATUSES.has(order.status) ? sorted[0] : undefined;
  const found = primary === undefined ? [] : primaryFindings(order, primary, refunds);
  if (stray !== undefined) found.push(strayPaymentFinding(order, stray));
  if (primary === undefined && PAID_STATUSES.has(order.status)) found.push(missingPayment(order));
  const duplicate = duplicateFinding(order, sorted.filter((p) => p !== primary && p !== stray),
    (primary ?? stray)?.amount === order.gross);
  return duplicate === undefined ? found : [...found, duplicate];
};

const missingPayment = (order: OrderRecord): Finding =>
  finding({ kind: "order_paid_without_payment", action: "investigate", orderId: order.id, sessionId: order.sessionId,
    expected: order.gross, actual: 0, detail: `Order ${order.id} is '${order.status}' but no payment was received for it.` });

const withoutPayments = (order: OrderRecord, options: ReconcileOptions): Finding[] => {
  if (PAID_STATUSES.has(order.status)) return [missingPayment(order)];
  if (!UNPAID_STATUSES.has(order.status) || options.now - order.created <= options.staleAfterSeconds) return [];
  const hours = Math.floor((options.now - order.created) / 3600);
  return [finding({ kind: "stale_pending", action: "expire_order", orderId: order.id, sessionId: order.sessionId,
    expected: order.gross, actual: 0, detail: `Order ${order.id} has been pending for ${hours} hours without a payment.` })];
};

const isManual = (order: OrderRecord, options: ReconcileOptions): boolean =>
  order.paymentMethod === (options.manualMethod ?? "bank_transfer");

/** Bank transfers are settled by hand: only a pending one past its due date is reported, never auto-cancelled. */
const bankTransferFindings = (order: OrderRecord, options: ReconcileOptions): Finding[] => {
  if (!UNPAID_STATUSES.has(order.status) || options.now - order.created <= options.bankTransferDueSeconds) return [];
  const days = Math.floor((options.now - order.created) / 86_400);
  return [finding({ kind: "overdue_bank_transfer", action: "remind_or_cancel", orderId: order.id, expected: order.gross,
    actual: 0, detail: `Bank transfer order ${order.id} has been unpaid for ${days} days.` })];
};

const strayPayment = (payment: PaymentRecord): Finding =>
  finding({ kind: "payment_without_order", action: "investigate", paymentIds: [payment.id], sessionId: payment.sessionId,
    expected: 0, actual: payment.amount, detail: `Payment ${payment.id} of ${payment.amount} matches no order.` });

const groupByOrder = (orders: readonly OrderRecord[], payments: readonly PaymentRecord[]):
{ groups: Map<string, PaymentRecord[]>; strays: PaymentRecord[] } => {
  const bySession = new Map(orders.flatMap((o) => (o.sessionId === null ? [] : [[o.sessionId, o.id] as const])));
  const ids = new Set(orders.map((o) => o.id));
  const groups = new Map<string, PaymentRecord[]>();
  const strays: PaymentRecord[] = [];
  for (const payment of payments) {
    const bySessionId = payment.sessionId === null ? undefined : bySession.get(payment.sessionId);
    const byRef = payment.orderRef !== null && ids.has(payment.orderRef) ? payment.orderRef : undefined;
    const orderId = bySessionId ?? byRef;
    if (orderId === undefined) strays.push(payment);
    else groups.set(orderId, [...(groups.get(orderId) ?? []), payment]);
  }
  return { groups, strays };
};

const checkOptions = (options: ReconcileOptions): void => {
  for (const field of ["now", "staleAfterSeconds", "bankTransferDueSeconds"] as const) {
    if (!Number.isFinite(options[field])) {
      fail({ code: "reconcile.bad_options", message: `${field} is ${String(options[field])}, not a number of seconds.`, fix: `Pass ${field} in seconds.` });
    }
  }
};

/**
 * Compares the provider's received payments with the shop's orders and refunds and lists every discrepancy.
 * Pass only orders whose payment falls inside the payment window (plus all pending orders), else paid orders
 * look unpaid. Pure: same input, same findings, ordered by severity then key.
 */
export const reconcile = (payments: readonly PaymentRecord[], allOrders: readonly OrderRecord[],
  refunds: readonly RefundRecord[], options: ReconcileOptions): readonly Finding[] => {
  checkOptions(options);
  const orders = allOrders.filter((o) => !isManual(o, options));
  const once = [...new Map(payments.map((payment) => [payment.id, payment])).values()]; // overlapping pages list one twice
  const { groups, strays } = groupByOrder(orders, once);
  const found = [
    ...allOrders.filter((o) => isManual(o, options)).flatMap((order) => bankTransferFindings(order, options)),
    ...orders.flatMap((order) => {
      const own = groups.get(order.id);
      return own === undefined ? withoutPayments(order, options) : withPayments(order, own, refunds);
    }),
    ...strays.map(strayPayment),
  ];
  const rank: Readonly<Record<Severity, number>> = { high: 0, medium: 1, low: 2 };
  return found.sort((a, b) => rank[a.severity] - rank[b.severity] || a.key.localeCompare(b.key));
};
