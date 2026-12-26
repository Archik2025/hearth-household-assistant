# Integration status and plan

Last reviewed: 2026-12-26. Recheck provider documentation before implementing OAuth or production calls.

## Swiggy Builders Club MCP

Official documentation: https://mcp.swiggy.com/builders/docs/

Documented servers:
- Food: https://mcp.swiggy.com/food
- Instamart: https://mcp.swiggy.com/im
- Dineout: https://mcp.swiggy.com/dineout
- Scenes: https://mcp.swiggy.com/scenes

The documented protocol is MCP Streamable HTTP, with OAuth 2.1 + PKCE and Dynamic Client Registration. Discover tools dynamically with the MCP tools/list method; availability can vary by authorized user. Do not assume order-history access until the authorized session confirms it.

Onboarding sequence:
1. Validate a client against the documented developer/staging flow.
2. Determine the deployed HTTPS redirect URI.
3. Apply for developer/staging allowlisting as required.
4. Complete user-authorized OAuth; never collect Swiggy credentials.
5. Discover tools and retain only the minimum necessary order fields.
6. Test partial delivery, cancellation, refunds, retries, token expiry and revocation.
7. Submit a working demo and request production access before public rollout.

A hosted multi-user household product may require delegated OAuth/enterprise terms. Confirm this with Swiggy before production.

Official references:
- Quickstart: https://mcp.swiggy.com/builders/docs/start/developer/
- Authentication: https://mcp.swiggy.com/builders/docs/start/authenticate/
- Access/onboarding: https://mcp.swiggy.com/builders/docs/operate/access/
- Delegated auth: https://mcp.swiggy.com/builders/docs/start/enterprise/delegated-auth/

## Zomato MCP

Official manifest: https://github.com/Zomato/mcp-server-manifest

The manifest currently states that third-party apps are not permitted to build on the Zomato MCP while security/legal discussions are pending, and asks developers to contact Zomato.

Status: blocked pending explicit permission. Keep an adapter interface and authorized email-import fallback. Do not call the MCP from a public multi-user product, redistribute its tools, or scrape private APIs without written authorization.

## Gmail
- Each member authorizes their own Google account using OAuth.
- Request the narrowest practical read scope.
- Search only order-related messages; do not ingest an entire mailbox.
- Persist provider message IDs and deduplicate.
- Store refresh tokens encrypted server-side.
- Support disconnect, revocation and deletion.

## Other merchants
Blinkit, Zepto, Amazon, Flipkart and others: prefer official partner APIs/MCPs when authorized; otherwise use the member's authorized order emails. No password sharing, private endpoint scraping or reverse engineering.
