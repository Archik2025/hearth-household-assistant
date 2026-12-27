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
const localDay = (date = new Date()) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const inDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return localDay(d); };
const shortDate = value => {
  const date = value.length === 10 ? new Date(value + "T00:00") : new Date(value);
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
};
const amount = item => item.unit === "item" ? String(Number(item.quantity)) : `${Number(item.quantity)} ${item.unit}`;

let client, user = null, home = null, gmail = null, scanning = false, editing = null;
let members = [];
let pantry = [], orders = [], shopping = [];
let meal = null, showAllMeals = false;
const { identify, useFirst, suggestMeals, buyAgain, LABELS } = window.HearthKitchen;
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
  try { notice(""); await work(); }
  catch (error) { notice(error.message || "That didn’t work. Check your connection and try again."); scrollTo(0, 0); }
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
const loadAll = async () => { await loadMembers(); await Promise.all([loadPantry(), loadOrders(), loadShopping()]); };
const connected = () => gmail?.status === "connected";

const KINDS = [["fresh", "Fresh food"], ["basics", "Cooking basics"], ["snack", "Snacks and drinks"], ["home", "Around the house"], ["other", "Everything else"]];

/* ---------- Today: what to cook, use first and buy ---------- */
// "Still good" and "Have it" hide a suggestion on this device for a few days.
const snoozes = () => { try { return JSON.parse(localStorage.getItem("hearth_snooze")) || {}; } catch { return {}; } };
const snoozed = key => (snoozes()[key] || 0) > Date.now();
function snooze(key, days) {
  const live = Object.fromEntries(Object.entries(snoozes()).filter(([, until]) => until > Date.now()));
  localStorage.setItem("hearth_snooze", JSON.stringify({ ...live, [key]: Date.now() + days * 864e5 }));
  renderToday();
}
function freshness({ left, exact, item }) {
  if (exact) return left < 0 ? `Expired ${shortDate(item.expires_on)}` : left === 0 ? "Expires today" : `Expires in ${plural(left, "day")}`;
  const bought = `Added ${shortDate(item.added_at)}. `;
  return bought + (left <= 0 ? "Usually past its best by now, so check it." : `Usually good for about ${plural(left, "more day")}.`);
}
const cookable = () => suggestMeals(pantry, new Date(), item => snoozed("use:" + item.id));
const mealNote = found => found.missing.length ? `Needs ${found.missing.map(key => LABELS[key].toLowerCase()).join(", ")}` : "You have what you need";
function renderToday() {
  const meals = cookable(), first = useFirst(pantry).filter(row => !snoozed("use:" + row.item.id)).slice(0, 5);
  const due = buyAgain(orders, pantry, shopping).filter(row => !snoozed("buy:" + row.key)).slice(0, 5);
  const waiting = toReview().length;
  $("todayPrompt").innerHTML = waiting ? `<div class="prompt"><span>${waiting === 1 ? "1 delivery" : waiting + " deliveries"} to check. Add what arrived so these suggestions stay right.</span><button class="primary" type="button" data-go="orders">Check deliveries</button></div>`
    : pantry.length ? "" : `<div class="empty"><span>Once Hearth knows what’s in your kitchen, it suggests what to cook, what to use first and what to buy.</span>${connected() ? '<button class="primary" type="button" data-go="orders">Go to orders</button>' : '<button class="primary" type="button" data-connect>Connect Gmail</button>'}</div>`;
  const shown = showAllMeals ? meals : meals.slice(0, 3);
  $("todayBody").innerHTML = (pantry.length ? `<section class="block"><h2>What you can cook</h2>${shown.length ? `<ul class="list">${shown.map(found => `<li><button class="edit grow" type="button" data-meal="${esc(found.name)}"><b>${esc(found.name)}</b><small>${found.minutes} min · ${esc(mealNote(found))}</small>${found.urgent.length ? `<small class="soon">Uses up ${esc(found.urgent.map(item => LABELS[identify(item.product_name).key].toLowerCase()).slice(0, 3).join(", "))}</small>` : ""}</button><button class="quiet" type="button" data-meal="${esc(found.name)}" aria-label="See how to make ${esc(found.name)}">See how</button></li>`).join("")}</ul>${meals.length > 3 ? `<button class="quiet" type="button" data-more>${showAllMeals ? "Show fewer" : `Show ${meals.length - 3} more`}</button>` : ""}`
      : '<p class="muted">Nothing matches yet. Add vegetables, eggs, bread, rice or dal and ideas will appear here.</p>'}</section>` : "")
    + (first.length ? `<section class="block"><h2>Use these first</h2><ul class="list">${first.map(row => `<li><span class="grow">${esc(row.item.product_name)}<small class="${row.left <= 1 ? "soon" : ""}">${esc(freshness(row))}</small></span><span class="pair">${row.left <= 0 && !row.exact ? `<button class="quiet" type="button" data-keep="${row.item.id}" aria-label="${esc(row.item.product_name)} is still good">Still good</button>` : ""}<button class="quiet" type="button" data-finish="${row.item.id}" aria-label="${esc(row.item.product_name)} is finished">Finished</button></span></li>`).join("")}</ul></section>` : "")
    + (due.length ? `<section class="block"><h2>Time to buy again</h2><ul class="list">${due.map(row => `<li><span class="grow">${esc(row.name)}<small>You buy this about every ${plural(row.every, "day")}. Last time was ${shortDate(row.last)}.</small></span><span class="pair"><button class="quiet" type="button" data-have="${esc(row.key)}" data-days="${Math.max(3, Math.round(row.every / 2))}" aria-label="I still have ${esc(row.name)}">Have it</button><button class="primary" type="button" data-buy="${esc(row.name)}" aria-label="Add ${esc(row.name)} to the shopping list">Add</button></span></li>`).join("")}</ul></section>` : "");
}
function openMeal(name) {
  const found = cookable().find(option => option.name === name);
  if (!found) return;
  meal = { ...found, attempt: crypto.randomUUID() };
  $("mealBody").innerHTML = `<div class="title"><h2>${esc(found.name)}</h2><button type="button" class="quiet" data-close>Close</button></div>
    <p class="muted small">${found.minutes} min. Assumes you have oil, salt and everyday spices.</p>
    <h3>From your pantry</h3><ul class="plain">${found.uses.map(item => `<li>${esc(item.product_name)}</li>`).join("")}</ul>
    ${found.missing.length ? `<h3>To buy</h3><ul class="plain">${found.missing.map(key => `<li>${esc(LABELS[key])}</li>`).join("")}</ul><button class="quiet" type="button" data-missing>Add to shopping list</button>` : ""}
    <h3>How to make it</h3><ol class="plain">${found.steps.map(step => `<li>${esc(step)}</li>`).join("")}</ol>
    <button class="primary wide" type="button" data-cooked>I cooked this</button>`;
  $("mealDialog").showModal();
}
function askFinished() {
  $("mealBody").innerHTML = `<div class="title"><h2>Did you finish anything?</h2></div><p class="muted small">Tick what’s used up. Leave the rest.</p>
    <ul class="list">${meal.uses.map(item => `<li><label class="line-label"><input type="checkbox" value="${item.id}"><span class="grow">${esc(item.product_name)}${Number(item.quantity) > 1 ? `<small>Takes 1 off the ${esc(amount(item))} you have</small>` : ""}</span></label></li>`).join("")}</ul>
    <button class="primary wide" type="button" data-done>Done</button>`;
}
async function finishMeal() {
  const finished = [...$("mealBody").querySelectorAll("input:checked")].map(box => meal.uses.find(item => item.id === box.value));
  try {
    // The key belongs to this meal, so tapping again after a dropped connection never counts twice.
    for (const item of finished) must(await client.rpc("consume_inventory_batch", { p_batch_id: item.id, p_quantity: Math.min(1, Number(item.quantity)), p_reason: "Cooked", p_idempotency_key: `cook:${meal.attempt}:${item.id}` }));
  } finally { $("mealDialog").close(); await loadPantry(); }
  toast(finished.length ? "Pantry updated" : "Enjoy your meal");
}
async function addMissing() {
  const names = meal.missing.map(key => LABELS[key]).filter(name => !shopping.some(item => !item.is_done && item.name.toLowerCase() === name.toLowerCase()));
  for (const name of names) await addShopping(name, true);
  $("mealDialog").close();
  toast("Added to shopping list");
}

/* ---------- Pantry ---------- */
function renderPantry() {
  const query = $("search").value.trim().toLowerCase(), soon = inDays(7), today = localDay();
  const expiring = item => item.expires_on && item.expires_on <= soon;
  const shown = pantry.filter(item => !query || item.product_name.toLowerCase().includes(query))
    .sort((a, b) => Boolean(expiring(b)) - Boolean(expiring(a)) || (expiring(a) ? a.expires_on.localeCompare(b.expires_on) : 0));
  $("search").hidden = pantry.length < 6 && !query;
  const row = item => {
    const expiry = !item.expires_on ? "" : item.expires_on < today ? `<small class="soon">Expired ${shortDate(item.expires_on)}</small>`
      : `<small class="${expiring(item) ? "soon" : ""}">Expires ${shortDate(item.expires_on)}</small>`;
    return `<li><button class="edit grow" type="button" data-edit="${item.id}" aria-label="Edit ${esc(item.product_name)}">${esc(item.product_name)}
      <small>${item.storage_location ? esc(item.storage_location) + " · " : ""}Added ${shortDate(item.added_at)}</small>${expiry}</button>
      <span class="amount">${esc(amount(item))}</span>
      <button class="quiet" type="button" data-use="${item.id}" aria-label="Use one ${esc(item.product_name)}">Use 1</button></li>`;
  };
  $("pantryList").innerHTML = KINDS.map(([kind, title]) => {
    const rows = shown.filter(item => identify(item.product_name).kind === kind);
    return rows.length ? `<li class="heading"><h2>${title}</h2></li>${rows.map(row).join("")}` : "";
  }).join("") || (query ? '<li class="muted">Nothing matches that search.</li>' : "");

  const local = localLeftovers();
  let prompt = "";
  if (!pantry.length) prompt = connected()
    ? '<div class="empty"><span>Your pantry is empty. Check your orders to fill it, or add an item yourself.</span><button class="primary" type="button" data-go="orders">Go to orders</button></div>'
    : '<div class="empty"><span>Your pantry is empty. Connect Gmail to fill it from your Instamart deliveries, or add an item yourself.</span><button class="primary" type="button" data-connect>Connect Gmail</button></div>';
  if (local.count) prompt += `<div class="prompt"><span>${plural(local.count, "item")} from an earlier version ${local.count === 1 ? "is" : "are"} saved only on this device.</span><button class="quiet" type="button" data-move-local>Move to your home</button></div>`;
  $("pantryPrompt").innerHTML = prompt;
  renderToday();
}
async function useItem(item, quantity) {
  const left = Number(must(await client.rpc("consume_inventory_batch", { p_batch_id: item.id, p_quantity: quantity, p_reason: "Used", p_idempotency_key: "use:" + crypto.randomUUID() })));
  await loadPantry();
  if (left > 0) return toast(`${left} left`);
  toast(`${item.product_name} finished`, { label: "Add to shopping list", run: () => act(null, () => addShopping(item.product_name)) });
}
function openItem(item) {
  editing = item || null;
  $("itemForm").reset();
  $("itemTitle").textContent = item ? item.product_name : "Add an item";
  $("newFields").hidden = !!item;
  $("itemName").required = $("itemQty").required = $("itemUnit").required = !item;
  $("itemLocation").value = item?.storage_location || ""; $("itemExpiry").value = item?.expires_on || "";
  $("itemDialog").showModal();
}
async function saveItem() {
  const location = $("itemLocation").value, expiry = $("itemExpiry").value || null;
  if (editing) must(await client.rpc("update_inventory_batch", { p_batch_id: editing.id, p_expires_on: expiry, p_storage_location: location, p_category: editing.category }));
  else await addManual({ name: $("itemName").value, qty: Number($("itemQty").value), unit: $("itemUnit").value, expiry, location });
  $("itemDialog").close();
  await loadPantry();
  toast("Pantry updated");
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
  return `<details class="order" data-order="${order.id}" ${openOrders.has(order.id) ? "open" : ""}><summary><span class="grow"><b>${esc(order.order_type === "grocery" ? "Instamart" : order.merchant_name || "Restaurant")}</b><small>${esc(details)}</small></span></summary><ul class="list">${rows}</ul>${actions}</details>`;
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
  toast(`${plural(count, "item")} added`, { label: "What can I cook?", run: () => showTab("today") });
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
      $("scanStatus").textContent = "Tap “Check for new orders” to look for recent deliveries.";
    } else if (error.code === "gmail_not_connected") { await loadGmail(); }
    else if (!quiet) throw error;
    else $("scanStatus").textContent = "Couldn’t check your email just now.";
  } finally { scanning = false; $("checkOrders").disabled = false; renderOrders(); }
}

/* ---------- Shopping ---------- */
function renderShopping() {
  $("shoppingList").innerHTML = shopping.map(item => `<li class="${item.is_done ? "done" : ""}"><label class="line-label"><input type="checkbox" data-tick="${item.id}" ${item.is_done ? "checked" : ""}><span class="grow">${esc(item.name)}</span></label><button class="quiet" type="button" data-remove="${item.id}" aria-label="Remove ${esc(item.name)}">Remove</button></li>`).join("")
    || '<li class="muted">Nothing to buy right now.</li>';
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
    return `<li><span class="grow">${esc(member.name)}${mine ? " (you)" : ""}</span>${button ? `<button class="quiet" type="button" data-member="${member.user_id}" aria-label="${button} ${esc(member.name)}">${button}</button>` : ""}</li>`;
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
  const yes = await ask(`Join ${invite.invited_by}’s home?`, "You’ll share one pantry, shopping list and order history. Everyone in the home sees each other’s Swiggy orders, including past ones. Anything you already have in Hearth comes with you.", "Join this home", "Not now");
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
  const yes = me ? await ask("Leave this home?", "The pantry and shopping list stay with the others. Your imported orders leave this home, and you start with an empty one. Connect Gmail again to bring your orders back.", "Leave home", "Stay")
    : await ask(`Remove ${member.name}?`, "They lose access to this home. Their imported orders are removed from it. The pantry and shopping list stay.", "Remove", "Cancel");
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
  for (const button of $("tabs").children) button.dataset.tab === name ? button.setAttribute("aria-current", "page") : button.removeAttribute("aria-current");
  scrollTo(0, 0);
}
function showSignedOut() {
  $("loading").hidden = true; $("tabs").hidden = true; $("openSettings").hidden = true; $("welcome").hidden = false;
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
    user = home = gmail = null; members = []; pantry = []; orders = []; shopping = []; drafts.clear(); openOrders.clear();
    return showSignedOut();
  }
  if (user?.id === session.user.id) return;
  user = session.user;
  $("welcome").hidden = true; $("loading").hidden = false;
  const inviteProblem = await answerInvite();
  home = must(await client.rpc("ensure_household"));
  await loadGmail();
  await loadAll();
  $("loading").hidden = true; $("tabs").hidden = false; $("openSettings").hidden = false;
  const saved = sessionStorage.getItem("hearth_tab");
  showTab(["today", "pantry", "orders", "shopping", "settings"].includes(saved) ? saved : "today");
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
    meal: button => openMeal(button.dataset.meal),
    more: () => { showAllMeals = !showAllMeals; renderToday(); },
    finish: button => { const item = pantryItem(button.dataset.finish); return useItem(item, Number(item.quantity)); },
    keep: button => snooze("use:" + button.dataset.keep, 3),
    have: button => snooze("buy:" + button.dataset.have, Number(button.dataset.days)),
    buy: button => addShopping(button.dataset.buy),
  });
  delegate("mealBody", "click", { close: () => $("mealDialog").close(), missing: addMissing, cooked: askFinished, done: finishMeal });
  onClick("closeDialog", () => $("itemDialog").close());
  onClick("clearDone", async () => { must(await client.from("shopping_items").delete().eq("household_id", home).eq("is_done", true)); await loadShopping(); });
  $("search").addEventListener("input", renderPantry);
  $("itemForm").addEventListener("submit", event => { event.preventDefault(); act(event.submitter, saveItem).then(() => { if (!$("notice").hidden) $("itemDialog").close(); }); });
  $("shoppingForm").addEventListener("submit", event => { event.preventDefault(); act(event.submitter, async () => { await addShopping($("shoppingName").value, true); $("shoppingName").value = ""; }); });
  delegate("tabs", "click", { tab: button => showTab(button.dataset.tab) });
  delegate("pantryPrompt", "click", { ...prompts, "move-local": moveLocal });
  delegate("pantryList", "click", {
    use: button => { const item = pantryItem(button.dataset.use); return useItem(item, Math.min(1, Number(item.quantity))); },
    edit: button => openItem(pantryItem(button.dataset.edit)),
  });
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
  addEventListener("beforeinstallprompt", event => { event.preventDefault(); installPrompt = event; $("install").hidden = false; });
  $("install").addEventListener("click", async () => { installPrompt?.prompt(); await installPrompt?.userChoice; $("install").hidden = true; });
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
