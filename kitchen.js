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
    ["basics", null, /\b(kasuri methi|masala|powder|pepper|jeera|cumin|turmeric|haldi|seeds?|chill?i flakes|spice mix|oregano|coconut milk|rice flour|corn ?flour)\b/],
    ["fresh", "batter", /\bbatter\b/, "Batter", 5],
    ["fresh", "sausage", /\bsausages?\b/, "Sausages", 5],
    ["fresh", "chicken", /\bchicken\b/, "Chicken", 2],
    ["fresh", "egg", /\beggs?\b/, "Eggs", 21],
    ["fresh", "paneer", /\bpaneer\b/, "Paneer", 7],
    ["fresh", "curd", /\b(curd|dahi|yogh?urt)\b/, "Curd", 5],
    ["fresh", "bread", /\b(bread|loaf|pav|buns?)\b/, "Bread", 4],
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
    ["fresh", "potato", /\bpotato(es)?\b/, "Potato", 21],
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

  // Days left for one pantry item. A date the member entered always beats the typical figure.
  function daysLeft(item, now) {
    if (item.expires_on) return { left: daysBetween(now, item.expires_on), exact: true };
    const { days } = identify(item.product_name);
    return days ? { left: days - daysBetween(item.added_at, now), exact: false } : null;
  }
  function useFirst(pantry, now = new Date()) {
    return pantry.map(item => ({ item, ...daysLeft(item, now) })).filter(row => row.left !== undefined && row.left <= 7).sort((a, b) => a.left - b.left);
  }

  /* ---------- Names and amounts ---------- */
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
  const tidy = n => String(Math.round(n * 100) / 100);
  function measure(n, unit) {
    if (unit === "g" && n >= 1000) return tidy(n / 1000) + " kg";
    if (unit === "ml" && n >= 1000) return tidy(n / 1000) + " litre" + (n === 1000 ? "" : "s");
    return tidy(n) + " " + unit;
  }
  // What is left, in words. Pack sizes come only from the product's own name; nothing is guessed.
  function amountLeft(item, quantity = Number(item.quantity)) {
    const received = Number(item.quantity_received) || quantity, partly = quantity < received && quantity % 1 !== 0, about = partly ? "About " : "";
    if (quantity <= 0) return "None left";
    if (item.unit !== "item") return `${about}${tidy(quantity)} ${item.unit}`;
    const size = SIZE.exec(item.product_name), count = COUNT.exec(item.product_name);
    if (count) return `${about}${Math.max(1, Math.round(quantity * Number(count[1] || count[2])))} pieces`;
    if (size) {
      const unit = size[2].toLowerCase(), big = /^(k|l)/.test(unit);
      return about + measure(quantity * Number(size[1]) * (big ? 1000 : 1), /^(k|g)/.test(unit) ? "g" : "ml");
    }
    if (received === 1) return quantity === 1 ? "" : quantity > 0.3 ? "About half left" : "A little left";
    return partly ? `About ${tidy(Math.round(quantity * 2) / 2 || 0.5)} of ${tidy(received)} packs` : quantity === 1 ? "1 pack" : `${tidy(quantity)} packs`;
  }
  const LEVELS = [["None", 0], ["A little", 0.25], ["Half", 0.5], ["All", 1]];
  const share = item => Number(item.quantity) / (Number(item.quantity_received) || Number(item.quantity));
  const nearestLevel = item => LEVELS.reduce((best, level) => level[1] && Math.abs(level[1] - share(item)) < Math.abs(best[1] - share(item)) ? level : best, LEVELS[1])[1];
  const isLow = item => share(item) <= 0.3 && section(item.product_name) !== "other";

  /* ---------- Recipes ---------- */
  // A member's own recipe, in the same shape as the built-in ones. Lines Hearth can't place (salt, spices)
  // are shown but never reported as missing.
  function ownRecipe(row) {
    const keys = [...new Set(row.ingredients.map(line => identify(line)).filter(found => found.key && !["home", "snack"].includes(found.kind)).map(found => found.key))];
    return { ...row, own: true, needs: keys, extras: [], needsExtra: false, steps: row.steps.split(/\n+/).map(step => step.trim()).filter(Boolean) };
  }
  // Ingredient -> pantry row to finish first. Food past its date, or past its typical life unless
  // checked and kept, is left out.
  function onHand(pantry, now, checked) {
    const have = new Map();
    const rows = pantry.map(item => ({ item, key: identify(item.product_name).key, left: daysLeft(item, now)?.left ?? 999 }))
      .filter(row => row.left >= 0 || (!row.item.expires_on && checked(row.item)));
    for (const row of rows.sort((a, b) => a.left - b.left)) if (row.key && !have.has(row.key)) have.set(row.key, row);
    return have;
  }
  function match(recipe, have) {
    const uses = [...recipe.needs, ...recipe.extras].filter(key => have.has(key)).map(key => have.get(key));
    return { ...recipe, uses: uses.map(row => row.item), missing: recipe.needs.filter(key => !have.has(key)), urgent: uses.filter(row => row.left <= 4).map(row => row.item),
      ready: recipe.needs.length > 0 && recipe.needs.every(key => have.has(key)) && (!recipe.needsExtra || recipe.extras.some(key => have.has(key))) };
  }
  const matchAll = (recipes, pantry, now = new Date(), checked = () => false) => { const have = onHand(pantry, now, checked); return recipes.map(recipe => match(recipe, have)); };
  function suggestMeals(pantry, now = new Date(), checked = () => false, own = []) {
    return matchAll([...own, ...RECIPES], pantry, now, checked)
      .filter(meal => meal.missing.length < meal.needs.length && meal.missing.length <= 1 && (meal.ready || meal.missing.length))
      .filter(meal => !meal.needsExtra || meal.ready)
      .sort((a, b) => a.missing.length - b.missing.length || b.urgent.length - a.urgent.length || Boolean(b.own) - Boolean(a.own) || b.uses.length - a.uses.length || (a.minutes || 999) - (b.minutes || 999));
  }

  const keyOf = name => { const found = identify(name); return found.key && found.key !== "fruit" ? found.key : String(name).toLowerCase().trim(); };
  // How often each thing is bought: at least three separate days, usual gap in days.
  function habits(orders) {
    const history = new Map();
    for (const order of orders) {
      if (order.order_type !== "grocery" || order.status === "cancelled") continue;
      for (const line of order.order_lines) {
        if (/^flyer\b|cigarette|gold flake|marlboro/i.test(line.product_name)) continue; // Never nudge adverts or tobacco.
        const key = keyOf(line.product_name), entry = history.get(key) || { days: new Set() };
        entry.days.add(midnight(order.delivered_at).getTime());
        entry.name = LABELS[key] || shortName(line.product_name);
        history.set(key, entry);
      }
    }
    const found = new Map();
    for (const [key, { days, name }] of history) {
      if (days.size < 3) continue;
      const dates = [...days].sort((a, b) => a - b);
      const gaps = dates.slice(1).map((d, i) => Math.round((d - dates[i]) / DAY)).sort((a, b) => a - b);
      found.set(key, { key, name, times: days.size, every: Math.round((gaps[Math.floor((gaps.length - 1) / 2)] + gaps[Math.ceil((gaps.length - 1) / 2)]) / 2), last: dates.at(-1) });
    }
    return found;
  }
  const NEVER_ASK = /^flyer\b|cigarette|gold flake|marlboro|\d+ sticks/i;
  const snack = name => Number(identify(name).kind === "snack");
  // Things usually bought by now that are neither at home nor on the list. After three missed rounds
  // the home has stopped buying it, so Hearth stops mentioning it.
  function buyAgain(orders, pantry, list, now = new Date()) {
    const skip = new Set([...pantry.map(item => keyOf(item.product_name)), ...list.map(item => keyOf(item.name))]);
    return [...habits(orders).values()].filter(row => !skip.has(row.key))
      .map(row => ({ ...row, since: daysBetween(row.last, now), last: new Date(row.last).toISOString() }))
      .filter(row => row.since >= row.every * 0.8 && row.since <= Math.max(row.every * 3, 14)).sort((a, b) => snack(a.name) - snack(b.name) || b.since / b.every - a.since / a.every);
  }

  /* ---------- What is probably left ---------- */
  // Days one purchase lasts when there is no buying rhythm to go by. Rough on purpose, and always worded as a guess.
  const LASTS = { fresh: 14, basics: 60, snack: 14, home: 60, other: 45 };
  function lasts(name, habit) {
    const { kind, days } = identify(name);
    if (!habit) return days ? days * 1.5 : LASTS[kind];
    return Math.max(2, days ? Math.min(habit.every, days * 2) : habit.every);
  }
  // Fresh things replace each other whatever the brand; anything else only the same product.
  const sameThing = name => { const { kind, key } = identify(name); return kind === "fresh" && key && key !== "fruit" ? key : String(name).toLowerCase().trim(); };
  // Pantry item -> { state: "have" | "low" | "gone", sure, used, habit }. Nothing is written anywhere: a member's own
  // word (amount, expiry date, "still have it") always wins, and the guess restarts from there.
  function estimate(pantry, orders, now = new Date()) {
    const rhythm = habits(orders), newest = new Map(), found = new Map();
    for (const item of pantry) { const key = sameThing(item.product_name), at = new Date(item.added_at).getTime(); if (!(newest.get(key) > at)) newest.set(key, at); }
    for (const item of pantry) {
      const habit = rhythm.get(keyOf(item.product_name)), low = isLow(item), since = item.checked_at || item.added_at;
      if (item.expires_on) { found.set(item, { state: low ? "low" : "have", sure: true, used: 0, habit }); continue; }
      const life = lasts(item.product_name, habit), part = Math.min(1, share(item));
      const used = midnight(newest.get(sameThing(item.product_name))) > midnight(since) ? Infinity
        : daysBetween(since, now) / (item.checked_at ? Math.max(3, life * Math.min(part, 0.5)) : life * Math.max(part, 0.25));
      found.set(item, { state: used > 1.2 ? "gone" : low || (used > 0.8 && (habit || !["home", "other"].includes(section(item.product_name)))) ? "low" : "have", sure: low && used <= 0.8, used, habit });
    }
    return found;
  }
  // The things worth one Yes/No question: food that is probably running out, regular purchases first.
  const worthAsking = guesses => [...guesses].filter(([item, guess]) => guess.state === "low" && !guess.sure && !NEVER_ASK.test(item.product_name)
      && (guess.habit || ["produce", "fridge", "basics"].includes(section(item.product_name))))
    .sort(([, a], [, b]) => Boolean(b.habit) - Boolean(a.habit) || b.used - a.used).map(([item]) => item);

  const PLURAL = { tomato: "tomatoes", onion: "onions", potato: "potatoes", carrot: "carrots", cucumber: "cucumbers", banana: "bananas", lemon: "lemons", mushroom: "mushrooms" };
  // The way a person would say it: "onions", "milk", "Aashirvaad Atta".
  const spoken = name => { const { kind, key } = identify(name); return PLURAL[key] || (name === LABELS[key] || (kind === "fresh" && key !== "fruit") ? LABELS[key].toLowerCase() : shortName(name)); };
  const list = names => names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names.at(-1);

  // Everything Hearth would tell this home right now. The Home screen, the first look and the weekly message share it.
  function outlook(orders, pantry, shopping, now = new Date()) {
    const guesses = estimate(pantry, orders, now), state = item => guesses.get(item).state;
    const here = pantry.filter(item => state(item) !== "gone"), enough = here.filter(item => state(item) === "have"), wanted = shopping.filter(item => !item.is_done);
    const onList = name => wanted.some(item => keyOf(item.name) === keyOf(name));
    const told = here.filter(item => isLow(item) && !onList(item.product_name)).map(item => ({ key: keyOf(item.product_name), name: shortName(item.product_name), item, sure: guesses.get(item).sure }));
    const due = buyAgain(orders, [...enough, ...told.map(row => row.item)], wanted, now).map(row => ({ ...row, item: here.find(item => keyOf(item.product_name) === row.key) }));
    return { guesses, here, gone: pantry.filter(item => state(item) === "gone"), ask: worthAsking(guesses), use: useFirst(here, now), buy: [...told, ...due] };
  }
  const days = n => n === 1 ? "every day" : `every ${n} days`;
  // The first thing a new member reads: one true sentence about their own kitchen.
  function firstLook(orders, pantry, shopping, now = new Date()) {
    const { here, buy } = outlook(orders, pantry, shopping, now), regular = [...habits(orders).values()].filter(row => !snack(row.name)).sort((a, b) => b.times - a.times);
    const due = buy.filter(row => row.every && !snack(row.name)).sort((a, b) => b.times - a.times)[0];
    if (due) return `You buy ${spoken(due.name)} about ${days(due.every)}, and you’re probably ${due.item ? "running low" : "out"}.`;
    if (regular.length) return `You buy ${spoken(regular[0].name)} about ${days(regular[0].every)}. Hearth will tell you when it’s time again.`;
    return here.length ? `You probably have ${here.length === 1 ? "1 thing" : here.length + " things"} at home from your recent orders.` : "";
  }
  // The weekly message, or "" when there is nothing worth interrupting someone for.
  function weekly(orders, pantry, shopping, now = new Date()) {
    const { use, buy } = outlook(orders, pantry, shopping, now), unique = names => [...new Set(names)].slice(0, 3);
    const first = unique(use.filter(row => row.left <= 3 && row.left >= -2).map(row => spoken(row.item.product_name))), low = unique(buy.filter(row => !snack(row.name)).map(row => spoken(row.name)));
    return [first.length ? `Use the ${list(first)} soon.` : "", low.length ? `You’re probably low on ${list(low)}.` : ""].filter(Boolean).join(" ");
  }

  globalThis.HearthKitchen = { identify, keyOf, section, shortName, plainName, amountLeft, LEVELS, nearestLevel, isLow, useFirst, suggestMeals, matchAll, ownRecipe, habits, buyAgain, estimate, worthAsking, spoken, outlook, firstLook, weekly, daysLeft, LABELS, RECIPES };
})();
