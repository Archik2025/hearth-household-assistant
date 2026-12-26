# Security policy

Never publish credentials, personal order records or exploitable details in public issues. Report security concerns privately to the repository owner.

- Never commit secrets or personal data.
- Never put service-role keys, OAuth client secrets, refresh tokens or MCP bearer tokens in frontend bundles.
- Use per-user OAuth and explicit consent.
- Enforce household authorization in Postgres RLS and server-side functions.
- Validate all imported content and treat emails/provider responses as untrusted.
- Redact tokens, message bodies, addresses and personal identifiers from logs.
- Support account disconnect and data deletion.
- Use least-privilege provider scopes.
- Do not scrape private endpoints or collect provider passwords/OTPs.

Before production: review RLS and cross-household isolation, verify OAuth state/PKCE, encrypt tokens, rate-limit connectors, add audit logs, and establish backups and incident response.
