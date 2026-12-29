// One notification a week: what to use up and what is running low. Sent only to browsers that asked for it.
// - Signed-in member: { action: "key" } gives the public key a browser needs to subscribe;
//   { action: "hello" } sends the first message straight away, to that member's own browsers only.
// - Saturday job (x-hearth-job): { household_id } writes to everyone in one home.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { b64url, newSenderKeys, sendPush, unb64url } from "./webpush.mjs";
import "../../../kitchen.js"; // The app's own rules, so the message always agrees with the Home screen.

const cors = {
  "Access-Control-Allow-Origin": "https://archik2025.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: cors });
const APP = "https://archik2025.github.io/hearth-household-assistant/";
// deno-lint-ignore no-explicit-any
const { weekly } = (globalThis as any).HearthKitchen;

const aesKey = (keyB64: string, use: "encrypt" | "decrypt") =>
  crypto.subtle.importKey("raw", Uint8Array.from(atob(keyB64), (c) => c.charCodeAt(0)), "AES-GCM", false, [use]);
// deno-lint-ignore no-explicit-any
async function senderKeys(admin: any, encryptionKey: string) {
  const read = async () => (await admin.rpc("push_keys")).data?.[0];
  let row = await read();
  if (!row) {
    const fresh = await newSenderKeys(), iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(encryptionKey, "encrypt"), new TextEncoder().encode(fresh.privateKey));
    const { error } = await admin.rpc("save_push_keys", { p_public: fresh.publicKey, p_private_ciphertext: JSON.stringify({ v: 1, iv: b64url(iv), data: b64url(data) }) });
    if (error) throw new Error("push_keys_not_saved");
    row = await read();
  }
  const box = JSON.parse(row.private_ciphertext);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64url(box.iv) }, await aesKey(encryptionKey, "decrypt"), unb64url(box.data));
  return { publicKey: row.public_key, privateKey: new TextDecoder().decode(plain) };
}

// deno-lint-ignore no-explicit-any
async function messageFor(admin: any, household: string): Promise<string> {
  const [orders, pantry, shopping] = await Promise.all([
    admin.from("imported_orders").select("order_type,status,delivered_at,order_lines(product_name)").eq("household_id", household)
      .eq("order_type", "grocery").eq("status", "delivered").not("provider_order_id", "is", null).gt("delivered_at", new Date(Date.now() - 120 * 864e5).toISOString()).limit(300),
    admin.from("pantry_items").select("id,product_name,unit,expires_on,added_at,quantity,quantity_received,checked_at").eq("household_id", household),
    admin.from("shopping_items").select("name,is_done").eq("household_id", household),
  ]);
  if (orders.error || pantry.error || shopping.error) throw new Error("home_lookup_failed");
  return weekly(orders.data, pantry.data, shopping.data);
}

// deno-lint-ignore no-explicit-any
async function deliver(admin: any, encryptionKey: string, users: string[], text: string, hello: boolean) {
  const { data: rows, error } = await admin.from("push_subscriptions").select("endpoint,p256dh,auth,user_id,sent_at").in("user_id", users);
  if (error) throw new Error("subscription_lookup_failed");
  const counts = { sent: 0, gone: 0, failed: 0 };
  // A repeated Saturday job never sends the same person two.
  const due = (rows || []).filter((row: { sent_at: string | null }) => hello || !row.sent_at || Date.now() - new Date(row.sent_at).getTime() > 20 * 3600e3);
  if (!due.length) return counts;
  const keys = await senderKeys(admin, encryptionKey);
  // People whose Google permission has run out are told here, because nothing else would tell them.
  const { data: ended } = await admin.from("connected_accounts").select("user_id").in("user_id", users)
    .eq("provider", "gmail").eq("status", "connected").is("refresh_token_ciphertext", null);
  const cut = new Set((ended || []).map((row: { user_id: string }) => row.user_id));
  await Promise.all(due.map(async (row: { endpoint: string; p256dh: string; auth: string; user_id: string }) => {
    const message = [text, cut.has(row.user_id) ? "Open Hearth to reconnect Gmail, so new deliveries come in." : ""].filter(Boolean).join(" ") || (hello ? "You’re set. Hearth writes on Saturday mornings, when there’s something to use up or buy." : "");
    if (!message) return;
    const result = await sendPush(row, JSON.stringify({ title: hello ? "Your weekly message" : "This week at home", body: message }), keys, APP);
    counts[result as "sent" | "gone" | "failed"]++;
    if (result === "gone") await admin.from("push_subscriptions").delete().eq("endpoint", row.endpoint);
    if (result === "sent" && !hello) await admin.from("push_subscriptions").update({ sent_at: new Date().toISOString() }).eq("endpoint", row.endpoint);
  }));
  return counts;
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
  try {
    if (job) {
      const { data: known } = await admin.rpc("is_job_key", { p_key: job });
      if (known !== true) return json(401, { error: "unauthorized" });
      const { data: people } = await admin.from("household_members").select("user_id").eq("household_id", body?.household_id);
      if (!people?.length) return json(404, { error: "home_not_found" });
      return json(200, await deliver(admin, encryptionKey, people.map((row) => row.user_id), await messageFor(admin, body.household_id), false));
    }
    if (!bearer.startsWith("Bearer ")) return json(401, { error: "unauthorized" });
    const { data: userData, error } = await createClient(url, publishable).auth.getUser(bearer.slice(7));
    if (error || !userData.user) return json(401, { error: "invalid_user_session" });
    if (body?.action === "key") return json(200, { key: (await senderKeys(admin, encryptionKey)).publicKey });
    if (body?.action === "hello") {
      const { data: homes } = await admin.from("household_members").select("household_id").eq("user_id", userData.user.id).order("joined_at").limit(1);
      if (!homes?.length) return json(404, { error: "home_not_found" });
      return json(200, await deliver(admin, encryptionKey, [userData.user.id], await messageFor(admin, homes[0].household_id), true));
    }
    return json(400, { error: "unknown_action" });
  } catch (error) {
    console.error("weekly message failed", (error as Error).message.slice(0, 80));
    return json(500, { error: "message_failed", detail: "The weekly message couldn’t be set up just now. Try again in a minute." });
  }
});
