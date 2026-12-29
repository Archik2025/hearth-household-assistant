// Hearth. Household data lives in Supabase; row-level security there is the authorization boundary.
const SUPABASE_URL = "https://wvxgjkwqrjqbzdrojqoa.supabase.co";
const SUPABASE_KEY = "sb_publishable_lcJk3K_rlrHl5aA4qYR6GA_vcKcKgco"; // Public browser key.
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const LOCAL_KEY = "hearth-local-v2"; // Pantry kept on this device by earlier versions.
const PENDING = "hearth_gmail_connect_pending";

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
let meal = null, detail = null, editingRecipe = null;
const openParts = new Set(); // Folded pantry sections the member opened.
const picked = new Set(); // Pantry ids chosen on the screen or sheet that is open.
const { identify, keyOf, section, shortName, plainName, amountLeft, LEVELS, nearestLevel, daysLeft, suggestMeals, matchAll, ownRecipe, habits, outlook, firstLook, spoken, LABELS, RECIPES } = window.HearthKitchen;
let view = outlook([], [], []); // What is probably at home, running low and finished. Refreshed before every render.
let status = ""; // What the email check is doing or found.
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
  throw Object.assign(new Error(detail?.detail || detail?.error || error.message), { code: detail?.error, renew: detail?.renew });
}

/* ---------- Loading ---------- */
async function loadPantry() {
  pantry = must(await client.from("pantry_items").select("*").eq("household_id", home).order("added_at", { ascending: false }));
  renderPantry();
}
async function loadOrders() {
  // Rows without an order id are leftovers of the first importer, which also picked up newsletters.
  orders = must(await client.from("imported_orders")
    .select("id,order_type,status,merchant_name,total_amount,delivered_at,created_at,order_lines(id,product_name,ordered_quantity,delivered_quantity,unit_price,confidence,provider_line_id),connected_accounts(user_id)")
    .eq("household_id", home).not("provider_order_id", "is", null).order("delivered_at", { ascending: false }).limit(200));
  for (const order of orders) order.order_lines.sort((a, b) => a.provider_line_id - b.provider_line_id);
  renderOrders();
}
async function loadShopping() {
  shopping = must(await client.from("shopping_items").select("id,name,is_done").eq("household_id", home).order("created_at"));
  renderShopping();
}
async function loadGmail() {
  gmail = must(await client.from("connected_accounts").select("account_label,status,checked_at").eq("household_id", home).eq("user_id", user.id).eq("provider", "gmail").maybeSingle());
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

/* ---------- Picking: tap pictures, then one button for all of them ---------- */
// Two packs of the same thing are one picture.
function gather(items) {
  const groups = new Map();
  for (const item of items) { const name = shortName(item.product_name); groups.set(name, [...(groups.get(name) || []), item]); }
  return [...groups].map(([name, same]) => ({ name, items: same, ids: same.map(item => item.id).join(" ") }));
}
const picture = ({ name, items, ids }, note) => `<button class="pick" type="button" data-choose="${ids}" aria-pressed="${items.every(item => picked.has(item.id))}">${thumb(items[0].product_name)}<b>${esc(plainName(name))}</b>${note ? `<small class="${note.tone}">${esc(note.short)}</small>` : ""}</button>`;
const pictures = (items, note = () => null) => `<div class="grid">${gather(items).map(group => picture(group, note(group.items[0]))).join("")}</div>`;
function choose(button) {
  const ids = button.dataset.choose.split(" "), on = !picked.has(ids[0]);
  for (const id of ids) on ? picked.add(id) : picked.delete(id);
  for (const same of document.querySelectorAll("[data-choose]")) if (same.dataset.choose === button.dataset.choose) same.setAttribute("aria-pressed", String(on));
}
const pickedItems = () => pantry.filter(item => picked.has(item.id));
const usedUpLabel = none => { const count = gather(pickedItems()).length; return count ? `Done, ${count} used up` : none; };
async function setLeft(items, left, reason) {
  const attempt = crypto.randomUUID();
  await Promise.all(items.map(async item => must(await client.rpc("set_inventory_level", { p_batch_id: item.id, p_left: left(item), p_reason: reason, p_idempotency_key: `pick:${attempt}:${item.id}` }))));
}
async function useUp(items, buyMore) {
  const groups = gather(items), names = buyMore ? groups.map(group => group.name).filter(name => !listed(name)) : [];
  try {
    await setLeft(items, () => 0, "Finished");
    for (const name of names) await addShopping(name, true);
  } finally { await loadPantry(); }
  picked.clear(); renderPantry();
  const what = groups.length === 1 ? groups[0].name : plural(groups.length, "item");
  toast(`${what} used up${names.length ? ", added to your list" : ""}`, { label: "Undo", run: () => act(null, async () => {
    await setLeft(items, item => Number(item.quantity), "Undo");
    const rows = shopping.filter(row => !row.is_done && names.includes(row.name)).map(row => row.id);
    if (rows.length) must(await client.from("shopping_items").delete().in("id", rows));
    await Promise.all([loadPantry(), loadShopping()]);
  }) });
}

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
const cookable = () => suggestMeals(view.here, new Date(), kept, recipes);
function mealNote(found) {
  const time = found.minutes ? `${found.minutes} min` : "";
  const need = !found.needs.length ? (found.own ? "Your recipe" : "") : found.missing.length ? `needs ${found.missing.slice(0, 3).map(key => LABELS[key].toLowerCase()).join(", ")}${found.missing.length > 3 ? " and more" : ""}` : found.ready ? "you have what you need" : "";
  const text = [time, need].filter(Boolean).join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
const mealRow = found => `<button class="row" type="button" data-meal="${esc(found.id || found.name)}">${recipeThumb(found)}<span class="grow"><b>${esc(found.name)}</b><small>${esc(mealNote(found))}</small></span>${ic("chevron-right")}</button>`;
// One check, not a queue of questions: everything Hearth is unsure about, at most every three days.
function doubts() {
  if (Date.now() - (Number(localStorage.getItem("hearth_asked")) || 0) < 3 * 864e5) return [];
  const past = view.use.filter(row => !row.exact && row.left <= 0 && !kept(row.item)).map(row => row.item);
  const names = new Set(gather([...view.ask, ...past]).slice(0, 8).map(group => group.name));
  return view.here.filter(item => names.has(shortName(item.product_name)) && !view.guesses.get(item).sure);
}
async function finishCheck() {
  const all = doubts(), gone = all.filter(item => picked.has(item.id)), still = all.filter(item => !picked.has(item.id));
  await setLeft(still, item => Number(item.quantity), "Still have it");
  for (const item of still) snooze("use:" + item.id, 3);
  if (gone.length) await useUp(gone); else { await loadPantry(); toast("Thanks, all noted"); }
  localStorage.setItem("hearth_asked", String(Date.now()));
  renderToday();
}
// Deliveries that went into the pantry in the last day, so a mistake can be put right while it is fresh.
const justAdded = () => orders.filter(order => order.order_type === "grocery" && order.status === "delivered" && Date.now() - new Date(order.delivered_at) < 2 * 864e5 && !snoozed("seen:" + order.id) && order.order_lines.some(added));
function promptCards() {
  const cards = [], first = localStorage.getItem("hearth_first_look");
  if (scanning && !orders.length) return `<div class="empty"><b>Reading your Swiggy order emails…</b><span class="muted">This takes up to a minute, only the first time.</span></div>`;
  if (first && orders.length) {
    const line = firstLook(orders, pantry, shopping), due = view.buy.slice(0, 3);
    if (line) cards.push(`<div class="empty look"><h2>${esc(line)}</h2><span class="muted">Worked out from your last ${plural(orders.length, "order")}.</span>${due.length ? `<button class="primary" type="button" data-buy-all>Add ${esc(due.map(row => spoken(row.name)).join(", "))} to my list</button>` : ""}<button class="${due.length ? "link" : "quiet"}" type="button" data-seen-look>${due.length ? "Not now" : "Got it"}</button></div>`);
  }
  if (!pantry.length && !orders.length) return `<div class="empty"><span>${connected() ? "No Instamart deliveries found yet. New ones appear here by themselves." : "Connect Gmail once. Hearth reads your Instamart delivery emails and tells you what to buy and what to use up."}</span>${connected() ? '<button class="quiet" type="button" data-scan>Check again</button>' : '<button class="primary" type="button" data-connect>Connect Gmail</button>'}</div>`;
  const unsure = first ? [] : doubts();
  if (unsure.length) cards.push(`<div class="card check"><h2>Anything used up?</h2><p class="muted small">Tap what’s gone. Hearth keeps the rest.</p>${pictures(unsure)}<button class="quiet wide" type="button" data-check-done>${usedUpLabel("All still here")}</button></div>`);
  const fresh = first ? [] : justAdded();
  if (fresh.length) { const count = fresh.flatMap(order => order.order_lines).filter(added).length;
    cards.push(`<div class="card"><button class="row" type="button" data-fix><span class="thumb">${ic("receipt")}</span><span class="grow"><b>${plural(count, "new item")} added</b><small>Tap if something’s missing</small></span>${ic("chevron-right")}</button></div>`); }
  if (!first && pantry.length && canMessage() && Notification.permission === "default" && !localStorage.getItem("hearth_weekly_asked")) cards.push(`<div class="card"><div class="row"><span class="thumb">${ic("bell")}</span><span class="grow"><b>One message a week?</b><small>What to use up and what to buy, on Saturdays</small></span><button class="icon" type="button" data-weekly-no aria-label="No weekly message">${ic("x")}</button><button class="add" type="button" data-weekly>Yes</button></div></div>`);
  if (stale()) cards.push(`<div class="card"><button class="row" type="button" data-connect><span class="thumb">${ic("receipt")}</span><span class="grow"><b>Reconnect Gmail</b><small>Google’s permission ran out, so new deliveries aren’t coming in</small></span>${ic("chevron-right")}</button></div>`);
  return cards.join("");
}
function think() { view = outlook(orders, pantry, shopping); }
function renderToday() {
  think();
  const unsure = new Set(localStorage.getItem("hearth_first_look") ? [] : doubts());
  const first = view.use.filter(row => !unsure.has(row.item) && (row.exact || !kept(row.item))).slice(0, 4);
  const meals = cookable().filter(found => !found.missing.length).slice(0, 2), almost = meals.length ? [] : cookable().slice(0, 2);
  const buy = view.buy.filter(row => !unsure.has(row.item)).slice(0, 8);
  $("todayPrompt").innerHTML = promptCards();
  $("todayBody").innerHTML = (first.length ? head("Use soon", '<button class="link" type="button" data-go="pantry">See pantry</button>') + `<div class="grid">${first.map(({ item }) => {
      const state = freshness(item);
      return `<button class="pick" type="button" data-item="${item.id}">${thumb(item.product_name)}<b>${esc(plainName(item.product_name))}</b><small class="${state.tone}">${esc(state.short.replace("About ", "~"))}</small></button>`;
    }).join("")}</div>` : "")
    + (buy.length ? head("Time to buy", buy.length > 1 ? '<button class="link" type="button" data-buy-these>Add all</button>' : "") + `<div class="grid buy">${buy.map(row => `<button class="pick" type="button" data-buy="${esc(row.name)}" aria-label="Add ${esc(row.name)} to the shopping list">${thumb(row.name)}<b>${esc(plainName(row.name))}</b>${ic("plus")}</button>`).join("")}</div>` : "")
    + (pantry.length && !first.length && !buy.length && !unsure.size ? '<div class="empty"><b>Nothing to buy or use up today.</b></div>' : "")
    + (view.here.length || recipes.length ? head(almost.length ? "Almost there" : "Ideas for tonight", '<button class="link" type="button" data-go="recipes">All recipes</button>') + (meals.length || almost.length ? card([...meals, ...almost].map(mealRow)) : '<p class="card blank">Nothing matches what you have right now.</p>') : "");
  $("openSettings").innerHTML = (members.length ? members : [{ name: user?.email || "?" }]).slice(0, 3).map(member => `<span>${esc(member.name.trim().charAt(0).toUpperCase())}</span>`).join("");
  renderRecipes();
}
async function buyThese() {
  const names = [...document.querySelectorAll("#todayBody [data-buy]")].map(button => button.dataset.buy);
  for (const name of names) await addShopping(name, true);
  toast(`${plural(names.length, "item")} added to your list`);
}
async function takeFirstLook(add) {
  if (add) for (const row of view.buy.slice(0, 3)) await addShopping(row.name, true);
  localStorage.removeItem("hearth_first_look");
  for (const order of justAdded()) snooze("seen:" + order.id, 3);
  renderToday();
  if (add) toast("Added to shopping list");
}

/* ---------- Recipes and cooking ---------- */
const everyRecipe = () => matchAll([...recipes, ...RECIPES], view.here, new Date(), kept);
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
  // The steps name optional ingredients too. Say which of those aren't at home, so nobody goes looking for them.
  const used = new Set(found.uses.map(item => identify(item.product_name).key)), steps = found.steps.join(" ").toLowerCase();
  const skip = found.own ? [] : found.extras.filter(key => !used.has(key)).map(key => LABELS[key].toLowerCase()).filter(name => steps.includes(name));
  $("mealBody").innerHTML = `${sheetTitle(found.name)}<p class="muted">${esc(mealNote(found))}</p>
    ${found.source_url ? `<p style="margin-top:10px"><a href="${esc(found.source_url)}" target="_blank" rel="noopener noreferrer">Open the original recipe</a></p>` : ""}
    ${lines.length ? `<h3>Ingredients</h3><ul class="have">${lines.join("")}</ul>${found.own ? "" : `<p class="muted small">Plus oil, salt and everyday spices.${skip.length ? ` You can leave out: ${esc(skip.join(", "))}.` : ""}</p>`}` : ""}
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
    meal = { name, attempt: crypto.randomUUID(), uses: view.here.filter(item => words.includes(identify(item.product_name).key)) };
    askUsed();
  };
  show(); openSheet("mealDialog"); $("dish").focus();
}
const levelButtons = (item, chosen) => `<div class="levels" role="group" aria-label="How much ${esc(shortName(item.product_name))} is left">${LEVELS.map(([label, share]) => `<button type="button" data-level="${share}" data-of="${item.id}" aria-pressed="${share === chosen}">${label}</button>`).join("")}</div>`;
function askUsed() {
  picked.clear();
  const food = view.here.filter(item => ["produce", "fridge", "basics", "other"].includes(section(item.product_name)));
  const others = food.filter(item => !meal.uses.some(used => used.id === item.id));
  $("mealBody").innerHTML = `${sheetTitle("Used anything up?")}<p class="muted">Tap what’s gone after making ${esc(meal.name)}.</p>${meal.uses.length ? pictures(meal.uses) : ""}
    ${others.length ? `<details class="group" ${meal.uses.length ? "" : "open"}><summary><span>${meal.uses.length ? "Something else" : "From your pantry"}</span></summary>${pictures(others)}</details>` : ""}
    <div class="stackless"><button class="primary wide" type="button" data-done>${usedUpLabel("Nothing used up")}</button></div>`;
  openSheet("mealDialog");
}
function pressLevel(button) {
  for (const other of button.parentElement.children) other.setAttribute("aria-pressed", String(other === button));
  return Number(button.dataset.level);
}
const quantityAt = (item, level) => Math.round(Number(item.quantity_received) * level * 1000) / 1000;
async function finishMeal() {
  const levels = pickedItems().map(item => ({ batch_id: item.id, left: 0 }));
  // The id belongs to this meal, so tapping again after a dropped connection never counts twice.
  must(await client.rpc("log_meal", { p_id: meal.attempt, p_household: home, p_name: meal.name, p_recipe: meal.own ? meal.id : null, p_levels: levels }));
  picked.clear(); $("mealDialog").close();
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
/* ---------- Pantry ---------- */
function renderPantry() {
  think();
  const query = $("search").value.trim().toLowerCase();
  $("pantryTools").hidden = !pantry.length;
  $("search").placeholder = `Search ${plural(view.here.length, "item")}`;
  const note = item => {
    const guess = view.guesses.get(item), fresh = freshness(item);
    if (guess.state === "low" && !(fresh?.left <= 1)) return { short: guess.sure ? "Low" : "Maybe low", tone: "soon" };
    return fresh && fresh.left <= 3 ? { short: fresh.exact ? fresh.short : "Use soon", tone: fresh.left <= 1 ? "now" : "soon" } : null;
  };
  const hit = item => !query || `${item.product_name} ${shortName(item.product_name)}`.toLowerCase().includes(query);
  const rank = item => freshness(item)?.left ?? 999;
  const parts = SECTIONS.map(([key, title]) => ({ key, title, items: view.here.filter(item => section(item.product_name) === key && hit(item)).sort((a, b) => rank(a) - rank(b)) })).filter(part => part.items.length);
  // What spoils comes first. The rest changes slowly, so it stays folded until asked for.
  $("pantryList").innerHTML = parts.map(({ key, title, items }) => ["produce", "fridge"].includes(key) || query ? head(title) + pictures(items, note)
    : `<details class="group" data-part="${key}" ${openParts.has(key) ? "open" : ""}><summary><span>${title} (${gather(items).length})</span></summary>${pictures(items, note)}</details>`).join("");
  const gone = gather(view.gone.filter(hit).sort((a, b) => b.added_at.localeCompare(a.added_at)));
  if (gone.length) $("pantryList").innerHTML += `<details class="group" data-part="gone" ${openParts.has("gone") || query ? "open" : ""}><summary><span>Probably finished (${gone.length})</span></summary><p class="muted small under">Hearth’s guess. Tap one you still have.${gone.length > 24 ? " Search to find older ones." : ""}</p><div class="grid">${gone.slice(0, 24).map(({ name, items }) => `<button class="pick" type="button" data-return="${items[0].id}">${thumb(items[0].product_name)}<b>${esc(plainName(name))}</b></button>`).join("")}</div></details>`;
  if (!parts.length && !gone.length && query) $("pantryList").innerHTML = '<p class="blank">Nothing matches that search.</p>';
  renderBar();

  const local = localLeftovers();
  let prompt = "";
  if (!pantry.length) prompt = connected()
    ? '<div class="empty"><span>Your pantry is empty. Your next Instamart delivery appears here by itself.</span></div>'
    : '<div class="empty"><span>Your pantry is empty. Connect Gmail and your Instamart deliveries appear here by themselves.</span><button class="primary" type="button" data-connect>Connect Gmail</button></div>';
  if (local.count) prompt += `<div class="prompt"><span>${plural(local.count, "item")} from an earlier version ${local.count === 1 ? "is" : "are"} saved only on this device.</span><button class="quiet" type="button" data-move-local>Move to your home</button></div>`;
  if (view.here.length && !local.count) prompt = '<p class="muted" style="margin-bottom:10px">Tap anything that’s used up.</p>';
  $("pantryPrompt").innerHTML = prompt;
  renderToday();
}
// Appears once something is chosen, right above the main buttons.
function renderBar() {
  const groups = gather(pickedItems()), one = groups.length === 1;
  $("pickBar").hidden = !groups.length || $("pantry").hidden;
  $("pickCount").textContent = one ? groups[0].name : plural(groups.length, "item");
  $("pickMore").hidden = !one;
}
async function bringBack(id) {
  const item = pantryItem(id);
  await setLeft([item], row => Number(row.quantity), "Still have it");
  await loadPantry();
  toast(`${shortName(item.product_name)} is back in your pantry`);
}
function openDetail(id) {
  const item = pantryItem(id);
  if (!item) return;
  detail = { item, level: null, attempt: crypto.randomUUID() };
  const guess = view.guesses.get(item), state = guess.state === "gone" ? null : freshness(item), name = shortName(item.product_name);
  const order = orders.find(entry => entry.order_lines.some(line => line.id === item.order_line_id));
  const buyer = members.length > 1 && order && members.find(member => member.user_id === order.connected_accounts?.user_id);
  const habit = habits(orders).get(keyOf(item.product_name));
  const fact = (label, value) => value ? `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>` : "";
  $("detailBody").innerHTML = `<div class="title"><span></span><button type="button" class="icon" data-close aria-label="Close">${ic("x")}</button></div>
    <div class="hero" style="margin-top:-40px;padding-right:40px">${thumb(item.product_name)}<div class="grow"><h2>${esc(name)}</h2>${name !== item.product_name ? `<small>${esc(item.product_name)}</small>` : ""}${state ? `<span class="state ${state.tone}" style="white-space:normal">${esc(state.long)}</span>` : ""}</div></div>
    ${guess.sure || guess.state === "have" ? "" : `<p class="muted" style="margin-bottom:14px">Probably ${guess.state === "gone" ? "finished" : "running low"}, going by ${guess.habit ? "how often you buy it" : "when you bought it"}. </p>`}<h3 style="margin-top:0">How much is left?</h3>${levelButtons(item, guess.sure || guess.used <= 0.4 ? nearestLevel(item) : null)}
    <details class="group"><summary><span>More about this</span></summary><dl class="facts"><div><dt>${guess.used <= 0.4 ? "Amount" : "You had"}</dt><dd id="detailAmount">${esc(amountLeft(item) || "All of it")}</dd></div>
      ${fact(item.source === "manual" ? "Added" : "Bought", shortDate(item.added_at) + (item.source === "manual" ? "" : ", Instamart"))}${fact("Ordered by", buyer && firstName(buyer))}${fact("You usually buy", habit && `Every ${plural(habit.every, "day")}`)}
      <label>Kept in<input id="detailLocation" maxlength="60" placeholder="Not set" value="${esc(item.storage_location || "")}"></label>
      <label>Expiry date<input id="detailExpiry" type="date" value="${esc(item.expires_on || "")}"></label></dl><button class="quiet wide" type="button" data-save>Save</button></details>
    <div class="stackless">${state && !state.exact && state.left <= 1 ? '<button class="quiet wide" type="button" data-keep>It’s still good</button>' : ""}<button class="link" type="button" data-buy>${listed(name) ? "On your shopping list" : "Add to shopping list"}</button></div>`;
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
const added = line => Number(line.delivered_quantity) > 0;
const setStatus = text => { status = text; $("scanStatus").textContent = text; };
const stale = () => connected() && status === EXPIRED && Date.now() - Number(localStorage.getItem("hearth_last_scan") || 0) > 2 * 864e5;
const EXPIRED = "Google’s permission ran out. Tap “Check for new” to renew it.";
function orderCard(order) {
  const lines = order.order_lines, grocery = order.order_type === "grocery", delivered = grocery && order.status === "delivered";
  const left = lines.filter(line => !added(line)).length;
  const state = order.status === "cancelled" ? "Cancelled" : delivered && left ? (left === lines.length ? "Not in pantry" : `${left} not in pantry`) : "";
  const rows = lines.map(line => {
    const qty = Number(line.delivered_quantity), max = Number(line.ordered_quantity), step = (by, label, icon) => `<button type="button" data-step="${by}" data-for="${line.id}" aria-label="${label} ${esc(shortName(line.product_name))}" ${qty + by < 0 || qty + by > max ? "disabled" : ""}>${icon}</button>`;
    return `<li><span class="grow">${esc(line.product_name)}${delivered && !qty ? "<small>Not in your pantry</small>" : ""}</span>${delivered ? `<span class="stepper">${max === 1 ? `<button class="wide" type="button" data-step="${qty ? -1 : 1}" data-for="${line.id}" aria-label="${esc(shortName(line.product_name))}: ${qty ? "missing" : "it arrived"}">${qty ? "Missing" : "It arrived"}</button>` : `${step(-1, "Fewer", "−")}<output>${qty}</output>${step(1, "More", "+")}`}</span>` : `<span class="amount">${max}</span>`}</li>`;
  }).join("");
  const buyer = members.length > 1 && members.find(member => member.user_id === order.connected_accounts?.user_id);
  const details = [buyer ? firstName(buyer) : "", shortDate(order.delivered_at), plural(lines.length, "item"), rupees(order.total_amount), state].filter(Boolean).join(" · ");
  return `<details class="order" data-order="${order.id}" ${openOrders.has(order.id) ? "open" : ""}><summary><span class="grow"><b>${esc(grocery ? "Instamart" : order.merchant_name || "Restaurant")}</b><small>${esc(details)}</small></span></summary><ul class="lines">${rows}</ul></details>`;
}
function renderOrders() {
  const groceries = orders.filter(order => order.order_type === "grocery"), meals = orders.filter(order => order.order_type === "restaurant");
  $("ordersList").innerHTML = (groceries.length ? `<p class="muted">Deliveries go into your pantry by themselves. Open one only if something was missing.</p>${groceries.slice(0, 4).map(orderCard).join("")}${groceries.length > 4 ? `<details class="group" data-order="older" ${openOrders.has("older") ? "open" : ""}><summary><span>Older deliveries (${groceries.length - 4})</span></summary>${groceries.slice(4).map(orderCard).join("")}</details>` : ""}`
    : !connected() ? '<div class="empty"><span>Connect Gmail and Hearth will list your Swiggy orders here, item by item.</span><button class="primary" type="button" data-connect>Connect Gmail</button></div>'
    : scanning ? "" : '<div class="empty">No Instamart deliveries found in the last 90 days.</div>')
    + (meals.length ? `<details class="group" data-order="meals" ${openOrders.has("meals") ? "open" : ""}><summary><span>Restaurant meals (${meals.length})</span></summary><p class="muted small">Meals are kept as history and never go into the pantry.</p>${meals.map(orderCard).join("")}</details>` : "");
  $("checkOrders").hidden = !connected();
  renderPantry();
}
async function fixLine(button) {
  const line = orderLine(button.dataset.for);
  must(await client.rpc("fix_order_line", { p_line_id: line.id, p_quantity: Number(line.delivered_quantity) + Number(button.dataset.step) }));
  await Promise.all([loadPantry(), loadOrders()]);
}
// quiet: an automatic check. It never sends the member to Google.
async function scan(quiet) {
  if (scanning) return;
  scanning = true; $("checkOrders").disabled = true; setStatus("Reading your Swiggy order emails…"); renderToday();
  try {
    const result = await callFunction("gmail-import", { household_id: home });
    localStorage.setItem("hearth_last_scan", String(Date.now()));
    await Promise.all([loadPantry(), loadOrders(), loadGmail()]);
    const problems = result.unreadable + result.failed;
    setStatus((result.imported ? `${plural(result.imported, "new order")} found.` : "No new orders.") + (problems ? ` ${plural(problems, "email")} couldn’t be read.` : ""));
  } catch (error) {
    setStatus("");
    if (error.code === "gmail_token_expired") {
      if (error.renew) localStorage.removeItem("hearth_gmail_granted"); // Google must show its consent screen again.
      if (!quiet) return startGoogle(true);
      setStatus(EXPIRED);
    } else if (error.code === "gmail_not_connected") { await loadGmail(); }
    else if (!quiet) throw error;
    else setStatus("Couldn’t check your email just now.");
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
  $("gmailState").textContent = connected() ? `Reading Swiggy orders from ${gmail.account_label}${gmail.checked_at ? `. Last checked ${shortDate(gmail.checked_at)}, ${new Date(gmail.checked_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}` : ""}` : "Not connected";
  const me = members.find(member => member.user_id === user?.id);
  $("invite").hidden = !["owner", "admin"].includes(me?.role);
  $("members").innerHTML = members.map(member => {
    const mine = member === me, button = members.length < 2 ? "" : mine ? "Leave" : me?.role === "owner" ? "Remove" : "";
    return `<li class="row"><span class="grow">${esc(member.name)}${mine ? " (you)" : ""}</span>${button ? `<button class="quiet" type="button" data-member="${member.user_id}" aria-label="${button} ${esc(member.name)}">${button}</button>` : ""}</li>`;
  }).join("");
  renderWeekly().catch(() => {});
  $("gmailDisconnect").hidden = !connected();
  $("gmailButton").textContent = connected() ? "Reconnect" : "Connect";
}
/* ---------- Weekly message ---------- */
// The choice belongs to this browser. iPhones offer notifications only to apps on the Home Screen.
const canMessage = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const subscription = async () => canMessage() ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null;
async function renderWeekly() {
  const on = Boolean(await subscription()) && Notification.permission === "granted";
  $("weekly").textContent = on ? "Turn off" : "Turn on"; $("weekly").dataset.on = on ? "1" : "";
  $("weekly").hidden = !canMessage();
  $("weeklyNote").textContent = canMessage() ? "What to use up and what to buy, on Saturday mornings" : /iPhone|iPad/.test(navigator.userAgent) ? "On iPhone, tap Share, then Add to Home Screen. Open Hearth from there to turn this on" : "This browser can’t show notifications";
}
async function weeklyOn() {
  localStorage.setItem("hearth_weekly_asked", "1");
  if (await Notification.requestPermission() !== "granted") { renderToday(); throw new Error("Notifications are blocked for Hearth. Allow them in your browser’s site settings, then try again."); }
  const { key } = await callFunction("weekly-message", { action: "key" });
  const worker = await navigator.serviceWorker.ready;
  const made = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }), { endpoint, keys } = made.toJSON();
  const { error } = await client.rpc("save_push", { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth });
  if (error) { await made.unsubscribe(); throw new Error(error.message); }
  toast("Weekly message is on"); renderToday(); await renderWeekly();
  callFunction("weekly-message", { action: "hello" }).catch(() => {}); // Shows right away what it looks like.
}
async function weeklyOff() {
  const made = await subscription();
  if (made) { await client.rpc("remove_push", { p_endpoint: made.endpoint }); await made.unsubscribe(); }
  await renderWeekly();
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
  setStatus("");
  await loadGmail(); renderOrders();
  if (result.revoked) toast("Gmail disconnected"); else notice("Gmail is disconnected from Hearth. " + GOOGLE_LEFTOVER);
}
async function deleteData() {
  let result;
  try { result = await callFunction("account", { action: "delete_data" }); } finally { $("deleteDialog").close(); }
  for (const key of ["hearth_gmail_granted", "hearth_last_scan", "hearth_snooze", "hearth_asked", "hearth_first_look", "hearth_weekly_asked", LOCAL_KEY]) localStorage.removeItem(key);
  await subscription().then(made => made?.unsubscribe()).catch(() => {});
  sessionStorage.clear();
  await client.auth.signOut({ scope: "local" }).catch(() => {});
  await onSession(null);
  notice("Your data has been deleted." + (result.revoked ? "" : " " + GOOGLE_LEFTOVER));
}
function showTab(name) {
  sessionStorage.setItem("hearth_tab", name);
  const chosen = picked.size > 0;
  picked.clear();
  for (const tab of document.querySelectorAll(".tab")) tab.hidden = tab.id !== name;
  for (const button of $("tabs").children) button.dataset.tab === (["orders", "settings", "recipes"].includes(name) ? "today" : name) ? button.setAttribute("aria-current", "page") : button.removeAttribute("aria-current");
  if (chosen) renderPantry();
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
  showTab("today");
  setStatus("Connecting Gmail…");
  try {
    if (!session.provider_token) throw new Error("Google didn’t return access to Gmail. Try connecting again.");
    await callFunction("gmail-connect", { household_id: home, access_token: session.provider_token, refresh_token: session.provider_refresh_token, expires_in: 3600 });
    localStorage.setItem("hearth_gmail_granted", "1");
    if (!orders.length) localStorage.setItem("hearth_first_look", "1");
    await loadGmail();
    return true;
  } catch (error) {
    setStatus("");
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
    user = home = gmail = null; members = []; pantry = []; orders = []; shopping = []; recipes = []; cooked = []; status = ""; openOrders.clear();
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
  const due = Date.now() - Number(localStorage.getItem("hearth_last_scan") || 0) > 30 * 60000;
  if (justConnected || (connected() && due)) scan(!justConnected).catch(error => notice(error.message));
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
  onClick("signOut", async () => { await weeklyOff().catch(() => {}); const { error } = await client.auth.signOut({ scope: "local" }); if (error) throw error; localStorage.removeItem("hearth_last_scan"); sessionStorage.removeItem("hearth_tab"); });
  onClick("gmailButton", () => startGoogle(true));
  onClick("weekly", async () => { if ($("weekly").dataset.on) { await weeklyOff(); toast("Weekly message is off"); } else await weeklyOn(); });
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
  delegate("todayPrompt", "click", {
    ...prompts,
    scan: () => scan(false),
    "weekly-no": () => { localStorage.setItem("hearth_weekly_asked", "1"); renderToday(); },
    weekly: weeklyOn,
    choose: button => { choose(button); $("todayPrompt").querySelector("[data-check-done]").textContent = usedUpLabel("All still here"); },
    "check-done": finishCheck,
    fix: () => { for (const order of justAdded()) { openOrders.add(order.id); snooze("seen:" + order.id, 3); } renderOrders(); showTab("orders"); },
    "buy-all": () => takeFirstLook(true),
    "seen-look": () => takeFirstLook(false),
  });
  delegate("todayBody", "click", {
    go: prompts.go,
    item: button => openDetail(button.dataset.item),
    meal: button => openMeal(button.dataset.meal),
    "buy-these": buyThese,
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
    if (event.target === sheet && outside && sheet.id === "detailDialog") sheet.close();
  });
  delegate("recipeList", "click", { meal: button => openMeal(button.dataset.meal), "new-recipe": () => openRecipeForm() });
  $("recipeSearch").addEventListener("input", renderRecipes);
  $("recipeForm").addEventListener("submit", event => { event.preventDefault(); act(event.submitter, saveRecipe); });
  delegate("mealBody", "click", {
    missing: addMissing, cooked: askUsed, done: finishMeal,
    pick: button => { const id = button.dataset.pick; openMeal(id); askUsed(); },
    choose: button => { choose(button); $("mealBody").querySelector("[data-done]").textContent = usedUpLabel("Nothing used up"); },
    "edit-recipe": () => { $("mealDialog").close(); openRecipeForm(recipes.find(recipe => recipe.id === meal.id)); },
  });
  delegate("detailBody", "click", {
    level: button => { detail.level = pressLevel(button); return saveDetail(); }, // One tap: no separate save.
    save: saveDetail,
    keep: () => { snooze("use:" + detail.item.id, 3); $("detailDialog").close(); },
    buy: async () => { const name = shortName(detail.item.product_name); if (!listed(name)) await addShopping(name, true); $("detailDialog").close(); toast("On your shopping list"); },
  });
  onClick("clearDone", async () => { must(await client.from("shopping_items").delete().eq("household_id", home).eq("is_done", true)); await loadShopping(); });
  $("search").addEventListener("input", renderPantry);
  $("itemForm").addEventListener("submit", event => { event.preventDefault(); act(event.submitter, saveItem); });
  $("shoppingForm").addEventListener("submit", event => { event.preventDefault(); act(event.submitter, async () => { await addShopping($("shoppingName").value, true); $("shoppingName").value = ""; }); });
  delegate("tabs", "click", { tab: button => showTab(button.dataset.tab) });
  delegate("pantryPrompt", "click", { ...prompts, "move-local": moveLocal });
  delegate("pantryList", "click", { choose: button => { choose(button); renderBar(); }, return: button => bringBack(button.dataset.return) });
  $("mealDialog").addEventListener("close", () => { picked.clear(); renderBar(); });
  onClick("pickDone", () => useUp(pickedItems()));
  onClick("pickBuy", () => useUp(pickedItems(), true));
  onClick("pickMore", () => { const [item] = pickedItems(); picked.clear(); renderPantry(); openDetail(item.id); });
  delegate("ordersList", "click", {
    connect: () => startGoogle(true),
    step: fixLine,
  });
  $("pantryList").addEventListener("toggle", event => { const { part } = event.target.dataset; if (part) event.target.open ? openParts.add(part) : openParts.delete(part); }, true);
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
