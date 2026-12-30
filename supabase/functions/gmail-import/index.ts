// Finds Swiggy order emails in a member's Gmail and stores them; the database stocks delivered groceries.
// Started by the member (their sign-in token) or by the four-hourly background check (x-hearth-job).
// Deployed without the platform's own token check, because the background check has no user: both are checked here.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { parseOrderEmail } from "./parser.mjs";

const cors = {
  "Access-Control-Allow-Origin": "https://archik2025.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: cors });

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
const SEARCH = "from:(noreply@instamart.in OR noreply@swiggy.in) subject:(delivered OR cancelled) newer_than:365d";
const MAX_MESSAGES = 800;
const BATCH = 60; // New emails read in one run, newest first. A first year takes several runs: the caller repeats while "remaining" is above 0.
const PARALLEL = 8;

const toB64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const aesKey = (keyB64: string, use: "encrypt" | "decrypt") =>
  crypto.subtle.importKey("raw", Uint8Array.from(atob(keyB64), (c) => c.charCodeAt(0)), "AES-GCM", false, [use]);
async function decrypt(value: string, keyB64: string) {
  const box = JSON.parse(value);
  if (box.v !== 1) throw new Error("unsupported_cipher_version");
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(box.iv) }, await aesKey(keyB64, "decrypt"), fromB64url(box.data)));
}
async function encrypt(value: string, keyB64: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(keyB64, "encrypt"), new TextEncoder().encode(value));
  return JSON.stringify({ v: 1, iv: toB64url(iv), data: toB64url(new Uint8Array(data)) });
}

// renew: only a fresh consent on Google's screen brings back lasting access.
const expired = (renew = false) => json(409, { error: "gmail_token_expired", renew, detail: "Google access has expired. Reconnect Gmail to check for new orders." });

// deno-lint-ignore no-explicit-any
async function accessToken(admin: any, account: any, encryptionKey: string): Promise<string | null> {
  const freshUntil = account.token_expires_at ? new Date(account.token_expires_at).getTime() : 0;
  if (account.access_token_ciphertext && freshUntil > Date.now() + 60_000) return await decrypt(account.access_token_ciphertext, encryptionKey);
  // Optional: with the Google client credentials configured, access renews without the member returning to Google.
  const clientId = Deno.env.get("GOOGLE_CLIENT_ID"), clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET");
  if (!account.refresh_token_ciphertext || !clientId || !clientSecret) return null;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "refresh_token", client_id: clientId, client_secret: clientSecret,
      refresh_token: await decrypt(account.refresh_token_ciphertext, encryptionKey),
    }),
  });
  const token = await res.json().catch(() => ({}));
  if (!res.ok || !token.access_token) {
    console.error("gmail token refresh failed", res.status, token.error ?? "");
    // Google has ended this permission. Forget it, so the background check stops trying.
    if (token.error === "invalid_grant") {
      account.refresh_token_ciphertext = null;
      await admin.from("connected_accounts").update({ refresh_token_ciphertext: null }).eq("id", account.id);
    }
    return null;
  }
  await admin.from("connected_accounts").update({
    access_token_ciphertext: await encrypt(token.access_token, encryptionKey),
    token_expires_at: new Date(Date.now() + Number(token.expires_in || 3600) * 1000).toISOString(),
    token_updated_at: new Date().toISOString(),
  }).eq("id", account.id);
  return token.access_token;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const url = Deno.env.get("SUPABASE_URL")!;
  const publishable = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default;
  const adminKey = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
  const encryptionKey = Deno.env.get("HEARTH_TOKEN_ENCRYPTION_KEY");
  if (!url || !publishable || !adminKey || !encryptionKey) return json(500, { error: "server_configuration_missing" });
  const admin = createClient(url, adminKey, { auth: { persistSession: false } });
  const body = await req.json().catch(() => null);
  const job = req.headers.get("x-hearth-job"), bearer = req.headers.get("Authorization") || "";

  // deno-lint-ignore no-explicit-any
  let account: any;
  if (job) {
    const { data: known } = await admin.rpc("is_job_key", { p_key: job });
    if (known !== true) return json(401, { error: "unauthorized" });
    ({ data: account } = await admin.from("connected_accounts").select("*")
      .eq("id", body?.account_id).eq("provider", "gmail").eq("status", "connected").maybeSingle());
  } else {
    if (!bearer.startsWith("Bearer ")) return json(401, { error: "unauthorized" });
    const { data: userData, error: userError } = await createClient(url, publishable).auth.getUser(bearer.slice(7));
    if (userError || !userData.user) return json(401, { error: "invalid_user_session" });
    if (!body?.household_id) return json(400, { error: "household_required" });
    const { data: member } = await admin.from("household_members").select("household_id")
      .eq("household_id", body.household_id).eq("user_id", userData.user.id).maybeSingle();
    if (!member) return json(403, { error: "household_membership_required" });
    ({ data: account } = await admin.from("connected_accounts").select("*")
      .eq("household_id", body.household_id).eq("user_id", userData.user.id).eq("provider", "gmail").eq("status", "connected").maybeSingle());
  }
  if (!account) return json(404, { error: "gmail_not_connected", detail: "Connect Gmail first." });
  const household = account.household_id;

  let token: string | null;
  try { token = await accessToken(admin, account, encryptionKey); }
  catch { return json(500, { error: "gmail_token_unavailable", detail: "The saved Gmail connection could not be read. Reconnect Gmail." }); }
  if (!token) return expired(!account.refresh_token_ciphertext);
  const headers = { Authorization: `Bearer ${token}` };

  const ids: string[] = [];
  let page = "";
  do {
    const query = new URLSearchParams({ q: SEARCH, maxResults: "100", ...(page ? { pageToken: page } : {}) });
    const res = await fetch(`${GMAIL}?${query}`, { headers });
    if (res.status === 401) return expired();
    const list = await res.json().catch(() => ({}));
    if (!res.ok) return json(502, { error: "gmail_search_failed", detail: "Gmail did not answer the search. Try again in a minute." });
    ids.push(...(list.messages || []).map((m: { id: string }) => m.id));
    page = list.nextPageToken || "";
  } while (page && ids.length < MAX_MESSAGES);

  // Emails already read in an earlier scan are not downloaded again.
  const { data: known, error: knownError } = await admin.from("imported_orders").select("provider_message_id")
    .eq("household_id", household).eq("provider", "gmail").not("provider_order_id", "is", null).limit(5000);
  if (knownError) return json(500, { error: "order_lookup_failed" });
  const seen = new Set((known || []).map((row: { provider_message_id: string }) => row.provider_message_id));
  const unread = ids.filter((id) => !seen.has(id)), fresh = unread.slice(0, BATCH);

  const counts = { imported: 0, updated: 0, duplicate: 0, skipped: 0, unreadable: 0, failed: 0 };
  // deno-lint-ignore no-explicit-any
  const orders: any[] = [];
  for (let i = 0; i < fresh.length; i += PARALLEL) {
    await Promise.all(fresh.slice(i, i + PARALLEL).map(async (id) => {
      const res = await fetch(`${GMAIL}/${encodeURIComponent(id)}?format=full`, { headers }).catch(() => null);
      if (!res?.ok) { counts.failed++; return; }
      const order = parseOrderEmail(await res.json());
      if (!order) counts.skipped++;
      else if ("unreadable" in order) counts.unreadable++;
      else orders.push(order);
    }));
  }
  // Oldest first, so a cancellation always follows the order it cancels.
  orders.sort((a, b) => a.received_at.localeCompare(b.received_at));
  for (const order of orders) {
    const { data, error } = await admin.rpc("import_provider_order", {
      p_household: household, p_account: account.id, p_provider: "gmail", p_order: order,
    });
    if (error) { counts.failed++; console.error("order import failed", error.code); }
    else counts[data as "imported" | "updated" | "duplicate" | "skipped"]++;
  }
  await admin.from("connected_accounts").update({ checked_at: new Date().toISOString() }).eq("id", account.id);
  return json(200, { ok: true, scanned: ids.length, remaining: unread.length - fresh.length, ...counts });
});
