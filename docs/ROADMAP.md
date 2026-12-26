# Hearth roadmap

## Phase 1 — household foundation and priority commerce integrations

### Core foundation
- [ ] Mobile-first installable PWA and offline shell
- [ ] Supabase Auth and household membership
- [ ] Household-scoped inventory, shopping lists, storage locations and expiry
- [ ] Auditable inventory adjustment ledger
- [ ] Import review queue and connector status
- [ ] Automated tests and CI

### Commerce integrations — Phase 1 priority
- [ ] Swiggy Instamart MCP: inspect live tool catalogue, implement OAuth/PKCE, staging flow and order mapping; request production onboarding
- [ ] Swiggy Food MCP: classify prepared meals/spending, never pantry stock
- [ ] Per-member Gmail OAuth ingestion for order confirmations and delivery updates
- [ ] Blinkit and other merchants through authorized email ingestion where available
- [ ] Zomato adapter interface; live third-party MCP use only after written permission
- [ ] Idempotent imports and partial delivery, cancellation, refund and return handling

### Phase 1 acceptance criteria
- Household members see the same authorized inventory.
- Members can disconnect their own provider accounts.
- Hearth never collects marketplace passwords or OTPs.
- Replaying provider events cannot duplicate stock.
- Only delivered grocery quantities are added.
- Restaurant orders never create pantry batches.
- Uncertain matches go to a review queue.
- Core app works with all AI services disabled.

## Phase 2 — consumption and household intelligence
- [ ] Recipe links, screenshots, text and voice input
- [ ] Ingredient extraction with user confirmation
- [ ] Batch-aware FEFO consumption and audit trail
- [ ] Expiry reminders and low-stock suggestions
- [ ] Meal planning and substitutions

## Phase 3 — public release
- [ ] Security review and RLS isolation tests
- [ ] Backup, export, account deletion and retention controls
- [ ] Monitoring and operational runbooks
- [ ] Optional authenticated Hearth MCP server
- [ ] Community documentation and contribution guide

A connector is not production-ready merely because its MCP endpoint responds. It needs permission, approved redirect URIs, secure token handling, clear consent, tested data mapping, retry/idempotency behavior and provider approval where required.
