export interface Reservation {
  readonly sku: string;
  readonly qty: number;
  readonly orderId: string;
  /** Epoch milliseconds. From this moment the reservation no longer holds stock. */
  readonly expiresAt: number;
}

export interface InventoryState {
  /** Pieces on the shelf per SKU (reserved pieces are still counted here until `commit`). */
  readonly stock: Readonly<Record<string, number>>;
  readonly reservations: readonly Reservation[];
}

export type InventoryEvent =
  | { readonly type: "reserved"; readonly sku: string; readonly qty: number; readonly orderId: string; readonly at: number }
  | { readonly type: "committed"; readonly sku: string; readonly qty: number; readonly orderId: string; readonly at: number }
  | { readonly type: "released"; readonly sku: string; readonly qty: number; readonly orderId: string; readonly at: number }
  | { readonly type: "expired"; readonly sku: string; readonly qty: number; readonly orderId: string; readonly at: number }
  | { readonly type: "restocked"; readonly sku: string; readonly qty: number; readonly reason: string; readonly at: number }
  | { readonly type: "adjusted"; readonly sku: string; readonly qty: number; readonly reason: string; readonly at: number };

/** Every change returns the new state and what happened, so you can store events in a log. */
export interface InventoryChange {
  readonly state: InventoryState;
  readonly events: readonly InventoryEvent[];
}

export interface ReserveInput {
  readonly sku: string;
  readonly qty: number;
  readonly orderId: string;
  readonly expiresAt: number;
}

export interface StockInput {
  readonly sku: string;
  /** restock: pieces added (above 0). adjust: signed change (not 0). */
  readonly qty: number;
  readonly reason: string;
}

export interface ClockOptions {
  /** Epoch milliseconds. Default Date.now(). */
  readonly now?: number;
}
