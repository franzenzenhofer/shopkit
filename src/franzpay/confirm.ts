import { fail } from "../errors/index.ts";
import type { FranzPay } from "./client.ts";
import { isPaid } from "./client.ts";
import type { CheckoutSession } from "./types.ts";

export interface ExpectedPayment {
  /** What the order costs, integer cents (from YOUR database, never from the redirect URL). */
  readonly amount: number;
  /** The order reference you passed as clientReferenceId. */
  readonly reference: string;
}

/**
 * The rule: never trust the redirect or the webhook body. Re-fetch the session with the secret key and check
 * paid + amount + reference. Returns the verified session; throws KitError otherwise. Safe to call repeatedly.
 */
export const confirmPayment = async (
  client: Pick<FranzPay, "getCheckoutSession">,
  sessionId: string,
  expected: ExpectedPayment,
): Promise<CheckoutSession> => {
  const session = await client.getCheckoutSession(sessionId);
  const details = { session: session.id, status: session.status, payment_status: session.payment_status };
  if (!isPaid(session)) {
    fail({ code: "payment_not_paid", status: 402, message: `Session ${session.id} is not paid (${session.status}).`,
      fix: "Do not fulfil the order. Wait for the paid event or ask the customer to pay again.", details });
  }
  if (session.amount_total !== expected.amount) {
    fail({ code: "payment_amount_mismatch", status: 409,
      message: `Session ${session.id} was paid ${session.amount_total} cents but the order costs ${expected.amount}.`,
      fix: "Do not fulfil. Compare the order total with the session and refund or investigate.",
      details: { ...details, paid: session.amount_total, expected: expected.amount } });
  }
  if (session.client_reference_id !== expected.reference) {
    fail({ code: "payment_reference_mismatch", status: 409,
      message: `Session ${session.id} belongs to reference ${String(session.client_reference_id)}, not ${expected.reference}.`,
      fix: "Do not fulfil. The session was created for another order.",
      details: { ...details, reference: session.client_reference_id, expected: expected.reference } });
  }
  return session;
};
