import assert from "node:assert/strict";
import test from "node:test";
import {
  chargeForQuantity,
  currencyFromListing,
  paystackChargeIsConfirmed,
  unitAmountFromListing,
} from "./listedPrice.ts";

test("uses a numeric server price and ignores a missing listing", () => {
  assert.equal(unitAmountFromListing(2500), 2500);
  assert.equal(unitAmountFromListing("₦5,000"), 5000);
  assert.equal(unitAmountFromListing(""), null);
  assert.equal(unitAmountFromListing(0), null);
});

test("multiplies the server unit price by quantity", () => {
  assert.deepEqual(chargeForQuantity(1500, "NGN", 3), {
    unitAmount: 1500,
    amount: 4500,
    currency: "NGN",
  });
  assert.equal(chargeForQuantity("not a price", "USD", 2), null);
});

test("treats naira symbols as NGN", () => {
  assert.equal(currencyFromListing("₦", "5000"), "NGN");
  assert.equal(currencyFromListing("$", "15.00"), "USD");
});

test("confirms a Paystack charge only when the verify payload says success", () => {
  assert.equal(paystackChargeIsConfirmed({ status: true, data: { status: "success" } }), true);
  assert.equal(paystackChargeIsConfirmed({ status: true, data: { status: "abandoned" } }), false);
  assert.equal(paystackChargeIsConfirmed({ status: false, data: { status: "success" } }), false);
  assert.equal(paystackChargeIsConfirmed(null), false);
});
