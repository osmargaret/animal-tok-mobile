import AsyncStorage from "@react-native-async-storage/async-storage";
import { api } from "@/services/api";

const PENDING_KEY = "animaltok_pending_checkouts";
const ORDERS_KEY = "animaltok_product_orders";

export interface CheckoutDraft {
  id: string;
  productId?: string;
  productName: string;
  seller?: string;
  sellerId?: string;
  image?: string;
  type?: string;
  size?: string;
  color?: string;
  quantity: number;
  fulfillment: "delivery" | "pickup";
  deliveryAddress?: string;
  deliveryNotes?: string;
  pickupLocation?: string;
  pickupTime?: string;
  buyerId?: string;
  buyerName: string;
  buyerPhone: string;
  buyerEmail: string;
  buyerAvatar?: string;
  unitPrice?: string;
  subtotal: string;
  shippingFee: string;
  total: string;
  currency: string;
  status: "awaiting_payment" | "paid";
  paymentReference?: string;
  createdAt: string;
}

export interface PendingCheckout {
  reference: string;
  order: CheckoutDraft;
  sellerNotified?: boolean;
}

async function readPending(): Promise<PendingCheckout[]> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writePending(list: PendingCheckout[]) {
  await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(list));
}

export async function rememberPendingCheckout(entry: PendingCheckout) {
  const list = await readPending();
  const next = [entry, ...list.filter((item) => item.reference !== entry.reference)];
  await writePending(next);
}

function formatMoney(total: string, currency?: string) {
  const amount = String(total || "");
  if (currency === "NGN") return `₦${amount}`;
  if (currency === "USD") return `$${amount}`;
  return amount;
}

async function notifySeller(order: CheckoutDraft) {
  if (!order.buyerId || !order.sellerId) return;
  const threadId = `order_${order.id}`;
  const fulfillmentLine =
    order.fulfillment === "pickup"
      ? `Pick up: ${order.pickupTime || "TBD"} — ${order.pickupLocation || ""}`
      : `Delivery to: ${order.deliveryAddress || ""}`;
  const msgBody =
    `New paid order — #${order.id}\n` +
    `${order.productName}\n` +
    `Type: ${order.type || "—"}  •  Size: ${order.size || "—"}  •  Colour: ${order.color || "—"}\n` +
    `Qty: ${order.quantity}  •  Total: ${formatMoney(order.total, order.currency)}\n` +
    `${fulfillmentLine}\n` +
    `Buyer: ${order.buyerName}\n` +
    `${order.buyerPhone}` +
    (order.buyerEmail ? `\n${order.buyerEmail}` : "") +
    (order.deliveryNotes ? `\nNotes: ${order.deliveryNotes}` : "");

  await api.sendMessage(
    threadId,
    msgBody,
    order.buyerId,
    order.sellerId,
    order.buyerName,
    order.buyerAvatar || "🛒",
    order.seller || "Seller",
    "🏪"
  );
}

/**
 * Confirms Paystack references that have actually been paid.
 * Unpaid checkouts stay pending and are not shown as orders.
 */
export async function reconcilePendingCheckouts(): Promise<{
  confirmed: CheckoutDraft[];
  pending: PendingCheckout[];
}> {
  const list = await readPending();
  const pending: PendingCheckout[] = [];
  const confirmed: CheckoutDraft[] = [];

  for (const entry of list) {
    try {
      const verified = await api.verifyProductPayment(entry.reference);
      const order: CheckoutDraft = {
        ...entry.order,
        status: "paid",
        paymentReference: verified.reference,
        total: verified.amount != null ? verified.amount.toFixed(2) : entry.order.total,
        currency: verified.currency || entry.order.currency,
      };
      if (!entry.sellerNotified) {
        try {
          await notifySeller(order);
        } catch (err) {
          console.warn("Seller notice after payment failed:", err);
        }
      }
      confirmed.push(order);
    } catch {
      pending.push(entry);
    }
  }

  if (confirmed.length > 0) {
    const raw = await AsyncStorage.getItem(ORDERS_KEY);
    const existing = raw ? JSON.parse(raw) : [];
    const orders = Array.isArray(existing) ? existing : [];
    const seen = new Set(orders.map((order: { id?: string }) => String(order.id)));
    const fresh = confirmed.filter((order) => !seen.has(String(order.id)));
    await AsyncStorage.setItem(ORDERS_KEY, JSON.stringify([...fresh, ...orders]));
  }
  await writePending(pending);
  return { confirmed, pending };
}
