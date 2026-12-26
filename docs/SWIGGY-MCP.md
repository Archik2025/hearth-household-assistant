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

Before production:
1. Choose and deploy a stable HTTPS OAuth callback.
2. Apply for the correct platform/delegated-auth onboarding with Swiggy.
3. Agree which servers are needed (Instamart and Food initially).
4. Complete per-user authorization; do not collect Swiggy passwords or OTPs.
5. Store tokens encrypted server-side and support revocation.
6. Discover tools for the authorized account at runtime.
7. Verify whether the available tools expose order history or only cart/checkout/tracking. Do not assume history import exists.
8. Test only with staging/approved accounts, and require explicit user confirmation before any cart/checkout/order action.

## Important product boundary
Hearth's immediate goal is importing purchase/delivery history. Swiggy's MCP is documented primarily as commerce tooling and tracking; the live tool catalogue must be inspected to establish whether it exposes the user's historical order line items. If it does not, authorized Gmail receipt ingestion remains the fallback.
