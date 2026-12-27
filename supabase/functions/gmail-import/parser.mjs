// Turns Swiggy order emails into plain order data. Pure and deterministic: no network, no AI.
// Email content is untrusted. Anything that does not match the known layout returns null.
const SENDERS = { "noreply@instamart.in": "grocery", "noreply@swiggy.in": "restaurant" };
const MAX_LINES = 150;

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ndash: "–", mdash: "—" };
function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? whole;
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
  });
}

// One entry per visible block (table cell, paragraph...), in reading order.
export function htmlToBlocks(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/[\r\n]+/g, " ")
    .replace(/<\/?(?:td|th|tr|table|tbody|div|p|br|li|h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .split("\n")
    .map(block => decodeEntities(block).replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function decodeBase64Url(data) {
  const raw = atob(String(data).replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(raw, c => c.charCodeAt(0)));
}
export function htmlFromPayload(part) {
  if (part?.mimeType === "text/html" && part.body?.data) return decodeBase64Url(part.body.data);
  for (const child of part?.parts || []) {
    const html = htmlFromPayload(child);
    if (html) return html;
  }
  return "";
}

const money = text => {
  const match = /^₹\s*([\d,]+(?:\.\d+)?)$/.exec(text || "");
  return match ? Number(match[1].replace(/,/g, "")) : null;
};

function readLines(blocks, pattern, read) {
  const lines = [];
  for (let i = 0; i < blocks.length - 1 && lines.length < MAX_LINES; i++) {
    const match = pattern.exec(blocks[i]), price = money(blocks[i + 1]);
    if (!match || price === null) continue;
    const { name, quantity } = read(match);
    if (quantity > 0 && quantity <= 999) {
      lines.push({ name: name.slice(0, 200), quantity, line_total: price, unit_price: Math.round((price / quantity) * 100) / 100 });
    }
  }
  return lines;
}
const amountAfter = (blocks, label) => {
  const at = blocks.findIndex(block => label.test(block));
  return at < 0 ? null : money(blocks[at + 1]);
};

function parseGrocery(blocks) {
  const start = blocks.indexOf("Order Items"), end = blocks.indexOf("Order Summary");
  const orderId = /order id: ?(\d{8,20}) was successfully delivered/i.exec(blocks.join(" "))?.[1];
  if (!orderId || start < 0 || end < start) return null;
  const items = blocks.slice(start + 1, end), summary = blocks.slice(end + 1);
  const lines = readLines(items, /^(\d+) ?x (.+)$/i, m => ({ name: m[2], quantity: Number(m[1]) }));
  // Swiggy prints the item total, so a missed or misread item is detected instead of silently lost.
  const itemBill = amountAfter(summary, /^Item Bill$/i);
  const sum = lines.reduce((total, line) => total + line.line_total, 0);
  if (!lines.length || (itemBill !== null && Math.abs(sum - itemBill) > 0.5)) return null;
  return { order_id: orderId, merchant_name: "Swiggy Instamart", lines, total_amount: amountAfter(summary, /^Grand Total$/i) };
}

function parseRestaurant(blocks) {
  const orderId = /Order ID: ?(\d{8,20})/i.exec(blocks.join(" "))?.[1];
  const bill = blocks.findIndex(block => /^BILL DETAILS$/i.test(block));
  if (!orderId || bill < 0) return null;
  const journey = blocks.findIndex(block => /^ORDER JOURNEY$/i.test(block));
  return {
    order_id: orderId,
    merchant_name: (journey >= 0 && blocks[journey + 1]?.slice(0, 120)) || "Restaurant",
    lines: readLines(blocks.slice(bill + 1), /^(.+) x(\d+)$/i, m => ({ name: m[1], quantity: Number(m[2]) })),
    total_amount: amountAfter(blocks.slice(bill), /^Paid Via/i),
  };
}

// message: Gmail API message with format=full. Returns null for anything that is not an order email.
export function parseOrderEmail(message) {
  const header = name => message?.payload?.headers?.find(h => h.name.toLowerCase() === name)?.value || "";
  const from = header("from"), subject = header("subject");
  const sender = (/<([^<>]+)>\s*$/.exec(from)?.[1] || from).trim().toLowerCase();
  const orderType = Object.hasOwn(SENDERS, sender) ? SENDERS[sender] : null;
  if (!orderType) return null;
  const base = { message_id: message.id, order_type: orderType, received_at: new Date(Number(message.internalDate)).toISOString() };

  const cancelled = /order.*#(\d{8,20}) has been cancelled/i.exec(subject);
  if (cancelled) return { ...base, order_id: cancelled[1], status: "cancelled", merchant_name: null, total_amount: null, lines: [] };
  if (!/^Your (?:Instamart|Swiggy)\b.*\border was\b.*\bdelivered\b/i.test(subject)) return null;

  const blocks = htmlToBlocks(htmlFromPayload(message.payload));
  const order = orderType === "grocery" ? parseGrocery(blocks) : parseRestaurant(blocks);
  // An order email we recognise but cannot read is reported, so a changed template is noticed.
  return order ? { ...base, status: "delivered", ...order } : { ...base, unreadable: true };
}
