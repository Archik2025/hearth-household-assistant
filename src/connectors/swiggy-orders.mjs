import { normalizeOrderStatus, makeOrderIdempotencyKey } from "../domain/orders.mjs";

function extractOrders(result) {
  const root = result?.structuredContent ?? result;
  const data = root?.data ?? root;
  if (!Array.isArray(data?.orders)) throw new Error("Swiggy response did not contain an orders array");
  return data.orders;
}

function providerStatus(order) {
  return order?.status ?? order?.currentStatus ?? order?.historyStatus ?? "unknown";
}

export function normalizeInstamartHistory(result, connectedAccountId) {
  return extractOrders(result).map(order => {
    const status = normalizeOrderStatus(providerStatus(order));
    const items = Array.isArray(order.items) ? order.items : [];
    const lines = items.map((item, index) => {
      const orderedQuantity = Number(item.quantity);
      const fullyDelivered = status === "delivered" && Number.isFinite(orderedQuantity) && orderedQuantity > 0;
      const lineId = item.itemId ? String(item.itemId) : String(index);
      return {
        providerLineId: lineId,
        productName: String(item.name || "Unknown item"),
        orderedQuantity: Number.isFinite(orderedQuantity) && orderedQuantity > 0 ? orderedQuantity : 0,
        deliveredQuantity: fullyDelivered ? orderedQuantity : null,
        unit: "unit",
        status: fullyDelivered ? "delivered" : status === "partially_delivered" ? "needs_review" : status,
        confidence: fullyDelivered ? "confirmed" : "needs_review",
        idempotencyKey: makeOrderIdempotencyKey({
          provider: "swiggy_instamart",
          accountId: connectedAccountId,
          orderId: order.orderId,
          lineId,
        }),
      };
    });
    return {
      provider: "swiggy_instamart",
      providerOrderId: String(order.orderId),
      connectedAccountId,
      orderType: "grocery",
      status,
      orderedAt: order.createdAt ?? null,
      deliveredAt: status === "delivered" ? (order.updatedAt ?? null) : null,
      currency: "INR",
      totalAmount: Number.isFinite(Number(order.totalAmount)) ? Number(order.totalAmount) : null,
      lines,
      requiresReview: status === "partially_delivered" || status === "needs_review" || lines.some(x => x.confidence === "needs_review"),
    };
  });
}

export function normalizeSwiggyFoodHistory(result, connectedAccountId) {
  return extractOrders(result).map(order => ({
    provider: "swiggy_food",
    providerOrderId: String(order.orderId),
    connectedAccountId,
    orderType: "restaurant",
    status: normalizeOrderStatus(order.orderDeliveryStatus ?? order.orderStatus),
    orderedAt: order.orderedTime ?? null,
    restaurantName: String(order.restaurantName ?? "Restaurant order"),
    orderSummary: String(order.orderedItems ?? ""),
    totalAmount: Number.isFinite(Number(order.orderTotal)) ? Number(order.orderTotal) : null,
    lines: [],
    createsPantryStock: false,
  }));
}
