const KEY="hearth-local-v2";
const $=id=>document.getElementById(id);
const today=()=>new Date().toISOString().slice(0,10);
const plusDays=n=>{const d=new Date();d.setDate(d.getDate()+n);return d.toISOString().slice(0,10)};
const seed={items:[{id:1,name:"Milk",qty:1,unit:"litre",category:"Dairy",expiry:plusDays(2),location:"Fridge"},{id:2,name:"Tomatoes",qty:6,unit:"piece",category:"Produce",expiry:plusDays(3),location:"Fridge"},{id:3,name:"Toor dal",qty:1,unit:"kg",category:"Pantry",expiry:plusDays(180),location:"Pantry shelf"}],shopping:[{id:11,name:"Coriander",done:false},{id:12,name:"Dish soap",done:false}],orders:[]};
let state;try{state=JSON.parse(localStorage.getItem(KEY))||structuredClone(seed)}catch{state=structuredClone(seed)}
const save=()=>localStorage.setItem(KEY,JSON.stringify(state));
const safe=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const toast=m=>{const t=$("toast");t.textContent=m;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),1900)};
const icons={Produce:"🥬",Dairy:"🥛",Pantry:"🥫",Frozen:"🧊",Household:"🧼",Other:"📦"};
function render(){
 const items=state.items; $("stockCount").textContent=items.length;
 $("expiryCount").textContent=items.filter(x=>x.expiry&&x.expiry>=today()&&x.expiry<=plusDays(7)).length;
 const q=$("search").value.toLowerCase(),cat=$("categoryFilter").value;
 const shown=items.filter(x=>(!q||x.name.toLowerCase().includes(q))&&(!cat||x.category===cat));
 $("inventory").innerHTML=shown.length?shown.map(x=>`<article class="item"><div class="item-icon">${icons[x.category]||"📦"}</div><div class="item-main"><b>${safe(x.name)}</b><small>${safe(x.category)} · ${safe(x.location||"Location not set")}${x.expiry?" · Expires "+safe(x.expiry):" · Expiry unknown"}</small></div><span class="qty">${x.qty} ${safe(x.unit)}</span><button class="mini" data-remove="${x.id}" aria-label="Remove ${safe(x.name)}">×</button></article>`).join(""):'<div class="muted small">No items found. Add your first item above.</div>';
 $("shopping").innerHTML=state.shopping.map(x=>`<li class="${x.done?"done":""}"><input type="checkbox" data-check="${x.id}" ${x.done?"checked":""}><span>${safe(x.name)}</span><button class="mini" data-del-shopping="${x.id}">Remove</button></li>`).join("")||'<li class="muted">Your shopping list is empty.</li>';
 $("orders").innerHTML=state.orders.map(x=>`<article class="item"><div class="item-icon">${x.kind==="restaurant"?"🍽️":"🛒"}</div><div class="item-main"><b>${safe(x.name)}</b><small>${safe(x.statusLabel)} · ${safe(x.kind==="restaurant"?"Meal — not pantry stock":"Grocery review")}</small></div>${x.kind==="grocery"&&(x.status==="delivered"||x.status==="partial")?'<button class="mini" data-accept="'+x.id+'">Add stock</button>':""}<button class="mini" data-del-order="${x.id}">×</button></article>`).join("")||'<div class="muted small">No imported orders to review yet.</div>';
}
$("addOpen").onclick=()=>$("itemDialog").showModal();$("closeDialog").onclick=()=>$("itemDialog").close();
$("itemForm").onsubmit=e=>{e.preventDefault();state.items.push({id:Date.now(),name:$("itemName").value.trim(),qty:Number($("itemQty").value),unit:$("itemUnit").value.trim(),category:$("itemCategory").value,expiry:$("itemExpiry").value,location:$("itemLocation").value.trim()});save();render();e.target.reset();$("itemDialog").close();toast("Inventory updated")};
$("search").oninput=render;$("categoryFilter").onchange=render;
$("inventory").onclick=e=>{const id=Number(e.target.dataset.remove);if(id){state.items=state.items.filter(x=>x.id!==id);save();render();toast("Item removed")}};
$("shoppingForm").onsubmit=e=>{e.preventDefault();state.shopping.push({id:Date.now(),name:$("shoppingName").value.trim(),done:false});$("shoppingName").value="";save();render()};
$("shopping").onclick=e=>{const c=e.target.dataset.check,d=e.target.dataset.delShopping;if(c){const x=state.shopping.find(x=>x.id===Number(c));if(x)x.done=e.target.checked}else if(d)state.shopping=state.shopping.filter(x=>x.id!==Number(d));save();render()};
$("orders").onclick=e=>{const accept=Number(e.target.dataset.accept),del=Number(e.target.dataset.delOrder);if(accept){const o=state.orders.find(x=>x.id===accept);if(o){state.items.push({id:Date.now(),name:o.name,qty:o.qty,unit:o.unit,category:"Other",expiry:"",location:"",source:"order-review"});state.orders=state.orders.filter(x=>x.id!==accept);toast("Delivered quantity added to stock")}}else if(del)state.orders=state.orders.filter(x=>x.id!==del);save();render()};
let installPrompt;$("install").hidden=true;window.addEventListener("beforeinstallprompt",e=>{e.preventDefault();installPrompt=e;$("install").hidden=false});$("install").onclick=async()=>{if(installPrompt){installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;$("install").hidden=true}};
if("serviceWorker"in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
render();
// Supabase authentication foundation. The publishable key is intended for browser use; RLS remains the authorization boundary.
const HEARTH_SUPABASE_URL = "https://wvxgjkwqrjqbzdrojqoa.supabase.co";
const HEARTH_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_lcJk3K_rlrHl5aA4qYR6GA_vcKcKgco";
(async function initHearthAuth(){
  const statusEl=$("authStatus"), messageEl=$("authMessage"), signInBtn=$("googleSignIn");
  const signedArea=$("signedInArea"), signedUser=$("signedInUser"), householdForm=$("householdForm");
  const connectSwiggyBtn=$("connectSwiggy"); const connectGmailBtn=$("connectGmail"); const scanGmailBtn=$("scanGmail"); const gmailOrdersEl=$("gmailOrders"); const gmailImportStatus=$("gmailImportStatus"); let activeHouseholdId=null; let gmailConnectHandled=false;
  if(!window.supabase?.createClient){messageEl.textContent="Sign-in could not load. Check your internet connection and refresh.";return;}
  // Read any OAuth error before Supabase processes the URL, so a failed Google return is shown, not hidden.
  const callbackParams=new URLSearchParams(window.location.hash.slice(1)||window.location.search);
  const callbackError=callbackParams.get("error_description")||callbackParams.get("error");
  const client=window.supabase.createClient(HEARTH_SUPABASE_URL,HEARTH_SUPABASE_PUBLISHABLE_KEY);
  window.hearthSupabase=client;
  // Register before any async household lookups so the OAuth callback session (including
  // Google provider tokens) is captured as soon as Supabase restores it after redirect.
  client.auth.onAuthStateChange((event,nextSession)=>{
    if(event!=="INITIAL_SESSION")setTimeout(()=>setSignedIn(nextSession),0);
  });
  // The redirect delivers the session twice (SIGNED_IN and getSession). Handle one at a time and skip
  // repeats, otherwise two households are created and status messages overwrite each other.
  let sessionQueue=Promise.resolve(),readyUserId=null;
  const setSignedIn=session=>sessionQueue=sessionQueue.then(()=>applySession(session)).catch(()=>{messageEl.textContent="Something went wrong while loading your home. Please refresh.";});
  const applySession=async session=>{
    const user=session?.user;
    if(user&&user.id===readyUserId)return;
    readyUserId=null;activeHouseholdId=null;
    if(!user){
      gmailOrdersEl.innerHTML="";connectGmailBtn.textContent="Connect Gmail";connectGmailBtn.disabled=false;scanGmailBtn.disabled=true;connectSwiggyBtn.disabled=true;
      gmailImportStatus.textContent="Connect Gmail, then scan for Swiggy Instamart order emails. Nothing is added to stock until reviewed.";
      $("householdLabel").textContent="Your home";
    }
    statusEl.textContent=user?"Signed in":"Not signed in";
    messageEl.textContent=user?"You are signed in. Create a household to set up your shared home.":"Sign in with Google, then create a shared home.";
    signInBtn.hidden=!!user; signedArea.hidden=!user;
    if(user){
      signedUser.textContent="Signed in as "+(user.email||user.user_metadata?.full_name||"Google account");
      const {data:members,error}=await client.from("household_members").select("household_id,role").eq("user_id",user.id).order("joined_at");
      if(error){messageEl.textContent="Signed in, but household lookup failed. Please refresh or try again.";return;}
      let homes=[];
      if(members?.length){
        const ids=members.map(x=>x.household_id);
        const {data,error:homesError}=await client.from("households").select("id,name").in("id",ids).order("created_at");
        if(homesError||!data?.length){messageEl.textContent="Signed in, but your home could not be loaded. Please refresh or try again.";return;}
        homes=data;
      }
      if(!homes.length){
        const {data:newHomeId,error:createError}=await client.rpc("create_household",{household_name:"My Home"});
        if(createError){
          messageEl.textContent="You're signed in, but Hearth couldn't create My Home automatically. You can retry or create it below.";
          householdForm.hidden=false;
          return;
        }
        const {data:newHome,error:homeError}=await client.from("households").select("id,name").eq("id",newHomeId).single();
        if(homeError||!newHome){
          messageEl.textContent="Your home was created, but Hearth couldn't load it. Please refresh.";
          return;
        }
        homes=[newHome];
      }
      activeHouseholdId=homes[0].id;readyUserId=user.id;
      messageEl.textContent="Welcome home. Your household is ready.";
      $("householdLabel").textContent=homes[0].name;
      householdForm.hidden=true;
      if(connectSwiggyBtn)connectSwiggyBtn.disabled=false;
      if(connectGmailBtn){const {data:gmailAccount}=await client.from("connected_accounts").select("account_label,status").eq("household_id",activeHouseholdId).eq("user_id",user.id).eq("provider","gmail").maybeSingle();if(gmailAccount?.status==="connected"){connectGmailBtn.textContent="Gmail connected";connectGmailBtn.disabled=true;if(scanGmailBtn)scanGmailBtn.disabled=false;await loadImportedGmailOrders();}else{connectGmailBtn.textContent="Connect Gmail";connectGmailBtn.disabled=false;if(scanGmailBtn)scanGmailBtn.disabled=true;}}
      await finishGmailConnection(session);
    }
  };
  // supabase-js hides the function's JSON error body behind a generic message; read the real reason.
  async function functionError(data,error,fallback){
    let body=data;
    if(error?.context?.json)body=await error.context.json().catch(()=>null);
    return new Error(body?.detail||body?.error||error?.message||fallback);
  }
  async function finishGmailConnection(session){
    if(sessionStorage.getItem("hearth_gmail_connect_pending")!=="1"||gmailConnectHandled||!activeHouseholdId)return;
    gmailConnectHandled=true;
    if(!session?.provider_token){
      messageEl.textContent="Google sign-in completed, but Supabase did not return the Gmail provider access token. Your household sign-in is still active; click Reconnect Gmail to retry the separate mailbox permission.";
      connectGmailBtn.disabled=false;connectGmailBtn.textContent="Reconnect Gmail";
      sessionStorage.removeItem("hearth_gmail_connect_pending");
      return;
    }
    connectGmailBtn.disabled=true;connectGmailBtn.textContent="Securing Gmail connection…";
    try{
      const {data,error}=await client.functions.invoke("gmail-connect",{body:{
        household_id:activeHouseholdId,
        access_token:session.provider_token,
        refresh_token:session.provider_refresh_token,
        expires_in:session.expires_in
      }});
      if(error||!data?.connected)throw await functionError(data,error,"Could not save Gmail connection");
      connectGmailBtn.textContent="Gmail connected";
      connectGmailBtn.disabled=true;
      if(scanGmailBtn)scanGmailBtn.disabled=false;
      messageEl.textContent="Gmail is connected for read-only access ("+data.email+")."+(data.refresh_available?"":" This authorization may need reconnecting when its access token expires.");
      gmailImportStatus.textContent="Gmail connected. Tap Scan Gmail orders to search for Swiggy and Instamart emails.";
      await loadImportedGmailOrders();
      toast("Gmail connected");
    }catch(err){
      connectGmailBtn.disabled=false;connectGmailBtn.textContent="Reconnect Gmail";
      messageEl.textContent="Gmail connection could not be completed: "+(err.message||"Please try again.");
    }finally{
      sessionStorage.removeItem("hearth_gmail_connect_pending");
    }
  }
  async function loadImportedGmailOrders(){
    if(!activeHouseholdId||!gmailOrdersEl)return;
    const {data,error}=await client.from("imported_orders").select("id,order_type,status,ordered_at,provider_order_id,order_lines(product_name,ordered_quantity,unit,line_status)").eq("household_id",activeHouseholdId).eq("provider","gmail").order("ordered_at",{ascending:false}).limit(100);
    if(error){gmailImportStatus.textContent="Could not load imported Gmail orders: "+error.message;return;}
    if(!data?.length){gmailOrdersEl.innerHTML="";gmailImportStatus.textContent="No matching Swiggy emails imported yet. Tap Scan Gmail orders to search your mailbox.";return;}
    gmailOrdersEl.innerHTML=data.map(o=>'<article class="item"><div class="item-icon">'+(o.order_type==="grocery"?"🛒":"🍽️")+'</div><div class="item-main"><b>'+(o.order_type==="grocery"?"Swiggy Instamart grocery":"Swiggy restaurant order")+'</b><small>'+safe(o.status.replaceAll("_"," "))+' · '+(o.ordered_at?new Date(o.ordered_at).toLocaleDateString():"Date unknown")+' · '+(o.order_lines?.length||0)+' item lines</small><small>'+(o.order_lines||[]).map(x=>safe(x.product_name)+" · "+x.ordered_quantity+" "+safe(x.unit||"")).join("; ")+'</small></div></article>').join("");
    gmailImportStatus.textContent=data.length+" Gmail order email(s) found. Check details before adding delivered groceries to stock.";
  }
  if(scanGmailBtn){
    scanGmailBtn.addEventListener("click",async()=>{
      if(!activeHouseholdId)return;
      scanGmailBtn.disabled=true;scanGmailBtn.textContent="Scanning mailbox…";gmailImportStatus.textContent="Searching Gmail for Swiggy and Instamart emails. This may take a little while.";
      try{
        const {data,error}=await client.functions.invoke("gmail-import",{body:{household_id:activeHouseholdId}});
        if(error||!data?.ok)throw await functionError(data,error,"Gmail scan failed");
        gmailImportStatus.textContent="Scan complete: "+data.scanned+" messages checked, "+data.imported+" new orders imported, "+data.duplicates+" duplicates skipped, "+data.skipped+" skipped.";
        await loadImportedGmailOrders();toast("Gmail scan complete");
      }catch(err){gmailImportStatus.textContent="Gmail scan failed: "+(err.message||"Please reconnect Gmail and try again.");}
      finally{scanGmailBtn.disabled=false;scanGmailBtn.textContent="Scan Gmail orders";}
    });
  }
  if(connectGmailBtn){
    connectGmailBtn.addEventListener("click",async()=>{
      if(!activeHouseholdId){messageEl.textContent="Sign in first; Hearth will create My Home automatically.";return;}
      connectGmailBtn.disabled=true;connectGmailBtn.textContent="Opening Google…";
      sessionStorage.setItem("hearth_gmail_connect_pending","1");
      const redirectTo=window.location.origin+window.location.pathname;
      const {error}=await client.auth.signInWithOAuth({provider:"google",options:{
        scopes:"https://www.googleapis.com/auth/gmail.readonly",
        queryParams:{access_type:"offline",prompt:"consent",include_granted_scopes:"true"},
        redirectTo
      }});
      if(error){
        messageEl.textContent="Could not start Gmail authorization: "+error.message;
        sessionStorage.removeItem("hearth_gmail_connect_pending");
        connectGmailBtn.disabled=false;connectGmailBtn.textContent="Connect Gmail";
      }
    });
  }
  signInBtn.addEventListener("click",async()=>{
    signInBtn.disabled=true;signInBtn.textContent="Opening Google…";
    const {error}=await client.auth.signInWithOAuth({provider:"google",options:{redirectTo:window.location.href}});
    if(error){toast("Google sign-in is not configured yet");messageEl.textContent=error.message;signInBtn.disabled=false;signInBtn.textContent="Continue with Google";}
  });
  householdForm.addEventListener("submit",async e=>{
    e.preventDefault();const name=$("householdName").value.trim();if(!name)return;
    const {data,error}=await client.rpc("create_household",{household_name:name});
    if(error){messageEl.textContent="Could not create household: "+error.message;return;}
    $("householdName").value="";const {data:home}=await client.from("households").select("id,name").eq("id",data).single();if(home){activeHouseholdId=home.id;$("householdLabel").textContent=home.name;householdForm.hidden=true;messageEl.textContent="Your household is ready. You can connect Swiggy Instamart once provider access is approved."; if(connectSwiggyBtn)connectSwiggyBtn.disabled=false;}toast("Household created");
  });
  $("signOut").addEventListener("click",async()=>{const {error}=await client.auth.signOut();if(error)toast("Could not sign out");});
  if(connectSwiggyBtn){connectSwiggyBtn.addEventListener("click",async()=>{if(!activeHouseholdId){toast("Create a household first");return;}connectSwiggyBtn.disabled=true;connectSwiggyBtn.textContent="Starting secure connection…";try{const {data,error}=await client.functions.invoke("swiggy-oauth-start",{body:{household_id:activeHouseholdId}});if(error||!data?.authorization_url)throw new Error(data?.error||error?.message||"Could not start Swiggy authorization");window.location.assign(data.authorization_url);}catch(err){messageEl.textContent="Swiggy connection could not start: "+(err.message||"Please try again later.");connectSwiggyBtn.disabled=false;connectSwiggyBtn.textContent="Connect Swiggy Instamart";}});}
  const params=new URLSearchParams(window.location.search);if(params.get("swiggy")==="connected"){toast("Swiggy account connected");history.replaceState({},document.title,window.location.pathname);}else if(params.get("swiggy")==="denied"){toast("Swiggy authorization was cancelled");history.replaceState({},document.title,window.location.pathname);}
  const {data:{session}}=await client.auth.getSession();
  if(callbackError){
    // Do not let a leftover session from before the failed attempt look like a new Gmail grant.
    sessionStorage.removeItem("hearth_gmail_connect_pending");
    history.replaceState({},document.title,window.location.pathname);
  }
  await setSignedIn(session);
  if(callbackError)messageEl.textContent="Google did not complete the connection: "+callbackError;
})();