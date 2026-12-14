export type BillingCurrency = "NGN" | "USD";

export function currencyFromListing(currency: unknown, priceText?: unknown): BillingCurrency {
  const raw = `${currency ?? ""} ${priceText ?? ""}`.toUpperCase();
  if (raw.includes("NGN") || raw.includes("₦")) return "NGN";
  return "USD";
}

export function unitAmountFromListing(price: unknown): number | null {
  if (typeof price === "number" && Number.isFinite(price) && price > 0) return price;
  const parsed = parseFloat(String(price ?? "").replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

export function chargeForQuantity(
  price: unknown,
  currency: unknown,
  quantity: number
): { amount: number; currency: BillingCurrency; unitAmount: number } | null {
  const unitAmount = unitAmountFromListing(price);
  const qty = Math.max(1, Math.round(Number(quantity) || 1));
  if (unitAmount == null) return null;
  return {
    unitAmount,
    amount: Number((unitAmount * qty).toFixed(2)),
    currency: currencyFromListing(currency, price),
  };
}

export function paystackChargeIsConfirmed(payload: {
  status?: boolean;
  data?: { status?: string };
} | null | undefined): boolean {
  return payload?.status === true && String(payload?.data?.status || "").toLowerCase() === "success";
}
