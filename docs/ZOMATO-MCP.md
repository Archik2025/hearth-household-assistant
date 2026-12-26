# Zomato MCP status

Official project: https://github.com/Zomato/mcp-server-manifest

The current official manifest describes the Zomato MCP and documents personal-use installation in AI clients. It also explicitly states that third-party applications are not currently allowed to be built on top of the MCP due to security and legal considerations, and asks developers to contact Zomato for integration discussions.

## Hearth decision
- Do not integrate the Zomato MCP into the public Hearth service without written authorization from Zomato.
- Do not proxy, redistribute, or embed its tools as a Hearth feature without permission.
- Do not scrape private endpoints or reverse engineer the mobile app.
- Keep the provider adapter interface open so an authorized future integration can be added.
- In the meantime, support user-authorized order email import where the merchant provides usable receipts.

A household member may separately use an officially supported personal Zomato MCP connection in their own AI client, subject to that provider's terms. That personal connection does not authorize Hearth, as a third-party app, to use the MCP on the member's behalf.

Recheck the official manifest and obtain written approval before changing this status.
