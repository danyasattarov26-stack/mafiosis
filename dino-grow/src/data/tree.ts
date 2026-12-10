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
  /** file in /models, or 'gen' for a dinosaur built in code (its look is in data/species.ts) */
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
  /** real size when grown up, in metres (body length; wingspan for flyers) */
  len: number;
  /** happy in water (swims at the surface) */
  swims?: boolean;
  look?: Look;
}

const GOLD: Look = { gold: true, back: '#ffc934', belly: '#fff0a0' };
const crown = (bone: string, at: [number, number, number], size: number): Part => ({ kind: 'crown', bone, at, size, color: '#ffd700' });
type A = Omit<Animal, 'model'> & { model?: string };
const gen = (a: A): Animal => ({ model: 'gen', ...a });

export const BUGS: Animal[] = [
  { key: 'ant', model: 'ant', ru: 'Муравей', ruAs: 'муравьём', fact: 'Муравей очень сильный: он может нести то, что тяжелее его самого!', move: 'walk', sound: 'bug', len: 0.05 },
  { key: 'beetle', model: 'beetle', ru: 'Жук-олень', ruAs: 'жуком-оленем', fact: 'У жука-оленя большие челюсти, похожие на рога оленя!', move: 'walk', sound: 'bug', len: 0.09 },
];

export const VINES: Record<Vine, Animal[]> = {
  fly: [
    { key: 'butterfly', model: 'butterfly', ru: 'Бабочка', ruAs: 'бабочкой', fact: 'Бабочка пьёт сладкий нектар из цветов.', move: 'fly', sound: 'flutter', len: 0.14 },
    { key: 'parrot', model: 'parrot', ru: 'Попугай', ruAs: 'попугаем', fact: 'Птицы — это потомки динозавров!', move: 'fly', sound: 'parrot', len: 0.45 },
    gen({ key: 'archaeopteryx', ru: 'Археоптерикс', ruAs: 'археоптериксом', fact: 'Археоптерикс — одна из первых птиц. У него были и перья, и зубы!', move: 'fly', sound: 'parrot', len: 0.55 }),
    { key: 'owl', model: 'owl', ru: 'Сова', ruAs: 'совой', fact: 'Сова видит в темноте и летает совсем бесшумно.', move: 'fly', sound: 'owl', len: 0.7 },
    gen({ key: 'microraptor', ru: 'Микрораптор', ruAs: 'микрораптором', fact: 'У микрораптора было четыре крыла: на руках и на ногах!', move: 'fly', sound: 'parrot', len: 0.9 }),
    gen({ key: 'pterodactylus', ru: 'Птеродактиль', ruAs: 'птеродактилем', fact: 'Птеродактиль был совсем небольшим — как ворона.', move: 'fly', sound: 'ptero', len: 1.1 }),
    gen({ key: 'dimorphodon', ru: 'Диморфодон', ruAs: 'диморфодоном', fact: 'У диморфодона была большая голова и острые зубки.', move: 'fly', sound: 'ptero', len: 1.45 }),
    gen({ key: 'rhamphorhynchus', ru: 'Рамфоринх', ruAs: 'рамфоринхом', fact: 'У рамфоринха был длинный хвост с ромбиком на конце. Он ловил рыбу!', move: 'fly', sound: 'ptero', len: 1.8 }),
    gen({ key: 'tapejara', ru: 'Тапейяра', ruAs: 'тапейярой', fact: 'У тапейяры на голове был яркий гребень, как парус.', move: 'fly', sound: 'ptero', len: 3.5 }),
    gen({ key: 'tupandactylus', ru: 'Тупандактиль', ruAs: 'тупандактилем', fact: 'У тупандактиля был самый большой гребень на голове!', move: 'fly', sound: 'ptero', len: 4.5 }),
    { key: 'pteranodon', model: 'pteranodon', ru: 'Птеранодон', ruAs: 'птеранодоном', fact: 'У птеранодона на голове был длинный гребень. Крылья — шире, чем машина!', move: 'fly', sound: 'ptero', len: 6.5 },
    gen({ key: 'quetzalcoatlus', ru: 'Кетцалькоатль', ruAs: 'кетцалькоатлем', fact: 'Кетцалькоатль был огромным: высотой с жирафа!', move: 'fly', sound: 'ptero', len: 10.5 }),
    gen({ key: 'skyking', ru: 'Небесный король', ruAs: 'Небесным королём', fact: 'Ты — Небесный король! Самый большой летун в небе!', move: 'fly', sound: 'ptero', len: 16 }),
  ],
  plant: [
    { key: 'snail', model: 'snail', ru: 'Улитка', ruAs: 'улиткой', fact: 'Улитка носит свой домик на спине.', move: 'crawl', sound: 'snail', len: 0.14 },
    { key: 'turtle', model: 'turtle', ru: 'Черепаха', ruAs: 'черепахой', fact: 'Черепахи жили ещё во времена динозавров! Черепаха отлично плавает.', move: 'swim', sound: 'turtle', len: 1.0, swims: true },
    gen({ key: 'psittacosaurus', ru: 'Пситтакозавр', ruAs: 'пситтакозавром', fact: 'У пситтакозавра клюв, как у попугая!', move: 'walk', sound: 'herb', len: 1.8 }),
    gen({ key: 'protoceratops', ru: 'Протоцератопс', ruAs: 'протоцератопсом', fact: 'Протоцератопс был размером с овечку.', move: 'walk', sound: 'herb', len: 2.2 }),
    gen({ key: 'pachycephalosaurus', ru: 'Пахицефалозавр', ruAs: 'пахицефалозавром', fact: 'У пахицефалозавра очень крепкая голова, как шлем!', move: 'walk', sound: 'herb', len: 4.5 }),
    gen({ key: 'kentrosaurus', ru: 'Кентрозавр', ruAs: 'кентрозавром', fact: 'У кентрозавра много острых шипов на спине и хвосте.', move: 'walk', sound: 'herb', len: 4.8 }),
    gen({ key: 'styracosaurus', ru: 'Стиракозавр', ruAs: 'стиракозавром', fact: 'У стиракозавра длинные шипы на воротнике.', move: 'walk', sound: 'herb', len: 5.5 }),
    { key: 'ankylosaurus', model: 'ankylo', ru: 'Анкилозавр', ruAs: 'анкилозавром', fact: 'У анкилозавра на хвосте тяжёлая булава.', move: 'walk', sound: 'herb', len: 7 },
    { key: 'stegosaurus', model: 'stego', ru: 'Стегозавр', ruAs: 'стегозавром', fact: 'У стегозавра на спине большие пластины.', move: 'walk', sound: 'herb', len: 8.5 },
    { key: 'triceratops', model: 'trike', ru: 'Трицератопс', ruAs: 'трицератопсом', fact: 'У трицератопса три рога на голове. Он большой, как слон!', move: 'walk', sound: 'herb', len: 9 },
    { key: 'parasaurolophus', model: 'parasaur', ru: 'Паразауролоф', ruAs: 'паразауролофом', fact: 'Паразауролоф трубил своим гребнем, как в трубу!', move: 'walk', sound: 'herb', len: 9.5 },
    gen({ key: 'iguanodon', ru: 'Игуанодон', ruAs: 'игуанодоном', fact: 'У игуанодона на руках острые шипы вместо больших пальцев.', move: 'walk', sound: 'herb', len: 10 }),
    gen({ key: 'edmontosaurus', ru: 'Эдмонтозавр', ruAs: 'эдмонтозавром', fact: 'У эдмонтозавра клюв, как у утки, и сотни зубов!', move: 'walk', sound: 'herb', len: 12 }),
    { key: 'brachiosaurus', model: 'brachio', ru: 'Брахиозавр', ruAs: 'брахиозавром', fact: 'Брахиозавр высокий, как дом в четыре этажа!', move: 'walk', sound: 'giant', len: 22 },
    gen({ key: 'diplodocus', ru: 'Диплодок', ruAs: 'диплодоком', fact: 'У диплодока очень длинный хвост, как кнут!', move: 'walk', sound: 'giant', len: 26 }),
    gen({ key: 'argentinosaurus', ru: 'Аргентинозавр', ruAs: 'аргентинозавром', fact: 'Аргентинозавр — один из самых больших динозавров на свете! Длиной с три автобуса!', move: 'walk', sound: 'giant', len: 35 }),
  ],
  omni: [
    { key: 'frog', model: 'frog', ru: 'Лягушка', ruAs: 'лягушкой', fact: 'Лягушка ловит мух длинным липким языком.', move: 'walk', sound: 'frog', len: 0.14, swims: true },
    { key: 'beelzebufo', model: 'bigfrog', ru: 'Бельзебуфо', ruAs: 'лягушкой-бельзебуфо', fact: 'Бельзебуфо — огромная лягушка, которая жила рядом с динозаврами.', move: 'walk', sound: 'frog', len: 0.4, swims: true },
    { key: 'compsognathus', model: 'compy', ru: 'Компсогнат', ruAs: 'компсогнатом', fact: 'Компсогнат был маленьким, как курица.', move: 'walk', sound: 'small', len: 1.0 },
    { key: 'velociraptor', model: 'raptor', ru: 'Велоцираптор', ruAs: 'велоцираптором', fact: 'У велоцираптора были перья и острый коготь на лапе. Он был ростом с индюка.', move: 'walk', sound: 'raptor', len: 2.0 },
    gen({ key: 'coelophysis', ru: 'Целофизис', ruAs: 'целофизисом', fact: 'Целофизис бегал очень-очень быстро.', move: 'walk', sound: 'small', len: 3 }),
    gen({ key: 'deinonychus', ru: 'Дейноних', ruAs: 'дейнонихом', fact: 'У дейнониха большой коготь, похожий на серп.', move: 'walk', sound: 'raptor', len: 3.4 }),
    { key: 'crocodile', model: 'crocodile', ru: 'Крокодил', ruAs: 'крокодилом', fact: 'Крокодилы жили рядом с динозаврами и живут до сих пор!', move: 'swim', sound: 'croc', len: 5, swims: true },
    gen({ key: 'utahraptor', ru: 'Ютараптор', ruAs: 'ютараптором', fact: 'Ютараптор — самый большой раптор!', move: 'walk', sound: 'raptor', len: 6 }),
    gen({ key: 'ceratosaurus', ru: 'Цератозавр', ruAs: 'цератозавром', fact: 'У цератозавра рог на носу!', move: 'walk', sound: 'raptor', len: 6.5 }),
    gen({ key: 'dilophosaurus', ru: 'Дилофозавр', ruAs: 'дилофозавром', fact: 'У дилофозавра на голове два гребня.', move: 'walk', sound: 'raptor', len: 7 }),
    gen({ key: 'carnotaurus', ru: 'Карнотавр', ruAs: 'карнотавром', fact: 'У карнотавра рожки, как у быка, и совсем крошечные ручки!', move: 'walk', sound: 'rex', len: 8 }),
    gen({ key: 'baryonyx', ru: 'Барионикс', ruAs: 'бариониксом', fact: 'Барионикс ловил рыбу большими когтями.', move: 'walk', sound: 'rex', len: 9, swims: true }),
    gen({ key: 'allosaurus', ru: 'Аллозавр', ruAs: 'аллозавром', fact: 'У аллозавра над глазами маленькие рожки.', move: 'walk', sound: 'rex', len: 9.5 }),
    { key: 'trex', model: 'trex', ru: 'Тираннозавр', ruAs: 'тираннозавром', fact: 'У тираннозавра самые сильные зубы! Он длиной с автобус.', move: 'walk', sound: 'rex', len: 12.3 },
    gen({ key: 'spinosaurus', ru: 'Спинозавр', ruAs: 'спинозавром', fact: 'У спинозавра на спине огромный парус! Он любил плавать.', move: 'walk', sound: 'rex', len: 15, swims: true }),
    { key: 'kingrex', model: 'trex', ru: 'Король тираннозавров', ruAs: 'Королём тираннозавров', fact: 'Ты — Король тираннозавров! Р-р-р!', move: 'walk', sound: 'rex', len: 18,
      look: { ...GOLD, parts: [crown('Head', [0, 0.07, -0.02], 0.08)] } },
  ],
};

/** animals that live on the island but aren't on any vine: to meet, and to eat */
export const WILD_ONLY: Animal[] = [
  gen({ key: 'corythosaurus', ru: 'Коритозавр', ruAs: 'коритозавром', fact: 'У коритозавра на голове гребень, похожий на шлем.', move: 'walk', sound: 'herb', len: 9.2 }),
  gen({ key: 'oviraptor', ru: 'Овираптор', ruAs: 'овираптором', fact: 'Овираптор заботился о своих яйцах.', move: 'walk', sound: 'small', len: 1.8 }),
  gen({ key: 'gallimimus', ru: 'Галлимим', ruAs: 'галлимимом', fact: 'Галлимим бегал быстрее всех, как страус!', move: 'walk', sound: 'small', len: 6 }),
  gen({ key: 'lambeosaurus', ru: 'Ламбеозавр', ruAs: 'ламбеозавром', fact: 'У ламбеозавра гребень, как топорик.', move: 'walk', sound: 'herb', len: 9 }),
  gen({ key: 'therizinosaurus', ru: 'Теризинозавр', ruAs: 'теризинозавром', fact: 'У теризинозавра когти длиннее, чем твоя рука!', move: 'walk', sound: 'herb', len: 10 }),
  gen({ key: 'amargasaurus', ru: 'Амаргазавр', ruAs: 'амаргазавром', fact: 'У амаргазавра на шее были длинные шипы.', move: 'walk', sound: 'giant', len: 10 }),
];

/** the order of the vines in saves from the first version, to move old saves onto the new vines */
export const OLD_VINES: Record<Vine, string[]> = {
  fly: ['butterfly', 'parrot', 'owl', 'archaeopteryx', 'dimorphodon', 'pterodactylus', 'rhamphorhynchus', 'pteranodon', 'tapejara', 'tupandactylus', 'quetzalcoatlus', 'skyking'],
  plant: ['snail', 'turtle', 'protoceratops', 'corythosaurus', 'kentrosaurus', 'parasaurolophus', 'stegosaurus', 'ankylosaurus', 'styracosaurus', 'triceratops', 'brachiosaurus', 'argentinosaurus'],
  omni: ['frog', 'beelzebufo', 'compsognathus', 'coelophysis', 'crocodile', 'velociraptor', 'deinonychus', 'dilophosaurus', 'utahraptor', 'allosaurus', 'trex', 'kingrex'],
};

export const VINE_ORDER: Vine[] = ['fly', 'plant', 'omni'];
export const VINE_INFO: Record<Vine, { ru: string; say: string; color: string; icon: string }> = {
  fly: { ru: 'Летуны', say: 'Летуны! Ты будешь летать высоко-высоко!', color: '#5ab4f0', icon: '☁️' },
  plant: { ru: 'Травоядные', say: 'Травоядные! Ты будешь есть листья и ягоды!', color: '#5cc45a', icon: '🌿' },
  omni: { ru: 'Всеядные', say: 'Всеядные! Ты будешь есть всё подряд!', color: '#f39a2e', icon: '🐾' },
};

export const ALL: Animal[] = [...BUGS, ...VINE_ORDER.flatMap(v => VINES[v])];
export const BY_KEY: Record<string, Animal> = Object.fromEntries([...ALL, ...WILD_ONLY].map(a => [a.key, a]));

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
    'level-easy': 'Легко! Никто тебя не обидит.',
    'level-normal': 'Средне! Хищники будут за тобой гоняться. Рычи на них!',
    'level-hard': 'Трудно! Хищники охотятся! Убегай и рычи!',
    eat: 'Ам! Ты поймал его!',
    land: 'Идём пешком!',
    takeoff: 'Летим!',
  };
  for (const v of VINE_ORDER) l['vine-' + v] = VINE_INFO[v].say;
  for (const a of [...ALL, ...WILD_ONLY]) {
    l['name-' + a.key] = a.ru;
    l['as-' + a.key] = `Ты стал ${a.ruAs}!`;
    l['fact-' + a.key] = a.fact;
  }
  return l;
}
