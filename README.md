# Hearth

**An open-source, mobile-first household assistant.**

Hearth helps a household understand what it owns, what is running low, what is expiring, what was purchased, and what to cook next. The first design priority is reducing manual data entry through authorized purchase imports.

## What is in this repository now

- Installable PWA with one page and nothing to fill in: what to buy in the next order, what to eat first, and one thing to cook tonight. Settings hold sharing, Gmail, the weekly message and account controls.
- The engine is `plan` in `kitchen.js`: plain rules over grocery order history, no AI. A thing ordered on at least three days gets a rhythm (recent months weigh more, and a bigger purchase lasts longer). "Buy" and "Maybe" are set by the chance it is bought again within 10 days. "Eat first" is delivery date plus how long that food typically keeps; Hearth has no real expiry dates and can't see what was eaten.
- `score` in `kitchen.js` checks the list against what was really ordered next. Settings shows the result to the member.
- The earlier version, with a pantry, shopping list and recipes to update by hand, is on branch `claude/hands-off`. Its tables, functions and data are kept, and imports still stock the pantry ledger, but the app doesn't use them.
- Produce photos in `img/` are edited from Fruits-360, CC BY-SA 4.0 (see `img/CREDITS.txt`); icons are Lucide (ISC); the font is Figtree (OFL); the line drawings in `img/empty-*.svg` were made for Hearth.
- Shared homes: an owner sends a one-time invite link; everyone in the home sees the same page, worked out from everyone’s orders.
- Gmail importer (`supabase/functions/gmail-import`) that reads Swiggy Instamart and restaurant order emails. It has no AI dependency.
- Deterministic order rules: restaurant orders never become pantry stock; only delivered grocery quantities can be received.
- Swiggy MCP Streamable HTTP transport helper and order-history normalizers.
- Supabase schema migration for households, invitations, accounts, orders, order lines, inventory batches, stock events, shopping, and review queue.
- GitHub Actions checks for JavaScript syntax and domain/connector tests.
- Shared development instructions for ChatGPT and Claude.

## Important project status

Household data is stored in Supabase and protected by row-level security. "Continue with Google" signs in, connects Gmail (read-only), and scans the last 12 months for Swiggy order emails. The first year is read 60 emails at a time: the function returns `remaining` and the app repeats. Older email layouts it does not know are counted as unreadable. Advertising leaflets, restaurant meals and cancelled orders are not used. An email whose items don't add up to the printed total is not imported, and is counted as unreadable.

Google access lasts about an hour. The Edge Function secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` let the importer renew it by itself. Without them, background checks can't work and "Check for new orders" goes through Google again.

### Background jobs

Migration `0010_background_checks.sql` uses `pg_cron` and `pg_net`:

- `hearth-scan` (twice an hour) asks `gmail-import` to check each connected Gmail about every four hours.
- `hearth-weekly` (Saturday 10:00 in India) asks `weekly-message` to notify homes that turned it on. It uses the same rules as the page (`kitchen.js`).
- `hearth-tidy` clears old job records.

The jobs prove who they are with a random key made inside the database (`private.job_settings`). It can only start these jobs. The keys that sign notifications are made by `weekly-message` on first use and stored encrypted.

`gmail-import` and `weekly-message` are deployed with `verify_jwt` off, because jobs have no user. Both check the job key or the member's sign-in themselves. The live entry file only imports `index.ts` from this repository at a fixed commit, so change that commit to release a new version.

The direct Swiggy connection has server code but is not offered in the app, because it needs Swiggy's approval.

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
node --test src/domain/*.test.mjs src/connectors/*.test.mjs src/pwa/*.test.mjs supabase/functions/*/*.test.mjs
node --check app.js
node --check kitchen.js
node --check sw.js
```

Database rules are tested on an empty scratch PostgreSQL database, never the live one:

```bash
for f in supabase/tests/scratch_setup.sql supabase/migrations/*.sql supabase/tests/order_review.sql supabase/tests/delete_member_data.sql supabase/tests/share_home.sql supabase/tests/recipes_and_levels.sql supabase/tests/automatic_pantry.sql supabase/tests/background.sql; do psql -v ON_ERROR_STOP=1 -f "$f" || break; done
```

## Project documentation

- [Roadmap](docs/ROADMAP.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Integration status](docs/INTEGRATIONS.md)
- [Swiggy MCP connector](docs/SWIGGY-MCP.md)
- [Swiggy order-history mapping](docs/SWIGGY-ORDER-HISTORY.md)
- [Zomato MCP status](docs/ZOMATO-MCP.md)
- [Order ingestion contract](docs/ORDER-INGESTION.md)
- [Demo video script](docs/VIDEO-SCRIPT.md), [Swiggy application draft](docs/SWIGGY-ACCESS-APPLICATION.md)
- [Security policy](SECURITY.md)
- [Coding-agent instructions](AGENTS.md) and [Claude instructions](CLAUDE.md)

## Security

Never commit API keys, OAuth client secrets, refresh tokens, Supabase service-role keys, MCP bearer tokens, or personal order data. Keep secrets in server-side storage. Use official APIs and explicit user authorization. See [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).
