# Swiggy MCP connector

## Status
The repository includes a server-side transport helper for Swiggy MCP. It is not yet connected to OAuth, Supabase token storage, or a deployed backend. No user token is committed or exposed to the browser.

## Supported MCP servers
- Instamart: https://mcp.swiggy.com/im
- Food: https://mcp.swiggy.com/food
- Dineout: https://mcp.swiggy.com/dineout
- Scenes: https://mcp.swiggy.com/scenes

## Client helper
src/connectors/swiggy-mcp.mjs provides:
- fixed endpoint allowlist (prevents arbitrary URL/SSRF input)
- JSON-RPC Streamable HTTP request helper
- initialize + initialized handshake
- dynamic tools/list discovery
- tools/call invocation
- explicit handling for 401 and 429 responses

It must run only in a trusted server environment. Pass a short-lived, user-authorized token from server-side storage. Never pass tokens from the browser or log them.

Run transport tests:
node --test src/connectors/swiggy-mcp.test.mjs

## Authentication and multi-user production
Swiggy uses OAuth 2.1 with PKCE and Dynamic Client Registration. A multi-tenant platform serving end users should follow the delegated-auth / enterprise onboarding path. Swiggy requires exact-match HTTPS redirect URI allowlisting and reviews platform use cases. Production access is invite/review based; staging access follows redirect allowlisting.

Read-only order history is documented: Instamart exposes `get_orders` for the last 15 days, with a cursor for older pages in that window; Food exposes `get_food_orders` (up to 15 recent orders). This gives Hearth a direct Phase 1 history-import path for Swiggy, subject to user authorization and access approval.

Before production:
1. Choose and deploy a stable HTTPS OAuth callback.
2. Apply for the correct platform/delegated-auth onboarding with Swiggy.
3. Agree which servers are needed (Instamart and Food initially).
4. Complete per-user authorization; do not collect Swiggy passwords or OTPs.
5. Store tokens encrypted server-side and support revocation.
6. Discover tools for the authorized account at runtime.
7. Import through the documented read-only `get_orders` and `get_food_orders` tools; verify live account response shapes before enabling sync.
8. Test only with staging/approved accounts, and require explicit user confirmation before any cart/checkout/order action.

## Important product boundary
Instamart `get_orders` returns recent order items and quantities for the last 15 days. Food `get_food_orders` returns restaurant-order summaries and remains a meal/spending source, never pantry stock. The documented Instamart history response does not expose delivered quantity per line for partial orders; route those orders to review. Gmail ingestion remains useful for longer history and merchants without an authorized MCP.
