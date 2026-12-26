# Swiggy MCP order-history mapping

The live official reference documents read-only order-history tools:
- Instamart `get_orders`: recent order history (last 15 days), pagination cursor, item names/quantities, order status and totals.
- Swiggy Food `get_food_orders`: recent food orders across saved delivery addresses; requires an address ID to resolve coordinates, but does not scope results to that address.

Hearth mapping:
- Instamart is normalized as grocery.
- A fully delivered order may create a reviewable receipt using its item quantities.
- A partially delivered order does **not** assume ordered quantity equals delivered quantity. It is sent to review because the documented history response does not expose delivered quantity per line.
- Cancelled, refunded, returned, active, or unknown states do not automatically create pantry stock.
- Food orders are restaurant meals/spending and always have zero pantry lines.

Implementation:
- `src/connectors/swiggy-orders.mjs` normalizes the documented history responses.
- `src/connectors/swiggy-orders.test.mjs` tests delivered, partial, restaurant, and invalid-response behavior.
- Source keys include provider + connected account + order + line, so retries can be idempotent.

Order history is currently documented as a recent-history window, not an unlimited lifetime export. Gmail ingestion remains useful for longer history and other merchants.
