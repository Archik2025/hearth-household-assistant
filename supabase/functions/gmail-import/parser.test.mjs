import test from "node:test";
import assert from "node:assert/strict";
import { parseOrderEmail, htmlToBlocks } from "./parser.mjs";

// Markup mirrors real Swiggy emails; names, addresses and ids are invented.
const row = (name, price) => `<tr> <table border='0' width='100%'> <tbody> <tr> <td width='50%' style='font-size: 15px'>${name}</td> <td style='text-align: right;'><span style='font-size: 15px'>${price}</span></td> </tr> </tbody> </table> </tr>`;
const grocery = (items, bill) => `<head><style type='text/css'>* {margin: 3;}</style></head> <body><table><tr><td> Greetings from Instamart👋<br>Your Instamart order id: <span style='x'>100000000000001</span> was successfully delivered. </td></tr><tr><td>Deliver To: </td></tr><tr><td>1 x Sample Street, Test City</td></tr><tr><td style='font-weight: bold'>Order Items</td></tr>${items}<tr><td>Order Summary</td></tr>${row(" Item Bill ", bill)}${row(" Handling Fee ", "₹12.00")}${row(" Grand Total ", "₹1,348.00")}</table></body>`;
const meal = `<html>\r\n<!-- BODY --><p>ORDER JOURNEY</p><td><p>Test Kitchen</p><p>1 Sample Road</p></td><div><span>Order ID: <span>200000000000002</span></span></div><div>BILL DETAILS</div><tr><td>Fried Rice x2</td>\r\n<td></td><td><span>&#8377;538</span></td></tr><tr><td>Taxes</td><td></td><td><span>&#8377;29.53</span></td></tr><tr><td>Paid Via Bank</td><td></td><td><span>&#8377;551</span></td></tr></html>`;
const email = (from, subject, html, nested = true) => {
  const part = { mimeType: "text/html", body: { data: Buffer.from(html).toString("base64url") } };
  return { id: "m1", internalDate: "1798380138000", payload: { headers: [{ name: "From", value: from }, { name: "Subject", value: subject }], ...(nested ? { mimeType: "multipart/mixed", parts: [part] } : part) } };
};
const DELIVERED = "Your Instamart order was successfully delivered";

test("reads every Instamart item with quantity and price", () => {
  const html = grocery(row("2 x Broad Beans (Avarekalu)", "₹34.00") + row("1 x Mother’s Paste | No Preservatives", "₹36.00") + row("1 x Socket &amp; Plug - 5 x 2", "₹1,266.00"), "₹1,336.00");
  const order = parseOrderEmail(email("noreply@instamart.in", DELIVERED, html));
  assert.equal(order.order_id, "100000000000001");
  assert.equal(order.order_type, "grocery");
  assert.equal(order.status, "delivered");
  assert.equal(order.total_amount, 1348);
  assert.deepEqual(order.lines.map(l => [l.quantity, l.name, l.unit_price]), [
    [2, "Broad Beans (Avarekalu)", 17], [1, "Mother’s Paste | No Preservatives", 36], [1, "Socket & Plug - 5 x 2", 1266],
  ]);
  assert.ok(!JSON.stringify(order).includes("Sample Street"), "delivery address must not be kept");
});

test("a total that does not add up is reported, never partly imported", () => {
  const order = parseOrderEmail(email("noreply@instamart.in", DELIVERED, grocery(row("1 x Milk", "₹30.00"), "₹60.00")));
  assert.equal(order.unreadable, true);
  assert.equal(order.lines, undefined);
});

test("restaurant orders are meals", () => {
  const order = parseOrderEmail(email("Swiggy <noreply@swiggy.in>", "Your Swiggy Gourmet order was delivered on time", meal, false));
  assert.equal(order.order_type, "restaurant");
  assert.equal(order.merchant_name, "Test Kitchen");
  assert.equal(order.total_amount, 551);
  assert.deepEqual(order.lines, [{ name: "Fried Rice", quantity: 2, line_total: 538, unit_price: 269 }]);
});

test("newsletters, look-alike senders and promotions are ignored", () => {
  const html = grocery(row("1 x Milk", "₹30.00"), "₹30.00");
  assert.equal(parseOrderEmail(email("News <morning@news.example>", "Is Instamart eating Swiggy alive?", html)), null);
  assert.equal(parseOrderEmail(email('"noreply@instamart.in" <x@evil.example>', DELIVERED, html)), null);
  assert.equal(parseOrderEmail(email("Instamart <noreply@swiggy.in>", "NOICE gifts delivered! 🎁", html)), null);
  assert.equal(parseOrderEmail(email("noreply@swiggy.in", "Alert : Payment Failed for your Order #300000000000003", html)), null);
});

test("cancellation emails carry only the order id", () => {
  const order = parseOrderEmail(email("noreply@swiggy.in", "Your Swiggy order no. #300000000000003 has been cancelled", ""));
  assert.equal(order.status, "cancelled");
  assert.equal(order.order_id, "300000000000003");
  assert.deepEqual(order.lines, []);
});

test("malformed input does not throw", () => {
  assert.equal(parseOrderEmail({}), null);
  assert.equal(parseOrderEmail(email("noreply@instamart.in", DELIVERED, "")).unreadable, true);
  assert.deepEqual(htmlToBlocks("a &#0; &#99999999; &bogus; <b>b</b>"), ["a &bogus; b"]);
});
