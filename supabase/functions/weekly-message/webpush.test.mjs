import test from "node:test";
import assert from "node:assert/strict";
import { b64url, unb64url, encryptMessage, isPushService, newSenderKeys, senderHeader } from "./webpush.mjs";

test("encryption matches the worked example in RFC 8291", async () => {
  const pub = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8", raw = unb64url(pub);
  const jwk = { kty: "EC", crv: "P-256", x: b64url(raw.slice(1, 33)), y: b64url(raw.slice(33)), ext: true }, alg = { name: "ECDH", namedCurve: "P-256" };
  const own = { publicKey: await crypto.subtle.importKey("jwk", jwk, alg, true, []), privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" }, alg, true, ["deriveBits"]) };
  const body = await encryptMessage("When I grow up, I want to be a watermelon", { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" }, own, unb64url("DGv6ra1nlYgDCS1FRnbzlw"));
  assert.equal(b64url(body), "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
});
test("the sender header is signed for that push service only", async () => {
  const keys = await newSenderKeys(), header = await senderHeader("https://fcm.googleapis.com/fcm/send/abc", keys, "https://example.com");
  const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(header), [head, claims, signature] = jwt.split(".");
  assert.equal(k, keys.publicKey);
  assert.equal(JSON.parse(new TextDecoder().decode(unb64url(claims))).aud, "https://fcm.googleapis.com");
  const pub = await crypto.subtle.importKey("raw", unb64url(k), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, unb64url(signature), new TextEncoder().encode(`${head}.${claims}`)));
});
test("messages only ever go to a browser maker's push service", () => {
  for (const ok of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://wns2-pn1p.notify.windows.com/w/?token=x"]) assert.ok(isPushService(ok), ok);
  for (const bad of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.com/x", "https://evilpush.apple.com.co/x", "https://evil.com/?push.apple.com", "https://fcm.googleapis.com:8443/x", "https://169.254.169.254/", "https://a@fcm.googleapis.com/x", "nonsense", ""]) assert.ok(!isPushService(bad), bad);
});
