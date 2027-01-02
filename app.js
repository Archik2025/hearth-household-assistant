// Hearth. Household data lives in Supabase; row-level security there is the authorization boundary.
const SUPABASE_URL = "https://wvxgjkwqrjqbzdrojqoa.supabase.co";
const SUPABASE_KEY = "sb_publishable_lcJk3K_rlrHl5aA4qYR6GA_vcKcKgco"; // Public browser key.
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const PENDING = "hearth_gmail_connect_pending";

const $ = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const shortDate = value => {
  const date = value.length === 10 ? new Date(value + "T00:00") : new Date(value);
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
};

let client, user = null, home = null, gmail = null, scanning = false;
let members = [], orders = [];
const { identify, plan, score, spoken, LABELS } = window.HearthKitchen;
let status = ""; // What the email check is doing or found.

/* ---------- Messages ---------- */
let toastTimer;
function toast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), 2800);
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
async function loadOrders() {
  // Rows without an order id are leftovers of the first importer, which also picked up newsletters.
  orders = must(await client.from("imported_orders").select("order_type,status,delivered_at,order_lines(product_name,ordered_quantity,delivered_quantity)")
    .eq("household_id", home).eq("order_type", "grocery").not("provider_order_id", "is", null).order("delivered_at", { ascending: false }).limit(500));
  renderPage(); renderSettings();
}
async function loadGmail() {
  gmail = must(await client.from("connected_accounts").select("account_label,status,checked_at").eq("household_id", home).eq("user_id", user.id).eq("provider", "gmail").maybeSingle());
  renderSettings();
}
async function loadMembers() {
  members = must(await client.rpc("home_members", { p_household: home }));
  renderSettings();
}
const loadAll = () => Promise.all([loadMembers(), loadOrders()]);
const connected = () => gmail?.status === "connected";

/* ---------- The page ---------- */
const ic = name => `<svg class="ic" aria-hidden="true"><use href="./icons/ui.svg#${name}"/></svg>`;
const PHOTOS = new Set(["tomato", "onion", "potato", "beetroot", "carrot", "cucumber", "banana", "brinjal", "cauliflower", "capsicum", "lemon", "ginger", "garlic", "cabbage"]);
const ICONS = { milk: "milk", curd: "milk", butter: "milk", paneer: "milk", egg: "egg", bread: "croissant", chicken: "drumstick", sausage: "drumstick", oil: "droplet", atta: "wheat", rice: "wheat", rava: "wheat", poha: "wheat", besan: "wheat", dal: "bean", chickpeas: "bean", beans: "bean", broadbeans: "bean", peas: "bean", fruit: "apple", noodles: "soup", pasta: "soup", lettuce: "salad" };
const KIND_ICONS = { fresh: "leaf", snack: "cookie", home: "spray-can" };
function picture(name, size, key = identify(name).key) {
  const photo = PHOTOS.has(key) ? key : key === "fruit" && /\bapples?\b/i.test(name) ? "apple" : "";
  return photo ? `<img src="./img/${photo}.webp" alt="" width="${size}" height="${size}">` : ic(ICONS[key] || KIND_ICONS[identify(name).kind] || "package");
}
const thumb = name => `<span class="thumb">${picture(name, 56)}</span>`;
const drawing = name => `<img class="drawing" src="./img/empty-${name}.svg" alt="" width="240" height="176">`;
const agoText = days => days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
const byText = left => left <= 0 ? "Today" : left === 1 ? "Tomorrow" : `In ${left} days`;
const EXPIRED = "Your Gmail connection has ended, so new deliveries aren’t coming in.";
const row = (product, name, detail) => `<li class="row">${thumb(product)}<span class="grow"><b>${esc(name)}</b><small>${esc(detail)}</small></span></li>`;
const tile = item => `<li class="tile">${picture(item.product, 88)}<b>${esc(item.name)}</b><span class="state ${item.left <= 1 ? "now" : "soon"}">${byText(item.left)}</span></li>`;
const block = (name, title, body) => `<section class="${name}"><h2>${title}</h2>${body}</section>`;
const listed = names => new Intl.ListFormat("en-GB").format(names);
// The whole app: buy, eat first, cook. Everything comes from past orders, so there is nothing to fill in.
function renderPage() {
  const now = new Date(), { count, buy, maybe, eat, cook, learning } = plan(orders, now);
  $("day").textContent = now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
  const connect = (text, label) => `<div class="prompt"><span>${text}</span><button class="primary" type="button" data-connect>${label}</button></div>`;
  let html = "";
  if (status === EXPIRED) html += connect(EXPIRED, "Reconnect Gmail");
  if (!count) {
    html += scanning ? drawing("letters") + "<h1>Reading your orders…</h1><p class=\"muted\">This takes about a minute the first time.</p>"
      : connected() ? drawing("crate") + "<h1>No Instamart orders yet</h1><p class=\"muted\">Hearth looked through the last 12 months of your email. Your page fills in by itself after your next delivery.</p>"
      : drawing("letters") + "<h1>Your page is empty</h1>" + connect("Connect Gmail and Hearth will read your Swiggy Instamart order emails.", "Connect Gmail");
  } else {
    const names = maybe.map(item => identify(item.product).key ? item.name.toLowerCase() : item.name).join(", ");
    if (learning) html += drawing("three");
    html += `<h1>${buy.length ? plural(buy.length, "thing") + " to buy" : learning ? "Learning what you buy" : "Nothing to buy yet"}</h1>`;
    if (learning) html += '<p class="muted">Hearth needs to see you order something three times. It will tell you here when it’s time again.</p>';
    if (buy.length || maybe.length) html += block("buy", "Buy in your next order", `<ul class="rows">${buy.map(item => row(item.product, item.name, `Every ${item.every === 1 ? "day" : `${item.every} days`} or so, last ${agoText(item.since)}`)).join("")}${maybe.length ? `<li class="maybe">Maybe also ${esc(names)}</li>` : ""}</ul>`);
    if (eat.length) html += block("eat", "Eat these first", `<ul class="tiles">${eat.map(tile).join("")}</ul>`);
    const without = cook ? cook.extras.filter(key => !cook.uses.some(item => identify(item.product_name).key === key)).map(key => LABELS[key].toLowerCase()) : [];
    if (cook) html += block("cook", "Cook tonight", `<details><summary><span class="grow"><b>${esc(cook.name)}</b><small>${cook.minutes} min, with the ${esc(listed(cook.uses.map(item => spoken(item.product_name))))} you ordered</small></span></summary>${without.length ? `<p class="small">You can leave out: ${esc(without.join(", "))}.</p>` : ""}<ol>${cook.steps.map(step => `<li>${esc(step)}</li>`).join("")}</ol></details>`);
  }
  $("page").innerHTML = html;
  $("status").textContent = [count && !scanning ? `Worked out from ${plural(count, "order")}. Nothing to update.` : "", status === EXPIRED || (scanning && !count) ? "" : status].filter(Boolean).join(" ");
}
const setStatus = text => { status = text; renderPage(); };

/* ---------- Reading order emails ---------- */
// quiet: an automatic check. It never sends the member to Google.
async function scan(quiet) {
  if (scanning) return;
  scanning = true; setStatus("Reading your Swiggy order emails…");
  try {
    // A first year of email is read in parts, newest first, and the page fills in as they arrive.
    for (let part = 0; part < 15; part++) {
      const result = await callFunction("gmail-import", { household_id: home });
      if (result.imported || result.updated) await loadOrders();
      if (!result.remaining || !result.imported) break;
    }
    localStorage.setItem("hearth_last_scan", String(Date.now()));
    await loadGmail();
    status = "";
  } catch (error) {
    status = "";
    if (error.code === "gmail_token_expired") {
      if (error.renew) localStorage.removeItem("hearth_gmail_granted"); // Google must show its consent screen again.
      if (!quiet) return startGoogle(true);
      status = EXPIRED;
    } else if (error.code === "gmail_not_connected") await loadGmail();
    else if (!quiet) throw error;
    else status = "Couldn’t check your email just now.";
  } finally { scanning = false; renderPage(); }
}

/* ---------- Settings ---------- */
function renderSettings() {
  $("accountEmail").textContent = user?.email || "";
  $("gmailState").textContent = connected() ? `Reading Swiggy orders from ${gmail.account_label}${gmail.checked_at ? `. Last checked ${shortDate(gmail.checked_at)}, ${new Date(gmail.checked_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}` : ""}` : "Not connected";
  $("openSettings").innerHTML = (members.length ? members : [{ name: "?" }]).slice(0, 3).map(member => `<span aria-hidden="true">${esc(member.name[0].toUpperCase())}</span>`).join("");
  const { said, right } = score(orders);
  $("score").hidden = said < 20;
  $("score").innerHTML = `<b>How well it’s doing:</b> over the last two months, you ordered about ${Math.round(right / said * 10)} in 10 of the things it would have listed, within 10 days.`;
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
  $("weeklyNote").textContent = canMessage() ? "What to buy and what to eat first, on Saturday mornings" : /iPhone|iPad/.test(navigator.userAgent) ? "On iPhone, tap Share, then Add to Home Screen. Open Hearth from there to turn this on" : "This browser can’t show notifications";
}
async function weeklyOn() {
  if (await Notification.requestPermission() !== "granted") { throw new Error("Notifications are blocked for Hearth. Allow them in your browser’s site settings, then try again."); }
  const { key } = await callFunction("weekly-message", { action: "key" });
  const worker = await navigator.serviceWorker.ready;
  const made = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }), { endpoint, keys } = made.toJSON();
  const { error } = await client.rpc("save_push", { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth });
  if (error) { await made.unsubscribe(); throw new Error(error.message); }
  toast("Weekly message is on"); await renderWeekly();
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
  const yes = await ask(`Join ${invite.invited_by}’s home?`, "Hearth will read both your grocery orders together and show you the same page. Your past orders come with you.", "Join this home", "Not now");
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
  const yes = me ? await ask("Leave this home?", "Your imported orders leave this home, and you start with an empty one. Connect Gmail again to bring your orders back.", "Leave home", "Stay")
    : await ask(`Remove ${member.name}?`, "They lose access to this home. Their imported orders are removed from it.", "Remove", "Cancel");
  if (!yes) return;
  must(await client.rpc("remove_member", { p_household: home, p_user: id }));
  if (me) { localStorage.removeItem("hearth_last_scan"); return location.reload(); }
  await loadAll();
  toast(`${firstName(member)} removed`);
}

const GOOGLE_LEFTOVER = "Google didn’t confirm the disconnection. Also remove Hearth at myaccount.google.com/connections.";
async function disconnectGmail() {
  const result = await callFunction("account", { action: "disconnect_gmail" });
  localStorage.removeItem("hearth_gmail_granted"); localStorage.removeItem("hearth_last_scan");
  setStatus("");
  await loadGmail(); renderPage();
  if (result.revoked) toast("Gmail disconnected"); else notice("Gmail is disconnected from Hearth. " + GOOGLE_LEFTOVER);
}
async function deleteData() {
  let result;
  try { result = await callFunction("account", { action: "delete_data" }); } finally { $("deleteDialog").close(); }
  for (const key of ["hearth_gmail_granted", "hearth_last_scan", "hearth_snooze", "hearth_asked", "hearth_first_look", "hearth_weekly_asked", "hearth-local-v2"]) localStorage.removeItem(key);
  await subscription().then(made => made?.unsubscribe()).catch(() => {});
  sessionStorage.clear();
  await client.auth.signOut({ scope: "local" }).catch(() => {});
  await onSession(null);
  notice("Your data has been deleted." + (result.revoked ? "" : " " + GOOGLE_LEFTOVER));
}
function show(name) {
  for (const tab of document.querySelectorAll(".tab")) tab.hidden = tab.id !== name;
  scrollTo(0, 0);
}
function showSignedOut() {
  const invited = Boolean(localStorage.getItem(INVITE));
  $("loading").hidden = true; $("welcome").hidden = false;
  $("invited").hidden = $("signInOnly").hidden = !invited;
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
  setStatus("Connecting Gmail…");
  try {
    if (!session.provider_token) throw new Error("Google didn’t return access to Gmail. Try connecting again.");
    await callFunction("gmail-connect", { household_id: home, access_token: session.provider_token, refresh_token: session.provider_refresh_token, expires_in: 3600 });
    localStorage.setItem("hearth_gmail_granted", "1");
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
    user = home = gmail = null; members = []; orders = []; status = "";
    return showSignedOut();
  }
  if (user?.id === session.user.id) return;
  user = session.user;
  $("welcome").hidden = true; $("loading").hidden = false;
  const inviteProblem = await answerInvite();
  home = must(await client.rpc("ensure_household"));
  await loadGmail();
  await loadAll();
  $("loading").hidden = true;
  show("today");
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

function wire() {
  onClick("signInGmail", () => startGoogle(true));
  onClick("signInOnly", () => startGoogle(false));
  onClick("signOut", async () => { await weeklyOff().catch(() => {}); const { error } = await client.auth.signOut({ scope: "local" }); if (error) throw error; localStorage.removeItem("hearth_last_scan"); });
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
  onClick("openSettings", () => show("settings"));
  onClick("back", () => show("today"));
  delegate("page", "click", { connect: () => startGoogle(true) });
  // New deliveries, and a new day, show up when the app comes back into view.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && home && !scanning) loadAll().catch(() => {}); });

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
