# Claude instructions for Hearth

Read `AGENTS.md` first. It contains the shared project rules and is authoritative.

Before implementing a task:
- Read `README.md` and relevant files under `docs/`.
- Inspect the current code and tests; do not assume the architecture from memory.
- Confirm the exact task scope and list affected files.
- Preserve existing user data and compatibility unless a migration is explicitly planned.

Implementation expectations:
- Prefer simple TypeScript/JavaScript and PostgreSQL features over extra services.
- Keep AI optional; deterministic code owns inventory, order state, deduplication, and permissions.
- Treat all provider responses and imported email content as untrusted input.
- Validate schemas at system boundaries.
- Add tests for normal cases, edge cases, retries, duplicate events, partial deliveries, and authorization.
- Use transactions for inventory/order state changes.
- Never log tokens, secrets, message bodies, addresses, or sensitive order data.
- Do not add a paid dependency or hosted service without explicit owner approval.

Before finishing:
- Run relevant tests and checks.
- Report files changed, commands run, results, and remaining risks.
- Do not claim unrun tests passed.
- Do not commit secrets or real user data.
