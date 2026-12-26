import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyOrderType, normalizeOrderStatus, eligibleDeliveredQuantity,
  makeOrderIdempotencyKey, shouldCreateInventoryBatch
} from "./orders.mjs";

test("Swiggy Instamart is grocery and Swiggy Food is restaurant", () => {
  assert.equal(classifyOrderType("swiggy_instamart"), "grocery");
  assert.equal(classifyOrderType("swiggy_food"), "restaurant");
  assert.equal(classifyOrderType("zomato"), "restaurant");
});

test("provider statuses normalize conservatively", () => {
  assert.equal(normalizeOrderStatus("partially delivered"), "partially_delivered");
  assert.equal(normalizeOrderStatus("cancelled"), "cancelled");
  assert.equal(normalizeOrderStatus("mystery"), "needs_review");
});

test("only delivered grocery quantities can enter pantry", () => {
  const grocery = { orderType: "grocery", status: "partially_delivered" };
  assert.equal(eligibleDeliveredQuantity(grocery, { orderedQuantity: 4, deliveredQuantity: 2 }), 2);
  assert.equal(eligibleDeliveredQuantity({ orderType: "grocery", status: "cancelled" }, { orderedQuantity: 2, deliveredQuantity: 2 }), 0);
  assert.equal(eligibleDeliveredQuantity({ orderType: "restaurant", status: "delivered" }, { orderedQuantity: 2, deliveredQuantity: 2 }), 0);
  assert.equal(eligibleDeliveredQuantity(grocery, { orderedQuantity: 2, deliveredQuantity: 3 }), 0);
  assert.equal(eligibleDeliveredQuantity(grocery, { orderedQuantity: 2, deliveredQuantity: 0 }), 0);
});

test("inventory batch eligibility uses delivered quantity, not ordered quantity", () => {
  assert.equal(shouldCreateInventoryBatch({ orderType: "grocery" }, { status: "delivered", orderedQuantity: 5, deliveredQuantity: 3 }), true);
  assert.equal(shouldCreateInventoryBatch({ orderType: "restaurant" }, { status: "delivered", orderedQuantity: 5, deliveredQuantity: 5 }), false);
});

test("idempotency key requires all source identifiers", () => {
  assert.equal(makeOrderIdempotencyKey({ provider: "Swiggy", accountId: "A1", orderId: "O2", lineId: "L3" }), "swiggy:a1:o2:l3");
  assert.throws(() => makeOrderIdempotencyKey({ provider: "Swiggy", accountId: "A1", orderId: "O2" }));
});
