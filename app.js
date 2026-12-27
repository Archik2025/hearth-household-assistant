// Hearth. Household data lives in Supabase; row-level security there is the authorization boundary.
const SUPABASE_URL = "https://wvxgjkwqrjqbzdrojqoa.supabase.co";
const SUPABASE_KEY = "sb_publishable_lcJk3K_rlrHl5aA4qYR6GA_vcKcKgco"; // Public browser key.
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const LOCAL_KEY = "hearth-local-v2"; // Pantry kept on this device by earlier versions.
const PENDING = "hearth_gmail_connect_pending";
const RECENT_DAYS = 14;

const $ = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const rupees = n => n == null ? "" : "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const shortDate = value => {
  const date = value.length === 10 ? new Date(value + "T00:00") : new Date(value);
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
};

let client, user = null, home = null, gmail = null, scanning = false;
let members = [];
let pantry = [], orders = [], shopping = [];
let recipes = [], cooked = [];
let meal = null, detail = null, editingRecipe = null, filter = "all";
const { identify, keyOf, section, shortName, amountLeft, LEVELS, nearestLevel, isLow, daysLeft, useFirst, suggestMeals, matchAll, ownRecipe, habits, buyAgain, LABELS, RECIPES } = window.HearthKitchen;
const drafts = new Map(); // Order line id -> { on, qty } while the member reviews an order.
const openOrders = new Set();

/* ---------- Messages ---------- */
let toastTimer;
function toast(message, action) {
  $("toast").textContent = message;
  if (action) {
    const button = document.createElement("button");
    button.type = "button"; button.textContent = action.label;
    button.onclick = () => { $("toast").classList.remove("show"); action.run(); };
    $("toast").append(button);
  }
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), action ? 6000 : 2800);
}
function notice(message) { $("notice").textContent = message || ""; $("notice").hidden = !message; }

// Runs one change: blocks double taps, shows failures.
async function act(button, work) {
  if (button?.disabled) return;
  if (button) button.disabled = true;
  document.querySelectorAll("dialog > .notice").forEach(box => box.remove());
  try { notice(""); await work(); }
  catch (error) {
    const message = error.message || "That didn’t work. Check your connection and try again.", sheet = document.querySelector("dialog[open]");
    if (!sheet) { notice(message); return scrollTo(0, 0); }
    // An open sheet covers the page, so the message goes inside it and nothing typed is lost.
    const box = document.createElement("p");
    box.className = "notice"; box.setAttribute("role", "alert"); box.textContent = message;
    sheet.append(box); box.scrollIntoView({ block: "nearest" });
  }
  finally { if (button) button.disabled = false; }
}
const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

// Edge Functions return their reason in the response body; supabase-js only gives a generic message.
async function callFunction(name, body) {
  const { data, error } = await client.functions.invoke(name, { body });
  if (!error) return data;
  const detail = error.context?.json ? await error.context.json().catch(() => null) : null;
  throw Object.assign(new Error(detail?.detail || detail?.error || error.message), { code: detail?.error });
}

/* ---------- Loading ---------- */
async function loadPantry() {
  pantry = must(await client.from("pantry_items").select("*").eq("household_id", home).order("added_at", { ascending: false }));
  renderPantry();
}
async function loadOrders() {
  // Rows without an order id are leftovers of the first importer, which also picked up newsletters.
  orders = must(await client.from("imported_orders")
    .select("id,order_type,status,merchant_name,total_amount,delivered_at,order_lines(id,product_name,ordered_quantity,delivered_quantity,unit_price,confidence,provider_line_id),import_reviews(id,status),connected_accounts(user_id)")
    .eq("household_id", home).not("provider_order_id", "is", null).order("delivered_at", { ascending: false }).limit(200));
  for (const order of orders) order.order_lines.sort((a, b) => a.provider_line_id - b.provider_line_id);
  renderOrders();
}
async function loadShopping() {
  shopping = must(await client.from("shopping_items").select("id,name,is_done").eq("household_id", home).order("created_at"));
  renderShopping();
}
async function loadGmail() {
  gmail = must(await client.from("connected_accounts").select("account_label,status").eq("household_id", home).eq("user_id", user.id).eq("provider", "gmail").maybeSingle());
  renderSettings();
}
async function loadMembers() {
  members = must(await client.rpc("home_members", { p_household: home }));
  renderSettings();
}
async function loadRecipes() {
  const [own, meals] = await Promise.all([
    client.from("recipes").select("id,name,minutes,ingredients,steps,source_url").eq("household_id", home).order("name"),
    client.from("cooked_meals").select("id,name,cooked_at,created_by").eq("household_id", home).order("cooked_at", { ascending: false }).limit(10),
  ]);
  recipes = must(own).map(ownRecipe); cooked = must(meals);
  renderToday();
}
const loadAll = async () => { await loadMembers(); await Promise.all([loadPantry(), loadOrders(), loadShopping(), loadRecipes()]); };
const connected = () => gmail?.status === "connected";

/* ---------- Pictures and shared pieces ---------- */
const ic = name => `<svg class="ic" aria-hidden="true"><use href="./icons/ui.svg#${name}"/></svg>`;
const PHOTOS = new Set(["tomato", "onion", "potato", "beetroot", "carrot", "cucumber", "banana", "brinjal", "cauliflower", "capsicum", "lemon", "ginger", "garlic", "cabbage"]);
const ICONS = { milk: "milk", curd: "milk", butter: "milk", paneer: "milk", egg: "egg", bread: "croissant", chicken: "drumstick", sausage: "drumstick", oil: "droplet", atta: "wheat", rice: "wheat", rava: "wheat", poha: "wheat", besan: "wheat", dal: "bean", chickpeas: "bean", beans: "bean", broadbeans: "bean", peas: "bean", fruit: "apple", noodles: "soup", pasta: "soup", lettuce: "salad" };
const KIND_ICONS = { fresh: "leaf", snack: "cookie", home: "spray-can" };
const SECTIONS = [["produce", "Vegetables and fruit"], ["fridge", "Fridge and bread"], ["basics", "Cupboard"], ["snack", "Snacks and drinks"], ["home", "Household"], ["other", "Other"]];
function thumb(name, key = identify(name).key) {
  const photo = PHOTOS.has(key) ? key : key === "fruit" && /\bapples?\b/i.test(name) ? "apple" : "";
  return `<span class="thumb">${photo ? `<img src="./img/${photo}.webp" alt="" width="44" height="44">` : ic(ICONS[key] || KIND_ICONS[identify(name).kind] || "package")}</span>`;
}
const recipeThumb = recipe => thumb(LABELS[recipe.needs[0]] || recipe.name, recipe.needs[0] || null).replace("#package", "#cooking-pot");
const head = (title, action = "") => `<div class="head"><h2>${title}</h2>${action}</div>`;
const card = rows => `<div class="card">${rows.join("")}</div>`;

/* ---------- Home: what to use, cook and buy ---------- */
// "Still good" and "Have it" hide a suggestion on this device for a few days.
const snoozes = () => { try { return JSON.parse(localStorage.getItem("hearth_snooze")) || {}; } catch { return {}; } };
const snoozed = key => (snoozes()[key] || 0) > Date.now();
function snooze(key, days) {
  const live = Object.fromEntries(Object.entries(snoozes()).filter(([, until]) => until > Date.now()));
  localStorage.setItem("hearth_snooze", JSON.stringify({ ...live, [key]: Date.now() + days * 864e5 }));
  renderPantry();
}
const kept = item => snoozed("use:" + item.id);
// Hearth says "about" unless the member entered a date.
function freshness(item) {
  const found = daysLeft(item, new Date());
  if (!found || (!found.exact && kept(item))) return null;
  const { left, exact } = found, tone = left <= 1 ? "now" : left <= 7 ? "soon" : "";
  if (exact) return { left, exact, tone, short: left < 0 ? "Expired" : left === 0 ? "Today" : plural(left, "day"), long: left < 0 ? `Expired ${shortDate(item.expires_on)}` : left === 0 ? "Expires today" : `Expires in ${plural(left, "day")}` };
  return { left, exact, tone, short: left <= 0 ? "Check it" : `About ${plural(left, "day")}`, long: left <= 0 ? "Usually past its best by now, so check it" : `Usually good for about ${plural(left, "more day")}` };
}
const listed = name => shopping.some(item => !item.is_done && keyOf(item.name) === keyOf(name));
const cookable = () => suggestMeals(pantry, new Date(), kept, recipes);
function mealNote(found) {
  const time = found.minutes ? `${found.minutes} min` : "";
  const need = !found.needs.length ? (found.own ? "Your recipe" : "") : found.missing.length ? `needs ${found.missing.slice(0, 3).map(key => LABELS[key].toLowerCase()).join(", ")}${found.missing.length > 3 ? " and more" : ""}` : found.ready ? "you have what you need" : "";
  const text = [time, need].filter(Boolean).join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
const mealRow = found => `<button class="row" type="button" data-meal="${esc(found.id || found.name)}">${recipeThumb(found)}<span class="grow"><b>${esc(found.name)}</b><small>${esc(mealNote(found))}</small></span>${ic("chevron-right")}</button>`;
function renderToday() {
  const first = useFirst(pantry).filter(row => row.exact || !kept(row.item)).slice(0, 10);
  const meals = cookable().filter(found => !found.missing.length).slice(0, 3), almost = meals.length ? [] : cookable().slice(0, 3);
  const low = pantry.filter(item => isLow(item) && !listed(item.product_name)).map(item => ({ name: shortName(item.product_name), note: amountLeft(item) }));
  const due = buyAgain(orders, pantry, shopping).filter(row => !snoozed("buy:" + row.key)).map(row => ({ name: row.name, note: `Usually every ${plural(row.every, "day")}`, key: row.key, days: Math.max(3, Math.round(row.every / 2)) }));
  const buy = [...low, ...due].slice(0, 6), waiting = toReview().length;
  $("todayPrompt").innerHTML = waiting ? `<div class="card" style="margin-top:14px"><button class="row" type="button" data-go="orders"><span class="thumb">${ic("receipt")}</span><span class="grow"><b>${waiting === 1 ? "1 delivery" : waiting + " deliveries"} to check</b><small>Add what arrived to your pantry</small></span>${ic("chevron-right")}</button></div>`
    : pantry.length ? "" : `<div class="empty"><span>Once Hearth knows what’s in your kitchen, it shows what to use first, what to cook and what to buy.</span>${connected() ? '<button class="primary" type="button" data-go="orders">Go to orders</button>' : '<button class="primary" type="button" data-connect>Connect Gmail</button>'}</div>`;
  $("todayBody").innerHTML = (first.length ? head("Use soon", '<button class="link" type="button" data-go="pantry">See pantry</button>') + `<div class="shelf">${first.map(({ item }) => {
      const state = freshness(item);
      return `<button class="tile" type="button" data-item="${item.id}">${thumb(item.product_name)}<b>${esc(shortName(item.product_name))}</b>${amountLeft(item) ? `<small>${esc(amountLeft(item))}</small>` : ""}<span class="state ${state.tone}">${esc(state.exact && state.left > 0 ? state.short + " left" : state.short)}</span></button>`;
    }).join("")}</div>` : "")
    + (pantry.length ? head(meals.length ? "Cook tonight" : almost.length ? "Almost there" : "Cook tonight", '<button class="link" type="button" data-go="recipes">All recipes</button>')
      + (meals.length || almost.length ? card([...meals, ...almost].map(mealRow)) : '<p class="card blank">Nothing matches what you have yet. Add vegetables, eggs, rice or dal, or one of your own recipes.</p>') : "")
    + (buy.length ? head("Running low", '<button class="link" type="button" data-go="shopping">Shopping list</button>') + card(buy.map(row => `<div class="row">${thumb(row.name)}<span class="grow"><b>${esc(row.name)}</b><small>${esc(row.note)}</small></span>${row.key ? `<button class="icon" type="button" data-have="${esc(row.key)}" data-days="${row.days}" aria-label="I still have ${esc(row.name)}">${ic("x")}</button>` : ""}<button class="add" type="button" data-buy="${esc(row.name)}" aria-label="Add ${esc(row.name)} to the shopping list">Add</button></div>`)) : "");
  $("openSettings").innerHTML = (members.length ? members : [{ name: user?.email || "?" }]).slice(0, 3).map(member => `<span>${esc(member.name.trim().charAt(0).toUpperCase())}</span>`).join("");
  renderRecipes();
}

/* ---------- Recipes and cooking ---------- */
const everyRecipe = () => matchAll([...recipes, ...RECIPES], pantry, new Date(), kept);
const findRecipe = id => everyRecipe().find(option => (option.id || option.name) === id);
function renderRecipes() {
  const query = $("recipeSearch").value.trim().toLowerCase();
  const hit = found => !query || [found.name, ...(found.ingredients || []), ...[...found.needs, ...found.extras].map(key => LABELS[key])].join(" ").toLowerCase().includes(query);
  const all = everyRecipe().filter(hit), own = all.filter(found => found.own);
  const order = new Map(cookable().map((found, i) => [found.name, i]));
  const ready = all.filter(found => !found.own && found.ready).sort((a, b) => (order.get(a.name) ?? 99) - (order.get(b.name) ?? 99));
  const rest = all.filter(found => !found.own && !found.ready).sort((a, b) => a.missing.length - b.missing.length);
  $("recipeList").innerHTML = (own.length ? head("Your recipes") + card(own.map(mealRow)) : query ? "" : head("Your recipes") + '<div class="card"><button class="row" type="button" data-new-recipe><span class="thumb">' + ic("plus") + '</span><span class="grow"><b>Add your first recipe</b><small>Type it, or save a link</small></span></button></div>')
    + (ready.length ? head("You can cook now") + card(ready.map(mealRow)) : "")
    + (rest.length ? head("More ideas") + card(rest.map(mealRow)) : "")
    + (!all.length ? '<p class="blank">No recipes match that search.</p>' : "")
    + (cooked.length && !query ? head("Recently cooked") + card(cooked.map(entry => { const cook = members.length > 1 && members.find(member => member.user_id === entry.created_by); return `<div class="row"><span class="grow"><b>${esc(entry.name)}</b><small>${esc([shortDate(entry.cooked_at), cook ? firstName(cook) : ""].filter(Boolean).join(", "))}</small></span></div>`; })) : "");
}
const sheetTitle = title => `<div class="title"><h2>${esc(title)}</h2><button type="button" class="icon" data-close aria-label="Close">${ic("x")}</button></div>`;
function openSheet(id) { document.querySelectorAll("dialog > .notice").forEach(box => box.remove()); if (!$(id).open) $(id).showModal(); $(id).scrollTop = 0; }
function openMeal(id) {
  const found = findRecipe(id);
  if (!found) return;
  meal = { ...found, attempt: crypto.randomUUID() };
  const missing = new Set(found.missing), line = (text, state) => `<li class="${state === "need" ? "gap" : state ? "" : "extra"}">${ic(state === "need" ? "shopping-cart" : state === "have" ? "check" : "leaf")}<span>${esc(text)}${state === "need" ? "<small> to buy</small>" : ""}</span></li>`;
  const lines = found.own ? found.ingredients.map(text => { const { key } = identify(text); return line(text, missing.has(key) ? "need" : found.needs.includes(key) ? "have" : ""); })
    : [...found.uses.map(item => line(shortName(item.product_name), "have")), ...found.missing.map(key => line(LABELS[key], "need"))];
  $("mealBody").innerHTML = `${sheetTitle(found.name)}<p class="muted">${esc(mealNote(found))}</p>
    ${found.source_url ? `<p style="margin-top:10px"><a href="${esc(found.source_url)}" target="_blank" rel="noopener noreferrer">Open the original recipe</a></p>` : ""}
    ${lines.length ? `<h3>Ingredients</h3><ul class="have">${lines.join("")}</ul>${found.own ? "" : '<p class="muted small">Plus oil, salt and everyday spices.</p>'}` : ""}
    ${found.missing.length ? '<button class="quiet wide" style="margin-top:10px" type="button" data-missing>Add missing to shopping list</button>' : ""}
    ${found.steps.length ? `<h3>Steps</h3><ol class="plain">${found.steps.map(step => `<li>${esc(step)}</li>`).join("")}</ol>` : ""}
    <div class="stackless"><button class="primary wide" type="button" data-cooked>I cooked this</button>${found.own ? '<button class="link" type="button" data-edit-recipe>Edit recipe</button>' : ""}</div>`;
  openSheet("mealDialog");
}
// Cooking something that isn't picked from a list: name it, or choose a matching recipe.
function askMeal() {
  $("mealBody").innerHTML = `${sheetTitle("What did you cook?")}<form id="dishForm" class="inline"><input id="dish" required maxlength="120" placeholder="Aloo gobi, dal and rice…" aria-label="What did you cook?" autocomplete="off"><button class="primary">Next</button></form><div id="dishMatches"></div>`;
  const show = () => {
    const query = $("dish").value.trim().toLowerCase();
    const found = (query ? everyRecipe().filter(option => option.name.toLowerCase().includes(query)) : cookable().filter(option => !option.missing.length)).slice(0, 5);
    $("dishMatches").innerHTML = found.length ? `<h3>${query ? "Matching recipes" : "From what you have"}</h3>` + card(found.map(option => `<button class="row" type="button" data-pick="${esc(option.id || option.name)}">${recipeThumb(option)}<span class="grow"><b>${esc(option.name)}</b></span>${ic("chevron-right")}</button>`)) : "";
  };
  $("dish").oninput = show;
  $("dishForm").onsubmit = event => {
    event.preventDefault();
    const name = $("dish").value.trim();
    if (!name) return;
    // Pantry items named in the text ("potato and egg curry") are offered first.
    const words = name.toLowerCase().split(/,|\band\b|\bwith\b|\s+/).map(word => identify(word).key).filter(Boolean);
    meal = { name, attempt: crypto.randomUUID(), uses: pantry.filter(item => words.includes(identify(item.product_name).key)) };
    askLevels();
  };
  show(); openSheet("mealDialog"); $("dish").focus();
}
const levelButtons = (item, chosen) => `<div class="levels" role="group" aria-label="How much ${esc(shortName(item.product_name))} is left">${LEVELS.map(([label, share]) => `<button type="button" data-level="${share}" data-of="${item.id}" aria-pressed="${share === chosen}">${label}</button>`).join("")}</div>`;
function askLevels() {
  meal.levels = new Map();
  const food = pantry.filter(item => ["produce", "fridge", "basics", "other"].includes(section(item.product_name)));
  const row = item => `<li><div class="top">${thumb(item.product_name)}<span class="grow"><b>${esc(shortName(item.product_name))}</b>${amountLeft(item) ? `<small>${esc(amountLeft(item))}</small>` : ""}</span></div>${levelButtons(item, nearestLevel(item))}</li>`;
  const others = food.filter(item => !meal.uses.some(used => used.id === item.id));
  $("mealBody").innerHTML = `${sheetTitle("How much is left?")}<p class="muted">After ${esc(meal.name)}. Change only what you used.</p>
    <ul class="used">${meal.uses.map(row).join("")}</ul>
    ${others.length ? `<details class="group" ${meal.uses.length ? "" : "open"}><summary><span>${meal.uses.length ? "Used something else too?" : "What did you use?"}</span></summary><ul class="used">${others.map(row).join("")}</ul></details>` : ""}
    <div class="stackless"><button class="primary wide" type="button" data-done>Save</button></div>`;
  openSheet("mealDialog");
}
function pressLevel(button) {
  for (const other of button.parentElement.children) other.setAttribute("aria-pressed", String(other === button));
  return Number(button.dataset.level);
}
const quantityAt = (item, level) => Math.round(Number(item.quantity_received) * level * 1000) / 1000;
async function finishMeal() {
  const levels = [...meal.levels].filter(([id]) => pantryItem(id)).map(([id, level]) => ({ batch_id: id, left: quantityAt(pantryItem(id), level) }));
  // The id belongs to this meal, so tapping again after a dropped connection never counts twice.
  must(await client.rpc("log_meal", { p_id: meal.attempt, p_household: home, p_name: meal.name, p_recipe: meal.own ? meal.id : null, p_levels: levels }));
  $("mealDialog").close();
  toast(levels.length ? "Saved. Pantry updated" : "Saved. Enjoy your meal");
  await Promise.all([loadPantry(), loadRecipes()]);
}
async function addMissing() {
  const names = meal.missing.map(key => LABELS[key]).filter(name => !listed(name));
  for (const name of names) await addShopping(name, true);
  $("mealDialog").close();
  toast(names.length ? "Added to shopping list" : "Already on your shopping list");
}
function openRecipeForm(recipe) {
  editingRecipe = recipe || null;
  $("recipeForm").reset();
  $("recipeTitle").textContent = recipe ? "Edit recipe" : "Add a recipe";
  $("deleteRecipe").hidden = !recipe;
  if (recipe) { $("recipeName").value = recipe.name; $("recipeLink").value = recipe.source_url || ""; $("recipeIngredients").value = recipe.ingredients.join("\n"); $("recipeSteps").value = recipe.steps.join("\n"); $("recipeMinutes").value = recipe.minutes || ""; }
  openSheet("recipeDialog");
}
async function saveRecipe() {
  const link = $("recipeLink").value.trim();
  if (link && !/^https?:\/\//i.test(link)) throw new Error("The link should start with https://");
  const row = { name: $("recipeName").value.trim(), source_url: link || null, steps: $("recipeSteps").value.trim(), minutes: Number($("recipeMinutes").value) || null,
    ingredients: $("recipeIngredients").value.split("\n").map(line => line.trim().slice(0, 200)).filter(Boolean).slice(0, 80) };
  if (!row.name) throw new Error("Give the recipe a name.");
  must(await (editingRecipe ? client.from("recipes").update(row).eq("id", editingRecipe.id) : client.from("recipes").insert({ ...row, household_id: home })));
  $("recipeDialog").close();
  toast("Recipe saved");
  await loadRecipes();
}
async function deleteRecipe() {
  if (!await ask("Delete this recipe?", `“${editingRecipe.name}” will be removed for everyone in your home.`, "Delete", "Keep it")) return;
  must(await client.from("recipes").delete().eq("id", editingRecipe.id));
  $("recipeDialog").close();
  toast("Recipe deleted");
  await loadRecipes();
}
const ADD_MENU = [["meal", "cooking-pot", "I cooked something", "Updates what you have left"], ["recipe", "book-open", "A recipe", "Type it, or save a link"], ["item", "refrigerator", "A pantry item", "Something you already have"], ["buy", "shopping-cart", "Something to buy", "Goes on the shopping list"], ["orders", "receipt", "New Instamart orders", "Checks your email for deliveries"]];
function openAdd() {
  $("addMenu").innerHTML = ADD_MENU.filter(([key]) => key !== "orders" || connected()).map(([key, icon, title, note]) => `<button class="row" type="button" data-new="${key}"><span class="thumb">${ic(icon)}</span><span class="grow"><b>${title}</b><small>${note}</small></span></button>`).join("");
  openSheet("addDialog");
}
function pickAdd(key) {
  $("addDialog").close();
  if (key === "meal") return askMeal();
  if (key === "recipe") return openRecipeForm();
  if (key === "item") return openItem();
  if (key === "buy") { showTab("shopping"); return $("shoppingName").focus(); }
  showTab("orders");
  return scan(false);
}

/* ---------- Pantry ---------- */
function renderPantry() {
  const query = $("search").value.trim().toLowerCase();
  const present = SECTIONS.filter(([key]) => pantry.some(item => section(item.product_name) === key));
  if (!present.some(([key]) => key === filter)) filter = "all";
  $("pantryTools").hidden = !pantry.length;
  $("search").placeholder = `Search ${plural(pantry.length, "item")}`;
  $("filters").innerHTML = [["all", "All"], ...present].map(([key, title]) => `<button type="button" data-filter="${key}" aria-pressed="${key === filter}">${title}</button>`).join("");
  const row = item => {
    const state = isLow(item) ? { short: "Low", tone: "now" } : freshness(item);
    const note = [amountLeft(item), item.storage_location].filter(Boolean).join(", ") || `${item.source === "manual" ? "Added" : "Bought"} ${shortDate(item.added_at)}`;
    return `<button class="row" type="button" data-item="${item.id}">${thumb(item.product_name)}<span class="grow"><b>${esc(shortName(item.product_name))}</b><small>${esc(note)}</small></span>${state && (state.left ?? 0) <= 7 ? `<span class="state ${state.tone}">${esc(state.short)}</span>` : ""}${ic("chevron-right")}</button>`;
  };
  const rank = item => freshness(item)?.left ?? 999;
  $("pantryList").innerHTML = SECTIONS.filter(([key]) => filter === "all" || filter === key).map(([key, title]) => {
    const rows = pantry.filter(item => section(item.product_name) === key && (!query || item.product_name.toLowerCase().includes(query) || shortName(item.product_name).toLowerCase().includes(query))).sort((a, b) => rank(a) - rank(b));
    return rows.length ? head(title, `<span class="muted small">${plural(rows.length, "item")}</span>`) + card(rows.map(row)) : "";
  }).join("") || (query ? '<p class="blank">Nothing matches that search.</p>' : "");

  const local = localLeftovers();
  let prompt = "";
  if (!pantry.length) prompt = connected()
    ? '<div class="empty"><span>Your pantry is empty. Check your orders to fill it, or add an item yourself.</span><button class="primary" type="button" data-go="orders">Go to orders</button></div>'
    : '<div class="empty"><span>Your pantry is empty. Connect Gmail to fill it from your Instamart deliveries, or add an item yourself.</span><button class="primary" type="button" data-connect>Connect Gmail</button></div>';
  if (local.count) prompt += `<div class="prompt"><span>${plural(local.count, "item")} from an earlier version ${local.count === 1 ? "is" : "are"} saved only on this device.</span><button class="quiet" type="button" data-move-local>Move to your home</button></div>`;
  $("pantryPrompt").innerHTML = prompt;
  renderToday();
}
function openDetail(id) {
  const item = pantryItem(id);
  if (!item) return;
  detail = { item, level: null, attempt: crypto.randomUUID() };
  const state = freshness(item), name = shortName(item.product_name);
  const order = orders.find(entry => entry.order_lines.some(line => line.id === item.order_line_id));
  const buyer = members.length > 1 && order && members.find(member => member.user_id === order.connected_accounts?.user_id);
  const habit = habits(orders).get(keyOf(item.product_name));
  const fact = (label, value) => value ? `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>` : "";
  $("detailBody").innerHTML = `<div class="title"><span></span><button type="button" class="icon" data-close aria-label="Close">${ic("x")}</button></div>
    <div class="hero" style="margin-top:-40px;padding-right:40px">${thumb(item.product_name)}<div class="grow"><h2>${esc(name)}</h2>${name !== item.product_name ? `<small>${esc(item.product_name)}</small>` : ""}${state ? `<span class="state ${state.tone}" style="white-space:normal">${esc(state.long)}</span>` : ""}</div></div>
    <h3 style="margin-top:0">How much is left?</h3>${levelButtons(item, nearestLevel(item))}
    <dl class="facts"><div><dt>Amount</dt><dd id="detailAmount">${esc(amountLeft(item) || "All of it")}</dd></div>
      ${fact(item.source === "manual" ? "Added" : "Bought", shortDate(item.added_at) + (item.source === "manual" ? "" : ", Instamart"))}${fact("Ordered by", buyer && firstName(buyer))}${fact("You usually buy", habit && `Every ${plural(habit.every, "day")}`)}
      <label>Kept in<input id="detailLocation" maxlength="60" placeholder="Not set" value="${esc(item.storage_location || "")}"></label>
      <label>Expiry date<input id="detailExpiry" type="date" value="${esc(item.expires_on || "")}"></label></dl>
    <div class="stackless"><button class="primary wide" type="button" data-save>Save</button>${state && !state.exact && state.left <= 1 ? '<button class="quiet wide" type="button" data-keep>It’s still good</button>' : ""}<button class="link" type="button" data-buy>${listed(name) ? "On your shopping list" : "Add to shopping list"}</button></div>`;
  openSheet("detailDialog");
}
async function saveDetail() {
  const { item, level, attempt } = detail, name = shortName(item.product_name);
  const location = $("detailLocation").value.trim(), expiry = $("detailExpiry").value || null;
  if (location !== (item.storage_location || "") || expiry !== item.expires_on) must(await client.rpc("update_inventory_batch", { p_batch_id: item.id, p_expires_on: expiry, p_storage_location: location, p_category: item.category }));
  if (level !== null) must(await client.rpc("set_inventory_level", { p_batch_id: item.id, p_left: quantityAt(item, level), p_reason: "Checked", p_idempotency_key: `level:${attempt}:${level}` }));
  $("detailDialog").close();
  if (level === 0 && !listed(name)) toast(`${name} finished`, { label: "Add to shopping list", run: () => act(null, () => addShopping(name)) });
  else toast("Pantry updated");
  await loadPantry();
}
function openItem() { $("itemForm").reset(); openSheet("itemDialog"); }
async function saveItem() {
  await addManual({ name: $("itemName").value, qty: Number($("itemQty").value), unit: $("itemUnit").value, expiry: $("itemExpiry").value || null, location: $("itemLocation").value });
  $("itemDialog").close();
  toast("Added to pantry");
  await loadPantry();
}
const addManual = async item => must(await client.rpc("add_manual_inventory", {
  p_household_id: home, p_product_name: item.name, p_quantity: item.qty, p_unit: item.unit || "item",
  p_category: item.category || null, p_expires_on: item.expiry || null, p_storage_location: item.location || null,
}));

/* ---------- Items saved on this device by earlier versions ---------- */
function localLeftovers() {
  try {
    const state = JSON.parse(localStorage.getItem(LOCAL_KEY)) || {};
    // Ids 1-3 and 11-12 were sample data, not the member's own items.
    const items = (state.items || []).filter(item => item.id > 100), list = (state.shopping || []).filter(item => item.id > 100 && !item.done);
    return { state, items, list, count: items.length + list.length };
  } catch { return { items: [], list: [], count: 0 }; }
}
async function moveLocal() {
  const { state, items, list } = localLeftovers();
  // Each one leaves this device only after it is saved, so a failure halfway never loses or repeats it.
  const forget = (key, id) => { state[key] = state[key].filter(item => item.id !== id); localStorage.setItem(LOCAL_KEY, JSON.stringify(state)); };
  try {
    for (const item of items) { await addManual(item); forget("items", item.id); }
    for (const item of list) { await addShopping(item.name, true); forget("shopping", item.id); }
  } finally { await Promise.all([loadPantry(), loadShopping()]); }
  toast("Moved to your home");
}

/* ---------- Orders ---------- */
const reviewState = order => order.import_reviews[0]?.status || "resolved";
const isRecent = order => Date.now() - new Date(order.delivered_at) < RECENT_DAYS * 864e5;
const isOpen = order => order.order_type === "grocery" && order.status === "delivered" && reviewState(order) === "open";
const toReview = () => orders.filter(order => isOpen(order) && isRecent(order));
function draft(line) {
  if (!drafts.has(line.id)) drafts.set(line.id, { on: !/^flyer\b/i.test(line.product_name), qty: Number(line.ordered_quantity) });
  return drafts.get(line.id);
}
const added = line => line.confidence === "confirmed";

function orderCard(order) {
  const open = isOpen(order), lines = order.order_lines;
  const state = order.status === "cancelled" ? "Cancelled" : order.order_type !== "grocery" || open ? ""
    : reviewState(order) === "dismissed" ? "Not added" : `${lines.filter(added).length} of ${lines.length} added`;
  const rows = lines.map(line => {
    if (!open || added(line)) return `<li><span class="grow">${esc(line.product_name)}${added(line) ? "<small>In your pantry list</small>" : ""}</span><span class="amount">${Number(added(line) ? line.delivered_quantity : line.ordered_quantity)}</span></li>`;
    const { on, qty } = draft(line), max = Number(line.ordered_quantity);
    return `<li><label class="line-label"><input type="checkbox" data-line="${line.id}" ${on ? "checked" : ""}><span class="grow">${esc(line.product_name)}</span></label>${max > 1
      ? `<span class="stepper"><button type="button" data-step="-1" data-for="${line.id}" aria-label="Fewer" ${qty <= 1 ? "disabled" : ""}>−</button><output>${qty}</output><button type="button" data-step="1" data-for="${line.id}" aria-label="More" ${qty >= max ? "disabled" : ""}>+</button></span>`
      : `<span class="amount">${qty}</span>`}</li>`;
  }).join("");
  const count = lines.filter(line => !added(line) && draft(line).on).length;
  const actions = open ? `<div class="actions"><button class="primary" type="button" data-accept="${order.id}" ${count ? "" : "disabled"}>Add ${plural(count, "item")} to pantry</button><button class="quiet" type="button" data-dismiss="${order.id}">Skip this order</button></div>`
    : order.order_type === "grocery" && order.status === "delivered" && lines.some(line => !added(line)) ? `<div class="actions"><button class="quiet" type="button" data-reopen="${order.id}">Review again</button></div>` : "";
  const buyer = members.length > 1 && members.find(member => member.user_id === order.connected_accounts?.user_id);
  const details = [buyer ? firstName(buyer) : "", shortDate(order.delivered_at), plural(lines.length, "item"), rupees(order.total_amount), state].filter(Boolean).join(" · ");
  return `<details class="order" data-order="${order.id}" ${openOrders.has(order.id) ? "open" : ""}><summary><span class="grow"><b>${esc(order.order_type === "grocery" ? "Instamart" : order.merchant_name || "Restaurant")}</b><small>${esc(details)}</small></span></summary><ul class="lines">${rows}</ul>${actions}</details>`;
}
function renderOrders() {
  const review = toReview(), groceries = orders.filter(order => order.order_type === "grocery");
  const older = groceries.filter(order => isOpen(order) && !isRecent(order)), finished = groceries.filter(order => !isOpen(order));
  const meals = orders.filter(order => order.order_type === "restaurant");
  const group = (key, title, list, extra = "") => list.length ? `<details class="group" data-order="${key}" ${openOrders.has(key) ? "open" : ""}><summary><span>${title} (${list.length})</span></summary>${extra}${list.map(orderCard).join("")}</details>` : "";
  const top = review.length ? `<p class="muted">Untick anything that didn’t arrive or doesn’t belong in the pantry.</p>${review.map(orderCard).join("")}`
    : !connected() ? '<div class="empty"><span>Connect Gmail and Hearth will list your Swiggy orders here, item by item.</span><button class="primary" type="button" data-connect>Connect Gmail</button></div>'
    : scanning && !orders.length ? "" : `<div class="empty">${orders.length ? "You’re all caught up. New deliveries will appear here." : "No Swiggy orders found in the last 90 days."}</div>`;
  $("ordersList").innerHTML = top
    + group("older", "Older deliveries", older, '<p class="muted small">Delivered more than two weeks ago, so they may be used up already.</p>')
    + group("finished", "Reviewed", finished) + group("meals", "Restaurant meals", meals, '<p class="muted small">Meals are kept as history and never go into the pantry.</p>');
  $("ordersBadge").textContent = review.length; $("ordersBadge").hidden = !review.length;
  $("checkOrders").hidden = !connected();
  renderPantry();
}
async function acceptOrder(id) {
  const order = orders.find(o => o.id === id);
  const lines = order.order_lines.filter(line => !added(line) && draft(line).on).map(line => ({ line_id: line.id, quantity: draft(line).qty }));
  const count = must(await client.rpc("accept_order_lines", { p_order_id: id, p_lines: lines }));
  openOrders.delete(id);
  await Promise.all([loadPantry(), loadOrders()]);
  toast(`${plural(count, "item")} added`, { label: "Go to Home", run: () => showTab("today") });
}
async function setReview(id, status) {
  const review = orders.find(o => o.id === id).import_reviews[0];
  must(await client.from("import_reviews").update({ status, resolved_at: status === "open" ? null : new Date().toISOString() }).eq("id", review.id));
  openOrders[status === "open" ? "add" : "delete"](id);
  await loadOrders();
}
// quiet: an automatic check. It never sends the member to Google.
async function scan(quiet) {
  if (scanning) return;
  scanning = true; $("checkOrders").disabled = true; $("scanStatus").textContent = "Reading your Swiggy order emails…";
  try {
    const result = await callFunction("gmail-import", { household_id: home });
    localStorage.setItem("hearth_last_scan", String(Date.now()));
    scanning = false;
    await loadOrders();
    const problems = result.unreadable + result.failed;
    $("scanStatus").textContent = (result.imported ? `${plural(result.imported, "new order")} found.` : "No new orders.")
      + (problems ? ` ${plural(problems, "email")} couldn’t be read.` : "");
    if (!openOrders.size && toReview()[0]) { openOrders.add(toReview()[0].id); renderOrders(); }
  } catch (error) {
    $("scanStatus").textContent = "";
    if (error.code === "gmail_token_expired") {
      if (!quiet) return startGoogle(true);
      $("scanStatus").textContent = "Tap “Check for new” to look for recent deliveries.";
    } else if (error.code === "gmail_not_connected") { await loadGmail(); }
    else if (!quiet) throw error;
    else $("scanStatus").textContent = "Couldn’t check your email just now.";
  } finally { scanning = false; $("checkOrders").disabled = false; renderOrders(); }
}

/* ---------- Shopping ---------- */
function renderShopping() {
  $("shoppingList").innerHTML = shopping.map(item => `<li class="row ${item.is_done ? "done" : ""}"><label class="line-label"><input type="checkbox" data-tick="${item.id}" ${item.is_done ? "checked" : ""}>${thumb(item.name)}<span class="grow">${esc(item.name)}</span></label><button class="icon" type="button" data-remove="${item.id}" aria-label="Remove ${esc(item.name)}">${ic("x")}</button></li>`).join("")
    || '<li class="blank">Nothing to buy right now.</li>';
  $("clearDone").hidden = !shopping.some(item => item.is_done);
  renderToday();
}
async function addShopping(name, silent) {
  name = name.trim().slice(0, 200);
  if (!name) return;
  must(await client.from("shopping_items").insert({ household_id: home, name, added_by: user.id }));
  await loadShopping();
  if (!silent) toast("Added to shopping list");
}

/* ---------- Settings, tabs ---------- */
function renderSettings() {
  $("accountEmail").textContent = user?.email || "";
  $("gmailState").textContent = connected() ? `Reading Swiggy orders from ${gmail.account_label}` : "Not connected";
  const me = members.find(member => member.user_id === user?.id);
  $("invite").hidden = !["owner", "admin"].includes(me?.role);
  $("members").innerHTML = members.map(member => {
    const mine = member === me, button = members.length < 2 ? "" : mine ? "Leave" : me?.role === "owner" ? "Remove" : "";
    return `<li class="row"><span class="grow">${esc(member.name)}${mine ? " (you)" : ""}</span>${button ? `<button class="quiet" type="button" data-member="${member.user_id}" aria-label="${button} ${esc(member.name)}">${button}</button>` : ""}</li>`;
  }).join("");
  $("gmailDisconnect").hidden = !connected();
  $("gmailButton").textContent = connected() ? "Reconnect" : "Connect";
}
/* ---------- Sharing a home ---------- */
const INVITE = "hearth_invite";
const firstName = member => member.name.split(" ")[0];
function ask(title, text, yes, no) {
  $("askTitle").textContent = title; $("askText").textContent = text; $("askYes").textContent = yes; $("askNo").textContent = no;
  $("askDialog").showModal();
  return new Promise(resolve => {
    const answer = value => { $("askDialog").onclose = null; $("askDialog").close(); resolve(value); };
    $("askYes").onclick = () => answer(true);
    $("askNo").onclick = () => answer(false);
    $("askDialog").onclose = () => answer(false);
  });
}
// Keeps the invite across Google sign-in and takes it out of the address bar.
function rememberInvite() {
  const token = /^#join=([0-9a-f]{64})$/.exec(location.hash)?.[1];
  if (!token) return;
  localStorage.setItem(INVITE, token);
  history.replaceState({}, "", location.pathname);
}
async function answerInvite() {
  const token = localStorage.getItem(INVITE);
  if (!token) return "";
  const invite = must(await client.rpc("preview_invite", { raw_token: token }))[0];
  localStorage.removeItem(INVITE);
  if (!invite) return "This invite link has expired or was already used. Ask for a new one.";
  if (invite.already_member) return "";
  $("loading").hidden = true;
  const yes = await ask(`Join ${invite.invited_by}’s home?`, "You’ll share one pantry, shopping list, recipes and order history. Everyone in the home sees each other’s Swiggy orders, including past ones. Anything you already have in Hearth comes with you.", "Join this home", "Not now");
  $("loading").hidden = false;
  if (!yes) return "";
  const { error } = await client.rpc("join_household", { raw_token: token });
  return error ? error.message : "";
}
async function openInvite() {
  const token = must(await client.rpc("create_household_invite", { target_household: home, validity: "2 days" }));
  $("inviteLink").value = location.origin + location.pathname + "#join=" + token;
  $("shareInvite").hidden = !navigator.share;
  $("inviteDialog").showModal();
}
async function removeMember(id) {
  const member = members.find(entry => entry.user_id === id), me = id === user.id;
  const yes = me ? await ask("Leave this home?", "The pantry, recipes and shopping list stay with the others. Your imported orders leave this home, and you start with an empty one. Connect Gmail again to bring your orders back.", "Leave home", "Stay")
    : await ask(`Remove ${member.name}?`, "They lose access to this home. Their imported orders are removed from it. The pantry, recipes and shopping list stay.", "Remove", "Cancel");
  if (!yes) return;
  must(await client.rpc("remove_member", { p_household: home, p_user: id }));
  if (me) { localStorage.removeItem("hearth_last_scan"); sessionStorage.removeItem("hearth_tab"); return location.reload(); }
  await loadAll();
  toast(`${firstName(member)} removed`);
}

const GOOGLE_LEFTOVER = "Google didn’t confirm the disconnection. Also remove Hearth at myaccount.google.com/connections.";
async function disconnectGmail() {
  const result = await callFunction("account", { action: "disconnect_gmail" });
  localStorage.removeItem("hearth_gmail_granted"); localStorage.removeItem("hearth_last_scan");
  $("scanStatus").textContent = "";
  await loadGmail(); renderOrders();
  if (result.revoked) toast("Gmail disconnected"); else notice("Gmail is disconnected from Hearth. " + GOOGLE_LEFTOVER);
}
async function deleteData() {
  let result;
  try { result = await callFunction("account", { action: "delete_data" }); } finally { $("deleteDialog").close(); }
  for (const key of ["hearth_gmail_granted", "hearth_last_scan", "hearth_snooze", LOCAL_KEY]) localStorage.removeItem(key);
  sessionStorage.clear();
  await client.auth.signOut({ scope: "local" }).catch(() => {});
  await onSession(null);
  notice("Your data has been deleted." + (result.revoked ? "" : " " + GOOGLE_LEFTOVER));
}
function showTab(name) {
  sessionStorage.setItem("hearth_tab", name);
  for (const tab of document.querySelectorAll(".tab")) tab.hidden = tab.id !== name;
  for (const button of $("tabs").children) button.dataset.tab === (["orders", "settings"].includes(name) ? "today" : name) ? button.setAttribute("aria-current", "page") : button.removeAttribute("aria-current");
  scrollTo(0, 0);
}
function showSignedOut() {
  $("loading").hidden = true; $("tabs").hidden = true; $("welcome").hidden = false;
  $("invited").hidden = !localStorage.getItem(INVITE);
  for (const tab of document.querySelectorAll(".tab")) tab.hidden = true;
}

/* ---------- Google sign-in and Gmail permission (one step) ---------- */
async function startGoogle(withGmail) {
  const options = { redirectTo: location.origin + location.pathname };
  if (withGmail) {
    sessionStorage.setItem(PENDING, "1");
    // Google hands out a long-lived grant only with "consent"; after the first time, skip that screen.
    options.scopes = GMAIL_SCOPE;
    options.queryParams = { access_type: "offline", include_granted_scopes: "true", ...(localStorage.getItem("hearth_gmail_granted") ? {} : { prompt: "consent" }) };
  } else sessionStorage.removeItem(PENDING);
  const { error } = await client.auth.signInWithOAuth({ provider: "google", options });
  if (error) { sessionStorage.removeItem(PENDING); throw error; }
}
async function finishGmail(session) {
  if (sessionStorage.getItem(PENDING) !== "1") return false;
  sessionStorage.removeItem(PENDING);
  showTab("orders");
  $("scanStatus").textContent = "Connecting Gmail…";
  try {
    if (!session.provider_token) throw new Error("Google didn’t return access to Gmail. Try connecting again.");
    await callFunction("gmail-connect", { household_id: home, access_token: session.provider_token, refresh_token: session.provider_refresh_token, expires_in: 3600 });
    localStorage.setItem("hearth_gmail_granted", "1");
    await loadGmail();
    return true;
  } catch (error) {
    $("scanStatus").textContent = "";
    localStorage.removeItem("hearth_gmail_granted");
    notice(error.code === "gmail_read_access_not_confirmed" ? "You’re signed in, but Gmail wasn’t connected. On Google’s screen, tick the box that lets Hearth read your email." : "Gmail wasn’t connected: " + error.message);
    return false;
  }
}

/* ---------- Session ---------- */
// Supabase reports the same sign-in more than once. Handle them one at a time and ignore repeats.
let queue = Promise.resolve();
const onSession = session => queue = queue.then(() => applySession(session)).catch(error => {
  user = home = null;
  $("loading").hidden = true;
  notice("Your home couldn’t be loaded. Check your connection and refresh. (" + error.message + ")");
});
async function applySession(session) {
  if (!session) {
    user = home = gmail = null; members = []; pantry = []; orders = []; shopping = []; recipes = []; cooked = []; drafts.clear(); openOrders.clear();
    return showSignedOut();
  }
  if (user?.id === session.user.id) return;
  user = session.user;
  $("welcome").hidden = true; $("loading").hidden = false;
  const inviteProblem = await answerInvite();
  home = must(await client.rpc("ensure_household"));
  await loadGmail();
  await loadAll();
  $("loading").hidden = true; $("tabs").hidden = false;
  const saved = sessionStorage.getItem("hearth_tab");
  showTab(["today", "pantry", "recipes", "orders", "shopping", "settings"].includes(saved) ? saved : "today");
  if (inviteProblem) notice(inviteProblem);
  const justConnected = await finishGmail(session);
  const stale = Date.now() - Number(localStorage.getItem("hearth_last_scan") || 0) > 30 * 60000;
  if (justConnected || (connected() && stale)) scan(!justConnected).catch(error => notice(error.message));
}

/* ---------- Events ---------- */
const onClick = (id, handler) => $(id).addEventListener("click", event => act(event.currentTarget, () => handler(event)));
function delegate(id, type, handlers) {
  $(id).addEventListener(type, event => {
    for (const [name, handler] of Object.entries(handlers)) {
      const target = event.target.closest(`[data-${name}]`);
      if (target) return act(type === "click" ? target : null, () => handler(target));
    }
  });
}
const orderLine = id => orders.flatMap(order => order.order_lines).find(line => line.id === id);
const pantryItem = id => pantry.find(item => item.id === id);

function wire() {
  onClick("signInGmail", () => startGoogle(true));
  onClick("signInOnly", () => startGoogle(false));
  onClick("signOut", async () => { const { error } = await client.auth.signOut({ scope: "local" }); if (error) throw error; localStorage.removeItem("hearth_last_scan"); sessionStorage.removeItem("hearth_tab"); });
  onClick("gmailButton", () => startGoogle(true));
  onClick("invite", openInvite);
  onClick("shareInvite", () => navigator.share({ title: "Hearth", text: "Join our home on Hearth", url: $("inviteLink").value }).catch(error => { if (error.name !== "AbortError") throw error; }));
  onClick("copyInvite", async () => {
    try { await navigator.clipboard.writeText($("inviteLink").value); $("copyInvite").textContent = "Copied"; setTimeout(() => $("copyInvite").textContent = "Copy link", 2000); }
    catch { $("inviteLink").select(); }
  });
  onClick("closeInvite", () => $("inviteDialog").close());
  delegate("members", "click", { member: button => removeMember(button.dataset.member) });
  addEventListener("hashchange", () => { if (location.hash.startsWith("#join=")) location.reload(); });
  onClick("gmailDisconnect", disconnectGmail);
  onClick("deleteData", () => $("deleteDialog").showModal());
  onClick("cancelDelete", () => $("deleteDialog").close());
  $("deleteForm").addEventListener("submit", event => { event.preventDefault(); act($("confirmDelete"), deleteData); });
  onClick("checkOrders", () => scan(false));
  onClick("addItem", () => openItem());
  onClick("openSettings", () => showTab("settings"));
  const prompts = { go: button => showTab(button.dataset.go), connect: () => startGoogle(true) };
  delegate("todayPrompt", "click", prompts);
  delegate("todayBody", "click", {
    go: prompts.go,
    item: button => openDetail(button.dataset.item),
    meal: button => openMeal(button.dataset.meal),
    have: button => snooze("buy:" + button.dataset.have, Number(button.dataset.days)),
    buy: button => addShopping(button.dataset.buy),
  });
  onClick("logMeal", askMeal);
  onClick("openOrders", () => showTab("orders"));
  onClick("addRecipe", () => openRecipeForm());
  onClick("deleteRecipe", deleteRecipe);
  for (const button of document.querySelectorAll("[data-back]")) button.addEventListener("click", () => showTab("today"));
  for (const sheet of document.querySelectorAll("dialog")) sheet.addEventListener("click", event => {
    if (event.target.closest("[data-close]")) return sheet.close();
    // Tapping the dimmed page closes a sheet, unless it is a form or a question.
    const box = sheet.getBoundingClientRect(), outside = event.clientY < box.top || event.clientX < box.left || event.clientX > box.right || event.clientY > box.bottom;
    if (event.target === sheet && outside && ["addDialog", "detailDialog"].includes(sheet.id)) sheet.close();
  });
  delegate("addMenu", "click", { new: button => pickAdd(button.dataset.new) });
  delegate("recipeList", "click", { meal: button => openMeal(button.dataset.meal), "new-recipe": () => openRecipeForm() });
  $("recipeSearch").addEventListener("input", renderRecipes);
  $("recipeForm").addEventListener("submit", event => { event.preventDefault(); act(event.submitter, saveRecipe); });
  delegate("mealBody", "click", {
    missing: addMissing, cooked: askLevels, done: finishMeal,
    pick: button => { const id = button.dataset.pick; openMeal(id); askLevels(); },
    level: button => { meal.levels.set(button.dataset.of, pressLevel(button)); },
    "edit-recipe": () => { $("mealDialog").close(); openRecipeForm(recipes.find(recipe => recipe.id === meal.id)); },
  });
  delegate("detailBody", "click", {
    level: button => { detail.level = pressLevel(button); $("detailAmount").textContent = amountLeft(detail.item, quantityAt(detail.item, detail.level)) || "All of it"; },
    save: saveDetail,
    keep: () => { snooze("use:" + detail.item.id, 3); $("detailDialog").close(); },
    buy: async () => { const name = shortName(detail.item.product_name); if (!listed(name)) await addShopping(name, true); $("detailDialog").close(); toast("On your shopping list"); },
  });
  onClick("clearDone", async () => { must(await client.from("shopping_items").delete().eq("household_id", home).eq("is_done", true)); await loadShopping(); });
  $("search").addEventListener("input", renderPantry);
  $("itemForm").addEventListener("submit", event => { event.preventDefault(); act(event.submitter, saveItem); });
  $("shoppingForm").addEventListener("submit", event => { event.preventDefault(); act(event.submitter, async () => { await addShopping($("shoppingName").value, true); $("shoppingName").value = ""; }); });
  delegate("tabs", "click", { tab: button => showTab(button.dataset.tab), add: openAdd });
  delegate("filters", "click", { filter: button => { filter = button.dataset.filter; renderPantry(); } });
  delegate("pantryPrompt", "click", { ...prompts, "move-local": moveLocal });
  delegate("pantryList", "click", { item: button => openDetail(button.dataset.item) });
  delegate("ordersList", "click", {
    connect: () => startGoogle(true),
    accept: button => acceptOrder(button.dataset.accept),
    dismiss: button => setReview(button.dataset.dismiss, "dismissed"),
    reopen: button => setReview(button.dataset.reopen, "open"),
    step: button => { draft(orderLine(button.dataset.for)).qty += Number(button.dataset.step); renderOrders(); },
  });
  delegate("ordersList", "change", { line: box => { draft(orderLine(box.dataset.line)).on = box.checked; renderOrders(); } });
  $("ordersList").addEventListener("toggle", event => { const key = event.target.dataset?.order; if (key && event.target.isConnected) openOrders[event.target.open ? "add" : "delete"](key); }, true);
  delegate("shoppingList", "change", { tick: async box => { must(await client.from("shopping_items").update({ is_done: box.checked }).eq("id", box.dataset.tick)); await loadShopping(); } });
  delegate("shoppingList", "click", { remove: async button => { must(await client.from("shopping_items").delete().eq("id", button.dataset.remove)); await loadShopping(); } });
  // Pick up changes made by others in the household when the app comes back into view.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && home && !scanning && !$("tabs").hidden) loadAll().catch(() => {}); });

  let installPrompt;
  addEventListener("beforeinstallprompt", event => { event.preventDefault(); installPrompt = event; $("installRow").hidden = false; });
  $("install").addEventListener("click", async () => { installPrompt?.prompt(); await installPrompt?.userChoice; $("installRow").hidden = true; });
}

async function start() {
  if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
  wire();
  if (!window.supabase?.createClient) { $("loading").hidden = true; return notice("Hearth couldn’t load. Check your internet connection and refresh."); }
  rememberInvite();
  // Read a failed Google return before Supabase processes the address, so it can be shown.
  const params = new URLSearchParams(location.hash.slice(1) || location.search);
  const failed = params.get("error_description") || params.get("error");
  client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  client.auth.onAuthStateChange((event, session) => { if (event !== "INITIAL_SESSION") setTimeout(() => onSession(session), 0); });
  const { data: { session } } = await client.auth.getSession();
  if (failed) { sessionStorage.removeItem(PENDING); history.replaceState({}, "", location.pathname); }
  await onSession(session);
  if (failed) notice("Google sign-in didn’t finish: " + failed);
}
start();
