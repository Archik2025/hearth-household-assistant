# Hearth

**An open-source, mobile-first household assistant.**

Hearth helps a household understand what it owns, what is running low, what is expiring, what was purchased, and what to cook next. The first design priority is reducing manual data entry through authorized purchase imports.

## What is in this repository now

- Installable PWA prototype with local inventory, shopping list, and manual order review.
- Deterministic order rules: restaurant orders never become pantry stock; only delivered grocery quantities can be received.
- Swiggy MCP Streamable HTTP transport helper and order-history normalizers.
- Supabase schema migration for households, invitations, accounts, orders, order lines, inventory batches, stock events, shopping, and review queue.
- GitHub Actions checks for JavaScript syntax and domain/connector tests.
- Shared development instructions for ChatGPT and Claude.

## Important project status

The PWA currently stores demo data in the browser on one device. Shared cloud inventory is **not enabled yet**.

Google sign-in, household creation, and encrypted Gmail/Swiggy token storage are deployed on Supabase. The Gmail connection and mailbox scan, and the Swiggy OAuth flow, are **not yet proven end-to-end** against real accounts.

Swiggy's documented read-only Instamart get_orders tool returns recent order history for the last 15 days. Swiggy Food's get_food_orders returns restaurant order history. Both require a user-authorized MCP session. Partial Instamart deliveries require review because the documented response does not provide delivered quantity per line. See [Swiggy MCP notes](docs/SWIGGY-MCP.md) and [order-history mapping](docs/SWIGGY-ORDER-HISTORY.md).

Zomato's current official MCP manifest says third-party applications are not allowed pending security/legal discussions. Hearth will not embed it without written permission. See [Zomato MCP status](docs/ZOMATO-MCP.md).

## Local development

Requires Node.js 22 for tests. Serve the PWA with any static HTTP server:

```bash
python3 -m http.server 8000
```

Open http://localhost:8000.

Run automated tests:

```bash
node --test src/domain/*.test.mjs src/connectors/*.test.mjs src/pwa/*.test.mjs
node --check app.js
node --check sw.js
```

## Project documentation

- [Roadmap](docs/ROADMAP.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Integration status](docs/INTEGRATIONS.md)
- [Swiggy MCP connector](docs/SWIGGY-MCP.md)
- [Swiggy order-history mapping](docs/SWIGGY-ORDER-HISTORY.md)
- [Zomato MCP status](docs/ZOMATO-MCP.md)
- [Order ingestion contract](docs/ORDER-INGESTION.md)
- [Security policy](SECURITY.md)
- [Coding-agent instructions](AGENTS.md) and [Claude instructions](CLAUDE.md)

## Security

Never commit API keys, OAuth client secrets, refresh tokens, Supabase service-role keys, MCP bearer tokens, or personal order data. Keep secrets in server-side storage. Use official APIs and explicit user authorization. See [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).
