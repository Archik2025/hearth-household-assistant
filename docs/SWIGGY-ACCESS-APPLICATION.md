# Swiggy Builders Club access application — Hearth

Status: preparation draft; not submitted.

## Applicant
- Track: Individual developer building an independent project.
- Project: Hearth — open-source, mobile-first household inventory PWA.
- Source repository: private; share source only through a Swiggy-approved private channel or temporary collaborator access if requested.
- App preview: https://archik2025.github.io/hearth-household-assistant/

## Requested access
- Server: Instamart only for the first milestone (`https://mcp.swiggy.com/im`).
- Purpose: user-authorized, read-only import of recent grocery order history into a household inventory assistant.
- No cart, checkout, payment, or order-placement operations.
- Food server can be requested later if separately approved; restaurant orders are not pantry stock.

## User experience
1. A household member taps **Connect Swiggy** in Hearth.
2. Hearth opens Swiggy's hosted OAuth consent page in the system browser.
3. The user enters their mobile number and OTP on Swiggy's own page.
4. Swiggy redirects to Hearth's exact HTTPS callback.
5. Hearth exchanges the authorization code using OAuth 2.1 PKCE and stores the rotating tokens in server-side secret storage.
6. Hearth calls the documented Instamart MCP order-history tool and presents imported orders for review.
7. Only user-confirmed delivered grocery quantities are posted to household inventory. Uncertain or partial deliveries stay in review.

Hearth does not collect Swiggy passwords, OTPs, or payment details.

## Proposed OAuth redirect URI
`https://wvxgjkwqrjqbzdrojqoa.supabase.co/functions/v1/swiggy-oauth-callback`

This URI is proposed only. It must be deployed, tested, and allowlisted by Swiggy before user authorization can work.

## Architecture and data handling
- Mobile-first PWA hosted on GitHub Pages.
- Supabase Auth and Postgres provide household identity, membership, order, review, and inventory data.
- Supabase Edge Functions act as the server-side OAuth callback and MCP client.
- OAuth uses authorization-code flow with PKCE, per-user state, one-time authorization codes, token refresh/rotation, and disconnect/revocation.
- Provider tokens are stored only in protected server-side storage; never in browser storage, public database rows, logs, or Git.
- Database access is protected with Row Level Security. Each user's Swiggy connection is associated with that user and household.
- Imported orders are deduplicated. Restaurant orders are excluded from pantry stock. Partial/ambiguous deliveries require user review.
- Users can disconnect and request deletion of imported provider data.
- Initial scope is read-only order-history import.

## Infrastructure details still to confirm
- Static egress IP / gateway IP: not yet established. Confirm whether Swiggy requires this for the selected developer track; do not claim a fixed IP until verified with the chosen hosting plan.
- Production domain: currently using the GitHub Pages preview; custom domain not selected.
- Security contact: abhiroop7@gmail.com (provided by applicant).
- Applicant track and legal name/entity: awaiting applicant confirmation.
- Expected traffic: early private testing; initial estimate to be supplied by applicant.
- Swiggy staging and production access: not yet granted.

## Compliance and launch gates
- Swiggy must approve the exact callback URI and grant staging access.
- Staging integration must be green for at least 48 hours before production access is requested.
- Production access must be explicitly confirmed by Swiggy.
- Hearth will not scrape Swiggy, use undocumented endpoints, bypass controls, or initiate purchases.
- Publish a privacy notice and data-retention/deletion policy before inviting other households.

## Applicant decisions required before submission
1. Applicant confirmed as an individual developer.
2. Security contact confirmed as abhiroop7@gmail.com.
3. App preview may be shared; do not share source code publicly. Source repository visibility and access method must be resolved before submission.
4. Applicant must review Swiggy's current Builders Club terms before submission.
