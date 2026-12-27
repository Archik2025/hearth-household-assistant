import test from "node:test";
import assert from "node:assert/strict";
import "../../kitchen.js";
const { identify, useFirst, suggestMeals, buyAgain, LABELS, RECIPES } = globalThis.HearthKitchen;
const now = new Date("2026-12-27T12:00");
const item = (product_name, added_at = "2026-12-27", expires_on = null) => ({ product_name, added_at, expires_on });
const order = (day, names, extra = {}) => ({ order_type: "grocery", status: "delivered", delivered_at: day, order_lines: names.map(product_name => ({ product_name })), ...extra });

test("flavoured and packaged products are not mistaken for ingredients", () => {
  const cases = { "Lay's (American Style Cream & Onion Flavour) Potato Chips": ["snack", null], "NOICE Desi Moong Dal (No Palm Oil Namkeen & Snacks)": ["snack", null],
    "Eggs (Nut & Bean Feed)": ["fresh", "egg"], "Yippee Magic Masala Noodles": ["other", "noodles"], "Sprite Can - Lemon-Lime Sparkling Soft Drink": ["snack", null],
    "Chicken Breakfast Sausages (No Palm Oil)": ["fresh", "sausage"], "Baby Water Wipes | Aloe": ["home", null], "Cadbury Dairy Milk Chocolate Bar": ["snack", null],
    "Mother’s Recipe Ginger Garlic Paste | No Preservatives": ["basics", "gingergarlic"], "Fortune Mustard Oil": ["basics", "oil"], "Everest Black Pepper Powder": ["basics", null],
    "Broad Beans (Avarekalu)": ["fresh", "broadbeans"], "Potato (Aloo Gadde)": ["fresh", "potato"], "Table Salted Butter": ["fresh", "butter"], "Mystery thing": ["other", null] };
  for (const [name, [kind, key]] of Object.entries(cases)) { const got = identify(name); assert.deepEqual([got.kind, got.key], [kind, key], name); }
});
test("every recipe uses known ingredients", () => {
  for (const r of RECIPES) for (const key of [...r.needs, ...r.extras]) assert.ok(LABELS[key], `${r.name}: ${key}`);
});
test("use first: member's date wins, typical life otherwise, staples left out", () => {
  const rows = useFirst([item("Rice"), item("Bread", "2026-12-24"), item("Milk", "2026-12-27", "2026-12-27"), item("Potato")], now);
  assert.deepEqual(rows.map(r => [r.item.product_name, r.left, r.exact]), [["Milk", 0, true], ["Bread", 1, false]]);
});
test("meals: cookable now first, never more than one thing missing, oldest pack used", () => {
  const old = item("Beetroot", "2026-12-20");
  const meals = suggestMeals([item("Beetroot"), old, item("Brown Bread", "2026-12-25")], now);
  assert.equal(meals[0].missing.length, 0);
  assert.ok(meals.every(m => m.missing.length <= 1 && m.uses.length));
  assert.equal(meals.find(m => m.name === "Beetroot poriyal").uses[0], old);
  assert.deepEqual(suggestMeals([item("Potato Chips")], now), []);
});
test("buy again needs three separate days, and skips what is at home, listed, cancelled or tobacco", () => {
  const orders = ["2026-12-01", "2026-12-08", "2026-12-15"].map(d => order(d, ["Onion (Eerulli)", "Fresh Eggs", "Tomato", "Gold Flake - 10 Sticks"]));
  orders.push(order("2026-12-15", ["Milk", "Milk", "Milk"]), order("2026-12-26", ["Onion"], { status: "cancelled" }));
  const due = buyAgain(orders, [item("Eggs pack of 6")], [{ name: "tomato" }], now);
  assert.deepEqual(due.map(d => [d.name, d.every, d.since]), [["Onion", 7, 12]]);
  assert.deepEqual(buyAgain(orders, [], [], new Date("2026-12-18T12:00")), []);
});
test("meals: expired food is never suggested, and a vegetable dish needs a vegetable", () => {
  const names = (...args) => suggestMeals(...args).map(m => m.name);
  assert.ok(!names([item("Bread")], now).includes("Vegetable sandwich"));
  assert.ok(names([item("Bread"), item("Cucumber")], now).includes("Vegetable sandwich"));
  assert.deepEqual(names([item("Chicken Curry Cut", "2026-12-20")], now), []);
  assert.deepEqual(names([item("Beetroot", "2026-12-26", "2026-12-26")], now, () => true), []);
  const old = [item("Beetroot", "2026-12-10")];
  assert.deepEqual(names(old, now), []);
  assert.ok(names(old, now, () => true).includes("Beetroot poriyal"));
});
