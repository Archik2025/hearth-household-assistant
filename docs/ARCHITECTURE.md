# Hearth architecture

## High-level design

```text
Installable PWA
   | authenticated HTTPS
   v
Supabase Auth + Postgres + Edge Functions
   |-- household membership + RLS
   |-- inventory ledger + shopping list
   |-- order import, stocked automatically
   |-- encrypted provider credential handling
   |
   |-- Gmail OAuth / Gmail API
   |-- Swiggy MCP adapters (Instamart, Food)
   |-- approved future merchant adapters
   |-- scheduled jobs / notifications

Optional AI: recipe parsing, ambiguous matching, natural-language UX
Deterministic backend: permissions, deduplication, order state, stock ledger
```

## Core modules
- Identity: Supabase Auth.
- Households: explicit membership and roles; every row is household-scoped.
- Inventory: append-only adjustment events plus current-balance projection.
- Orders: provider references, normalized orders, line items and status events.
- Connectors: provider-specific adapters behind a stable internal interface.
- Corrections: members change how many of an item arrived (`fix_order_line`). `import_reviews` is only kept for orders from before migration 0009.
- AI: optional assistive layer; uncertain output must be validated or confirmed.

## Order lifecycle
`detected -> confirmed -> delivered | partially_delivered | cancelled | refunded | returned | needs_review`

Only delivered grocery quantities create inventory. Later corrections create compensating ledger events; do not erase history.

## Connector boundary
Provider adapters normalize into Hearth's internal order schema. Core inventory logic must not depend on provider-specific response shapes. Discover MCP tools dynamically and validate schemas; never assume undocumented tool names or arguments.

## Security
- Browser: public anon key only; never service-role keys or provider secrets.
- Edge Functions: verify Supabase JWT, membership and connector ownership. Background jobs use a key made in the database instead, which can only start a scan of one connected account or one home's weekly message, and gets back counts only.
- Notifications: sent only to browser makers' push services, encrypted end to end (RFC 8291). Subscriptions can't be read from a browser.
- Provider tokens: encrypted server-side, per user/account; support revocation and deletion.
- Database: RLS enabled on every household-owned table.
- Logs: redact tokens, message content, addresses and sensitive order data.

## Cost principles
Prefer static PWA hosting and free-tier Postgres initially. Avoid a separate workflow engine until needed. Avoid mandatory model API calls. Monitor free-tier limits and ask before upgrades.
