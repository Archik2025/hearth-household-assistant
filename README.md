# Hearth

**An open-source, mobile-first household assistant.**

Hearth helps a household understand what it owns, what is running low, what is expiring, what was purchased, and what to cook next. Its first design priority is reducing manual data entry through authorized purchase imports.

## Product principles

- Useful without a paid AI subscription or model API key.
- Household data is shared only with explicitly invited members.
- Purchase records are imported only through authorized provider access or user-authorized email access.
- Only delivered grocery quantities become pantry stock.
- Restaurant orders are meals/spending, never pantry stock.
- Every automated change is auditable and reversible.
- AI is optional and reserved for ambiguous matching, recipe extraction, and natural-language assistance.
- No scraping private endpoints, reverse engineering undocumented APIs, or collecting provider passwords.

## Project status

This repository is the active Hearth codebase. See [ROADMAP.md](docs/ROADMAP.md), [ARCHITECTURE.md](docs/ARCHITECTURE.md), and [INTEGRATIONS.md](docs/INTEGRATIONS.md).

The early PWA prototype is local-device only. Shared household accounts, Gmail OAuth, marketplace MCP access, and cloud sync must not be described as live until configured and tested.

## Local development

The initial PWA uses static HTML, CSS, and JavaScript. No build system is required for the starter.

```bash
python3 -m http.server 8000
```

Open http://localhost:8000.

## Repository layout

- `index.html`, `styles.css`, `app.js`: installable PWA
- `manifest.webmanifest`, `sw.js`, `icons/`: PWA install/offline assets
- `supabase/`: database migrations and backend functions
- `docs/`: architecture, roadmap, security, and integration notes
- `.github/workflows/`: automated checks

## Security

Never commit secrets, OAuth tokens, service-role keys, MCP bearer tokens, or personal order data. Use server-side secret storage. Review all Row Level Security policies before connecting real household data. See [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).
