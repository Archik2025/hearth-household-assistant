// Decides what to cook, use first and buy again. Plain rules over names and dates: no AI, no network.
(() => {
  // First match wins, so packaged and flavoured products are recognised before raw ingredients
  // ("Cream & Onion chips" is a snack, not an onion). days = how long it typically keeps; an estimate.
  const RULES = [
    ["home", null, /\b(flyer|wipes?|tissues?|toothbrush|toothpaste|incense|agarbatti|cigarettes?|gold flake|marlboro|\d+ sticks|flex box|socket|charger|cable|bulb|battery|batteries|trunks?|socks|t-?shirt|soap|shampoo|detergent|surf excel|ariel|vim|harpic|lizol|comfort|cleaner|string lights?|lights?|diya|toran|incense|puja|cutlery|gift set|extension board|power plate|dishwash|handwash|sanitary|diapers?|napkins?|foil|garbage)\b/],
    ["other", "noodles", /\bnoodles?\b/, "Noodles"],
    ["snack", null, /\b(chips|crisps|namkeens?|popcorn|cheetos|good day|crackers?|date bites|biscuits?|cookies?|chocolates?|candy|candies|ladoos?|chakli|bhaja|nimki|sev|bhujia|kombucha|soft drink|cola|soda|juice|snacks?|kitkat|snickers|pringles|lay's|bar|cake|ice cream|roasted peanuts?|dry fruit|rusk|ginger ale|chikki|makhana|khakhra|muesli)\b/],
    ["basics", "gingergarlic", /\bginger[ -]*(and |& )?garlic paste\b/, "Ginger garlic paste"],
    ["basics", null, /\b(ketchup|sauce|pickle|jam|mayonnaise|honey|sugar|salt|tea|coffee)\b/],
    ["basics", "peanutbutter", /\bpeanut butter\b/, "Peanut butter"],
    ["fresh", "bread", /\b(bread|loaf|pav|buns?)\b(?! (crumbs|flour))/, "Bread", 4],
    ["basics", null, /\b(kashmiri chilli|chilli whole)\b/],
    ["basics", null, /\b(kasuri methi|masala|powder|pepper|jeera|cumin|turmeric|haldi|seeds?|chill?i flakes|spice mix|oregano|coconut milk|rice flour|corn ?flour)\b/],
    ["fresh", "batter", /\bbatter\b/, "Batter", 5],
    ["fresh", "sausage", /\bsausages?\b/, "Sausages", 5],
    ["fresh", "chicken", /\bchicken\b/, "Chicken", 2],
    ["fresh", "egg", /\beggs?\b/, "Eggs", 21],
    ["fresh", "paneer", /\bpaneer\b/, "Paneer", 7],
    ["fresh", "curd", /\b(curd|dahi|yogh?urt)\b/, "Curd", 5],
    ["fresh", "butter", /\bbutter\b/, "Butter", 60],
    ["basics", "milk", /\b(milk|amul taaza)\b.*\b(tetra|uht)\b/, "Milk"], // Long-life packs keep unopened.
    ["fresh", "milk", /\bmilk\b/, "Milk", 3],
    ["basics", "oil", /\b(oil|ghee)\b/, "Oil"],
    ["basics", "poha", /\b(poha|avalakki|flattened rice)\b/, "Poha"],
    ["basics", "rice", /\b(rice|basmati)\b/, "Rice"],
    ["basics", "atta", /\b(atta|wheat flour)\b/, "Atta"],
    ["basics", "rava", /\b(rava|sooji|suji|semolina)\b/, "Rava"],
    ["basics", "besan", /\bbesan\b/, "Besan"],
    ["basics", "pasta", /\b(pasta|macaroni|spaghetti|penne)\b/, "Pasta"],
    ["basics", "dal", /\b(dal|daal|lentils?)\b/, "Dal"],
    ["basics", "chickpeas", /\b(chickpeas?|chana|chole)\b/, "Chickpeas"],
    ["fresh", "broadbeans", /\b(broad beans|avarekalu|avarekai)\b/, "Broad beans", 4],
    ["fresh", "beans", /\bbeans\b/, "Beans", 5],
    ["fresh", "beetroot", /\bbeetroots?\b/, "Beetroot", 10],
    ["fresh", "carrot", /\bcarrots?\b/, "Carrot", 10],
    ["fresh", "sweetpotato", /\bsweet potato(es)?\b/, "Sweet potato", 14],
    ["fresh", "potato", /\bpotato(es)?\b/, "Potato", 21],
    ["fresh", "springonion", /\bspring onions?\b/, "Spring onion", 5],
    ["fresh", "coconut", /\btender coconuts?\b/, "Tender coconut", 5],
    ["fresh", "fish", /\b(fish|basa|catla|rohu|salmon|prawns?|pomfret|surmai)\b/, "Fish", 2],
    ["fresh", "onion", /\bonions?\b/, "Onion", 21],
    ["fresh", "tomato", /\btomato(es)?\b/, "Tomato", 6],
    ["fresh", "capsicum", /\bcapsicums?\b/, "Capsicum", 6],
    ["fresh", "cauliflower", /\bcauliflowers?\b/, "Cauliflower", 6],
    ["fresh", "broccoli", /\bbroccoli\b/, "Broccoli", 4],
    ["fresh", "cabbage", /\bcabbages?\b/, "Cabbage", 14],
    ["fresh", "mushroom", /\bmushrooms?\b/, "Mushroom", 3],
    ["fresh", "gourd", /\b(bottle gourd|lauki|sorekaayi)\b/, "Bottle gourd", 7],
    ["fresh", "okra", /\b(okra|lad(y|ies)'?s? ?finger|bhindi)\b/, "Okra", 4],
    ["fresh", "brinjal", /\b(brinjals?|eggplants?|baingan)\b/, "Brinjal", 5],
    ["fresh", "spinach", /\b(spinach|palak)\b/, "Spinach", 2],
    ["fresh", "lettuce", /\blettuce\b/, "Lettuce", 4],
    ["fresh", "cucumber", /\bcucumbers?\b/, "Cucumber", 6],
    ["fresh", "peas", /\bpeas\b/, "Peas"],
    ["fresh", "ginger", /\bginger\b/, "Ginger", 14],
    ["fresh", "garlic", /\bgarlic\b/, "Garlic", 30],
    ["fresh", "lemon", /\b(lemons?|limes?)\b/, "Lemon", 14],
    ["fresh", "chilli", /\bchill?i(es)?\b/, "Green chilli", 10],
    ["fresh", "coriander", /\b(coriander|dhaniya)\b/, "Coriander", 4],
    ["fresh", "banana", /\bbananas?\b/, "Banana", 4],
    ["fresh", "fruit", /\b(apples?|oranges?|grapes|papaya|mango(es)?|guava|pomegranate|watermelon)\b/, "Fruit", 6],
  ];
  const LABELS = Object.fromEntries(RULES.filter(rule => rule[1]).map(rule => [rule[1], rule[3]]));
  function identify(name) {
    const text = String(name).toLowerCase().replace(/[’‘]/g, "'");
    const rule = RULES.find(([, , pattern]) => pattern.test(text));
    return rule ? { kind: rule[0], key: rule[1], days: rule[4] || null } : { kind: "other", key: null, days: null };
  }

  // [name, minutes, needed, also good with it, steps, true if at least one of the "also good" is essential]
  const RECIPES = [
    ["Beetroot poriyal", 20, ["beetroot"], ["onion", "chilli"], ["Peel and finely chop the beetroot.", "Heat oil, crackle mustard seeds, then fry onion and chilli if you have them.", "Add beetroot, salt and a splash of water. Cover and cook 12–15 minutes until soft.", "Finish with grated coconut if you like."]],
    ["Beetroot chapati", 30, ["beetroot", "atta"], [], ["Boil or steam the beetroot until soft, then blend it smooth.", "Knead into atta with salt and a little cumin. Rest 10 minutes.", "Roll out and cook on a hot tawa with a little oil."]],
    ["Broad bean curry (avarekalu saaru)", 40, ["broadbeans", "onion", "tomato"], ["gingergarlic"], ["Boil the beans in salted water until completely soft, about 20 minutes. Drain.", "Fry onion, ginger garlic paste and tomato until thick.", "Add chilli and coriander powder, the beans and a cup of water. Simmer 10 minutes."]],
    ["Broad bean stir-fry", 30, ["broadbeans"], ["onion", "chilli"], ["Boil the beans in salted water until completely soft, about 20 minutes. Drain.", "Crackle mustard seeds in oil, then soften onion and chilli.", "Toss in the beans with turmeric and salt for 5 minutes."]],
    ["Masala toast", 15, ["bread", "onion"], ["tomato", "capsicum", "chilli"], ["Finely chop the vegetables and cook 3–4 minutes with salt, turmeric and chilli powder.", "Toast the bread on a tawa with a little butter or oil.", "Pile the vegetables on top and serve hot."]],
    ["Vegetable sandwich", 10, ["bread"], ["cucumber", "tomato", "beetroot", "onion", "butter"], ["Butter the bread.", "Layer thin slices of whatever vegetables you have. Use cooked beetroot.", "Season with salt and pepper, then toast if you like."], true],
    ["Bread upma", 15, ["bread", "onion"], ["tomato", "chilli", "lemon"], ["Cut the bread into cubes.", "Crackle mustard seeds, soften onion, chilli and tomato with turmeric and salt.", "Toss in the bread for 2–3 minutes. Finish with lemon."]],
    ["French toast", 10, ["bread", "egg", "milk"], ["butter"], ["Whisk eggs with a splash of milk and a little sugar or salt.", "Dip the bread and fry in butter until golden on both sides."]],
    ["Masala omelette", 10, ["egg", "onion"], ["tomato", "chilli", "coriander", "bread"], ["Beat eggs with chopped onion, chilli, tomato and salt.", "Cook in a hot oiled pan, 2 minutes each side.", "Serve with toast."]],
    ["Egg curry", 30, ["egg", "onion", "tomato"], ["gingergarlic"], ["Hard-boil and peel the eggs.", "Fry onion until brown, add ginger garlic paste, tomato and spices. Cook until thick.", "Add water, simmer 5 minutes, then add the eggs."]],
    ["Egg fried rice", 20, ["egg", "rice"], ["onion", "carrot", "beans", "capsicum"], ["Cook and cool the rice.", "Scramble the eggs and set aside. Stir-fry chopped vegetables on high heat.", "Add rice, egg, salt and pepper. Toss 3 minutes."]],
    ["Aloo gobi", 30, ["potato", "cauliflower"], ["onion", "tomato", "gingergarlic"], ["Cut potato and cauliflower into small pieces.", "Fry onion and ginger garlic paste, then add turmeric, chilli and coriander powder.", "Add the vegetables, cover and cook 15–20 minutes until tender."]],
    ["Jeera aloo", 25, ["potato"], ["chilli", "coriander", "lemon"], ["Boil, peel and cube the potatoes.", "Crackle cumin in oil, add turmeric, chilli powder and salt.", "Fry the potatoes until the edges crisp."]],
    ["Aloo paratha", 40, ["potato", "atta"], ["chilli", "coriander", "butter"], ["Mash boiled potato with salt, chilli and spices.", "Stuff into balls of atta dough and roll out gently.", "Cook on a hot tawa with butter or oil."]],
    ["Dal tadka", 35, ["dal"], ["onion", "tomato", "gingergarlic", "rice"], ["Pressure cook the dal with turmeric and salt until soft.", "Fry cumin, onion, ginger garlic paste and tomato.", "Stir into the dal and simmer 5 minutes."]],
    ["Vegetable khichdi", 35, ["rice", "dal"], ["carrot", "beans", "peas", "potato"], ["Rinse rice and dal together.", "Fry cumin and chopped vegetables for 2 minutes in a pressure cooker.", "Add rice, dal, turmeric, salt and 4 cups water per cup. Cook 4 whistles."]],
    ["Vegetable pulao", 35, ["rice", "onion"], ["carrot", "beans", "peas", "gingergarlic", "cauliflower"], ["Soak the rice 15 minutes.", "Fry whole spices, onion, ginger garlic paste and vegetables.", "Add drained rice and twice as much water. Cover and cook until done."]],
    ["Tomato rice", 25, ["rice", "tomato", "onion"], ["gingergarlic", "chilli"], ["Cook the rice.", "Fry onion, ginger garlic paste and tomato with chilli powder until thick.", "Mix with the rice."]],
    ["Lemon rice", 20, ["rice", "lemon"], ["chilli"], ["Cook and cool the rice.", "Crackle mustard seeds with chilli and turmeric.", "Toss with the rice, salt and lemon juice."]],
    ["Curd rice", 15, ["rice", "curd"], ["cucumber", "chilli"], ["Cook the rice soft and let it cool.", "Mix in curd and salt.", "Top with mustard seeds crackled in oil."]],
    ["Paneer bhurji", 15, ["paneer", "onion"], ["tomato", "capsicum", "chilli"], ["Crumble the paneer.", "Cook onion, tomato and capsicum with turmeric and chilli powder.", "Add paneer and cook 3 minutes."]],
    ["Kadai paneer", 30, ["paneer", "capsicum", "onion", "tomato"], ["gingergarlic"], ["Fry onion, ginger garlic paste and tomato with spices until thick.", "Add capsicum and cook 4 minutes.", "Add paneer cubes and kasuri methi, and simmer 3 minutes."]],
    ["Chicken curry", 45, ["chicken", "onion", "tomato"], ["gingergarlic", "curd"], ["Brown the onion, then add ginger garlic paste, tomato and spices.", "Add the chicken and fry 5 minutes.", "Add water, cover and simmer 25–30 minutes until cooked right through."]],
    ["Pepper chicken", 35, ["chicken", "onion"], ["gingergarlic", "lemon"], ["Mix chicken with ginger garlic paste, salt and turmeric.", "Fry sliced onion until brown, add chicken and cover.", "Cook until done right through, then add plenty of black pepper and cook dry."]],
    ["Sausage and egg breakfast", 15, ["sausage", "egg"], ["bread", "mushroom", "tomato"], ["Cook the sausages in a pan until hot right through.", "Fry or scramble the eggs in the same pan.", "Serve with toast."]],
    ["Mushroom pepper fry", 20, ["mushroom", "onion"], ["capsicum", "gingergarlic"], ["Slice mushrooms and onion.", "Fry the onion, then add mushrooms on high heat until the water dries.", "Season with salt and plenty of black pepper."]],
    ["Garlic broccoli stir-fry", 15, ["broccoli"], ["carrot", "capsicum", "gingergarlic"], ["Cut into small florets.", "Stir-fry in hot oil with ginger garlic paste for 5–6 minutes.", "Season with salt and pepper."]],
    ["Cabbage poriyal", 20, ["cabbage"], ["carrot", "peas", "chilli"], ["Shred the cabbage.", "Crackle mustard seeds, add chilli and turmeric.", "Add cabbage and salt, and cook 8–10 minutes."]],
    ["Beans and carrot poriyal", 20, ["beans", "carrot"], ["onion", "chilli"], ["Chop everything small.", "Crackle mustard seeds and soften the onion.", "Add vegetables, salt and a splash of water. Cover 10 minutes."]],
    ["Lauki sabzi", 25, ["gourd"], ["tomato", "onion", "gingergarlic"], ["Peel and cube the gourd.", "Fry cumin, onion and tomato with spices.", "Add gourd and salt, cover and cook 15 minutes."]],
    ["Bhindi fry", 20, ["okra"], ["onion"], ["Wash, dry completely and slice.", "Fry in hot oil without a lid for 10 minutes.", "Add onion, salt, turmeric and chilli powder, and cook 5 minutes more."]],
    ["Palak dal", 35, ["spinach", "dal"], ["tomato", "gingergarlic"], ["Pressure cook the dal with turmeric.", "Fry cumin, ginger garlic paste and tomato, then wilt the spinach.", "Combine and simmer 5 minutes."]],
    ["Vegetable noodles", 15, ["noodles"], ["cabbage", "carrot", "capsicum", "egg", "peas"], ["Stir-fry chopped vegetables on high heat for 3 minutes.", "Cook the noodles as the pack says.", "Mix together and serve."], true],
    ["Vegetable pasta", 25, ["pasta", "tomato"], ["onion", "capsicum", "broccoli", "mushroom"], ["Boil the pasta in salted water.", "Cook onion, tomato and vegetables into a thick sauce.", "Toss with the pasta and black pepper."]],
    ["Kanda poha", 15, ["poha", "onion"], ["potato", "chilli", "lemon", "peas"], ["Rinse the poha and drain.", "Crackle mustard seeds and soften onion and chilli with turmeric.", "Add poha and salt, and steam 2 minutes. Finish with lemon."]],
    ["Vegetable upma", 20, ["rava", "onion"], ["carrot", "beans", "peas", "chilli"], ["Dry-roast the rava until fragrant.", "Crackle mustard seeds and cook the vegetables.", "Add 2½ cups water per cup of rava, boil, then stir in the rava until thick."]],
    ["Cucumber raita", 5, ["cucumber", "curd"], ["onion"], ["Grate or chop the cucumber.", "Mix into curd with salt and roasted cumin."]],
    ["Fresh salad", 10, ["cucumber"], ["lettuce", "tomato", "onion", "lemon", "carrot"], ["Chop everything.", "Season with salt, pepper and lemon."]],
  ].map(([name, minutes, needs, extras, steps, needsExtra = false]) => ({ name, minutes, needs, extras, steps, needsExtra }));

  const DAY = 864e5;
  const midnight = value => { const d = String(value).length === 10 ? new Date(value + "T00:00") : new Date(value); d.setHours(0, 0, 0, 0); return d; };
  const daysBetween = (from, to) => Math.round((midnight(to) - midnight(from)) / DAY);

  function daysLeft(item, now) {
    const { days } = identify(item.product_name);
    return days ? { left: days - daysBetween(item.added_at, now) } : null;
  }

  /* ---------- Names ---------- */
  const FRIDGE = new Set(["batter", "sausage", "chicken", "egg", "paneer", "curd", "bread", "butter", "milk"]);
  function section(name) {
    const { kind, key } = identify(name);
    return kind === "fresh" ? (FRIDGE.has(key) ? "fridge" : "produce") : kind;
  }
  const SIZE = /(\d+(?:\.\d+)?)\s*(kg|kilograms?|g|gm|gms|grams?|ml|l|ltr|litres?|liters?)\b(?!\s*(?:protein|sugar|fib|carb|fat))/i;
  const COUNT = /\bpack of (\d+)\b|\b(\d+)\s*(?:pcs|pieces|eggs)\b/i;
  // "Onion (Eerulli) 1 kg" -> "Onion". Packaged goods keep their brand, without sizes and slogans.
  function shortName(name) {
    const { kind, key } = identify(name);
    if (kind === "fresh" && key !== "fruit") return LABELS[key];
    const text = String(name).replace(/\([^)]*\)/g, " ").split(/\||, /)[0].replace(new RegExp(SIZE, "gi"), " ").replace(new RegExp(COUNT, "gi"), " ").replace(/[\s\-–,]+$/, "").replace(/\s+/g, " ").trim();
    return text || String(name);
  }
  // For small labels: what it is, without the brand and the praise. The full name stays in the item's details.
  const BRANDS = /^(supreme harvest|urban harvest|tata sampann|india gate|true elements|sweet karam coffee|open secret|go zero|karachi bakery|yoga ?bar|huber & holly|vs mani & co\.?|parry's white label|jk masale|milky mist|mother's recipe|britannia good day|britannia|sleepy owl|itc master chef|id fresh|noice|catch|fortune|daawat|amul|nandini|heritage|aashirvaad|everest|keya|bru|tata|farmley|mukharochak|bikano|cadbury|weikfield|ching's secret|yippee|hellmanns|d'lecta|beco|portronics|troovy|cycle|4700bc)\s+(?=\S)/i;
  const PRAISE = /\b(super|pure|premium|unpolished|himalayan|superior|desi|health|classic|original|fresh|everyday|farm|homestyle|gift|pasteurised|refined|multipack|pouch)\b/gi;
  function plainName(name) {
    const short = shortName(name).replace(/[’‘]/g, "'").replace(/\s*\(.*$/, ""), plain = short.replace(BRANDS, "").replace(PRAISE, " ").replace(/\s+/g, " ").trim();
    return /[a-z]{3}/i.test(plain) ? plain.charAt(0).toUpperCase() + plain.slice(1) : short;
  }
  /* ---------- Recipes ---------- */
  // Ingredient -> pantry row to finish first. Food past its typical life is left out.
  function onHand(pantry, now) {
    const have = new Map();
    const rows = pantry.map(item => ({ item, key: identify(item.product_name).key, left: daysLeft(item, now)?.left ?? 999 }))
      .filter(row => row.left >= 0);
    for (const row of rows.sort((a, b) => a.left - b.left)) if (row.key && !have.has(row.key)) have.set(row.key, row);
    return have;
  }
  function match(recipe, have) {
    const uses = [...recipe.needs, ...recipe.extras].filter(key => have.has(key)).map(key => have.get(key));
    return { ...recipe, uses: uses.map(row => row.item), missing: recipe.needs.filter(key => !have.has(key)), urgent: uses.filter(row => row.left <= 4).map(row => row.item),
      ready: recipe.needs.length > 0 && recipe.needs.every(key => have.has(key)) && (!recipe.needsExtra || recipe.extras.some(key => have.has(key))) };
  }
  const matchAll = (recipes, pantry, now = new Date()) => { const have = onHand(pantry, now); return recipes.map(recipe => match(recipe, have)); };
  function suggestMeals(pantry, now = new Date()) {
    return matchAll(RECIPES, pantry, now)
      .filter(meal => meal.missing.length < meal.needs.length && meal.missing.length <= 1 && (meal.ready || meal.missing.length))
      .filter(meal => !meal.needsExtra || meal.ready)
      .sort((a, b) => a.missing.length - b.missing.length || b.urgent.length - a.urgent.length || b.uses.length - a.uses.length || (a.minutes || 999) - (b.minutes || 999));
  }

  const keyOf = name => { const found = identify(name); return found.key && found.key !== "fruit" ? found.key : String(name).toLowerCase().trim(); };
  /* ---------- The plan: everything on the page, from order history alone ---------- */
  const PLURAL = { tomato: "tomatoes", onion: "onions", potato: "potatoes", carrot: "carrots", cucumber: "cucumbers", banana: "bananas", lemon: "lemons", mushroom: "mushrooms", chilli: "green chillies", capsicum: "capsicums", coconut: "tender coconuts", sweetpotato: "sweet potatoes", springonion: "spring onions" };
  // The way a person would say it: "onions", "milk", "Toor Dal".
  const spoken = name => { const { key } = identify(name); return PLURAL[key] || (key && key !== "fruit" ? LABELS[key].toLowerCase() : plainName(name)); };
  const list = names => names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names.at(-1);
  const title = text => text.charAt(0).toUpperCase() + text.slice(1);
  const AHEAD = 10; // "Buy" means: probably needed within this many days.
  const HALF = 45; // A purchase this many days old counts half as much as one today, so habits can change.

  // Food only -> its purchases, oldest first. Two orders on one day are one purchase.
  function purchases(orders, now) {
    const found = new Map();
    const past = orders.filter(order => order.order_type === "grocery" && order.status === "delivered" && new Date(order.delivered_at) <= now).sort((a, b) => new Date(a.delivered_at) - new Date(b.delivered_at));
    for (const order of past) for (const line of order.order_lines) {
      if (!["produce", "fridge", "basics"].includes(section(line.product_name))) continue;
      const key = keyOf(line.product_name), at = midnight(order.delivered_at).getTime(), amount = Number(line.ordered_quantity) || 1;
      const row = found.get(key) || { key, buys: [] }, last = row.buys.at(-1);
      // Someone can have taken a line out because it never arrived. It still shows the habit, but it isn't at home.
      const arrived = line.delivered_quantity == null || Number(line.delivered_quantity) > 0;
      if (last?.at === at) { last.amount += amount; last.arrived ||= arrived; } else row.buys.push({ at, amount, arrived });
      row.product = line.product_name; row.name = title(spoken(line.product_name));
      found.set(key, row);
    }
    return { rows: [...found.values()], first: past[0] && midnight(past[0].delivered_at).getTime(), count: past.length };
  }
  // Adds how often it is bought (recent months count more), how long the last purchase should last,
  // and the chance it is bought again within AHEAD days.
  function rhythm(row, first, now) {
    const ago = at => daysBetween(at, now), weight = days => 2 ** (-days / HALF);
    const span = Math.max(14, ago(first));
    const rate = row.buys.reduce((sum, buy) => sum + weight(ago(buy.at)), 0) / (HALF / Math.LN2 * (1 - weight(span)));
    const last = row.buys.at(-1), usual = row.buys.reduce((sum, buy) => sum + buy.amount, 0) / row.buys.length;
    const every = 1 / rate, lasts = every * Math.min(2, Math.max(0.6, last.amount / usual)), since = ago(last.at), used = since / lasts;
    // What the page says is the plain average gap over the latest purchases, so anyone can check it. The estimate above is only for deciding.
    const recent = row.buys.slice(-7), gap = (last.at - recent[0].at) / DAY / Math.max(1, recent.length - 1);
    return { ...row, times: row.buys.length, every: Math.max(1, Math.round(gap)), lasts, since, used, chance: (1 - Math.exp(-rate * AHEAD)) * (used + AHEAD / 2 / lasts < 0.8 ? 0.5 : 1) };
  }
  function toBuy(rows, first, now) {
    const due = rows.filter(row => row.buys.length >= 3).map(row => rhythm(row, first, now)).filter(row => row.used >= 0.65).sort((a, b) => b.chance - a.chance);
    const buy = due.filter(row => row.chance >= SURE).slice(0, 5);
    return { buy, maybe: due.filter(row => !buy.includes(row) && row.chance >= PERHAPS).slice(0, 4) };
  }
  const SURE = 0.3, PERHAPS = 0.2; // Tuned on nine months of one home’s orders: about two in three "buy" items were bought within AHEAD days.
  // left is only for food that spoils within two weeks. It is typical, not a real expiry date.
  function plan(orders, now = new Date()) {
    const { rows, first, count } = purchases(orders, now), { buy, maybe } = toBuy(rows, first, now);
    // What is probably still at home: the newest purchase of each thing, until it is usually used up or past its best.
    const home = rows.filter(row => row.buys.at(-1).arrived).map(row => {
      const { days } = identify(row.product), known = row.buys.length >= 3 ? rhythm(row, first, now) : null, since = daysBetween(row.buys.at(-1).at, now);
      return { ...row, since, left: days && days <= 14 ? days - since : null, until: Math.min(days ?? 60, known ? Math.max(3, known.lasts * 1.2) : 60) };
    }).filter(row => row.since <= row.until);
    const eat = home.filter(row => row.left !== null && row.left <= 3).sort((a, b) => a.left - b.left).slice(0, 5);
    const meals = suggestMeals(home.map(row => ({ id: row.key, product_name: row.product, added_at: new Date(row.buys.at(-1).at).toISOString() })), now).filter(meal => meal.ready);
    // The best few take turns, so the page isn't the same every evening.
    const cook = meals.length ? meals[Math.floor(midnight(now) / DAY) % Math.min(3, meals.length)] : null;
    return { count, buy, maybe, eat, cook, learning: !buy.length && !maybe.length && !rows.some(row => row.buys.length >= 3) };
  }
  // Checks Hearth against what really happened: for each past day, was its list bought in the next days?
  function score(orders, now = new Date(), days = 60) {
    let said = 0, right = 0;
    for (let day = 0; day < days; day++) {
      const then = new Date(now - (AHEAD + day) * DAY), until = new Date(+then + AHEAD * DAY);
      const { buy, count } = plan(orders, then);
      if (count < 5) break;
      const later = new Set(purchases(orders, until).rows.filter(row => row.buys.at(-1).at > midnight(then).getTime()).map(row => row.key));
      said += buy.length; right += buy.filter(row => later.has(row.key)).length;
    }
    return { said, right };
  }
  // The weekly message, or "" when there is nothing worth interrupting someone for.
  function weekly(orders, now = new Date()) {
    const { buy, eat } = plan(orders, now), names = rows => list(rows.slice(0, 4).map(row => spoken(row.product)));
    return [buy.length ? `Buy ${names(buy)}.` : "", eat.length ? `Eat the ${names(eat)} first.` : ""].filter(Boolean).join(" ");
  }

  globalThis.HearthKitchen = { identify, keyOf, section, shortName, plainName, suggestMeals, spoken, purchases, plan, score, weekly, LABELS, RECIPES };
})();
