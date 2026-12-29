// Web Push with nothing but WebCrypto: message encryption (RFC 8291) and sender identity (VAPID, RFC 8292).
const text = value => new TextEncoder().encode(value);
export const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64url = value => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };

async function derive(salt, secret, info, length) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

// Only the browser makers' push services. A subscription address comes from the browser, so it is never trusted.
export function isPushService(endpoint) {
  try {
    const { protocol, hostname, port, username } = new URL(endpoint);
    return protocol === "https:" && !port && !username && (["fcm.googleapis.com", "updates.push.services.mozilla.com"].includes(hostname) || /^[a-z0-9.-]+\.(push\.apple\.com|notify\.windows\.com)$/.test(hostname));
  } catch { return false; }
}

// own and salt are fixed only in tests.
export async function encryptMessage(message, { p256dh, auth }, own, salt = crypto.getRandomValues(new Uint8Array(16))) {
  own ??= await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const theirs = unb64url(p256dh), mine = new Uint8Array(await crypto.subtle.exportKey("raw", own.publicKey));
  const theirKey = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey }, own.privateKey, 256));
  const secret = await derive(unb64url(auth), shared, join(text("WebPush: info\0"), theirs, mine), 32);
  const key = await crypto.subtle.importKey("raw", await derive(salt, secret, text("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["encrypt"]);
  const iv = await derive(salt, secret, text("Content-Encoding: nonce\0"), 12);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, join(text(message), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, sealed);
}

export async function newSenderKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
  return { publicKey: b64url(await crypto.subtle.exportKey("raw", pair.publicKey)), privateKey: JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)) };
}
export async function senderHeader(endpoint, { publicKey, privateKey }, contact, now = Date.now()) {
  const key = await crypto.subtle.importKey("jwk", JSON.parse(privateKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const body = [{ typ: "JWT", alg: "ES256" }, { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: contact }].map(part => b64url(text(JSON.stringify(part)))).join(".");
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, text(body));
  return `vapid t=${body}.${b64url(signature)}, k=${publicKey}`;
}

// "sent", "gone" (the browser no longer wants messages) or "failed".
export async function sendPush(subscription, message, keys, contact) {
  if (!isPushService(subscription.endpoint)) return "gone";
  const res = await fetch(subscription.endpoint, {
    method: "POST", redirect: "error", body: await encryptMessage(message, subscription),
    headers: { Authorization: await senderHeader(subscription.endpoint, keys, contact), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "low" },
  }).catch(() => null);
  return res?.ok ? "sent" : [404, 410].includes(res?.status) ? "gone" : "failed";
}
