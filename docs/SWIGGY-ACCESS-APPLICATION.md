# Swiggy Builders Club access application: Hearth

Status: draft, not submitted. Swiggy's current form and terms could not be opened when this was updated on 2026-12-27; compare this draft with them before submitting.

## To confirm before submitting
- [ ] Contact email. An earlier draft said `abhiroop7@gmail.com`; confirm the exact spelling.
- [ ] Legal name.
- [ ] Demo video link (see [script](VIDEO-SCRIPT.md)).
- [ ] Privacy notice published (see [draft](PRIVACY-DRAFT.md)).
- [ ] Swiggy's current terms read, especially on storing order history.
- [ ] Disconnect and delete buttons, if Swiggy requires them in the app. Today both are handled by request.

## Applicant
- Individual developer, independent project.
- App: https://archik2025.github.io/hearth-household-assistant/
- Source code: shared privately on request.

## What Hearth does
Hearth is a mobile web app that helps a household use the groceries it buys. From confirmed deliveries it shows what can be cooked now, which fresh food to use first, and what is due to be bought again.

It works today with the user's own Swiggy order emails, read with their permission through Gmail. Direct access would replace email reading with accurate, consented data.

## Access requested
- Instamart server only (`https://mcp.swiggy.com/im`), read-only order history.
- No cart, checkout, payment or order placement.

## How a user would connect
1. The user taps Connect Swiggy and signs in on Swiggy's own page. Hearth never sees their password or OTP.
2. Swiggy returns the user to Hearth's callback. Hearth uses OAuth 2.1 with PKCE and a one-time state value.
3. Hearth reads recent Instamart orders and lists the items.
4. The user confirms what arrived. Only confirmed groceries enter the pantry.

Callback URL: `https://wvxgjkwqrjqbzdrojqoa.supabase.co/functions/v1/swiggy-oauth-callback`

The sign-in code is deployed but has not been tested against Swiggy, and Connect Swiggy is not shown in the app until access is approved.

## Data handling
- Kept: order number, date, total, items, quantities and prices. Not kept: delivery address, phone number or payment details.
- Swiggy tokens would be encrypted and held only on the server.
- Database rules restrict every household to its own data.
- Repeat imports do not create duplicates. Restaurant orders never enter the pantry.
- Order data is not sold, used for advertising, or sent to an AI model.

## Hosting and scale
- GitHub Pages for the app; Supabase (Mumbai) for sign-in, database and server functions.
- No fixed outgoing IP address on the current plan.
- Early private testing, one household today.

## Questions for Swiggy
1. May an app store order history the user has consented to share, and for how long?
2. Can the response include the delivered quantity per item for partial deliveries?
3. Is a fixed IP address required for this track?
