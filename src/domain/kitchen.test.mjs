import test from "node:test";
import assert from "node:assert/strict";
import "../../kitchen.js";
const { identify, useFirst, suggestMeals, buyAgain, LABELS, RECIPES, shortName, amountLeft, nearestLevel, isLow, ownRecipe, matchAll, section, estimate, worthAsking, spoken, outlook, firstLook, weekly } = globalThis.HearthKitchen;
const now = new Date("2026-12-27T12:00");
const item = (product_name, added_at = "2026-12-27", expires_on = null) => ({ product_name, added_at, expires_on, quantity: 1, quantity_received: 1 });
const order = (day, names, extra = {}) => ({ order_type: "grocery", status: "delivered", delivered_at: day, order_lines: names.map(product_name => ({ product_name })), ...extra });

test("flavoured and packaged products are not mistaken for ingredients", () => {
  const cases = { "Lay's (American Style Cream & Onion Flavour) Potato Chips": ["snack", null], "NOICE Desi Moong Dal (No Palm Oil Namkeen & Snacks)": ["snack", null],
    "Eggs (Nut & Bean Feed)": ["fresh", "egg"], "Yippee Magic Masala Noodles": ["other", "noodles"], "Sprite Can - Lemon-Lime Sparkling Soft Drink": ["snack", null],
    "Chicken Breakfast Sausages (No Palm Oil)": ["fresh", "sausage"], "Baby Water Wipes | Aloe": ["home", null], "Cadbury Dairy Milk Chocolate Bar": ["snack", null],
    "Mother’s Recipe Ginger Garlic Paste | No Preservatives": ["basics", "gingergarlic"], "Fortune Mustard Oil": ["basics", "oil"], "Everest Black Pepper Powder": ["basics", null],
    "Broad Beans (Avarekalu)": ["fresh", "broadbeans"], "Potato (Aloo Gadde)": ["fresh", "potato"], "Table Salted Butter": ["fresh", "butter"], "Amul Taaza Tetra": ["basics", "milk"], "Keya Pizza Chilli Flakes": ["basics", null], "Schweppes Ginger Ale": ["snack", null], "Mirror Ganesh Toran": ["home", null], "Idli Dosa Batter": ["fresh", "batter"], "Mystery thing": ["other", null] };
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
test("short names drop sizes and slogans but keep brands", () => {
  const cases = { "Onion (Eerulli) 1 kg": "Onion", "Farm Eggs | Pack of 12": "Eggs", "Aashirvaad Atta 5 kg": "Aashirvaad Atta", "Fortune Mustard Oil (Kachi Ghani) - 1 L": "Fortune Mustard Oil", "Mango Alphonso": "Mango Alphonso", "Superior Atta, 100 % Whole Wheat Flour, 0% Maida": "Superior Atta", "Cotton Trunk - Navy (Pack of 2, L)": "Cotton Trunk - Navy", "500 g": "500 g" };
  for (const [name, short] of Object.entries(cases)) assert.equal(shortName(name), short);
});
test("amounts use only what the name or member says", () => {
  const left = (product_name, quantity, quantity_received, unit = "item") => amountLeft({ product_name, quantity, quantity_received, unit });
  assert.equal(left("Onion 1 kg", 0.5, 1), "About 500 g");
  assert.equal(left("Milk 500 ml", 4, 4), "2 litres");
  assert.equal(left("Eggs pack of 12", 0.5, 1), "About 6 pieces");
  assert.equal(left("Roasted Peanut (26g Protein Per Pack)", 1, 1), "");
  assert.equal(left("Tomato", 1, 1), "");
  assert.equal(left("Tomato", 0.5, 1), "About half left");
  assert.equal(left("Tomato", 0.25, 1), "A little left");
  assert.equal(left("Tomato", 3, 4), "3 packs");
  assert.equal(left("Rice", 1.5, 2, "kg"), "About 1.5 kg");
});
test("levels: nearest choice and running low", () => {
  const at = (quantity, quantity_received, product_name = "Rice") => ({ product_name, quantity, quantity_received });
  assert.deepEqual([[1, 1], [0.5, 1], [0.25, 1], [3, 4], [1, 4], [0.01, 1]].map(([q, r]) => nearestLevel(at(q, r))), [1, 0.5, 0.25, 0.5, 0.25, 0.25]);
  assert.ok(isLow(at(0.25, 1))); assert.ok(!isLow(at(0.5, 1)));
});
test("own recipes: known ingredients are matched, spices are never missing", () => {
  const own = ownRecipe({ id: "r", name: "Amma’s dal", minutes: null, ingredients: ["1 cup toor dal", "2 tomatoes", "salt", "curry leaves"], steps: "Boil.\n\nTemper." });
  assert.deepEqual([own.needs, own.steps], [["dal", "tomato"], ["Boil.", "Temper."]]);
  const [found] = matchAll([own], [item("Toor Dal")], now);
  assert.deepEqual([found.missing, found.ready], [["tomato"], false]);
  assert.equal(suggestMeals([item("Toor Dal"), item("Tomato")], now, undefined, [own])[0].name, "Amma’s dal");
  assert.equal(matchAll([ownRecipe({ name: "Link only", ingredients: [], steps: "" })], [], now)[0].ready, false);
});
test("pantry sections", () => {
  assert.deepEqual(["Milk", "Onion", "Rice", "Lay's Chips", "Soap", "Thing"].map(section), ["fridge", "produce", "basics", "snack", "home", "other"]);
});

const states = (pantry, orders = [], at = now) => { const found = estimate(pantry, orders, at); return pantry.map(row => found.get(row).state); };
test("estimates: bought recently, probably low, probably finished", () => {
  assert.deepEqual(states([item("Broccoli", "2026-12-26"), item("Broccoli x", "2026-12-26")]), ["have", "have"]);
  // Broccoli keeps 4 days, so a purchase is taken to last about 6.
  assert.deepEqual(["2026-12-24", "2026-12-21", "2026-12-18"].map(day => states([item("Broccoli", day)])[0]), ["have", "low", "gone"]);
  // Buying rhythm beats the general figure, but fresh food never outlives twice its usual life.
  const often = ["2026-12-05", "2026-12-15", "2026-12-25"].map(day => order(day, ["Rice"]));
  assert.deepEqual(["2026-12-20", "2026-12-18", "2026-12-10"].map(day => states([item("Rice", day)], often)[0]), ["have", "low", "gone"]);
  assert.equal(states([item("Peas", "2026-12-26")])[0], "have");
  assert.deepEqual(states([item("String Light", "2026-11-05"), item("String Light 2", "2026-09-05")]), ["have", "gone"], "things that aren't used up never run low");
});
test("estimates: a newer purchase replaces the old fresh one, other products only when identical", () => {
  assert.deepEqual(states([item("Indian Tomato", "2026-12-25"), item("Tomato Local", "2026-12-27")]), ["gone", "have"]);
  assert.deepEqual(states([item("Amul Cheese", "2026-12-20"), item("Amul Cheese", "2026-12-26"), item("Papaya", "2026-12-25"), item("Orange", "2026-12-27")]), ["gone", "have", "have", "have"]);
});
test("estimates: what a member says always wins and restarts the guess", () => {
  const said = (day, extra) => ({ ...item("Onion", "2026-11-01"), quantity: 1, quantity_received: 1, checked_at: day, ...extra });
  assert.deepEqual(states([item("Onion", "2026-11-01")]), ["gone"]);
  assert.deepEqual(states([said("2026-12-26")]), ["have"]);
  const little = said("2026-12-26", { quantity: 0.25 }), found = estimate([little], [], now).get(little);
  assert.deepEqual([found.state, found.sure], ["low", true]);
  assert.deepEqual(worthAsking(estimate([little], [], now)), []);
  assert.deepEqual(states([item("Onion", "2026-11-01", "2027-01-10"), item("Curd", "2026-12-01", "2026-12-20")]), ["have", "have"], "a date the member typed is never guessed away");
});
test("questions: only food probably running out, regular purchases first, never tobacco or adverts", () => {
  const orders = ["2026-11-27", "2026-12-07", "2026-12-17"].map(day => order(day, ["Onion", "Gold Flake - 10 Sticks"]));
  const pantry = [item("Broccoli", "2026-12-21"), item("Onion", "2026-12-17"), item("Gold Flake - 10 Sticks", "2026-12-17"), item("Lay's Chips", "2026-12-14"), item("Cutlery Set", "2026-11-17")];
  assert.deepEqual(worthAsking(estimate(pantry, orders, now)).map(row => row.product_name), ["Onion", "Broccoli"]);
});
test("outlook: buy what has probably run out, not what someone just confirmed, listed, or stopped buying", () => {
  const orders = ["2026-11-27", "2026-12-07", "2026-12-17"].map(day => order(day, ["Onion"])), old = item("Onion", "2026-12-17");
  assert.deepEqual(outlook(orders, [old], [], now).buy.map(row => row.name), ["Onion"]);
  assert.deepEqual(outlook(orders, [{ ...old, checked_at: "2026-12-27" }], [], now).buy, []);
  assert.deepEqual(outlook(orders, [old], [{ name: "onions", is_done: false }], now).buy, []);
  assert.deepEqual(outlook(orders, [], [], new Date("2027-02-20T12:00")).buy, []);
  const little = { ...item("Milk", "2026-12-27"), quantity: 0.25, quantity_received: 1, checked_at: "2026-12-27" };
  assert.deepEqual(outlook([], [little], [], now).buy.map(row => [row.name, row.sure]), [["Milk", true]]);
});
test("first look and weekly message are plain sentences, and stay quiet when there is nothing to say", () => {
  const orders = ["2026-11-27", "2026-12-07", "2026-12-17"].map(day => order(day, ["Onion (Eerulli)"]));
  assert.equal(firstLook(orders, [], [], now), "You buy onions about every 10 days, and you’re probably out.");
  assert.equal(firstLook(orders, [item("Onion (Eerulli)", "2026-12-17")], [], now), "You buy onions about every 10 days, and you’re probably running low.");
  assert.equal(firstLook(orders, [item("Onion", "2026-12-17")], [], new Date("2026-12-20")), "You buy onions about every 10 days. Hearth will tell you when it’s time again.");
  assert.equal(firstLook([], [item("Rice")], [], now), "You probably have 1 thing at home from your recent orders.");
  assert.equal(firstLook([], [], [], now), "");
  assert.equal(weekly(orders, [item("Indian Tomato", "2026-12-23"), item("Curd", "2026-12-25")], [], now), "Use the tomatoes and curd soon. You’re probably low on onions.");
  assert.equal(weekly([], [item("Rice")], [], now), "");
  assert.deepEqual(["Farm Eggs | Pack of 12", "Aashirvaad Atta 5 kg", "Dal", "Papaya (Semi-ripe)"].map(spoken), ["eggs", "Aashirvaad Atta", "dal", "Papaya"]);
});

test("small labels say what it is, without the brand", () => {
  for (const [name, label] of [["Tata Sampann Unpolished Toor Dal 1 kg", "Toor Dal"], ["SUPREME HARVEST Kasuri Methi", "Kasuri Methi"], ["Tata Salt", "Salt"], ["Onion (Eerulli)", "Onion"], ["Kitkat Chunky Bar", "Kitkat Chunky Bar"], ["Amul", "Amul"], ["NOICE Pure", "NOICE Pure"]]) assert.equal(HearthKitchen.plainName(name), label);
});
