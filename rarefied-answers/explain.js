// Finds the Wikipedia article that really is the answer, using the prompt as context.
// Works in the page (window.Explain) and in Node tests (module.exports).
(function (G) {
  const API = 'https://en.wikipedia.org/w/api.php';
  const STOP = new Set('a an the of from in on or and that you can is are with to for your by at name something thing things kind type famous popular word any one some who which what'.split(' '));
  // prompt word -> words an article about such a thing uses to describe itself
  const SYN = [
    [/movie|film/, ['film', 'movie', 'animated', 'documentary']],
    [/show|series|sitcom|cartoon|tv/, ['television', 'series', 'sitcom', 'show', 'animated', 'programme', 'program']],
    [/book|novel/, ['novel', 'book', 'novella', 'series']],
    [/character|villain|hero|wizard|witch/, ['character', 'fictional', 'protagonist', 'villain']],
    [/author|writer|poet/, ['author', 'writer', 'novelist', 'poet', 'playwright']],
    [/painter|artist/, ['painter', 'artist', 'sculptor', 'illustrator']],
    [/singer|rapper|band|musician|composer|artist/, ['singer', 'rapper', 'band', 'musician', 'songwriter', 'group', 'composer', 'duo']],
    [/song/, ['song', 'single']],
    [/album/, ['album']],
    [/animal|creature|mammal|bird|fish|insect|reptile|amphibian|bug|spider|pet|sea|ocean|marine|wild/, ['species', 'genus', 'family', 'order', 'animal', 'mammal', 'bird', 'fish', 'insect', 'reptile', 'amphibian', 'marine', 'cephalopod', 'mollusc', 'crustacean', 'shark', 'whale', 'breed', 'spider', 'snake', 'lizard', 'frog', 'beetle', 'butterfly', 'moth', 'octopus', 'squid', 'jellyfish', 'coral', 'eel', 'ray']],
    [/dog/, ['dog', 'breed', 'hound', 'terrier', 'spaniel']],
    [/cat/, ['cat', 'breed', 'felid', 'feline']],
    [/horse/, ['horse', 'breed', 'pony']],
    [/dinosaur|prehistoric/, ['dinosaur', 'genus', 'prehistoric', 'extinct', 'theropod', 'sauropod', 'pterosaur']],
    [/fruit|berry/, ['fruit', 'berry', 'species', 'genus', 'plant', 'tree', 'cultivar', 'citrus']],
    [/vegetable/, ['vegetable', 'plant', 'species', 'cultivar', 'root', 'leaf', 'genus']],
    [/plant|tree|flower|herb|spice|nut|seed|mushroom|fungus/, ['plant', 'tree', 'flower', 'herb', 'spice', 'species', 'genus', 'family', 'shrub', 'nut', 'seed', 'fungus', 'mushroom', 'cultivar']],
    [/food|dish|dessert|cheese|bread|pasta|drink|cocktail|snack|sweet|candy|cake|soup|sauce|ice cream|filling|breakfast|meal/, ['dish', 'food', 'cheese', 'bread', 'pasta', 'dessert', 'cake', 'drink', 'beverage', 'cocktail', 'cuisine', 'sauce', 'soup', 'confectionery', 'candy', 'snack', 'pastry', 'liqueur', 'wine', 'beer', 'spirit', 'flavour', 'flavor', 'sandwich', 'ice cream']],
    [/country|nation/, ['country', 'nation', 'state', 'republic', 'kingdom']],
    [/city|capital|town|place|island|river|mountain|lake|state/, ['city', 'capital', 'town', 'state', 'island', 'region', 'river', 'mountain', 'lake', 'village', 'municipality', 'province', 'county']],
    [/sport/, ['sport', 'game', 'martial art']],
    [/video game|game/, ['game', 'video game', 'board game', 'card game']],
    [/player|footballer|athlete|striker|goalkeeper|manager|coach/, ['footballer', 'player', 'athlete', 'striker', 'midfielder', 'defender', 'goalkeeper', 'manager', 'coach', 'forward', 'winger']],
    [/club|team/, ['club', 'team', 'football']],
    [/stadium/, ['stadium', 'ground', 'arena']],
    [/car|vehicle|truck|motorbike|motorcycle/, ['car', 'automobile', 'vehicle', 'manufacturer', 'truck', 'motorcycle']],
    [/brand|company|store|shop|restaurant|chain/, ['brand', 'company', 'manufacturer', 'retailer', 'chain', 'corporation', 'restaurant']],
    [/instrument/, ['instrument']],
    [/job|profession|occupation/, ['occupation', 'profession', 'job', 'worker']],
    [/language/, ['language', 'dialect']],
    [/god|goddess|myth|deity|monster|legend/, ['deity', 'god', 'goddess', 'mythology', 'mythological', 'legendary', 'creature', 'folklore', 'spirit']],
    [/element|chemical|metal|mineral|gem|rock|stone|crystal/, ['element', 'chemical', 'compound', 'mineral', 'metal', 'gemstone', 'rock', 'crystal']],
    [/planet|star|moon|space|galaxy|constellation|asteroid|comet/, ['planet', 'star', 'moon', 'galaxy', 'constellation', 'asteroid', 'comet', 'satellite', 'nebula', 'spacecraft']],
    [/tool/, ['tool', 'implement', 'device']],
    [/cloth|garment|shoe|hat|wear|dress/, ['garment', 'clothing', 'shoe', 'hat', 'dress', 'footwear', 'headgear', 'fabric']],
    [/colou?r|shade/, ['colour', 'color', 'shade', 'hue', 'pigment']],
    [/dance/, ['dance']],
    [/emperor|king|queen|president|ruler|pharaoh|leader|prime minister/, ['emperor', 'king', 'queen', 'president', 'ruler', 'monarch', 'pharaoh', 'politician', 'leader', 'minister']],
    [/war|battle/, ['war', 'battle', 'conflict', 'siege']],
    [/invention|inventor/, ['invention', 'inventor', 'device', 'engineer']],
    [/scientist/, ['scientist', 'physicist', 'chemist', 'biologist', 'mathematician']],
    [/disease|illness|bone|organ|muscle|body/, ['disease', 'disorder', 'bone', 'organ', 'muscle', 'anatomy', 'gland', 'infection', 'syndrome']],
    [/weather|cloud|storm/, ['weather', 'cloud', 'storm', 'wind', 'meteorological']],
    [/holiday|festival/, ['holiday', 'festival', 'celebration', 'observance']],
    [/fabric|material/, ['fabric', 'material', 'textile', 'fibre', 'fiber']],
    [/furniture|household/, ['furniture', 'household', 'appliance', 'container', 'utensil']],
    [/ship|boat|plane|aircraft|train/, ['ship', 'boat', 'aircraft', 'airliner', 'train', 'locomotive', 'vessel']],
    [/hobby|craft/, ['hobby', 'craft', 'activity', 'art']],
    [/youtuber|streamer|influencer/, ['youtuber', 'youtube', 'internet personality', 'streamer', 'gamer', 'content creator', 'web series']],
    [/unit|measure/, ['unit', 'measurement', 'length', 'volume', 'weight', 'area', 'mass', 'capacity']],
    [/part of a car|engine/, ['engine', 'vehicle', 'automotive', 'automobile', 'component', 'mechanical', 'car']],
    [/weather|sky|winter|summer/, ['phenomenon', 'atmospheric', 'optical', 'meteorological', 'weather', 'precipitation', 'ice', 'snow']],
    [/pet/, ['carp', 'goldfish', 'rodent', 'rabbit', 'hamster', 'rat', 'domesticated', 'pet', 'parrot', 'lizard', 'tortoise', 'fish', 'dog', 'cat']],
    [/rhyme|poem|nursery/, ['rhyme', 'poem', 'song', 'verse', 'lullaby']],
    [/chore|cleaning/, ['cleaning', 'chore', 'housework', 'washing', 'surface']],
    [/superpower|power|ability/, ['ability', 'power', 'superpower', 'psychic', 'fictional', 'supernatural']],
    [/costume|halloween/, ['costume', 'character', 'ghost', 'monster', 'fictional', 'horror']],
    [/currency|money|coin/, ['currency', 'coin', 'monetary', 'subunit', 'banknote', 'money']],
    [/genre|music/, ['genre', 'music', 'style']],
    [/subject/, ['discipline', 'academic', 'study', 'science', 'field']],
    [/app|website|software/, ['app', 'application', 'software', 'website', 'platform', 'service', 'messaging']],
    [/cocktail/, ['cocktail', 'drink', 'alcoholic', 'liqueur', 'rum', 'gin', 'vodka', 'tiki']],
  ];
  // whole worlds whose answers mostly come from one game
  const WORLD = {
    Minecraft: { must: ['minecraft'], wiki: q => `https://minecraft.wiki/?search=${encodeURIComponent(q)}`, wikiName: 'the Minecraft Wiki' },
    Roblox: { must: ['roblox'], wiki: q => `https://www.google.com/search?q=${encodeURIComponent(q + ' Roblox')}`, wikiName: 'the web' },
    Football: { must: ['football', 'soccer', 'fifa', 'uefa'] },
    GTA: { must: ['grand theft auto', 'gta', 'rockstar'], wiki: q => `https://gta.fandom.com/wiki/Special:Search?query=${encodeURIComponent(q)}`, wikiName: 'the GTA Wiki' },
  };
  const fold = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2019]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const base = t => fold(String(t).replace(/\s*\([^)]*\)\s*$/, '')).replace(/^the /, '');
  const sing = w => w.length > 3 ? w.replace(/(ies)$/, 'y').replace(/(es|s)$/, '') : w;
  const same = (a, b) => a === b || a.split(' ').map(sing).join(' ') === b.split(' ').map(sing).join(' ');

  function context(prompt, world) {
    const p = fold(prompt);
    const words = new Set(p.split(' ').filter(w => w.length > 2 && !STOP.has(w)));
    for (const [re, syn] of SYN) if (re.test(p)) syn.forEach(w => words.add(w));
    const W = /youtuber/.test(p) ? null : WORLD[world];
    if (W) W.must.forEach(w => words.add(w));
    const typed = SYN.some(([re]) => re.test(p)) || !!W;
    const names = /\bname\b.*\bname\b/.test(p) || /\bfirst name|surname|baby name/.test(p);
    // the kind word the prompt asks for, used as a Wikipedia title qualifier: "Ephah (unit)"
    const kind = (p.match(/\b(unit|cocktail|constellation|dance|drink|game|song|band|film|novel|ship|god|goddess|currency|app|planet|moon|horse|dog|cat|bird|fish|plant|tree|food|dish|font|car|tool)\b/) || [])[1];
    return { words: [...words], must: W ? W.must : null, typed, names, kind };
  }

  function score(page, answer, ctx, direct) {
    const tb = base(page.title), ab = base(answer);
    let name = 0;
    if (direct || same(tb, ab)) name = 6;
    else if (ab.split(' ').every(w => tb.split(' ').map(sing).includes(sing(w)))) name = 3;
    if (!name && ab.includes(' ') && fold((page.extract || '').slice(0, 200)).includes(ab)) name = 2; // "Bell pepper ... also called green pepper"
    if (!name) return null;
    const d0 = fold(page.description || '');
    if (/^(name list|given name|surname|topics referred to|index of|list of)/.test(d0) && !ctx.names) return null;
    const desc = fold(page.description || '') + ' ' + fold((page.title.match(/\(([^)]*)\)/) || [])[1] || '');
    const intro = fold((page.extract || '').slice(0, 500));
    let ctxHits = 0, strong = 0;
    for (const w of ctx.words) {
      const re = new RegExp(`\\b${w}s?\\b`);
      if (re.test(desc)) { ctxHits += 3; strong++; } else if (re.test(intro)) ctxHits += 1;
    }
    if (ctx.must && !ctx.must.some(m => desc.includes(m) || intro.includes(m))) return null;
    return { page, name, ctx: Math.min(ctxHits, 9), strong, total: name * 2 + Math.min(ctxHits, 9) };
  }

  const UA = { 'User-Agent': 'RarefiedAnswerSheet/1.0 (https://rarefied-answers.vercel.app)' };
  async function getJSON(url) { const r = await fetch(url, typeof window === 'undefined' ? { headers: UA } : {}); if (!r.ok) throw new Error('wikipedia ' + r.status); return r.json(); }
  const PROPS = 'prop=extracts|description|pageimages|pageprops|info&inprop=url&exintro=1&explaintext=1&exsentences=4&piprop=thumbnail&pithumbsize=240&ppprop=disambiguation&redirects=1&format=json&origin=*';

  async function find(answer, prompt, world) {
    const ctx = context(prompt, world);
    const suffixes = [];
    if (ctx.words.includes('film')) suffixes.push('film');
    if (ctx.words.includes('novel')) suffixes.push('novel');
    if (ctx.words.includes('band')) suffixes.push('band', 'musician', 'singer', 'rapper');
    if (ctx.words.includes('song')) suffixes.push('song');
    if (ctx.words.includes('television')) suffixes.push('TV series');
    if (ctx.words.includes('game')) suffixes.push('video game', 'game');
    if (ctx.words.includes('footballer')) suffixes.push('footballer');
    if (ctx.words.includes('character')) suffixes.push('character');
    if (ctx.words.includes('painter')) suffixes.push('painter', 'artist');
    if (ctx.words.includes('deity')) suffixes.push('mythology', 'deity');
    if (ctx.words.includes('dish')) suffixes.push('food', 'dish');
    if (ctx.words.includes('fruit')) suffixes.push('fruit', 'plant');
    if (ctx.words.includes('dog')) suffixes.push('dog');
    if (ctx.words.includes('genus')) suffixes.push('genus', 'animal');
    if (ctx.kind) suffixes.unshift(ctx.kind);
    const cap = answer.charAt(0) + answer.slice(1).toLowerCase();
    const titles = [...new Set([answer, cap, ...suffixes.map(s => `${answer} (${s})`), ...suffixes.map(s => `${cap} (${s})`)])].slice(0, 40);
    const hint = ctx.words.filter(w => !['species', 'genus', 'family', 'order'].includes(w)).slice(0, 2).join(' ');
    const [direct, search, plain] = await Promise.all([
      getJSON(`${API}?action=query&${PROPS}&titles=${encodeURIComponent(titles.join('|'))}`),
      getJSON(`${API}?action=query&${PROPS}&generator=search&gsrlimit=10&gsrsearch=${encodeURIComponent(`${answer} ${hint}`.trim())}`),
      getJSON(`${API}?action=query&${PROPS}&generator=search&gsrlimit=5&gsrsearch=${encodeURIComponent(answer)}`),
    ]);
    const cands = [];
    const add = (q, isDirect) => {
      const pages = Object.values(q.query?.pages || {});
      for (const p of pages) {
        if (!p.title || p.missing !== undefined || p.invalid !== undefined || p.pageprops?.disambiguation !== undefined) continue;
        // a direct title that redirected here still names the answer (Dumbo octopus -> Grimpoteuthis)
        const asked = (q.query.redirects || []).find(r => r.to === p.title);
        const named = isDirect && (same(base(p.title), base(answer)) || (asked && same(base(asked.from), base(answer))));
        const s = score(p, answer, ctx, named);
        if (s && isDirect && asked && asked.tofragment) s.frag = asked.tofragment;
        if (s) {
          s.rank = isDirect ? -1 : (p.index ?? 99);
          s.extra = base(p.title).split(' ').length - base(answer).split(' ').length;
          if (!cands.some(c => c.page.title === p.title && c.total >= s.total)) cands.push(s);
        }
      }
    };
    add(direct, true); add(search, false); add(plain, false);
    // best fit first; on a tie, the title closest to the answer, then Wikipedia's own ranking
    cands.sort((a, b) => b.total - a.total || a.extra - b.extra || a.rank - b.rank);
    const best = cands[0];
    if (!best) return { status: 'none', ctx };
    // the batch query can leave some intros out: fetch the winner's own summary if so
    if (!best.page.extract) {
      try {
        const q = await getJSON(`${API}?action=query&${PROPS}&titles=${encodeURIComponent(best.page.title)}`);
        const full = Object.values(q.query?.pages || {})[0];
        if (full && full.extract) best.page = full;
      } catch (e) {}
    }
    if (best.frag) {
      try {
        const st = await sectionText(API, best.page.title, best.frag);
        if (st) best.page = { ...best.page, section: st.line, extract: st.text, fullurl: `${best.page.fullurl}#${encodeURIComponent(best.frag)}` };
      } catch (e) {}
    }
    if (!best.page.extract) return { status: 'none', ctx };
    // sure: the article is about the right kind of thing, or it has the answer's exact name
    // and the prompt gives no kind to check against ("Name something sticky")
    const sure = best.ctx >= 3 || (best.name >= 3 && (best.ctx >= 1 || !ctx.typed)) || (best.name === 2 && best.ctx >= 1);
    return { status: sure ? 'sure' : 'unsure', page: best.page, best, ctx };
  }

  // ---- game wikis (MediaWiki sites) for answers that live inside a game ----
  const GAME = [
    [/doors/i, 'https://doors-game.fandom.com', 'the Doors Wiki'],
    [/blox fruits/i, 'https://blox-fruits.fandom.com', 'the Blox Fruits Wiki'],
    [/adopt me/i, 'https://adoptme.fandom.com', 'the Adopt Me! Wiki'],
    [/minecraft/i, 'https://minecraft.wiki', 'the Minecraft Wiki'],
    [/gta|grand theft auto/i, 'https://gta.fandom.com', 'the GTA Wiki'],
    [/roblox/i, 'https://roblox.fandom.com', 'the Roblox Wiki'],
  ];
  function gameWiki(prompt, world) {
    if (/youtuber|rockstar game|update/i.test(prompt)) return null; // these are on Wikipedia
    for (const [re, site, name] of GAME) if (re.test(prompt)) return { site, name };
    if (world === 'Minecraft') return { site: 'https://minecraft.wiki', name: 'the Minecraft Wiki' };
    if (world === 'GTA') return { site: 'https://gta.fandom.com', name: 'the GTA Wiki' };
    if (world === 'Roblox') return { site: 'https://roblox.fandom.com', name: 'the Roblox Wiki' };
    return null;
  }
  const decode = h => h.replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;|&#34;/g, '"').replace(/&#39;|&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
  function intro(html) {
    const img = (html.match(/<(?:aside|table)[^>]*(?:infobox|portable)[\s\S]*?<img[^>]+?(?:data-src|src)="([^"]+)"/) || [])[1];
    const body = html.replace(/<(aside|table|style|script|figure|sup)[\s\S]*?<\/\1>/g, '').replace(/<div[^>]*(?:hatnote|notice|navbox|toc)[\s\S]*?<\/div>/g, '');
    const paras = [...body.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map(m => decode(m[1].replace(/<[^>]+>/g, '')).replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim()).filter(t => t.length > 25);
    let text = '';
    for (const t of paras) { if (text.length > 380) break; text += (text ? ' ' : '') + t; }
    if (text.length > 700) text = text.slice(0, 700).replace(/\s+\S*$/, '') + '…';
    return { text, img: img && img.startsWith('http') ? img.replace(/\/revision\/latest\/scale-to-width-down\/\d+/, '/revision/latest/scale-to-width-down/240') : null };
  }
  // when a name redirects to one section of a bigger page ("Haste" -> "The Backdoor#Haste"), read that section
  async function sectionText(api, title, fragment) {
    const sec = await getJSON(`${api}?action=parse&page=${encodeURIComponent(title)}&prop=sections&redirects=1&format=json&origin=*`);
    const want = fold(fragment.replace(/_/g, ' '));
    const hit = (sec.parse?.sections || []).find(x => x.anchor === fragment || fold(x.line.replace(/<[^>]+>/g, '')) === want);
    if (!hit) return null;
    const pr = await getJSON(`${api}?action=parse&page=${encodeURIComponent(title)}&prop=text&section=${hit.index}&redirects=1&disablelimitreport=1&format=json&origin=*`);
    const html = pr.parse?.text?.['*'] || '';
    const r = intro(html);
    const line = decode(hit.line.replace(/<[^>]+>/g, ''));
    if (!r.text) {
      // sections built from tables/lists: fall back to their plain text
      let t = decode(html.replace(/<(style|script)[\s\S]*?<\/\1>/g, '').replace(/<h\d[\s\S]*?<\/h\d>/g, '').replace(/<br\s*\/?>|<\/(li|tr|p|div)>/g, '. ').replace(/<[^>]+>/g, ' ')).replace(/\[\d+\]|\[edit\]/g, '').replace(/\s+/g, ' ').replace(/(\.\s*){2,}/g, '. ').replace(/^[.\s]+/, '').trim();
      if (t.length > 40) r.text = t.length > 600 ? t.slice(0, 600).replace(/\s+\S*$/, '') + '…' : t;
    }
    return r.text ? { ...r, line } : null;
  }
  async function findInGameWiki(answer0, wiki) {
    const answer = answer0.replace(/\s+(I|II|III|IV|V|VI|VII|VIII|IX|X|\d+)$/i, '') || answer0;
    const api = `${wiki.site}/api.php`;
    const cap = answer.charAt(0) + answer.slice(1).toLowerCase();
    const [direct, sr] = await Promise.all([
      getJSON(`${api}?action=query&titles=${encodeURIComponent([answer, cap].join('|'))}&redirects=1&format=json&origin=*`),
      getJSON(`${api}?action=query&list=search&srsearch=${encodeURIComponent(answer)}&srlimit=8&format=json&origin=*`),
    ]);
    const ab = base(answer), words = ab.split(' ').map(sing);
    let title = null, exact = false, frag = null;
    for (const p of Object.values(direct.query?.pages || {})) if (p.title && p.missing === undefined && p.invalid === undefined) {
      title = p.title; exact = true;
      frag = (direct.query.redirects || []).find(r => r.to === p.title && r.tofragment)?.tofragment || null;
      break;
    }
    if (!title) {
      const hits = (sr.query?.search || []).map(h => h.title).filter(t => !/^(Category|File|User|Template|Talk|.*:)/.test(t));
      const same1 = hits.find(t => same(base(t), ab));
      const all = hits.filter(t => words.every(w => base(t).split(' ').map(sing).includes(w))).sort((a, b) => a.length - b.length)[0];
      title = same1 || all || null; exact = !!same1;
    }
    if (!title) return null;
    const pr = await getJSON(`${api}?action=parse&page=${encodeURIComponent(title)}&prop=text&section=0&redirects=1&disablelimitreport=1&format=json&origin=*`);
    const html = pr.parse?.text?.['*'] || '';
    if (/may refer to|disambiguation/i.test(html.slice(0, 3000)) && html.length < 6000) return null;
    let { text, img } = intro(html), section = null;
    if (frag) {
      let st = null;
      try { st = await sectionText(api, title, frag); } catch (e) {}
      if (st) { text = st.text; img = st.img || img; section = st.line; }
      else { text = `${wiki.name.replace(/^the /, 'The ')} covers “${answer0}” as part of its page on ${title}, but has no short description of it.`; img = null; section = frag.replace(/_/g, ' '); }
    }
    if (!text) return null;
    const t = pr.parse?.title || title;
    return { status: 'sure', source: wiki.name, page: { title: t, section, extract: text, description: '', thumbnail: img ? { source: img } : null, fullurl: `${wiki.site}/wiki/${encodeURIComponent(t.replace(/ /g, '_'))}${frag ? '#' + encodeURIComponent(frag) : ''}` }, best: { name: exact ? 6 : 3, ctx: 9 } };
  }
  async function explain(answer, prompt, world) {
    const wiki = gameWiki(prompt, world);
    if (wiki) {
      try { const r = await findInGameWiki(answer, wiki); if (r) return r; } catch (e) {}
    }
    const r = await find(answer, prompt, wiki ? '' : world);
    // inside a game world, a Wikipedia page is only trusted if it is about that game
    if (wiki && r.page && r.status === 'sure' && !/video game|game genre|roblox|minecraft|grand theft|rockstar|youtuber|streamer/i.test((r.page.description || '') + ' ' + (r.page.extract || '').slice(0, 200))) r.status = 'unsure';
    return { ...r, source: 'Wikipedia', wiki };
  }

  const api = { find, explain, context, WORLD };
  if (typeof module !== 'undefined') module.exports = api; else G.Explain = api;
})(typeof window !== 'undefined' ? window : globalThis);
