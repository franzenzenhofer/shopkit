import { fail } from "../errors/index.ts";
import { isCents } from "../money/index.ts";
import type { FranzPay } from "./client.ts";
import { isPaid } from "./client.ts";
import type { CheckoutSession } from "./types.ts";

export interface ExpectedPayment {
  /** What the order costs, integer cents (from YOUR database, never from the redirect URL). */
  readonly amount: number;
  /** The order reference you passed as clientReferenceId. */
  readonly reference: string;
}

/** A missing order must never match a missing answer: both sides being undefined is not "equal". */
const checkExpected = (expected: ExpectedPayment): void => {
  if (!isCents(expected.amount) || typeof expected.reference !== "string" || expected.reference === "") {
    fail({ code: "payment_expected_invalid", status: 500, internal: true, message: "The expected amount or reference is missing.",
      fix: "Load the order from your database first and pass its total in cents and its id." });
  }
};

/**
 * The rule: never trust the redirect or the webhook body. Re-fetch the session with the secret key and check
 * paid + amount + reference. Returns the verified session; throws KitError otherwise. Safe to call repeatedly.
 */
export const confirmPayment = async (
  client: Pick<FranzPay, "getCheckoutSession">,
  sessionId: string,
  expected: ExpectedPayment,
): Promise<CheckoutSession> => {
  checkExpected(expected);
  const session = await client.getCheckoutSession(sessionId);
  if (session.id !== sessionId) {
    fail({ code: "payment_session_mismatch", status: 502, internal: true, message: `Asked for ${sessionId}, got ${String(session.id)}.`,
      fix: "Do not fulfil. Check apiBase and the session id." });
  }
  const details = { session: session.id, status: session.status, payment_status: session.payment_status };
  if (!isPaid(session)) {
    fail({ code: "payment_not_paid", status: 402, message: `Session ${session.id} is not paid (${session.status}).`,
      fix: "Do not fulfil the order. Wait for the paid event or ask the customer to pay again.", details });
  }
  if (session.amount_total !== expected.amount) {
    fail({ code: "payment_amount_mismatch", status: 409, internal: true,
      message: `Session ${session.id} was paid ${session.amount_total} cents but the order costs ${expected.amount}.`,
      fix: "Do not fulfil. Compare the order total with the session and refund or investigate.",
      details: { ...details, paid: session.amount_total, expected: expected.amount } });
  }
  if (session.client_reference_id !== expected.reference) {
    fail({ code: "payment_reference_mismatch", status: 409, internal: true,
      message: `Session ${session.id} belongs to reference ${String(session.client_reference_id)}, not ${expected.reference}.`,
      fix: "Do not fulfil. The session was created for another order.",
      details: { ...details, reference: session.client_reference_id, expected: expected.reference } });
  }
  return session;
};
