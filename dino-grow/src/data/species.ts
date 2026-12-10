/*
  The look of every dinosaur that is built in code (see render/dino.ts): its body plan and what makes it itself.
  Real animals, each one different: horns, frills, plates, sails, crests, domes, beaks, feathers.
*/
import type { DinoSpec } from '../render/dino';

export const SPECIES: Record<string, DinoSpec> = {
  // ---------------- flyers
  archaeopteryx: { plan: 'bird', back: '#2f3442', belly: '#c9b28a', accent: '#2a8f8a', teeth: true, snout: 0.5,
    wings: { span: 1.1, color: '#3d4458', feathered: true }, feathers: { color: '#2a8f8a', tail: true } },
  microraptor: { plan: 'bird', back: '#1f2230', belly: '#3b4a6a', accent: '#5a7ad8', teeth: true,
    wings: { span: 1.2, color: '#2a3550', feathered: true }, feathers: { color: '#4a6ad8', tail: true, legs: true } },
  pterodactylus: { plan: 'ptero', back: '#8a6a4a', belly: '#eadbbc', teeth: true, head: 0.3, crest: { kind: 'keel', size: 0.15, color: '#d8a060' },
    wings: { span: 2.2, color: '#c9a478' } },
  dimorphodon: { plan: 'ptero', back: '#2f6b45', belly: '#f0d878', teeth: true, tail: 0.3, head: 0.3, headH: 0.55, snout: 0.35,
    wings: { span: 2, color: '#e0b84a' }, stripes: '#1e4a2e' },
  rhamphorhynchus: { plan: 'ptero', back: '#3a5c8c', belly: '#e6e0d0', teeth: true, tail: 0.42, head: 0.25, snout: 0.9, vane: '#e8443a',
    wings: { span: 2, color: '#8aa8d0' } },
  tapejara: { plan: 'ptero', back: '#5a6a7a', belly: '#f2efe6', beak: 'bird', head: 0.28, headH: 0.45, crest: { kind: 'sail', size: 0.55, color: '#f04a3a' },
    wings: { span: 2.3, color: '#b8c4d0' } },
  tupandactylus: { plan: 'ptero', back: '#4a4a6a', belly: '#efe8f6', beak: 'bird', head: 0.27, headH: 0.45, crest: { kind: 'sail', size: 1, color: '#a34ad8' },
    wings: { span: 2.3, color: '#c4b4e0' } },
  quetzalcoatlus: { plan: 'ptero', back: '#d9d2c2', belly: '#fbf8f0', beak: 'bird', neck: 0.32, head: 0.32, crest: { kind: 'keel', size: 0.25, color: '#c04a30' },
    wings: { span: 2.4, color: '#e8dccb' }, stripes: '#c9bca8', hip: 0.24 },
  skyking: { plan: 'ptero', back: '#ffc934', belly: '#fff0a0', beak: 'bird', neck: 0.3, head: 0.32, crest: { kind: 'sail', size: 0.7, color: '#ff7a2a' },
    wings: { span: 2.4, color: '#ffe48a' }, gold: true, crown: true, hip: 0.22 },

  // ---------------- plant-eaters
  psittacosaurus: { plan: 'ornitho', back: '#a8823a', belly: '#f1e2b8', beak: 'parrot', head: 0.13, headH: 0.75, snout: 0.25, neck: 0.08,
    horns: { cheek: 0.25 }, feathers: { color: '#6b4e24', tail: true }, arms: 0.12 },
  protoceratops: { plan: 'ceratops', back: '#c9a46a', belly: '#efe0c0', beak: 'parrot', frill: { size: 0.9, color: '#e8b880', up: 0.7 },
    head: 0.24, girth: 0.12, hip: 0.18, shoulder: 0.13, stripes: '#9a7444' },
  pachycephalosaurus: { plan: 'pachy', back: '#7a8a4a', belly: '#eae2c0', dome: 1.3, beak: 'bird', accent: '#e8d8b0', stripes: '#55602f' },
  kentrosaurus: { plan: 'stego', back: '#8f5e36', belly: '#ead6b0', plates: { size: 1.1, n: 9, color: '#e8a050' }, spikes: { tail: 2.2, shoulder: 2 },
    stripes: '#5a3a22', beak: 'bird', girth: 0.11 },
  styracosaurus: { plan: 'ceratops', back: '#a85a32', belly: '#f0d8b0', beak: 'parrot', horns: { nose: 0.55 },
    frill: { size: 1.2, spikes: 6, color: '#e8b070', up: 0.45 }, stripes: '#6a3a1e' },
  corythosaurus: { plan: 'hadro', back: '#4f7d5a', belly: '#e6dfb8', stripes: '#2f5a3a', beak: 'duck', crest: { kind: 'helmet', size: 0.7, color: '#d8643a' } },
  iguanodon: { plan: 'hadro', back: '#6a7f8a', belly: '#e8e6d8', beak: 'parrot', snout: 0.4, spots: '#4a5a66', girth: 0.12, shoulder: 0.2,
    spikes: { color: '#f0e8d8' }, claws: 0.6 },
  edmontosaurus: { plan: 'hadro', back: '#5a6e3a', belly: '#e8e2c0', beak: 'duck', crest: { kind: 'bump', size: 0.12, color: '#d84a3a' }, stripes: '#3f5028', neck: 0.15 },
  diplodocus: { plan: 'sauropod', back: '#7f8a5a', belly: '#e2e0c4', tail: 0.48, neck: 0.3, neckUp: 0.3, girth: 0.07, hip: 0.18, shoulder: 0.17, stripes: '#5e6a40' },
  argentinosaurus: { plan: 'sauropod', back: '#6f8296', belly: '#dfe6ea', tail: 0.36, neck: 0.32, neckUp: 0.6, girth: 0.1, hip: 0.2, shoulder: 0.21, spots: '#4a5a6e', crown: true },

  // ---------------- everything-eaters
  coelophysis: { plan: 'theropod', back: '#b8662a', belly: '#f1dcb4', stripes: '#5a2e14', teeth: true, neck: 0.15, neckUp: 0.75, head: 0.11, girth: 0.06, snout: 0.75, arms: 0.1 },
  deinonychus: { plan: 'theropod', back: '#44577a', belly: '#dcdccc', stripes: '#2a3550', teeth: true, sickle: true, head: 0.13, girth: 0.075, arms: 0.16, claws: 0.35,
    feathers: { color: '#2a3550', arms: true, tail: true } },
  utahraptor: { plan: 'theropod', back: '#8f3d34', belly: '#ecd2a0', stripes: '#55201a', teeth: true, sickle: true, head: 0.15, girth: 0.09, arms: 0.16, claws: 0.35,
    feathers: { color: '#55201a', arms: true, tail: true }, crest: { kind: 'tuft', size: 0.3, color: '#e8b040' } },
  dilophosaurus: { plan: 'theropod', back: '#6d8f2a', belly: '#f0e6a8', stripes: '#3a5218', teeth: true, neck: 0.12, head: 0.14, snout: 0.6, girth: 0.08,
    crest: { kind: 'double', size: 0.55, color: '#e85a2a' } },
  ceratosaurus: { plan: 'theropod', back: '#5a4a6a', belly: '#e0d4c0', stripes: '#3a2e48', teeth: true, horns: { nose: 0.2, brow: 0.12, color: '#e8c06a' },
    spikes: { color: '#e8c06a' }, crest: { kind: 'keel', size: 0.1, color: '#d85a3a' }, tail: 0.48 },
  carnotaurus: { plan: 'theropod', back: '#b04a2a', belly: '#f0d8b8', spots: '#6a2a18', teeth: true, head: 0.12, headH: 0.7, snout: 0.25, arms: 0.035,
    horns: { brow: 0.38, color: '#3a2a20' }, girth: 0.08, hip: 0.32 },
  baryonyx: { plan: 'theropod', back: '#4a6a7a', belly: '#e8e4d0', stripes: '#2a4a5a', teeth: true, longSnout: true, head: 0.17, headH: 0.32, snout: 0.9, neck: 0.12, neckUp: 0.35,
    arms: 0.15, claws: 0.6, crest: { kind: 'bump', size: 0.08, color: '#d8a03a' } },
  allosaurus: { plan: 'theropod', back: '#9c7b56', belly: '#efdcb8', stripes: '#62452c', teeth: true, head: 0.15, headH: 0.55, horns: { brow: 0.13, color: '#c8402a' }, arms: 0.12 },
  spinosaurus: { plan: 'theropod', back: '#5a5a3a', belly: '#e6dcc0', stripes: '#3a3a22', teeth: true, longSnout: true, head: 0.15, headH: 0.32, snout: 0.9, neck: 0.12,
    sail: { h: 0.19, color: '#d85a2a' }, arms: 0.14, claws: 0.45, hip: 0.2, girth: 0.08, crest: { kind: 'bump', size: 0.06, color: '#d85a2a' } },

  // ---------------- only in the wild (to meet and to eat)
  gallimimus: { plan: 'ornitho', back: '#8a8a7a', belly: '#f0ecdf', beak: 'bird', neck: 0.18, neckUp: 0.8, head: 0.08, girth: 0.07, hip: 0.36, stripes: '#5e5e50',
    feathers: { color: '#5e5e50', arms: true, tail: true } },
  oviraptor: { plan: 'bird', back: '#3a6a8a', belly: '#e8e0d0', beak: 'parrot', head: 0.12, headH: 0.9, snout: 0.25, crest: { kind: 'fan', size: 0.6, color: '#e85a3a' },
    feathers: { color: '#2a4a6a', arms: true, tail: true }, arms: 0.16, claws: 0.3 },
  therizinosaurus: { plan: 'ornitho', back: '#7a5a3a', belly: '#e8d8b8', beak: 'bird', neck: 0.18, neckUp: 0.9, head: 0.07, girth: 0.12, hip: 0.3, arms: 0.3, claws: 0.9,
    feathers: { color: '#5a3e24', arms: true, tail: true, legs: true } },
  lambeosaurus: { plan: 'hadro', back: '#8a6a3a', belly: '#efe4c4', stripes: '#5a4424', beak: 'duck', crest: { kind: 'hatchet', size: 0.8, color: '#e8d040' } },
  amargasaurus: { plan: 'sauropod', back: '#9a7a5a', belly: '#efe2cc', neck: 0.24, neckUp: 0.25, tail: 0.4, girth: 0.09, hip: 0.2, shoulder: 0.18,
    sail: { h: 0.07, color: '#d85a5a', from: 6.8, to: 10 }, stripes: '#6a4e34' },
};
