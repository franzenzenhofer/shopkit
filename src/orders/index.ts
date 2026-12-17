import { fail } from "../errors/index.ts";

export type OrderStatus =
  | "pending" | "awaiting_payment" | "paid" | "fulfilled" | "cancelled" | "partially_refunded" | "refunded";

/** The minimum an order needs for the state machine. Your own order type can carry more fields. */
export interface OrderState {
  readonly status: OrderStatus;
  /** Gross total, integer cents. */
  readonly total: number;
  /** Cents given back so far. */
  readonly refunded: number;
}

export type OrderEvent =
  | { readonly type: "request_payment" }
  | { readonly type: "pay" }
  | { readonly type: "fulfil" }
  | { readonly type: "cancel" }
  | { readonly type: "refund"; readonly amount?: number };

export type OrderEventType = OrderEvent["type"];

/** status -> events allowed in it. The single source of truth for what may happen next. */
export const ALLOWED_EVENTS: Readonly<Record<OrderStatus, readonly OrderEventType[]>> = {
  pending: ["request_payment", "pay", "cancel"],
  awaiting_payment: ["pay", "cancel"],
  paid: ["fulfil", "refund"],
  fulfilled: ["refund"],
  partially_refunded: ["refund"],
  cancelled: [],
  refunded: [],
};

const REFUNDABLE: readonly OrderStatus[] = ["paid", "fulfilled", "partially_refunded"];
const FINAL: readonly OrderStatus[] = ["cancelled", "refunded"];

/** True when no event can change the order any more. */
export const isFinal = (status: OrderStatus): boolean => FINAL.includes(status);

/** Events that are allowed for this order right now. */
export const allowedEvents = (order: OrderState): readonly OrderEventType[] => ALLOWED_EVENTS[order.status];

const assertState = (order: OrderState): void => {
  const known = Object.hasOwn(ALLOWED_EVENTS, order.status);
  const sane = Number.isSafeInteger(order.total) && order.total >= 0 && Number.isSafeInteger(order.refunded)
    && order.refunded >= 0 && order.refunded <= order.total;
  if (!known || !sane) {
    fail({ status: 400, code: "invalid_order_state",
      message: `Order state is not valid: status '${String(order.status)}', total ${String(order.total)}, refunded ${String(order.refunded)}.`,
      fix: "Use a known status, a total of 0 or more and 0 <= refunded <= total, all whole cents." });
  }
};

/** Cents that can still be given back: total minus refunded, and 0 unless the order was paid. */
export const refundableAmount = (order: OrderState): number => {
  assertState(order);
  return REFUNDABLE.includes(order.status) ? order.total - order.refunded : 0;
};

export const canRefund = (order: OrderState): boolean => refundableAmount(order) > 0;

const illegal = (order: OrderState, event: OrderEvent): never =>
  fail({ status: 409, code: "illegal_order_transition",
    message: `Order is '${order.status}': event '${event.type}' is not allowed.`,
    fix: allowedEvents(order).length === 0
      ? `An order that is '${order.status}' is final; create a new order instead.`
      : `Use one of: ${allowedEvents(order).join(", ")}.`,
    details: { status: order.status, event: event.type } });

/** Only a missing `amount` key means "everything": a key that is there but empty is a mistake and refused. */
const applyRefund = <T extends OrderState>(order: T, event: { readonly amount?: number }): T => {
  const remaining = refundableAmount(order);
  const cents = "amount" in event ? Number(event.amount ?? Number.NaN) : remaining;
  if (!Number.isInteger(cents) || cents < 1 || cents > remaining) {
    fail({ status: 400, code: "invalid_refund_amount",
      message: `Refund ${String(cents)} is outside 1 to ${remaining}, the part not yet refunded.`,
      fix: `Send a whole number of cents between 1 and ${remaining}, or leave the amount out to refund ${remaining}.`,
      details: { remaining } });
  }
  const refunded = order.refunded + cents;
  return { ...order, refunded, status: refunded >= order.total ? "refunded" : "partially_refunded" };
};

const TARGET: Readonly<Record<Exclude<OrderEventType, "refund">, OrderStatus>> = {
  request_payment: "awaiting_payment", pay: "paid", fulfil: "fulfilled", cancel: "cancelled",
};

/** Applies one event and returns the new order. Throws a KitError (`illegal_order_transition`) when not allowed. */
export const transition = <T extends OrderState>(order: T, event: OrderEvent): T => {
  assertState(order);
  if (!allowedEvents(order).includes(event.type)) return illegal(order, event);
  if (event.type === "refund") return applyRefund(order, event);
  return { ...order, status: TARGET[event.type] };
};
