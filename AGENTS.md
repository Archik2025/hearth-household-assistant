# Hearth — shared coding-agent instructions

## Product context
Hearth is an open-source, mobile-first household inventory and meal assistant. The product is automation-first, privacy-conscious, and designed to run without paid AI.

## Non-negotiable rules
1. Keep the core app useful without an AI model, API key, or automation vendor.
2. Never place secrets, OAuth refresh tokens, MCP access tokens, Supabase service-role keys, or provider credentials in browser code or committed files.
3. Never ask users for Swiggy, Zomato, Gmail, or marketplace passwords/OTPs.
4. Use official APIs/MCPs and authorized OAuth only. Never scrape private endpoints or reverse engineer undocumented mobile APIs.
5. Enforce household isolation server-side with Supabase RLS. Never rely on client-side household filtering as authorization.
6. Only delivered grocery quantities create stock. Partial delivery adds only delivered quantities. Cancellations, refunds, and returns must be auditable reversals.
7. Food delivery orders are meals/spending, not pantry stock.
8. Never invent expiry dates, delivered quantities, product matches, or provider capabilities. Preserve confidence and route ambiguity to review.
9. Use idempotency keys and provider/account/order identifiers to prevent duplicate imports.
10. Keep changes small, documented, and tested. Avoid unnecessary dependencies and paid services.

## Development workflow
- Read README.md, docs/ARCHITECTURE.md, docs/ROADMAP.md, and docs/INTEGRATIONS.md before substantial work.
- Inspect the existing implementation before changing it.
- Prefer deterministic business logic over LLM calls.
- Add tests for quantity conversion, order state transitions, deduplication, inventory adjustments, and authorization boundaries.
- Add database changes as ordered SQL migrations; do not silently rewrite applied migrations.
- Never claim an integration is live until its OAuth, provider access, and end-to-end tests succeed.
- Keep the UI mobile-first, accessible, and installable.
- Do not commit generated secrets, local databases, personal data, or .env files.

## Definition of done
A feature is complete only when its behavior, failure modes, security implications, tests, and setup instructions are documented.
