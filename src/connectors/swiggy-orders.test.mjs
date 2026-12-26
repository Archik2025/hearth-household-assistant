import test from "node:test";
import assert from "node:assert/strict";
import { normalizeInstamartHistory, normalizeSwiggyFoodHistory } from "./swiggy-orders.mjs";

test("normalizes a delivered Instamart order and creates stable source keys", () => {
  const [order]=normalizeInstamartHistory({structuredContent:{data:{orders:[{
    orderId:"IM-1",status:"delivered",createdAt:"2026-12-20T10:00:00Z",updatedAt:"2026-12-20T11:00:00Z",totalAmount:420,
    items:[{name:"Milk",quantity:2,itemId:"sku-1"}]
  }]}}},"acct-1");
  assert.equal(order.orderType,"grocery");
  assert.equal(order.status,"delivered");
  assert.equal(order.lines[0].deliveredQuantity,2);
  assert.equal(order.lines[0].confidence,"confirmed");
  assert.equal(order.lines[0].idempotencyKey,"swiggy_instamart:acct-1:im-1:sku-1");
});

test("partial Instamart orders require line-level review instead of assuming ordered quantity was delivered", () => {
  const [order]=normalizeInstamartHistory({data:{orders:[{
    orderId:"IM-2",status:"partially_delivered",items:[{name:"Tomatoes",quantity:3}]
  }]}}, "acct-1");
  assert.equal(order.requiresReview,true);
  assert.equal(order.lines[0].deliveredQuantity,null);
  assert.equal(order.lines[0].confidence,"needs_review");
});

test("restaurant history is represented as a meal and never pantry stock", () => {
  const [order]=normalizeSwiggyFoodHistory({data:{orders:[{
    orderId:"FOOD-1",restaurantName:"Cafe",orderStatus:"delivered",orderedItems:"Coffee, sandwich",orderTotal:"260"
  }]}}, "acct-1");
  assert.equal(order.orderType,"restaurant");
  assert.equal(order.createsPantryStock,false);
  assert.deepEqual(order.lines,[]);
});

test("invalid order history response is rejected", () => {
  assert.throws(()=>normalizeInstamartHistory({data:{}}, "acct-1"),/orders array/);
});
