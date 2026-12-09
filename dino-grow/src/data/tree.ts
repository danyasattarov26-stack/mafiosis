/*
  The dinosaur tree: everything about every animal in one table.
  Two bugs to start, then three vines of twelve animals each, smallest to biggest.
  To add an animal, add one line to a vine (and its look, if it's a cousin of another model).
*/

export type Vine = 'fly' | 'plant' | 'omni';
export type Move = 'walk' | 'fly' | 'swim' | 'crawl';

/** an extra piece built onto a model to make a cousin: horns, crests, frills, spikes, sails, a crown */
export interface Part {
  kind: 'horn' | 'crest' | 'frill' | 'spikes' | 'sail' | 'crown' | 'vane' | 'helmet';
  /** bone the part rides on */
  bone: string;
  /** offset from that bone, in body lengths: [right, up, forward] */
  at: [number, number, number];
  /** size in body lengths */
  size: number;
  color: string;
  /** tilt in radians [x, y, z] */
  rot?: [number, number, number];
  /** how many (spikes, frill points) */
  n?: number;
  /** mirror a copy to the other side */
  pair?: boolean;
}

/** how a cousin differs from its model */
export interface Look {
  back?: string;
  belly?: string;
  stripes?: string;
  gold?: boolean;
  /** bone → scale (one number, or x/y/z) */
  bones?: Record<string, number | [number, number, number]>;
  parts?: Part[];
}

export interface Animal {
  key: string;
  /** file in /models */
  model: string;
  /** name, said by the voice */
  ru: string;
  /** "Ты стал …!" form */
  ruAs: string;
  /** a fun fact for the dino book */
  fact: string;
  move: Move;
  /** which sound it makes */
  sound: string;
  look?: Look;
}

const GOLD: Look = { gold: true, back: '#ffc934', belly: '#fff0a0' };
const crown = (bone: string, at: [number, number, number], size: number): Part => ({ kind: 'crown', bone, at, size, color: '#ffd700' });

export const BUGS: Animal[] = [
  { key: 'ant', model: 'ant', ru: 'Муравей', ruAs: 'муравьём', fact: 'Муравей очень сильный: он может нести то, что тяжелее его самого!', move: 'walk', sound: 'bug' },
  { key: 'beetle', model: 'beetle', ru: 'Жук-олень', ruAs: 'жуком-оленем', fact: 'У жука-оленя большие челюсти, похожие на рога оленя!', move: 'walk', sound: 'bug' },
];

export const VINES: Record<Vine, Animal[]> = {
  fly: [
    { key: 'butterfly', model: 'butterfly', ru: 'Бабочка', ruAs: 'бабочкой', fact: 'Бабочка пьёт сладкий нектар из цветов.', move: 'fly', sound: 'flutter' },
    { key: 'parrot', model: 'parrot', ru: 'Попугай', ruAs: 'попугаем', fact: 'Птицы — это потомки динозавров!', move: 'fly', sound: 'parrot' },
    { key: 'owl', model: 'owl', ru: 'Сова', ruAs: 'совой', fact: 'Сова видит в темноте и летает совсем бесшумно.', move: 'fly', sound: 'owl' },
    { key: 'archaeopteryx', model: 'parrot', ru: 'Археоптерикс', ruAs: 'археоптериксом', fact: 'Археоптерикс — одна из первых птиц. У него были и перья, и зубы!', move: 'fly', sound: 'parrot',
      look: { back: '#3d3a4f', belly: '#c9b28a', stripes: '#2a8f8a' } },
    { key: 'dimorphodon', model: 'pteranodon', ru: 'Диморфодон', ruAs: 'диморфодоном', fact: 'У диморфодона была большая голова и острые зубки.', move: 'fly', sound: 'ptero',
      look: { back: '#2f6b45', belly: '#f0d878', bones: { Head: 1.5 } } },
    { key: 'pterodactylus', model: 'pteranodon', ru: 'Птеродактиль', ruAs: 'птеродактилем', fact: 'Птеродактиль был совсем небольшим — как ворона.', move: 'fly', sound: 'ptero',
      look: { back: '#8a6a4a', belly: '#eadbbc', bones: { Head: 1.15 } } },
    { key: 'rhamphorhynchus', model: 'pteranodon', ru: 'Рамфоринх', ruAs: 'рамфоринхом', fact: 'У рамфоринха был длинный хвост с ромбиком на конце.', move: 'fly', sound: 'ptero',
      look: { back: '#3a5c8c', belly: '#e6e0d0', parts: [{ kind: 'vane', bone: 'TailTip', at: [0, 0, -0.05], size: 0.14, color: '#e8443a' }] } },
    { key: 'pteranodon', model: 'pteranodon', ru: 'Птеранодон', ruAs: 'птеранодоном', fact: 'У птеранодона на голове был длинный гребень.', move: 'fly', sound: 'ptero' },
    { key: 'tapejara', model: 'pteranodon', ru: 'Тапейяра', ruAs: 'тапейярой', fact: 'У тапейяры на голове был яркий гребень, как парус.', move: 'fly', sound: 'ptero',
      look: { back: '#5a6a7a', belly: '#f2efe6', parts: [{ kind: 'sail', bone: 'Head', at: [0, 0.07, 0.02], size: 0.16, color: '#f04a3a' }] } },
    { key: 'tupandactylus', model: 'pteranodon', ru: 'Тупандактиль', ruAs: 'тупандактилем', fact: 'У тупандактиля был самый большой гребень на голове!', move: 'fly', sound: 'ptero',
      look: { back: '#4a4a6a', belly: '#efe8f6', parts: [{ kind: 'sail', bone: 'Head', at: [0, 0.1, -0.02], size: 0.28, color: '#a34ad8' }] } },
    { key: 'quetzalcoatlus', model: 'pteranodon', ru: 'Кетцалькоатль', ruAs: 'кетцалькоатлем', fact: 'Кетцалькоатль был огромным: высотой с жирафа!', move: 'fly', sound: 'ptero',
      look: { back: '#d9d2c2', belly: '#fbf8f0', stripes: '#c04a30', bones: { Neck: 1.35, Head: 0.85 } } },
    { key: 'skyking', model: 'pteranodon', ru: 'Небесный король', ruAs: 'Небесным королём', fact: 'Ты — Небесный король! Самый большой летун в небе!', move: 'fly', sound: 'ptero',
      look: { ...GOLD, parts: [crown('Head', [0, 0.06, -0.02], 0.09)] } },
  ],
  plant: [
    { key: 'snail', model: 'snail', ru: 'Улитка', ruAs: 'улиткой', fact: 'Улитка носит свой домик на спине.', move: 'crawl', sound: 'snail' },
    { key: 'turtle', model: 'turtle', ru: 'Черепаха', ruAs: 'черепахой', fact: 'Черепахи жили ещё во времена динозавров!', move: 'swim', sound: 'turtle' },
    { key: 'protoceratops', model: 'trike', ru: 'Протоцератопс', ruAs: 'протоцератопсом', fact: 'Протоцератопс был размером с овечку.', move: 'walk', sound: 'herb',
      look: { back: '#c9a46a', belly: '#efe0c0', bones: { Head: 1.15 } } },
    { key: 'corythosaurus', model: 'parasaur', ru: 'Коритозавр', ruAs: 'коритозавром', fact: 'У коритозавра на голове гребень, похожий на шлем.', move: 'walk', sound: 'herb',
      look: { back: '#4f7d5a', belly: '#e6dfb8', stripes: '#2f5a3a', parts: [{ kind: 'helmet', bone: 'Head', at: [0, 0.05, 0.0], size: 0.1, color: '#d8643a' }] } },
    { key: 'kentrosaurus', model: 'stego', ru: 'Кентрозавр', ruAs: 'кентрозавром', fact: 'У кентрозавра много острых шипов на спине и хвосте.', move: 'walk', sound: 'herb',
      look: { back: '#8f5e36', belly: '#ead6b0', stripes: '#5a3a22', parts: [{ kind: 'spikes', bone: 'Tail', at: [0, 0.02, -0.1], size: 0.07, color: '#f0e6d0', n: 4, pair: true }] } },
    { key: 'parasaurolophus', model: 'parasaur', ru: 'Паразауролоф', ruAs: 'паразауролофом', fact: 'Паразауролоф трубил своим гребнем, как в трубу!', move: 'walk', sound: 'herb' },
    { key: 'stegosaurus', model: 'stego', ru: 'Стегозавр', ruAs: 'стегозавром', fact: 'У стегозавра на спине большие пластины.', move: 'walk', sound: 'herb' },
    { key: 'ankylosaurus', model: 'ankylo', ru: 'Анкилозавр', ruAs: 'анкилозавром', fact: 'У анкилозавра на хвосте тяжёлая булава.', move: 'walk', sound: 'herb' },
    { key: 'styracosaurus', model: 'trike', ru: 'Стиракозавр', ruAs: 'стиракозавром', fact: 'У стиракозавра длинные шипы на воротнике.', move: 'walk', sound: 'herb',
      look: { back: '#a85a32', belly: '#f0d8b0', stripes: '#6a3a1e', parts: [{ kind: 'frill', bone: 'Head', at: [0, 0.06, -0.05], size: 0.12, color: '#f3e7cf', n: 6 }] } },
    { key: 'triceratops', model: 'trike', ru: 'Трицератопс', ruAs: 'трицератопсом', fact: 'У трицератопса три рога на голове.', move: 'walk', sound: 'herb' },
    { key: 'brachiosaurus', model: 'brachio', ru: 'Брахиозавр', ruAs: 'брахиозавром', fact: 'Брахиозавр высокий, как дом в четыре этажа!', move: 'walk', sound: 'giant' },
    { key: 'argentinosaurus', model: 'brachio', ru: 'Аргентинозавр', ruAs: 'аргентинозавром', fact: 'Аргентинозавр — один из самых больших динозавров на свете!', move: 'walk', sound: 'giant',
      look: { back: '#6f8296', belly: '#dfe6ea', stripes: '#4a5a6e', parts: [crown('Head', [0, 0.04, 0], 0.05)] } },
  ],
  omni: [
    { key: 'frog', model: 'frog', ru: 'Лягушка', ruAs: 'лягушкой', fact: 'Лягушка ловит мух длинным липким языком.', move: 'walk', sound: 'frog' },
    { key: 'beelzebufo', model: 'bigfrog', ru: 'Бельзебуфо', ruAs: 'лягушкой-бельзебуфо', fact: 'Бельзебуфо — огромная лягушка, которая жила рядом с динозаврами.', move: 'walk', sound: 'frog' },
    { key: 'compsognathus', model: 'compy', ru: 'Компсогнат', ruAs: 'компсогнатом', fact: 'Компсогнат был маленьким, как курица.', move: 'walk', sound: 'small' },
    { key: 'coelophysis', model: 'compy', ru: 'Целофизис', ruAs: 'целофизисом', fact: 'Целофизис бегал очень-очень быстро.', move: 'walk', sound: 'small',
      look: { back: '#b8662a', belly: '#f1dcb4', stripes: '#5a2e14', bones: { Neck: 1.2, Head: 0.9 } } },
    { key: 'crocodile', model: 'crocodile', ru: 'Крокодил', ruAs: 'крокодилом', fact: 'Крокодилы жили рядом с динозаврами и живут до сих пор!', move: 'swim', sound: 'croc' },
    { key: 'velociraptor', model: 'raptor', ru: 'Велоцираптор', ruAs: 'велоцираптором', fact: 'У велоцираптора были перья и острый коготь на лапе.', move: 'walk', sound: 'raptor' },
    { key: 'deinonychus', model: 'raptor', ru: 'Дейноних', ruAs: 'дейнонихом', fact: 'У дейнониха большой коготь, похожий на серп.', move: 'walk', sound: 'raptor',
      look: { back: '#44577a', belly: '#dcdccc', stripes: '#2a3550' } },
    { key: 'dilophosaurus', model: 'trex', ru: 'Дилофозавр', ruAs: 'дилофозавром', fact: 'У дилофозавра на голове два гребня.', move: 'walk', sound: 'raptor',
      look: { back: '#6d8f2a', belly: '#f0e6a8', stripes: '#3a5218', bones: { Head: 0.8, LeftUpperArm: 1.5, RightUpperArm: 1.5 },
        parts: [{ kind: 'crest', bone: 'Head', at: [0.02, 0.06, 0.02], size: 0.08, color: '#e85a2a', pair: true }] } },
    { key: 'utahraptor', model: 'raptor', ru: 'Ютараптор', ruAs: 'ютараптором', fact: 'Ютараптор — самый большой раптор!', move: 'walk', sound: 'raptor',
      look: { back: '#8f3d34', belly: '#ecd2a0', stripes: '#55201a', bones: { Head: 1.12 } } },
    { key: 'allosaurus', model: 'trex', ru: 'Аллозавр', ruAs: 'аллозавром', fact: 'У аллозавра над глазами маленькие рожки.', move: 'walk', sound: 'rex',
      look: { back: '#9c7b56', belly: '#efdcb8', stripes: '#62452c', bones: { Head: 0.9, LeftUpperArm: 1.4, RightUpperArm: 1.4 },
        parts: [{ kind: 'horn', bone: 'Head', at: [0.035, 0.05, 0.03], size: 0.04, color: '#c8402a', pair: true }] } },
    { key: 'trex', model: 'trex', ru: 'Тираннозавр', ruAs: 'тираннозавром', fact: 'У тираннозавра самые сильные зубы!', move: 'walk', sound: 'rex' },
    { key: 'kingrex', model: 'trex', ru: 'Король тираннозавров', ruAs: 'Королём тираннозавров', fact: 'Ты — Король тираннозавров! Р-р-р!', move: 'walk', sound: 'rex',
      look: { ...GOLD, parts: [crown('Head', [0, 0.07, -0.02], 0.08)] } },
  ],
};

export const VINE_ORDER: Vine[] = ['fly', 'plant', 'omni'];
export const VINE_INFO: Record<Vine, { ru: string; say: string; color: string; icon: string }> = {
  fly: { ru: 'Летуны', say: 'Летуны! Ты будешь летать высоко-высоко!', color: '#5ab4f0', icon: '☁️' },
  plant: { ru: 'Травоядные', say: 'Травоядные! Ты будешь есть листья и ягоды!', color: '#5cc45a', icon: '🌿' },
  omni: { ru: 'Всеядные', say: 'Всеядные! Ты будешь есть всё подряд!', color: '#f39a2e', icon: '🐾' },
};

export const ALL: Animal[] = [...BUGS, ...VINE_ORDER.flatMap(v => VINES[v])];
export const BY_KEY: Record<string, Animal> = Object.fromEntries(ALL.map(a => [a.key, a]));

/** the whole road along one vine: the two bugs, then the vine */
export const chain = (vine: Vine | null): Animal[] => vine ? [...BUGS, ...VINES[vine]] : BUGS;

/** which vine an animal belongs to (null for the bugs) */
export function vineOf(key: string): Vine | null {
  for (const v of VINE_ORDER) if (VINES[v].some(a => a.key === key)) return v;
  return null;
}
/** where an animal sits on the road (0 = ant) */
export function rankOf(key: string): number {
  const v = vineOf(key);
  return chain(v).findIndex(a => a.key === key);
}

/** how each base model moves: clip names, and how it faces */
export interface ModelInfo { idle: string; walk: string; run: string; fly?: string; flyFast?: string; land?: string }
export const MODELS: Record<string, ModelInfo> = {
  ant: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  beetle: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  butterfly: { idle: 'Idle', walk: 'Fly', run: 'Fly fast', fly: 'Fly', flyFast: 'Fly fast' },
  parrot: { idle: 'Idle (folded wings)', walk: 'Walk (folded wings)', run: 'Run (folded wings)', fly: 'Idle (open wings)', flyFast: 'Run (open wings)' },
  owl: { idle: 'Idle', walk: 'Walk', run: 'Run', fly: 'Fly', flyFast: 'Fly' },
  pteranodon: { idle: 'Idle', walk: 'Walk', run: 'Walk', fly: 'Fly', flyFast: 'Fly fast' },
  snail: { idle: 'Idle', walk: 'Crawl', run: 'Crawl' },
  turtle: { idle: 'Idle', walk: 'Swim', run: 'Swim fast' },
  frog: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  bigfrog: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  compy: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  crocodile: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  raptor: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  parasaur: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  stego: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  ankylo: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  trike: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  brachio: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  trex: { idle: 'Idle', walk: 'Walk', run: 'Run' },
};

/** the only lines recorded by a person; every other line is read by the iPad's own Russian voice */
export const RECORDED = ['hello', 'pick', 'vine-fly', 'vine-plant', 'vine-omni', 'yum', 'almost', 'grow', 'change', 'wow', 'top', 'all', 'roar', 'big', 'hungry', 'secret', 'book', 'friend', 'bye'];

/** every voice line the game can say, by key (the key is also the recording's file name) */
export function voiceLines(): Record<string, string> {
  const l: Record<string, string> = {
    hello: 'Привет! Ты маленький муравей. Ешь, расти и стань большим динозавром!',
    pick: 'Выбирай, кем ты будешь!',
    yum: 'Ням!',
    almost: 'Ещё чуть-чуть!',
    grow: 'Ты вырос!',
    wow: 'Молодец!',
    top: 'Ура! Ты стал самым большим! Молодец!',
    all: 'Ура-а! Ты прошёл все три ветки! Ты самый лучший динозавр!',
    roar: 'Р-р-р!',
    change: 'Ого! Ты превращаешься!',
    big: 'Ой, он больше тебя! Беги!',
    hungry: 'Найди вкусную еду!',
    secret: 'Это секрет! Кто же это?',
    book: 'Это твоя книга динозавров!',
    friend: 'К тебе пришли играть!',
    bye: 'Пока! Возвращайся скорее!',
  };
  for (const v of VINE_ORDER) l['vine-' + v] = VINE_INFO[v].say;
  for (const a of ALL) {
    l['name-' + a.key] = a.ru;
    l['as-' + a.key] = `Ты стал ${a.ruAs}!`;
    l['fact-' + a.key] = a.fact;
  }
  return l;
}
