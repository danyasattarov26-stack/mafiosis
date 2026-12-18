/*
  The dinosaur tree: everything about every animal in one table.
  Two bugs to start, then four vines of twelve animals each, smallest to biggest.
  To add an animal, add one line to a vine (and its look, if it's a cousin of another model).
*/

export type Vine = 'fly' | 'plant' | 'omni' | 'sea';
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
  /** a new colour painted over a textured model, keeping its light and dark detail */
  tint?: string;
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
  /** real size when grown up, in metres (body length; wingspan for flyers) */
  len: number;
  /** happy in water (swims at the surface) */
  swims?: boolean;
  /** lives only in the water (never comes onto land) */
  aquatic?: boolean;
  look?: Look;
}

const GOLD: Look = { gold: true, tint: '#ffc934' };
const crown = (bone: string, at: [number, number, number], size: number): Part => ({ kind: 'crown', bone, at, size, color: '#ffd700' });
const tint = (c: string): Look => ({ tint: c });

export const BUGS: Animal[] = [
  { key: 'ant', model: 'ant', ru: 'Муравей', ruAs: 'муравьём', fact: 'Муравей очень сильный: он может нести то, что тяжелее его самого!', move: 'walk', sound: 'bug', len: 0.05 },
  { key: 'beetle', model: 'beetle', ru: 'Жук-олень', ruAs: 'жуком-оленем', fact: 'У жука-оленя большие челюсти, похожие на рога оленя!', move: 'walk', sound: 'bug', len: 0.09 },
];

export const VINES: Record<Vine, Animal[]> = {
  fly: [
    { key: 'butterfly', model: 'butterfly', ru: 'Бабочка', ruAs: 'бабочкой', fact: 'Бабочка пьёт сладкий нектар из цветов.', move: 'fly', sound: 'flutter', len: 0.14 },
    { key: 'parrot', model: 'parrot', ru: 'Попугай', ruAs: 'попугаем', fact: 'Птицы — это потомки динозавров!', move: 'fly', sound: 'parrot', len: 0.45 },
    { key: 'sordes', model: 'sordes', ru: 'Сордес', ruAs: 'сордесом', fact: 'Сордес был покрыт мягким пушком, как котёнок!', move: 'fly', sound: 'ptero', len: 0.6 },
    { key: 'owl', model: 'owl', ru: 'Сова', ruAs: 'совой', fact: 'Сова видит в темноте и летает совсем бесшумно.', move: 'fly', sound: 'owl', len: 0.7 },
    { key: 'pterodactylus', model: 'ptdact', ru: 'Птеродактиль', ruAs: 'птеродактилем', fact: 'Птеродактиль был совсем небольшим — как ворона.', move: 'fly', sound: 'ptero', len: 1.1 },
    { key: 'dimorphodon', model: 'sordes', ru: 'Диморфодон', ruAs: 'диморфодоном', fact: 'У диморфодона была большая голова и острые зубки.', move: 'fly', sound: 'ptero', len: 1.45, look: tint('#4f9a52') },
    { key: 'rhamphorhynchus', model: 'sordes', ru: 'Рамфоринх', ruAs: 'рамфоринхом', fact: 'У рамфоринха был длинный хвост с ромбиком на конце. Он ловил рыбу!', move: 'fly', sound: 'ptero', len: 1.8, look: tint('#5b86d6') },
    { key: 'tapejara', model: 'tupand', ru: 'Тапейяра', ruAs: 'тапейярой', fact: 'У тапейяры на голове был яркий гребень, как парус.', move: 'fly', sound: 'ptero', len: 3.5, look: tint('#e0a050') },
    { key: 'tupandactylus', model: 'tupand', ru: 'Тупандактиль', ruAs: 'тупандактилем', fact: 'У тупандактиля был самый большой гребень на голове!', move: 'fly', sound: 'ptero', len: 4.5 },
    { key: 'pteranodon', model: 'pteranodon', ru: 'Птеранодон', ruAs: 'птеранодоном', fact: 'У птеранодона на голове был длинный гребень. Крылья — шире, чем машина!', move: 'fly', sound: 'ptero', len: 6.5 },
    { key: 'quetzalcoatlus', model: 'quetz', ru: 'Кетцалькоатль', ruAs: 'кетцалькоатлем', fact: 'Кетцалькоатль был огромным: высотой с жирафа!', move: 'fly', sound: 'ptero', len: 10.5 },
    { key: 'skyking', model: 'quetz', ru: 'Небесный король', ruAs: 'Небесным королём', fact: 'Ты — Небесный король! Самый большой летун в небе!', move: 'fly', sound: 'ptero', len: 16, look: GOLD },
  ],
  plant: [
    { key: 'snail', model: 'snail', ru: 'Улитка', ruAs: 'улиткой', fact: 'Улитка носит свой домик на спине.', move: 'crawl', sound: 'snail', len: 0.14 },
    { key: 'turtle', model: 'turtle', ru: 'Черепаха', ruAs: 'черепахой', fact: 'Черепахи жили ещё во времена динозавров! Черепаха отлично плавает.', move: 'swim', sound: 'turtle', len: 1.0, swims: true },
    { key: 'pachycephalosaurus', model: 'pachy', ru: 'Пахицефалозавр', ruAs: 'пахицефалозавром', fact: 'У пахицефалозавра очень крепкая голова, как шлем!', move: 'walk', sound: 'herb', len: 4.5 },
    { key: 'kentrosaurus', model: 'kentro', ru: 'Кентрозавр', ruAs: 'кентрозавром', fact: 'У кентрозавра много острых шипов на спине и хвосте.', move: 'walk', sound: 'herb', len: 4.8 },
    { key: 'sauropelta', model: 'sauropelta', ru: 'Сауропельта', ruAs: 'сауропельтой', fact: 'Сауропельта носила панцирь из костяных шишек, как рыцарь!', move: 'walk', sound: 'herb', len: 5.2 },
    { key: 'styracosaurus', model: 'styraco', ru: 'Стиракозавр', ruAs: 'стиракозавром', fact: 'У стиракозавра длинные шипы на воротнике.', move: 'walk', sound: 'herb', len: 5.5 },
    { key: 'ankylosaurus', model: 'ankylo', ru: 'Анкилозавр', ruAs: 'анкилозавром', fact: 'У анкилозавра на хвосте тяжёлая булава.', move: 'walk', sound: 'herb', len: 7 },
    { key: 'stegosaurus', model: 'stego', ru: 'Стегозавр', ruAs: 'стегозавром', fact: 'У стегозавра на спине большие пластины.', move: 'walk', sound: 'herb', len: 8.5 },
    { key: 'triceratops', model: 'trike', ru: 'Трицератопс', ruAs: 'трицератопсом', fact: 'У трицератопса три рога на голове. Он большой, как слон!', move: 'walk', sound: 'herb', len: 9 },
    { key: 'parasaurolophus', model: 'parasaur', ru: 'Паразауролоф', ruAs: 'паразауролофом', fact: 'Паразауролоф трубил своим гребнем, как в трубу!', move: 'walk', sound: 'herb', len: 9.5 },
    { key: 'therizinosaurus', model: 'therizino', ru: 'Теризинозавр', ruAs: 'теризинозавром', fact: 'У теризинозавра когти длиннее, чем твоя рука! А ел он листья.', move: 'walk', sound: 'herb', len: 10 },
    { key: 'brachiosaurus', model: 'brachio', ru: 'Брахиозавр', ruAs: 'брахиозавром', fact: 'Брахиозавр высокий, как дом в четыре этажа!', move: 'walk', sound: 'giant', len: 22 },
    { key: 'argentinosaurus', model: 'argentino', ru: 'Аргентинозавр', ruAs: 'аргентинозавром', fact: 'Аргентинозавр — один из самых больших динозавров на свете! Длиной с три автобуса!', move: 'walk', sound: 'giant', len: 35 },
  ],
  omni: [
    { key: 'frog', model: 'frog', ru: 'Лягушка', ruAs: 'лягушкой', fact: 'Лягушка ловит мух длинным липким языком.', move: 'walk', sound: 'frog', len: 0.14, swims: true },
    { key: 'beelzebufo', model: 'bigfrog', ru: 'Бельзебуфо', ruAs: 'лягушкой-бельзебуфо', fact: 'Бельзебуфо — огромная лягушка, которая жила рядом с динозаврами.', move: 'walk', sound: 'frog', len: 0.4, swims: true },
    { key: 'compsognathus', model: 'raptor', ru: 'Компсогнат', ruAs: 'компсогнатом', fact: 'Компсогнат был маленьким, как курица.', move: 'walk', sound: 'small', len: 1.0, look: tint('#8fb04a') },
    { key: 'velociraptor', model: 'raptor', ru: 'Велоцираптор', ruAs: 'велоцираптором', fact: 'У велоцираптора был острый коготь на лапе. Он был ростом с индюка.', move: 'walk', sound: 'raptor', len: 2.0 },
    { key: 'deinonychus', model: 'raptor', ru: 'Дейноних', ruAs: 'дейнонихом', fact: 'У дейнониха большой коготь, похожий на серп.', move: 'walk', sound: 'raptor', len: 3.4, look: tint('#8a7a68') },
    { key: 'crocodile', model: 'crocodile', ru: 'Крокодил', ruAs: 'крокодилом', fact: 'Крокодилы жили рядом с динозаврами и живут до сих пор!', move: 'swim', sound: 'croc', len: 5, swims: true },
    { key: 'gallimimus', model: 'galli', ru: 'Галлимим', ruAs: 'галлимимом', fact: 'Галлимим бегал быстрее всех, как страус!', move: 'walk', sound: 'small', len: 5.6 },
    { key: 'utahraptor', model: 'raptor', ru: 'Ютараптор', ruAs: 'ютараптором', fact: 'Ютараптор — самый большой раптор!', move: 'walk', sound: 'raptor', len: 6, look: tint('#c0612c') },
    { key: 'carnotaurus', model: 'carno', ru: 'Карнотавр', ruAs: 'карнотавром', fact: 'У карнотавра рожки, как у быка, и совсем крошечные ручки!', move: 'walk', sound: 'rex', len: 8 },
    { key: 'allosaurus', model: 'trex', ru: 'Аллозавр', ruAs: 'аллозавром', fact: 'Аллозавр жил задолго до тираннозавра и был очень быстрым.', move: 'walk', sound: 'rex', len: 9.5, look: tint('#d08a4a') },
    { key: 'trex', model: 'trex', ru: 'Тираннозавр', ruAs: 'тираннозавром', fact: 'У тираннозавра самые сильные зубы! Он длиной с автобус.', move: 'walk', sound: 'rex', len: 12.3 },
    { key: 'kingrex', model: 'trex', ru: 'Король тираннозавров', ruAs: 'Королём тираннозавров', fact: 'Ты — Король тираннозавров! Р-р-р!', move: 'walk', sound: 'rex', len: 18,
      look: { ...GOLD, parts: [crown('DEF-head', [0, 0.06, -0.03], 0.07)] } },
  ],
  sea: [
    { key: 'tang', model: 'tang', ru: 'Рыбка-хирург', ruAs: 'рыбкой-хирургом', fact: 'Рыбка-хирург ярко-синяя, а хвостик у неё жёлтый.', move: 'swim', sound: 'bubble', len: 0.25, swims: true, aquatic: true },
    { key: 'crab', model: 'crab', ru: 'Краб', ruAs: 'крабом', fact: 'Краб ходит боком и машет большой клешнёй!', move: 'walk', sound: 'bubble', len: 0.35, swims: true },
    { key: 'jellyfish', model: 'jelly', ru: 'Медуза', ruAs: 'медузой', fact: 'Медуза прозрачная, как желе! Медузы жили ещё раньше динозавров.', move: 'swim', sound: 'bubble', len: 0.6, swims: true, aquatic: true },
    { key: 'ichthyosaurus', model: 'ichthyo', ru: 'Ихтиозавр', ruAs: 'ихтиозавром', fact: 'Ихтиозавр был похож на дельфина и плавал очень быстро!', move: 'swim', sound: 'sea', len: 2, swims: true, aquatic: true },
    { key: 'pistosaurus', model: 'pisto', ru: 'Пистозавр', ruAs: 'пистозавром', fact: 'Пистозавр — дедушка плезиозавров. У него длинная шея!', move: 'swim', sound: 'sea', len: 3, swims: true, aquatic: true },
    { key: 'plesiosaurus', model: 'pisto', ru: 'Плезиозавр', ruAs: 'плезиозавром', fact: 'Плезиозавр грёб четырьмя ластами, как вёслами!', move: 'swim', sound: 'sea', len: 3.6, swims: true, aquatic: true, look: tint('#5f93b5') },
    { key: 'shark', model: 'tshark', ru: 'Тигровая акула', ruAs: 'тигровой акулой', fact: 'Акулы жили ещё раньше динозавров! У акулы много рядов зубов.', move: 'swim', sound: 'sea', len: 5, swims: true, aquatic: true },
    { key: 'liopleurodon', model: 'pliosaur', ru: 'Лиоплевродон', ruAs: 'лиоплевродоном', fact: 'У лиоплевродона огромная голова и очень сильные зубы!', move: 'swim', sound: 'rex', len: 7, swims: true, aquatic: true, look: tint('#7a6a9a') },
    { key: 'pliosaurus', model: 'pliosaur', ru: 'Плиозавр', ruAs: 'плиозавром', fact: 'Плиозавр — великан морей. Его голова длиннее, чем ты весь!', move: 'swim', sound: 'rex', len: 11, swims: true, aquatic: true },
    { key: 'megalodon', model: 'megalodon', ru: 'Мегалодон', ruAs: 'мегалодоном', fact: 'Мегалодон — самая большая акула на свете. Длиной с автобус!', move: 'swim', sound: 'giant', len: 15, swims: true, aquatic: true },
    { key: 'mosasaurus', model: 'mosa', ru: 'Мозазавр', ruAs: 'мозазавром', fact: 'Мозазавр был королём морей во времена динозавров!', move: 'swim', sound: 'giant', len: 17, swims: true, aquatic: true },
    { key: 'seaking', model: 'mosa', ru: 'Морской король', ruAs: 'Морским королём', fact: 'Ты — Морской король! Самый большой во всём океане!', move: 'swim', sound: 'giant', len: 24, swims: true, aquatic: true, look: GOLD },
  ],
};

/** animals that live on the island but aren't on any vine: to meet, and to eat */
export const WILD_ONLY: Animal[] = [];

/** animals from earlier versions that have left the island, with their sizes, so old saves land on the right animal */
export const RETIRED: Record<string, number> = {
  archaeopteryx: 0.55, microraptor: 0.9, psittacosaurus: 1.8, protoceratops: 2.2, iguanodon: 10, edmontosaurus: 12, diplodocus: 26,
  coelophysis: 3, ceratosaurus: 6.5, dilophosaurus: 7, baryonyx: 9, spinosaurus: 15, corythosaurus: 9.2, oviraptor: 1.8, lambeosaurus: 9, amargasaurus: 10,
};

/** the order of the vines in saves from the first version, to move old saves onto the new vines */
export const OLD_VINES: Record<Vine, string[]> = {
  fly: ['butterfly', 'parrot', 'owl', 'archaeopteryx', 'dimorphodon', 'pterodactylus', 'rhamphorhynchus', 'pteranodon', 'tapejara', 'tupandactylus', 'quetzalcoatlus', 'skyking'],
  plant: ['snail', 'turtle', 'protoceratops', 'corythosaurus', 'kentrosaurus', 'parasaurolophus', 'stegosaurus', 'ankylosaurus', 'styracosaurus', 'triceratops', 'brachiosaurus', 'argentinosaurus'],
  omni: ['frog', 'beelzebufo', 'compsognathus', 'coelophysis', 'crocodile', 'velociraptor', 'deinonychus', 'dilophosaurus', 'utahraptor', 'allosaurus', 'trex', 'kingrex'],
  sea: [],
};

export const VINE_ORDER: Vine[] = ['fly', 'plant', 'omni', 'sea'];
export const VINE_INFO: Record<Vine, { ru: string; say: string; color: string; icon: string }> = {
  fly: { ru: 'Летуны', say: 'Летуны! Ты будешь летать высоко-высоко!', color: '#5ab4f0', icon: '☁️' },
  plant: { ru: 'Травоядные', say: 'Травоядные! Ты будешь есть листья и ягоды!', color: '#5cc45a', icon: '🌿' },
  omni: { ru: 'Всеядные', say: 'Всеядные! Ты будешь есть всё подряд!', color: '#f39a2e', icon: '🐾' },
  sea: { ru: 'Морские', say: 'Морские! Ты будешь плавать в море!', color: '#22b8c8', icon: '🌊' },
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

/**
  How each model moves. A clip is its name, or name@from-to (seconds) for one part of a long track,
  or name@at to stand still in that pose. bite and roar play once.
*/
export interface ModelInfo {
  idle: string; walk: string; run: string; fly?: string; flyFast?: string; bite?: string; roar?: string;
  /** a model from elsewhere: turned to face +Z, measured as it stands (or on this clip), set on the ground */
  fit?: {
    yaw: number;
    /** tipped over in the file: turned about its side-to-side / front-to-back axis first */
    pitch?: number; roll?: number;
    measure?: string;
    /** no walk of its own: these leg bones swing while it moves (bone name start, step phase 0..1) */
    legs?: [string, number][];
    swing?: number;
    /** no swim of its own: the body bends side to side like a fish's tail, this much */
    wave?: number;
  };
}
const Q = Math.PI / 2;
const one = (c: string, yaw: number, measure = true): ModelInfo => ({ idle: c, walk: c, run: c, fly: c, flyFast: c, fit: { yaw, measure: measure ? c : undefined } });
/** a swimmer with one clip for everything */
const sw = (c: string, yaw: number, more: Partial<ModelInfo> = {}): ModelInfo => ({ idle: c, walk: c, run: c, ...more, fit: { yaw, ...more.fit } });
const quad = (a: string, b: string, c: string, d: string): [string, number][] => [[a, 0], [b, 0.5], [c, 0.5], [d, 0]];
export const MODELS: Record<string, ModelInfo> = {
  ant: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  beetle: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  butterfly: { idle: 'Idle', walk: 'Fly', run: 'Fly fast', fly: 'Fly', flyFast: 'Fly fast' },
  parrot: { idle: 'Idle (folded wings)', walk: 'Walk (folded wings)', run: 'Run (folded wings)', fly: 'Idle (open wings)', flyFast: 'Run (open wings)' },
  owl: { idle: 'Idle', walk: 'Walk', run: 'Run', fly: 'Fly', flyFast: 'Fly' },
  snail: { idle: 'Idle', walk: 'Crawl', run: 'Crawl' },
  turtle: { idle: 'Idle', walk: 'Swim', run: 'Swim fast' },
  frog: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  bigfrog: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  crocodile: { idle: 'Idle', walk: 'Walk', run: 'Run' },
  // the dinosaurs (see CREDITS.md for who made each)
  trex: { idle: '01_Idle', walk: '02_Walk', run: '03_Run', bite: '04_Attack@0.4-2.2', roar: '04_Attack@0.4-3.4', fit: { yaw: 0 } },
  raptor: { idle: 'eat@0-3.4', walk: 'walk1@2.47-4.93', run: 'run@0.8-2', roar: 'roar@0-3', fit: { yaw: 0 } },
  pteranodon: { idle: '01_Idle_Quadrupedal', walk: '02_Walk_Quadrupedal', run: '02_Walk_Quadrupedal', fly: '04_Flapping_Flight', flyFast: '05_Soaring_Glide', fit: { yaw: 0, measure: '04_Flapping_Flight' } },
  quetz: one('Take 01', 0),
  tupand: one('ArmatureAction.001', Q),
  sordes: one('ArmatureAction', Q),
  ptdact: one('Armature|Action', Math.PI),
  trike: { idle: 'Armature|idle', walk: 'Armature|idle', run: 'Armature|idle', fit: { yaw: 0, legs: quad('Bone.020.L', 'Bone.020.R', 'Bone.011.L', 'Bone.011.R') } },
  stego: { idle: 'Action@0.07-2.03', walk: 'Action@17.4-19.27', run: 'Action@17.4-19.27', fit: { yaw: -Q } },
  ankylo: { idle: 'Action@20.47', walk: 'Action@20.47-22.13', run: 'Action@20.47-22.13', fit: { yaw: -Q } },
  parasaur: { idle: 'Action@0.07-2.03', walk: 'Action@0.07-2.03', run: 'Action@0.07-2.03', fit: { yaw: -Q, legs: quad('left_hips', 'right_hips', 'left_arm0', 'right_arm0') } },
  styraco: { idle: 'rigAction', walk: 'rigAction', run: 'rigAction', fit: { yaw: 0, legs: quad('DEF-thigh.L', 'DEF-thigh.R', 'DEF-upper_arm.L', 'DEF-upper_arm.R') } },
  kentro: { idle: 'Animation', walk: 'Animation', run: 'Animation', fit: { yaw: 0, legs: quad('lThigh', 'rThigh', 'lArm', 'rArm') } },
  pachy: { idle: 'IdleA', walk: 'Walk', run: 'Run', roar: 'Roar', bite: 'Headbutt', fit: { yaw: 0 } },
  galli: { idle: 'ArmatureAction@0', walk: 'ArmatureAction', run: 'ArmatureAction', fit: { yaw: 0 } },
  brachio: { idle: 'Bip001|Take 001|BaseLayer@0', walk: 'Bip001|Take 001|BaseLayer@0', run: 'Bip001|Take 001|BaseLayer@0', fit: { yaw: Q, legs: quad('Bip001_L_Thigh', 'Bip001_R_Thigh', 'Bip001_L_UpperArm', 'Bip001_R_UpperArm') } },
  argentino: { idle: 'Camina@0', walk: 'Camina', run: 'Camina', fit: { yaw: Q } },
  carno: { idle: 'Idle', walk: 'Walk', run: 'Walk', roar: 'Roar', bite: 'Horn Attack', fit: { yaw: 0 } },
  therizino: { idle: 'Armature|ArmatureAction.003@0', walk: 'Armature|ArmatureAction.003@0', run: 'Armature|ArmatureAction.003@0', fit: { yaw: 0, legs: [['Bone.010.L', 0], ['Bone.011.R', 0.5]] } },
  sauropelta: { idle: 'Armature|ArmatureAction@0', walk: 'Armature|ArmatureAction', run: 'Armature|ArmatureAction', fit: { yaw: 0 } },
  // the sea
  tang: sw('ArmatureAction', 0),
  crab: sw('Dance', 0),
  jelly: sw('Loop-400', 0, { fit: { yaw: 0, roll: -Q } }),
  ichthyo: { idle: '', walk: '', run: '', fit: { yaw: 0, wave: 0.12 } },
  pisto: sw('SwimmingBiting', 0),
  tshark: sw('Armature|ArmatureAction.002', Math.PI),
  pliosaur: { idle: 'Idle', walk: 'Swim_Slow', run: 'Swim_Fast', bite: 'Attack_Bite', fit: { yaw: 0 } },
  megalodon: { idle: 'Idle', walk: 'Swim', run: 'Swim', bite: 'Bite', fit: { yaw: 0 } },
  mosa: sw('metarigAction', Q),
};

/** the only lines recorded by a person; every other line is read by the iPad's own Russian voice */
export const RECORDED = ['hello', 'pick', 'vine-fly', 'vine-plant', 'vine-omni', 'vine-sea', 'yum', 'almost', 'grow', 'change', 'wow', 'top', 'all', 'roar', 'big', 'hungry', 'secret', 'book', 'friend', 'bye'];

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
    all: 'Ура-а! Ты прошёл все четыре ветки! Ты самый лучший динозавр!',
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
