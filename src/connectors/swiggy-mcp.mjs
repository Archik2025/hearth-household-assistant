// Server-side Swiggy MCP transport helper.
// IMPORTANT: import this only from a trusted backend. Never bundle access tokens into the PWA.
const SERVERS = Object.freeze({
  food: "https://mcp.swiggy.com/food",
  instamart: "https://mcp.swiggy.com/im",
  dineout: "https://mcp.swiggy.com/dineout",
  scenes: "https://mcp.swiggy.com/scenes",
});
const PROTOCOL_VERSION = "2025-03-26";

function endpointFor(server) {
  const endpoint = SERVERS[server];
  if (!endpoint) throw new Error("Unsupported Swiggy MCP server");
  return endpoint;
}

export async function mcpRequest({ server, accessToken, method, params, id, fetchImpl = fetch }) {
  if (typeof accessToken !== "string" || !accessToken.trim()) throw new Error("A server-side Swiggy access token is required");
  if (typeof method !== "string" || !method) throw new Error("MCP method is required");
  const response = await fetchImpl(endpointFor(server), {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + accessToken,
      "Content-Type": "application/json",
      "Accept": "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) }),
  });
  if (response.status === 401) throw new Error("Swiggy authorization expired or was revoked; reconnect the account");
  if (response.status === 429) {
    const retryAfter = response.headers?.get?.("Retry-After");
    throw new Error("Swiggy rate limit reached" + (retryAfter ? "; retry after " + retryAfter + " seconds" : ""));
  }
  if (!response.ok) throw new Error("Swiggy MCP request failed with HTTP " + response.status);
  if (response.status === 202 || response.status === 204) return null;
  const payload = await response.json();
  if (payload?.error) throw new Error(payload.error.message || "Swiggy MCP returned an error");
  if (id !== undefined && payload?.id !== id) throw new Error("MCP response ID did not match request");
  return payload?.result ?? null;
}

export async function initializeSwiggyMcp({ server, accessToken, fetchImpl = fetch }) {
  const result = await mcpRequest({
    server, accessToken, fetchImpl, id: 1, method: "initialize",
    params: {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "hearth", version: "0.1.0" },
    },
  });
  if (!result?.serverInfo) throw new Error("Swiggy MCP initialize response was incomplete");
  await mcpRequest({ server, accessToken, fetchImpl, method: "notifications/initialized" });
  return result;
}

export async function listSwiggyTools({ server, accessToken, fetchImpl = fetch }) {
  const result = await mcpRequest({ server, accessToken, fetchImpl, id: 2, method: "tools/list" });
  if (!Array.isArray(result?.tools)) throw new Error("Swiggy MCP did not return a tools list");
  return result.tools;
}

export async function callSwiggyTool({ server, accessToken, name, args = {}, fetchImpl = fetch }) {
  if (!name || typeof name !== "string") throw new Error("MCP tool name is required");
  return mcpRequest({
    server, accessToken, fetchImpl, id: 3, method: "tools/call",
    params: { name, arguments: args },
  });
}

export const SWIGGY_MCP_SERVERS = Object.freeze(Object.keys(SERVERS));
