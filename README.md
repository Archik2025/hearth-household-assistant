# Hearth — Open-source household assistant

Hearth is a mobile-first, installable household inventory assistant. This repository contains the initial Progressive Web App (PWA) prototype, database schema starter, and integration plan.

## Project status

This is an early prototype, not a production multi-user service. The interface can be hosted as a static site, but shared household accounts, secure OAuth imports, marketplace integrations, and server-side processing still need implementation and testing.

## Run locally

Serve this directory with any static HTTP server, then open the local URL in a modern browser. For example:

```bash
python -m http.server 8000
```

Open `http://localhost:8000`.

## Install

Deploy the site over HTTPS. On a supported mobile browser, use **Add to Home Screen** / **Install app**.

## Architecture direction

- Mobile-first PWA frontend
- Supabase Auth + Postgres with row-level security for shared household data
- Server-side OAuth and ingestion workers for email/order imports
- Deterministic inventory and expiry logic; optional AI for ambiguous tasks
- Optional user-provided AI/MCP connections

See [INTEGRATION-PLAN.md](INTEGRATION-PLAN.md) and [supabase/schema.sql](supabase/schema.sql).

## Security

Never commit API keys, OAuth client secrets, refresh tokens, Supabase service-role keys, or MCP bearer tokens. Keep secrets in server-side environment variables. Integrations must use documented APIs and explicit user authorization.

## License

License not yet selected. Contributions and reuse terms will be clarified before a public release.