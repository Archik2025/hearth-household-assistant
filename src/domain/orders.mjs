// Deterministic, provider-neutral order rules. No network or AI dependency.
export const ORDER_STATUSES = new Set([
  "detected", "confirmed", "delivered", "partially_delivered",
  "cancelled", "refunded", "returned", "needs_review"
]);

export function classifyOrderType(provider, hint = "") {
  const p = String(provider || "").toLowerCase();
  const h = String(hint || "").toLowerCase();
  if (p.includes("food") || p.includes("zomato") || h.includes("restaurant") || h.includes("prepared meal")) return "restaurant";
  if (p.includes("instamart") || p.includes("blinkit") || p.includes("zepto") || h.includes("grocery")) return "grocery";
  return "other";
}

export function normalizeOrderStatus(value) {
  const s = String(value || "").trim().toLowerCase().replace(/[ -]+/g, "_");
  const aliases = {
    complete: "delivered", completed: "delivered", delivered: "delivered",
    partial: "partially_delivered", partially_delivered: "partially_delivered",
    cancelled: "cancelled", canceled: "cancelled",
    refund: "refunded", refunded: "refunded",
    returned: "returned", return: "returned",
    placed: "confirmed", confirmed: "confirmed", pending: "detected",
  };
  return aliases[s] || "needs_review";
}

export function eligibleDeliveredQuantity(order, line) {
  if (order?.orderType !== "grocery") return 0;
  const status = normalizeOrderStatus(line?.status ?? order?.status);
  if (!["delivered", "partially_delivered"].includes(status)) return 0;
  const ordered = Number(line?.orderedQuantity);
  const delivered = Number(line?.deliveredQuantity);
  if (!Number.isFinite(ordered) || !Number.isFinite(delivered)) return 0;
  if (ordered <= 0 || delivered <= 0 || delivered > ordered) return 0;
  return delivered;
}

export function makeOrderIdempotencyKey({ provider, accountId, orderId, lineId }) {
  const parts = [provider, accountId, orderId, lineId].map(v => String(v ?? "").trim());
  if (parts.some(v => !v)) throw new Error("Provider, account, order and line identifiers are required");
  return [parts[0].toLowerCase(), ...parts.slice(1)].map(encodeURIComponent).join(":");
}

export function shouldCreateInventoryBatch(order, line) {
  return eligibleDeliveredQuantity(order, line) > 0;
}
