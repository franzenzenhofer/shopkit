import { bankInstructions, matchTransfer, transferReference } from "../../src/bank-transfer/index.ts";
import { allowedEvents, transition } from "../../src/orders/index.ts";
import type { OrderState } from "../../src/orders/index.ts";

interface ShopOrder extends OrderState {
  readonly number: string;
}

export const instructionsFor = (order: ShopOrder) =>
  bankInstructions({
    iban: "AT61 1904 3002 3457 3201", bic: "BKAUATWW", holder: "My Shop",
    amount: order.total, reference: transferReference(order.number), dueDays: 14,
  });
// show/mail the instructions; when the transfer arrives an admin enters the amount received:

export const onTransferReceived = (order: ShopOrder, received: number): ShopOrder => {
  if (!allowedEvents(order).includes("pay")) return order; // already released: a second click changes nothing
  const match = matchTransfer(order.total, received); // { matches, difference }, exact cents
  return match.matches ? transition(order, { type: "pay" }) : order; // else show match.difference to the admin
};
