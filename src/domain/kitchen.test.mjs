import test from "node:test";
import assert from "node:assert/strict";
import "../../kitchen.js";
const { identify, suggestMeals, LABELS, RECIPES, shortName, plainName, section, spoken, purchases, plan, score, weekly } = globalThis.HearthKitchen;
const now = new Date("2026-12-27T12:00");
const item = (product_name, added_at = "2026-12-27") => ({ product_name, added_at });
const line = (product_name, ordered_quantity = 1, delivered_quantity = ordered_quantity) => ({ product_name, ordered_quantity, delivered_quantity });
const order = (day, names, extra = {}) => ({ order_type: "grocery", status: "delivered", delivered_at: day, order_lines: names.map(name => typeof name === "string" ? line(name) : name), ...extra });
const every = (days, name, times = 6, last = 0) => Array.from({ length: times }, (_, i) => order(new Date(now - (last + days * i) * 864e5).toISOString(), [name]));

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
test("meals: cookable now first, never more than one thing missing, oldest pack used", () => {
  const old = item("Beetroot", "2026-12-20");
  const meals = suggestMeals([item("Beetroot"), old, item("Brown Bread", "2026-12-25")], now);
  assert.equal(meals[0].missing.length, 0);
  assert.ok(meals.every(m => m.missing.length <= 1 && m.uses.length));
  assert.equal(meals.find(m => m.name === "Beetroot poriyal").uses[0], old);
  assert.deepEqual(suggestMeals([item("Potato Chips")], now), []);
});
test("meals: old food is never suggested, and a vegetable dish needs a vegetable", () => {
  const names = (...args) => suggestMeals(...args).map(m => m.name);
  assert.ok(!names([item("Bread")], now).includes("Vegetable sandwich"));
  assert.ok(names([item("Bread"), item("Cucumber")], now).includes("Vegetable sandwich"));
  assert.deepEqual(names([item("Chicken Curry Cut", "2026-12-20")], now), []);
});
test("short names drop sizes and slogans but keep brands", () => {
  const cases = { "Onion (Eerulli) 1 kg": "Onion", "Farm Eggs | Pack of 12": "Eggs", "Aashirvaad Atta 5 kg": "Aashirvaad Atta", "Fortune Mustard Oil (Kachi Ghani) - 1 L": "Fortune Mustard Oil", "Mango Alphonso": "Mango Alphonso", "Superior Atta, 100 % Whole Wheat Flour, 0% Maida": "Superior Atta", "Cotton Trunk - Navy (Pack of 2, L)": "Cotton Trunk - Navy", "500 g": "500 g" };
  for (const [name, short] of Object.entries(cases)) assert.equal(shortName(name), short);
});
test("pantry sections", () => {
  assert.deepEqual(["Milk", "Onion", "Rice", "Lay's Chips", "Soap", "Thing"].map(section), ["fridge", "produce", "basics", "snack", "home", "other"]);
});

test("newly told-apart products", () => {
  for (const [name, key] of Object.entries({ "NOICE 5 Seed Multigrain Bread (Zero Maida)": "bread", "Sweet Potato (Genasu)": "sweetpotato", "Spring Onion (Hasiru Eerulli)": "springonion", "Mtr Kashmiri Chilli": null, "Tender Coconut (Elaneer)": "coconut", "FOBS Basa Boneless cubes": "fish", "Healthy Master Beetroot Chips": null })) assert.equal(identify(name).key, key, name);
});
const names = rows => rows.map(row => row.name);
test("plan: something due is listed with how often it is bought, and drops off once it is ordered", () => {
  const due = plan(every(10, "Onion (Eerulli)", 9, 11), now);
  assert.deepEqual(names(due.buy), ["Onions"]);
  assert.equal(due.buy[0].since, 11);
  assert.ok(due.buy[0].every >= 8 && due.buy[0].every <= 12, String(due.buy[0].every));
  const bought = plan([order("2026-12-27T08:00", ["Onion"]), ...every(10, "Onion (Eerulli)", 9, 11)], now);
  assert.deepEqual([bought.buy, bought.maybe], [[], []]);
});
test("plan: needs three separate days, delivered groceries only", () => {
  assert.equal(plan(every(5, "Milk", 2, 5), now).learning, true);
  assert.deepEqual(plan([order("2026-12-10", ["Milk", "Milk", "Milk"]), order("2026-12-10", ["Milk"])], now).buy, []);
  const cancelled = every(5, "Milk", 6, 5).map(row => ({ ...row, status: "cancelled" })), meals = every(5, "Milk", 6, 5).map(row => ({ ...row, order_type: "restaurant" }));
  assert.equal(plan([...cancelled, ...meals], now).count, 0);
});
test("plan: never lists snacks, household things, tobacco or adverts", () => {
  const orders = ["Lay's Chips", "Gold Flake - 10 Sticks", "Garbage Bags", "Flyer - Sale", "Cadbury Chocolate"].flatMap(name => every(7, name, 8, 7)), got = plan(orders, now);
  assert.deepEqual([got.buy, got.maybe, got.eat, got.cook], [[], [], [], null]);
});
test("plan: a habit that stopped fades away by itself", () => {
  assert.deepEqual(names(plan(every(7, "Milk", 10, 7), now).buy), ["Milk"]);
  const stopped = plan([order("2026-12-26", ["Rice"]), ...every(7, "Milk", 10, 120)], now);
  assert.deepEqual([stopped.buy, stopped.maybe], [[], []]);
});
test("plan: buying more than usual moves the next time further away", () => {
  const usual = every(10, "Amul Taaza Tetra", 8, 9), double = usual.map((row, i) => i ? row : { ...row, order_lines: [line("Amul Taaza Tetra", 6)] });
  assert.equal(plan(usual, now).buy.length, 1);
  assert.equal(plan(double, now).buy.length, 0);
});
test("plan: eat first covers food that spoils within days, never what is past it, missing, or keeps for weeks", () => {
  const got = plan([order("2026-12-24", ["Banana", "Tomato", line("Papaya", 1, 0), "Garlic", "Rice"]), order("2026-12-10", ["Broccoli"]), order("2026-12-26", ["Bread"])], now);
  assert.deepEqual(got.eat.map(row => [row.name, row.left]), [["Bananas", 1], ["Tomatoes", 3], ["Bread", 3]]);
});
test("plan: an item someone once marked missing still counts as a habit", () => {
  const missing = every(10, "Onion", 9, 11).map(row => ({ ...row, order_lines: [line("Onion", 1, 0)] }));
  assert.deepEqual(names(plan(missing, now).buy), ["Onions"]);
});
test("plan: tonight's idea only uses what was ordered recently", () => {
  const { cook } = plan([order("2026-12-26", ["Beetroot"])], now);
  assert.equal(cook.name, "Beetroot poriyal");
  assert.equal(plan([order("2026-11-01", ["Beetroot"])], now).cook, null);
  assert.equal(plan([], now).cook, null);
});
test("plan: works on an empty home and ignores orders from later than now", () => {
  assert.deepEqual(plan([], now), { count: 0, buy: [], maybe: [], eat: [], cook: null, learning: true });
  assert.equal(plan(every(5, "Milk", 5, -30), now).count, 0);
  assert.equal(purchases([order("2026-12-20", ["Milk", line("Milk", 2)])], now).rows[0].buys[0].amount, 3);
});
test("score: compares the list with what was really ordered next", () => {
  const steady = score(every(7, "Milk", 20, 1), now);
  assert.ok(steady.said >= 5 && steady.right === steady.said, JSON.stringify(steady));
  assert.deepEqual(score([], now), { said: 0, right: 0 });
});
test("weekly message: plain sentences, and quiet when there is nothing to say", () => {
  assert.equal(weekly([...every(10, "Onion (Eerulli)", 9, 11), order("2026-12-24", ["Banana"])], now), "Buy onions. Eat the bananas first.");
  assert.equal(weekly([order("2026-12-26", ["Rice"])], now), "");
  assert.deepEqual(["Farm Eggs | Pack of 12", "Aashirvaad Atta 5 kg", "Toor Dal", "Papaya (Semi-ripe)"].map(spoken), ["eggs", "atta", "dal", "Papaya"]);
});

test("small labels say what it is, without the brand", () => {
  for (const [name, label] of [["Tata Sampann Unpolished Toor Dal 1 kg", "Toor Dal"], ["SUPREME HARVEST Kasuri Methi", "Kasuri Methi"], ["Tata Salt", "Salt"], ["Onion (Eerulli)", "Onion"], ["Kitkat Chunky Bar", "Kitkat Chunky Bar"], ["Amul", "Amul"], ["NOICE Pure", "NOICE Pure"]]) assert.equal(plainName(name), label);
});
