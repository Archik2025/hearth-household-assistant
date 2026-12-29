# Order ingestion contract

This is the provider-neutral boundary between Gmail/marketplace adapters and Hearth inventory.

## Rules
1. Normalize each source order into a provider, authorized account, stable order ID, order type, status, currency and line items.
2. Keep source identifiers so webhook/email replays can be deduplicated.
3. Keep ordered quantity and delivered quantity separate.
4. Add pantry stock only for grocery lines with a positive, validated delivered quantity.
5. Restaurant/food-delivery orders are meals and spending; never create pantry stock from them.
6. A partial delivery may add only the delivered amount, never the ordered amount.
7. Cancelled, refunded, returned, unknown and ambiguous lines do not create stock automatically.
8. Corrections must create compensating stock events, not erase history.
9. Unknown expiry dates stay unknown. Typical keeping times are only used to word a guess ("about 3 days", "probably finished"); they are never stored as a date or as stock.
10. Leave ambiguous lines out of the pantry and show them in Orders, where a member can add them.
11. A delivered grocery order is stocked in the same transaction that imports it, marked `estimated` until a member checks it. Correcting or cancelling adds `reversed` or `adjusted` events.

## Code
- `src/domain/orders.mjs`: deterministic provider-neutral business rules.
- `src/domain/orders.test.mjs`: Node built-in test suite.

Run locally with `node --test src/domain/orders.test.mjs`.
