// Lets a member disconnect Gmail or erase their data. Acts only on the signed-in caller.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "https://archik2025.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: cors });
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function decrypt(value: string, keyB64: string) {
  const box = JSON.parse(value);
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(atob(keyB64), (c) => c.charCodeAt(0)), "AES-GCM", false, ["decrypt"]);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(box.iv) }, key, fromB64url(box.data)));
}

// Cancels the grant at Google itself. A token Google no longer accepts counts as cancelled.
// deno-lint-ignore no-explicit-any
async function revoke(account: any, encryptionKey: string): Promise<boolean> {
  const stored = account.refresh_token_ciphertext || account.access_token_ciphertext;
  if (!stored) return true;
  try {
    const res = await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token: await decrypt(stored, encryptionKey) }) });
    if (res.ok) return true;
    const reason = (await res.json().catch(() => ({}))).error;
    if (reason === "invalid_token") return true;
    console.error("google revoke failed", res.status);
  } catch { console.error("google revoke failed"); }
  return false;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return json(401, { error: "unauthorized" });
  const url = Deno.env.get("SUPABASE_URL")!;
  const publishable = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default;
  const adminKey = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
  const encryptionKey = Deno.env.get("HEARTH_TOKEN_ENCRYPTION_KEY");
  if (!url || !publishable || !adminKey || !encryptionKey) return json(500, { error: "server_configuration_missing" });

  const { data: userData, error: userError } = await createClient(url, publishable).auth.getUser(auth.slice(7));
  if (userError || !userData.user) return json(401, { error: "invalid_user_session" });
  const userId = userData.user.id;
  const action = (await req.json().catch(() => null))?.action;
  if (action !== "disconnect_gmail" && action !== "delete_data") return json(400, { error: "unknown_action" });

  const admin = createClient(url, adminKey, { auth: { persistSession: false } });
  const { data: accounts, error } = await admin.from("connected_accounts")
    .select("id,access_token_ciphertext,refresh_token_ciphertext").eq("user_id", userId).eq("provider", "gmail");
  if (error) return json(500, { error: "account_lookup_failed", detail: "Hearth couldn’t reach your account. Nothing was changed. Try again." });
  const revoked = (await Promise.all((accounts || []).map((account) => revoke(account, encryptionKey)))).every(Boolean);

  if (action === "disconnect_gmail") {
    // The row stays, without keys or address, so orders it imported can still be traced to their owner.
    const { error: clearError } = await admin.from("connected_accounts").update({
      status: "revoked", account_label: null, access_token_ciphertext: null, refresh_token_ciphertext: null, token_expires_at: null,
    }).eq("user_id", userId).eq("provider", "gmail");
    if (clearError) return json(500, { error: "disconnect_failed", detail: "Gmail couldn’t be disconnected. Try again." });
    return json(200, { ok: true, revoked });
  }

  const { error: dataError } = await admin.rpc("delete_member_data", { p_user: userId });
  if (dataError) {
    console.error("delete_member_data failed", dataError.code);
    return json(500, { error: "delete_failed", detail: "Your data couldn’t be deleted. Nothing was removed. Try again." });
  }
  const { error: userDeleteError } = await admin.auth.admin.deleteUser(userId);
  if (userDeleteError) return json(500, { error: "sign_in_delete_failed", detail: "Your household data is deleted, but your sign-in record isn’t yet. Try again to finish." });
  return json(200, { ok: true, revoked });
});
