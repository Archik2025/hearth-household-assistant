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
  const connectSwiggyBtn=$("connectSwiggy"); let activeHouseholdId=null;
  if(!window.supabase?.createClient){
    messageEl.textContent="Loading secure sign-in…";
    signInBtn.disabled=true;
    try {
      const cdnUrls=[
        "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2",
        "https://unpkg.com/@supabase/supabase-js@2/dist/umd/supabase.js"
      ];
      let loaded=false;
      for(const src of cdnUrls){
        try{
          await new Promise((resolve,reject)=>{
            const script=document.createElement("script");
            const timeout=setTimeout(()=>{script.remove();reject(new Error("CDN load timed out"));},10000);
            script.src=src;
            script.onload=()=>{clearTimeout(timeout);resolve();};
            script.onerror=()=>{clearTimeout(timeout);reject(new Error("CDN load failed"));};
            document.head.appendChild(script);
          });
          if(window.supabase?.createClient){loaded=true;break;}
        }catch(_){}
      }
      if(!loaded) throw new Error("Could not load the sign-in library from either CDN.");
    } catch(loadError) {
      messageEl.textContent="Secure sign-in could not load. Please check your connection and refresh.";
      signInBtn.disabled=false;
      signInBtn.onclick=()=>{messageEl.textContent="The sign-in library is unavailable. Check whether your network blocks jsdelivr.net and unpkg.com, then refresh.";};
      return;
    }
  }
  if(!window.supabase?.createClient){
    messageEl.textContent="Secure sign-in did not initialize. Please refresh and try again.";
    signInBtn.disabled=false;
    return;
  }
  signInBtn.disabled=false;
  const client=window.supabase.createClient(HEARTH_SUPABASE_URL,HEARTH_SUPABASE_PUBLISHABLE_KEY);
  window.hearthSupabase=client;
  const setSignedIn=async session=>{
    const user=session?.user;
    statusEl.textContent=user?"Signed in":"Not connected";
    messageEl.textContent=user?"You are signed in. Create a household to set up your shared home.":"Sign in with Google, then create a shared home.";
    signInBtn.hidden=!!user; signedArea.hidden=!user;
    if(user){
      signedUser.textContent="Signed in as "+(user.email||user.user_metadata?.full_name||"Google account");
      const {data:members,error}=await client.from("household_members").select("household_id,role").eq("user_id",user.id);
      if(error){messageEl.textContent="Signed in, but household lookup failed. Please refresh or try again.";return;}
      if(members?.length){
        const ids=members.map(x=>x.household_id);
        const {data:homes}=await client.from("households").select("id,name").in("id",ids);
        if(homes?.length){activeHouseholdId=homes[0].id;messageEl.textContent="Your household is "+homes[0].name+". Household membership is ready."; $("householdLabel").textContent=homes[0].name; $("householdForm").hidden=true; if(connectSwiggyBtn)connectSwiggyBtn.disabled=false;}
      }
    }
  };
  signInBtn.addEventListener("click",async()=>{
    signInBtn.disabled=true;signInBtn.textContent="Opening Google…";
    messageEl.textContent="Connecting securely to Google…";
    try {
      const {data,error}=await client.auth.signInWithOAuth({provider:"google",options:{redirectTo:window.location.href}});
      if(error) throw error;
      if(data?.url) window.location.assign(data.url);
      else throw new Error("Supabase did not return a Google authorization URL.");
    } catch(error) {
      toast("Google sign-in could not start");
      messageEl.textContent="Sign-in error: "+(error.message||"Please try again.");
      signInBtn.disabled=false;signInBtn.textContent="Continue with Google";
    }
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
  const {data:{session}}=await client.auth.getSession();await setSignedIn(session);
  client.auth.onAuthStateChange((_event,nextSession)=>{setTimeout(()=>setSignedIn(nextSession),0);});
})();