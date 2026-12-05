#!/usr/bin/env python3
"""
Builds Rarefied's built-in answer data and writes it into ../index.html (between the
<script id="rarefied-data"> tags). The game then judges every answer offline: no AI, no keys.

Inputs
  banks/*.txt           hand-written answer lists, most common answer first (see banks/nature.txt header)
  English word list     npm package an-array-of-english-words@2.0.0 (validity)
  Word frequencies      pip package wordfreq (how common a word is → rarity)
  Rhymes                pip package pronouncing (CMU pronouncing dictionary)

Run (from rarefied/build):
  python3 -m venv .venv && .venv/bin/pip install wordfreq pronouncing
  npm pack an-array-of-english-words@2.0.0 && mkdir -p words && tar -xzf an-array-of-english-words-2.0.0.tgz -C words
  .venv/bin/python build.py --words words/package/index.json
"""
import argparse, json, os, re, sys, unicodedata, random
from collections import OrderedDict

HERE = os.path.dirname(os.path.abspath(__file__))
INDEX = os.path.join(HERE, '..', 'index.html')

MIN_ANSWERS = 20          # every prompt must have at least this many valid answers
DICT_SIZE = 45000         # words shipped for word prompts, most common first

# Entries that slipped into the lists but aren't real, distinct answers.
JUNK = {
    'okapi giraffe', 'carnation pink', 'lotus flower', 'carnation flower', 'carnation dianthus', 'aster daisy',
    'edelweiss alpine', 'gardenia jasminoides', 'sequoia giant', 'roadrunner cuckoo', 'tiramisu cake',
    'affogato coffee', 'lemonade iced', 'pierog', 'okra pods', 'eiffel', 'tower of pisa', 'colosseo',
    'palace of westminster tower', 'mount rushmore national memorial', 'mount olympus mons', 'mount fuji-san',
    'mount sinai jabal musa', 'mount everest base', 'table top', 'mount kosciusko', 'mekong delta', 'rio negro',
    'alcatraz island', 'hong kong island', 'hazelle', 'rosalind franklin x-ray', 'thunder bird', 'tanuki dog',
    'kelpie horse', 'manticora', 'chimaera', 'kahlo diego', 'rothko mark', 'encanto 2', 'enchanted 2',
    'seersucker cotton', 'spandex blend', 'frozen the musical', 'a&w canada', 'bubbaloo', 'porridge with honey',
    'porridge oats', 'kettle whistle', 'kettle electric', 'kettle stand', 'magenta pink', 'snooker pool',
    'sumo wrestling', 'triathlon ironman', 'french horn mellophone', 'firefighter chief', 'astronaut commander',
    'surgeon general', 'paneer cheese', 'paneer dahi', 'feta bulgarian', 'kaftan dress', 'kilt sporran',
    'poncho serape', 'crowbar pry bar', 'trowel garden', 'spirit level laser', 'tyre iron/lug wrench',
    'xylophone toy', 'boggle jr',
    'rod stewart sings', 'peso mexicano', 'shilling coin', 'shekel ancient', 'frasier reboot', 'men behaving badly uk',
    'the inbetweeners movie', 'burmilla longhair', 'bellow roar', 'sphynx hairless', 'haflinger avelignese',
    'mulligatawny soup', 'the little mermaid statue', 'deathstroke the terminator', "ra's", 'the court', 'cola nut',
    'porn star martini', 'pornstar martini', 'slippery nipple', 'b52', 'anton chekov', 'candy cane stripes',
    'garfield the cat', 'fell', 'naan bread', 'parks and rec', 'brooklyn 99', 'the office us', "'allo 'allo",
}
PROFANE = set('''fuck fucker fucking shit shitty bitch bastard cunt dick dicks cock cocks pussy asshole arsehole arse ass
twat wank wanker whore slut slag nigger nigga faggot fag retard retarded spastic spaz dyke tranny chink gook kike spic
wetback paki coon darkie honky cracker beaner raghead towelhead jap negro piss pissed bollocks bugger crap dildo
porn porno rape rapist nazi hitler jizz cum semen anal anus boob boobs tits titty penis vagina clit scrotum testicle'''.split())

# --------------------------------------------------------------------------- normalize (mirrors index.html)
def normalize(s):
    s = unicodedata.normalize('NFD', str(s))
    s = ''.join(ch for ch in s if unicodedata.category(ch) != 'Mn').lower()
    s = re.sub(r"['’`]", '', s)
    s = re.sub(r'[^0-9a-zа-я\s]', ' ', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return re.sub(r'^(a|an|the) (?=\S)', '', s)

def letters(s):
    return re.sub(r'[^a-zа-я]', '', normalize(s))

# --------------------------------------------------------------------------- banks
WORLDS = OrderedDict()   # themed worlds (worlds/*.txt): their own lists plus some shared ones ("use:")
def parse_banks():
    banks = OrderedDict()
    files = [('banks', fn, None) for fn in sorted(os.listdir(os.path.join(HERE, 'banks'))) if fn.endswith('.txt') and fn != 'jackpots.txt']
    files += [('worlds', fn, fn[:-4]) for fn in sorted(os.listdir(os.path.join(HERE, 'worlds'))) if fn.endswith('.txt')]
    for folder, fn, wid in files:
        cur = None
        if wid: WORLDS[wid] = {'use': [], 'banks': [], 'ru': {}}
        for line in open(os.path.join(HERE, folder, fn), encoding='utf-8'):
            line = line.strip()
            if not line or line.startswith('#'):
                continue
            if wid and line.startswith('use:'):
                WORLDS[wid]['use'] = [x.strip() for x in line[4:].split(',') if x.strip()]
                continue
            if line.startswith('!'):
                cur.setdefault('jraw', []).append(line[1:])
                continue
            if line.startswith('@'):
                parts = [p.strip() for p in line[1:].split('|')]
                bid, noun, topic, prompt = parts[:4]
                derive = len(parts) > 4 and parts[4] == 'derive'
                if bid in banks: sys.exit('duplicate bank ' + bid)
                cur = banks[bid] = {'noun': noun, 'topic': topic, 'prompt': prompt, 'derive': derive, 'raw': [], 'world': wid}
                if wid:
                    WORLDS[wid]['banks'].append(bid)
                    WORLDS[wid]['ru'][bid] = parts[5:8]
                continue
            cur['raw'].extend(x.strip() for x in line.split(','))
    for bid, b in banks.items():
        seen, items = set(), []
        for raw in b['raw']:
            if not raw or raw in JUNK:
                continue
            aliases = []
            for a in raw.split('/'):
                a = a.strip()
                n = normalize(a)
                if n and n not in seen and a not in JUNK:
                    seen.add(n)
                    aliases.append(a)
            if aliases:
                items.append(aliases)
        b['items'] = items
        del b['raw']
        if len(items) < MIN_ANSWERS:
            sys.exit(f'bank {bid} has only {len(items)} answers')
    return banks

# Jackpots: real but extremely obscure answers with a fixed top-tier rarity (see banks/jackpots.txt).
TIER_RANGE = {'u': (10_001, 100_000), 'x': (100_001, 1_000_000), 's': (1_000_001, 10_000_000),
              'g': (10_000_001, 1_000_000_000), 'b': (1_000_000_001, 900_000_000_000),
              't': (1_000_000_000_001, 900_000_000_000_000), 'q': (1_000_000_000_000_001, 9_000_000_000_000_000)}
def parse_jackpots(banks):
    import hashlib, math
    lines = [l.strip() for l in open(os.path.join(HERE, 'banks', 'jackpots.txt'), encoding='utf-8')]
    lines += [bid + ':' + j for bid, b in banks.items() for j in b.pop('jraw', [])]
    for line in lines:
        if not line or line.startswith('#'):
            continue
        bid, rest = line.split(':', 1)
        b = banks[bid.strip()]
        taken = {normalize(a) for al in b['items'] for a in al}
        b.setdefault('jack', [])
        for part in rest.split(','):
            part = part.strip()
            if not part:
                continue
            names, tier = part.rsplit('=', 1)
            aliases = [a.strip() for a in names.split('/') if normalize(a) and normalize(a) not in taken]
            if not aliases:
                continue  # already an ordinary answer in this list
            lo, hi = TIER_RANGE[tier.strip()]
            f = int(hashlib.md5(aliases[0].encode()).hexdigest()[:8], 16) / 0xFFFFFFFF
            one_in = int(round(math.exp(math.log(lo) + f * (math.log(hi) - math.log(lo)))))
            taken.update(normalize(a) for a in aliases)
            b['jack'].append('/'.join(aliases) + '=' + str(one_in))

# Category constraints: (code, arg) → test on an alias' letters / normalized text.
def ctest(code, arg, alias):
    L = letters(alias); n = normalize(alias)
    if code == 's': return L.startswith(arg)
    if code == 'e': return L.endswith(arg)
    if code == 'c': return arg in L
    if code == 'n': return arg not in L
    if code == 'l': return len(L) == int(arg)
    if code == 'w2': return len(n.split(' ')) == 2
    if code == 'L': return len(L) > 10
    if code == 'd': return re.search(r'([a-z])\1', L) is not None
    raise ValueError(code)

def derived_specs(bid, b, ru=False, need=MIN_ANSWERS):
    items = b['items'] if ru else [[a for a in al if not re.search('[а-яё]', a.lower())] or al for al in b['items']]
    N = len(items)
    cands = []
    if ru:
        cands += [('s', c, 0.6) for c in 'абвгдежзиклмнопрстуфхцчшэюя']
        cands += [('e', c, 0.6) for c in 'абвгдежзиклмнопрстуфхцчшыьэюя']
        cands += [('c', c, 0.6) for c in 'бвгджзкмпфхцчшщ']
        cands += [('n', c, 0.7) for c in 'аеиоурстнл']
    else:
        cands += [('s', c, 0.6) for c in 'abcdefghijklmnopqrstuvwyz']
        cands += [('e', c, 0.6) for c in 'abcdefghiklmnoprstuwxyz']
        cands += [('c', c, 0.6) for c in 'bcdfghjkmpvwxyz']
        cands += [('n', c, 0.7) for c in 'aeiounrstl']
    cands += [('l', str(k), 0.5) for k in range(3, 11)]
    cands += [('w2', '', 0.6), ('L', '', 0.6), ('d', '', 0.6)]
    out = []
    for code, arg, cap in cands:
        k = sum(1 for al in items if any(ctest(code, arg, a) for a in al))
        if k >= need and k <= cap * N:
            out.append([bid, code, arg])
    return out

# --------------------------------------------------------------------------- words
RHYME_SEEDS = '''cat hat dog frog bee tree light night cake lake day play red bed ball wall bear chair star car blue shoe
rain train bell shell fun sun game name cold gold sing ring fly sky mail tail hand sand cool pool clock rock man can
book cook ham jam pet net pin win top stop bug rug fish wish house mouse cheese boat coat dance cream dream fire tire
face race hill kite white lime time moon spoon nose rose old round sound sleep sweet street team toy boy snake bread
head cry pie mice ice crown town fall tall hot pot kick stick lip ship fox box sheep bowl goal heart word bird meat
feet whale wing king bone phone dish brain snow glow bat flat pay grey seat deer hair cup bun run nine line five hive
two zoo three four door six mix eight gate ten pen green queen pink drink brown clown june tune rhyme cloud loud
fast last slow grow dark park honey silly shake bright nice rice bake lock bus dust jump hug smile cheer sour power
flower bike hike nap map bag wig mug log hen well cave rope tub jar fork tent bean sheet loop wave nail sock drum
lamp peach leaf bark bread sweater money hello yellow window happy'''.split()

def build_words(words_json):
    from wordfreq import zipf_frequency, top_n_list
    import pronouncing
    valid = set(w for w in json.load(open(words_json)) if re.fullmatch(r'[a-z]{2,14}', w))
    ranked = []
    for w in top_n_list('en', 120000):
        if w in valid and w not in PROFANE and len(w) >= 2:
            ranked.append(w)
        if len(ranked) >= DICT_SIZE:
            break
    index = {w: i for i, w in enumerate(ranked)}
    zipf = ''.join(str(max(10, min(99, round(zipf_frequency(w, 'en') * 10)))) for w in ranked)

    specs = []
    def count(pred):
        return sum(1 for w in ranked if pred(w))
    # starts with 2-3 letters
    pre2 = sorted({w[:2] for w in ranked if len(w) >= 3})
    for p in pre2:
        k = count(lambda w: w.startswith(p) and len(w) > 2)
        if 40 <= k <= 1500: specs.append(['ws', p])
    pre3 = sorted({w[:3] for w in ranked if len(w) >= 4})
    for p in pre3:
        k = count(lambda w: w.startswith(p) and len(w) > 3)
        if 22 <= k <= 600: specs.append(['ws', p])
    pre4 = sorted({w[:4] for w in ranked if len(w) >= 5})
    for p in pre4:
        k = count(lambda w: w.startswith(p) and len(w) > 4)
        if 22 <= k <= 400: specs.append(['ws', p])
    # ends with 2-4 letters
    for n in (2, 3, 4, 5):
        for s in sorted({w[-n:] for w in ranked if len(w) > n + 1}):
            k = count(lambda w: w.endswith(s) and len(w) > n + 1)
            if 22 <= k <= 1500: specs.append(['we', s])
    # contains (inside the word) 2-3 letters
    subs = set()
    for w in ranked[:12000]:
        for n in (2, 3, 4):
            for i in range(1, len(w) - n):
                subs.add(w[i:i + n])
    for s in sorted(subs):
        k = count(lambda w: s in w[1:-1])
        if 25 <= k <= 1500: specs.append(['wc', s])
    # N-letter word starting with L
    for n in range(3, 11):
        for c in 'abcdefghijklmnopqrstuvwy':
            k = count(lambda w: len(w) == n and w[0] == c)
            if k >= 25: specs.append(['wl', c, n])
    # starts with A, ends with B
    for a in 'abcdefghijklmnoprstuw':
        for b in 'adeghklmnprsty':
            k = count(lambda w: w[0] == a and w[-1] == b and len(w) > 2)
            if k >= 22: specs.append(['wse', a, b])
    # rhymes: one-syllable seeds match on the final vowel sound (cat → hat, acrobat, habitat);
    # longer seeds use the CMU stress-based rhymes (honey → money, not happy).
    tail = {}
    for w in ranked:
        for ph in pronouncing.phones_for_word(w)[:1]:
            parts = ph.split()
            vi = max((i for i, x in enumerate(parts) if x[-1].isdigit()), default=None)
            if vi is not None:
                tail.setdefault(' '.join(re.sub(r'\d', '', x) for x in parts[vi:]), []).append(w)
    def rhymes_of(seed):
        ph = pronouncing.phones_for_word(seed)
        if not ph:
            return []
        if pronouncing.syllable_count(ph[0]) == 1:
            parts = ph[0].split()
            vi = max(i for i, x in enumerate(parts) if x[-1].isdigit())
            return tail.get(' '.join(re.sub(r'\d', '', x) for x in parts[vi:]), [])
        return pronouncing.rhymes(seed)
    rhymes = []
    for seed in OrderedDict.fromkeys(RHYME_SEEDS):
        # What people actually say first: short, everyday rhymes ("hat" for cat), then longer and rarer ones.
        rs = sorted({index[r] for r in rhymes_of(seed) if r in index and r != seed},
                    key=lambda i: (len(ranked[i]), -zipf_frequency(ranked[i], 'en')))
        if len(rs) >= MIN_ANSWERS:
            rhymes.append([seed, rs])
    return ranked, zipf, specs, rhymes

def b36(n):
    d = '0123456789abcdefghijklmnopqrstuvwxyz'; out = ''
    while True:
        n, r = divmod(n, 36); out = d[r] + out
        if not n: return out

# --------------------------------------------------------------------------- Russian
RU_PROFANE = ('хуй', 'хуе', 'хуё', 'пизд', 'ебат', 'ебал', 'ёба', 'еба', 'бля', 'сука', 'суки', 'мудак', 'гандон', 'залуп', 'дроч', 'шлюх', 'пидор', 'пидар', 'хер', 'жоп', 'срак', 'срат', 'говн', 'нахуй', 'нахер', 'дерьм', 'ублюд', 'выеб', 'уеб', 'заеб', 'долбоеб')
def parse_ru():
    banks = OrderedDict()
    for fn in sorted(os.listdir(os.path.join(HERE, 'banks_ru'))):
        if not fn.endswith('.txt'): continue
        cur = None
        for line in open(os.path.join(HERE, 'banks_ru', fn), encoding='utf-8'):
            line = line.strip()
            if not line or line.startswith('#'): continue
            if line.startswith('@'):
                bid, noun, prompt = [p.strip() for p in line[1:].split('|')][:3]
                cur = banks[bid] = {'noun': noun, 'prompt': prompt, 'raw': []}
                continue
            cur['raw'].extend(x.strip() for x in line.split(','))
    for b in banks.values():
        seen, items = set(), []
        for raw in b.pop('raw'):
            al = []
            for a in raw.split('/'):
                a = a.strip(); n = normalize(a)
                if n and n not in seen: seen.add(n); al.append(a)
            if al: items.append(al)
        b['items'] = items
    return banks

def build_ru_words():
    from wordfreq import top_n_list, zipf_frequency
    out = []
    for w in top_n_list('ru', 80000):
        w = w.replace('ё', 'е')
        if re.fullmatch(r'[а-я]{2,14}', w) and not any(p in w for p in RU_PROFANE) and w not in out:
            out.append(w)
        if len(out) >= 30000: break
    zipf = ''.join(str(max(10, min(99, round(zipf_frequency(w, 'ru') * 10)))) for w in out)
    def count(pred): return sum(1 for w in out if pred(w))
    specs = []
    for n in (2, 3):
        for p in sorted({w[:n] for w in out if len(w) > n + 1}):
            k = count(lambda w: w.startswith(p) and len(w) > n)
            if 25 <= k <= 1200: specs.append(['ws', p])
    for n in (2, 3):
        for s in sorted({w[-n:] for w in out if len(w) > n + 1}):
            k = count(lambda w: w.endswith(s) and len(w) > n + 1)
            if 25 <= k <= 1200: specs.append(['we', s])
    for n in range(3, 10):
        for c in 'абвгдежзиклмнопрстуфхцчшэюя':
            if count(lambda w: len(w) == n and w[0] == c) >= 25: specs.append(['wl', c, n])
    for a in 'абвгдзиклмнопрстуфхчш':
        for b in 'аеийклмнорсть':
            if count(lambda w: w[0] == a and w[-1] == b and len(w) > 2) >= 25: specs.append(['wse', a, b])
    random.Random(11).shuffle(specs)
    return out, zipf, specs[:1500]

# --------------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--words', required=True, help='path to an-array-of-english-words index.json')
    args = ap.parse_args()

    banks = parse_banks()
    parse_jackpots(banks)
    specs = []
    for bid, b in banks.items():
        if b['world']: continue
        specs.append([bid, '', ''])
        if b['derive']:
            specs += derived_specs(bid, b)
    worlds = {}
    for wid, w in WORLDS.items():
        ws = []
        for bid in w['banks'] + w['use']:
            ws.append([bid, '', ''])
            if banks[bid]['derive']: ws += derived_specs(bid, banks[bid], need=MIN_ANSWERS if bid in w['use'] else 15)
        worlds[wid] = {'specs': ws, 'use': w['use'], 'ru': w['ru']}
        print(f"world {wid}: {len(w['banks'])} lists ({sum(len(banks[b]['items']) for b in w['banks'])} answers, {sum(len(banks[b].get('jack', [])) for b in w['banks'])} jackpots) + {len(w['use'])} shared, {len(ws)} prompts")
    ranked, zipf, wspecs, rhymes = build_words(args.words)
    random.Random(7).shuffle(wspecs)
    wspecs = wspecs[:3000]           # keep word puzzles a side dish, not the main course

    data = {
        'banks': {bid: {'noun': b['noun'], 'topic': b['topic'], 'prompt': b['prompt'],
                        'items': ['/'.join(al) for al in b['items']], 'jack': b.get('jack', [])} for bid, b in banks.items()},
        'specs': specs,
        'worlds': worlds,
        'words': ' '.join(ranked),
        'zipf': zipf,
        'wspecs': wspecs,
        'rhymes': [[seed, ','.join(b36(i) for i in rs)] for seed, rs in rhymes],  # word indices in base 36
    }
    ru = parse_ru()
    ru_specs = []
    for bid, b in ru.items():
        if bid not in banks: sys.exit('Russian list for unknown bank ' + bid)
        ru_specs.append([bid, '', ''])
        if banks[bid]['derive'] and len(b['items']) >= MIN_ANSWERS:
            ru_specs += derived_specs(bid, b, ru=True)
    missing = [bid for bid in banks if bid not in ru and not banks[bid]['world']]
    if missing: print('no Russian prompt for:', ', '.join(missing))
    ru_words, ru_zipf, ru_wspecs = build_ru_words()
    data['ru'] = {'banks': {bid: {'noun': b['noun'], 'prompt': b['prompt'], 'items': ['/'.join(al) for al in b['items']]} for bid, b in ru.items()},
                  'specs': ru_specs, 'words': ' '.join(ru_words), 'zipf': ru_zipf, 'wspecs': ru_wspecs}
    print(f"russian: {len(ru)} lists ({sum(len(b['items']) for b in ru.values())} answers), {len(ru_specs)} list prompts, {len(ru_wspecs)} word prompts")
    blob = json.dumps(data, separators=(',', ':'), ensure_ascii=False).replace('<', '\\u003c')
    html = open(INDEX, encoding='utf-8').read()
    start = '<script type="application/json" id="rarefied-data">'
    a = html.index(start) + len(start)
    z = html.index('</script>', a)
    open(INDEX, 'w', encoding='utf-8').write(html[:a] + blob + html[z:])

    n_items = sum(len(b['items']) for b in banks.values())
    n_jack = sum(len(b.get('jack', [])) for b in banks.values())
    print(f'jackpots: {n_jack}')
    print(f'banks: {len(banks)} ({n_items} answers), bank prompts: {len(specs)}, '
          f'word prompts: {len(wspecs)} + {len(rhymes)} rhymes, dictionary: {len(ranked)} words, data: {len(blob)//1024} KB')

if __name__ == '__main__':
    main()
