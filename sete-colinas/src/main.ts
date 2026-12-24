import { shed } from "./core/oneByOne";
import { Wreckage } from "./game/ruin";
import { StreetLife } from "./world/rua";
import { Pavement } from "./world/passeio";
import { heightAt } from "./world/heightmap";
import "./world/lampfield"; // first: it patches three's lighting before any material compiles
import { loadMaterials } from "./world/materials";
import * as THREE from "three";
import { GAME_TITLE, initialQuality, IS_TOUCH, LITE, WORLD_X0 } from "./config";
import { TouchControls } from "./ui/touch";
import { rayStatic, initPhysics } from "./core/physics";
import { loadAll, load, ModelKey } from "./core/assets";
import { buildHeightGrid } from "./world/heightmap";
import { buildRoads } from "./world/roads";
import { lite, loadWorldData, data as worldData } from "./world/data";
import { generateCity, populateAndBucket, allBuildings, chunkData, footprintFree, blockedZone, occAt } from "./world/cityGen";
import * as roads from "./world/roads";
import * as layout from "./world/layout";
import * as phys from "./core/physics";
import * as hm from "./world/heightmap";
import * as raster from "./world/raster";
import { Game } from "./game/game";
import { loadKits } from "./world/kits";
import { loadRdCars } from "./world/rdCars";
import * as kits from "./world/kits";
import { placeLandmarks } from "./world/places";
import { buildWonderland } from "./world/wonderland";
import { buildPraca, planPraca } from "./world/praca";
import { makeKing } from "./world/king";
import { buildMonuments, KING } from "./world/monuments";
import { buildTerminal, TERMINAL } from "./world/terminal";
import { levelStadium, STADIUM, Stadium } from "./world/stadium";
import { Football } from "./game/football";
import { Festas } from "./game/festas";
import { Airfield, airside, indoors, levelApron } from "./world/airfield";
import { Islands } from "./world/islands";
import { Flights } from "./world/flights";
import { planMetro, Metro, metroStations } from "./world/metro";
import { Hud, Blip, VehicleStats } from "./ui/hud";
import { buildMapArt } from "./ui/mapArt";
import { AirTraffic } from "./game/airTraffic";
import { Trains, planTrains } from "./world/trains";
import { Skydive } from "./player/skydive";
import { Missiles, Target } from "./game/missiles";
import { Signals } from "./game/signals";
import { Traffic } from "./game/traffic";
import { Peds } from "./game/peds";
import { loadCarros } from "./vehicles/carros";
import { loadPesados, lightPesados } from "./vehicles/pesados";
import { TRAFFIC_CARS } from "./game/traffic";
import { folkLoaded, loadFolk, loadFolkAll, OUTFITS, CIVILIANS, COPS, STAFF } from "./game/folk";
import { Fx } from "./game/fx";
import { Combat, loadWeapons, Shootable } from "./game/weapons";
import { Police } from "./game/police";
import { Shops } from "./game/shops";
import { sfx, unlockAudio, setListener, Loop } from "./game/audio";
import { groundAt } from "./world/layout";
import { G } from "./world/data";
import { R as RR, world as physWorld } from "./core/physics";
import type { Ped } from "./game/peds";
import { Jet, PLANES } from "./vehicles/jet";
import { placeAlta, buildAltaSigns } from "./world/alta";
import { Car, SPEC_FOR_TRAFFIC, CAR_SPECS } from "./vehicles/car";
import { Craft, CRAFTS, waterSpot, cam as craftCam } from "./vehicles/craft";
import { Surf } from "./player/surf";
import { BIKE_PAINT, helmet } from "./vehicles/mota";
import { forecast, sea, seaData, storm, swell, tsunami } from "./world/sea";
import { solids } from "./game/ragdoll";
import { Flood } from "./game/flood";
import { Wrecks, downed } from "./vehicles/wreck";
import { FarTraffic } from "./game/farTraffic";
import { setView } from "./core/view";
import { Phone } from "./ui/phone";
import { Animals } from "./game/animals";
import { Voices } from "./game/voices";
import { voice } from "./game/audio";
import { Weather, weather, umbrella } from "./world/weather";
import { pour, wetness } from "./world/terrain";
import { road } from "./vehicles/car";
import { applyTune, cleanTune, type Tune } from "./vehicles/tuning";
import { Friends, type Friend } from "./net/friends";
import { Games } from "./net/games";
import { Crew } from "./net/crew";
import { Title } from "./ui/title";
import { Heist } from "./game/heist";
import { Missions, MISSIONS } from "./game/missions";
import { readSave, writeSave, clearSave, type SaveGame } from "./game/save";
import { loadArvores } from "./world/arvores";
import { TimeCtl } from "./ui/timeCtl";
import { SettingsPanel } from "./ui/settings";
import { SETTINGS, TINY, preset, wentLighter, at, stoppedAt } from "./core/settings";
import { WeaponWheel } from "./ui/wheel";
import { Headlights, type LitCar } from "./game/headlights";
import { Tram } from "./vehicles/tram";
import { CAM } from "./player/camera";

const ui = document.getElementById("ui")!;
const loading = document.querySelector<HTMLElement>(".loading")!; // in index.html, with its pictures
const bar = loading.querySelector(".bar > i") as HTMLElement;
const hint = loading.querySelector(".hint") as HTMLElement;
let tStage = performance.now();
const pct = loading.querySelector(".ld-pct") as HTMLElement, setBar = (f: number) => { bar.style.transform = `scaleX(${f})`; pct.textContent = `${Math.round(f * 100)}%`; };
const progress = (f: number, msg: string) => { console.info(`[boot] ${(performance.now() - tStage).toFixed(0)} ms → ${msg}`); tStage = performance.now(); (window as any).__stage = msg; at(`${Math.round(f * 100)}% ${msg}`); setBar(f); hint.textContent = msg; };
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

async function boot() {
  const t0 = performance.now();
  let go = () => {}; const turn = IS_TOUCH ? new Promise<void>((r) => { go = r; }) : Promise.resolve(); // phones: the map first, then everything else
  const bigP = turn.then(() => loadPesados()).catch((e) => console.warn("lorries failed", e));
  const carsP = turn.then(() => loadCarros(TRAFFIC_CARS)).then(() => { loadCarros(IS_TOUCH ? [CAR_SPECS.police.carro!] : Object.values(CAR_SPECS).flatMap((c) => c.carro ?? [])); });
  const matP = turn.then(() => Promise.all([loadMaterials(), loadArvores()])).catch((e) => console.warn("materials", e));
  const folkP = turn.then(() => loadFolkAll(TINY ? ["bernardo", "f01", "m09", "psp1"] : IS_TOUCH ? ["bernardo", "m02", "f01", "f05", "m09", "f14", "bf1", "psp1", "entregas", "guarda"] : [...OUTFITS, ...CIVILIANS, ...COPS, ...STAFF]));
  const models: ModelKey[] = ["sedan", "sports", "taxi", "police", "van", "suv", "speedboat", "speedboat2", "tug", "heli", "heliPolice", "propPlane", "jet", "airliner", "truck", "delivery", "garbage", "ambulance", "race", "raceFuture", "sedan70", "bus", "boxvan", "buoy", "fighterOrange", "fighterSand", "tram"];
  const modelsP = turn.then(() => loadAll(models));
  const kitsP = Promise.all([loadKits(), loadRdCars()]);
  progress(0.05, "Starting physics…");
  await initPhysics();
  progress(0.08, "Downloading the map of Lisbon…");
  let parts = 0;
  await loadWorldData((n) => { parts++; setBar(0.08 + (parts / 6) * 0.14); hint.textContent = `Downloading the map of Lisbon… ${n}`; });
  progress(0.22, "Raising the seven hills…"); await nextFrame();
  buildHeightGrid();
  if (LITE()) { levelApron(); layout.setShore(lite.shore!); seaData.px = lite.sea as Uint8Array<ArrayBuffer>; lite.shore = lite.sea = null; } // the rest was done beforehand
  else {
    levelApron(); levelStadium();
    layout.smoothBeaches();
    layout.smoothQuays();
    layout.buildShore();
    if (import.meta.env.DEV) (window as any).__bake?.("ready", { heights: hm.heights, data: worldData, shore: layout.getShore() });
  }
  progress(0.28, "Laying calçada and tram rails…"); await nextFrame();
  buildRoads();
  progress(0.34, "Fetching azulejos and façades…");
  await kitsP;
  progress(0.38, `Building ${Math.round(worldData.bCount / 1000)},000 buildings…`); await nextFrame();
  generateCity();
  const monuments = buildMonuments();
  const terminal = buildTerminal(), airfield = new Airfield(), stadium = new Stadium(); Festas.plan();
  placeLandmarks();
  placeAlta();
  const wonder = buildWonderland();
  planMetro();
  planTrains();
  planPraca();
  populateAndBucket();
  progress(0.5, "Loading vehicles…"); go(); await nextFrame();
  await modelsP;
  await Promise.all([folkP, carsP, matP]);
  await loadWeapons();
  progress(0.6, "Lighting the city…"); await nextFrame();
  const canvas = document.getElementById("game") as HTMLCanvasElement;
  const game = new Game(canvas, initialQuality(), monuments);
  buildPraca(game.scene, preset().quality !== "low");
  if (KING.y) void makeKing().then((k) => { k.position.copy(KING); k.updateMatrixWorld(true); k.traverse((o) => { o.matrixAutoUpdate = false; }); game.scene.add(k); }).catch((e) => console.warn("king", e));
  buildAltaSigns(game.scene);
  (window as any).game = game;
  game.scene.add(terminal.group, airfield.group, wonder.group, stadium.group);
  (window as any).__term = TERMINAL;
  (window as any).__data = worldData;
  (window as any).__dbg = { allBuildings, chunkData, layout, raster, footprintFree, blockedZone, occAt, phys, hm, kits, roads };
  shed(game.scene);
  // warm up shaders before showing the first frame
  game.renderer.compile(game.scene, game.camera);
  console.info('[boot] compiled');
  game.frame();
  console.info('[boot] first frame');
  progress(0.72, "Opening the metro…"); await nextFrame();
  (window as any).__bootMs = performance.now() - t0;
  console.info(`[boot] first frame after ${((performance.now() - t0) / 1000).toFixed(2)} s`);
  let ready = false; // nothing is drawn behind the loading screen until everything is in place: phones need the memory
  // frame-rate cap: skip display refreshes until the next frame is due
  let nextAt = 0;
  const loop = (t: number) => {
    requestAnimationFrame(loop); if (!ready) return;
    const cap = SETTINGS.fps;
    if (cap > 0) {
      const iv = 1000 / cap;
      if (t < nextAt - 1) return;
      nextAt = Math.max(nextAt + iv, t);
    }
    game.frame();
  };
  requestAnimationFrame(loop);
  // ---- world population & the on-foot / metro / jet loop ----
  const shadows = game.renderer.shadowMap.enabled;
  const low = game.quality === "low";
  const metro = new Metro(game.scene);
  // suburban trains between towns, with a departure cutscene
  const trains = new Trains(game.scene);
  trains.onBuy = (_to, p) => { if (player.money < p) { hud.notify("Not enough money for the ticket"); return false; } player.money -= p; return true; };
  trains.onTeleport = (s) => ensure(s.px, s.pz);
  // Madeira and the Azores: flights from gate 7 (islands load when you fly there)
  const islands = new Islands(game.scene);
  await islands.init().catch(() => {});
  const flights = new Flights(game.scene, islands);
  game.nameOutside = (x, z) => (x < WORLD_X0 - 8000 ? islands.nameAt(x, z) : null);
  flights.onBuy = (p) => { if (player.money < p) { hud.notify("Not enough money for the ticket"); return false; } player.money -= p; return true; };
  flights.onTeleport = (x, z) => { if (x > WORLD_X0) ensure(x, z); };
  let cabinWas = false;
  game.onFrame.push(() => {
    islands.update(game.focus.x, game.focus.z);
    for (const k of islands.loaded.keys()) flights.ensureHall(k);
  });
  (window as any).metro = metro; metro.clock = () => game.sky.clock; game.preFrame.push(() => { game.sky.under = metro.below; });
  progress(0.8, "Filling the streets…"); await nextFrame(); await bigP;
  const traffic = new Traffic(game.scene, preset().traffic, shadows, preset().parked);
  { const q = preset().quality; traffic.addShowroom("bus", q === "low" ? 1 : 3); traffic.addShowroom("truck", q === "low" ? 1 : 2); traffic.addShowroom("garbage", 1); }
  game.onFrame.push(lightPesados);
  const signals = new Signals(game.scene);
  game.onFrame.push((dt) => signals.update(dt, traffic.time, game.focus.x, game.focus.z));
  // some locals drive the cars you can spawn
  const peds = new Peds(game.scene, preset().peds);
  peds.brolly = umbrella; const voices = new Voices(peds), animals = new Animals(game.scene), rainfall = new Weather(game.scene), friends = new Friends(game.scene);
  Object.assign(window as any, { voices, animals, weather, friends });
  const life = new StreetLife(game.scene, game.city, shadows);
  (window as any).life = life;
  const pavement = new Pavement(game.scene, game.chunks, shadows); pavement.update(game.focus.x, game.focus.z);
  game.onFrame.push(() => pavement.update(game.focus.x, game.focus.z));
  game.onFrame.push(() => life.update(game.focus.x, game.focus.z));
  game.onFrame.push((dt) => game.city.arvores.update(dt, game.focus.x, game.focus.z));
  const Q_ = preset(), far = new FarTraffic(game.scene, Math.round(Q_.traffic * (low ? 10 : 22)), Math.round(Q_.parked * (low ? 5 : 12)));
  // the render distance counts for cars too: simulated ones near you, stand-ins on every road beyond
  const applyRanges = () => { peds.range = SETTINGS.sim; traffic.range = SETTINGS.sim + 70; far.range = Math.max(traffic.range + 120, Math.min(low ? 900 : 2600, SETTINGS.render * 0.75)); (far as unknown as { at: { x: number } }).at.x = 1e9; };
  Object.assign(window as any, { farTraffic: far });
  applyRanges();
  // two jets lined up at the south-west end of runway 02, pointing up the runway
  const A = layout.AIRPORT, j1 = A.at(70, -10), j2 = A.at(110, 10);
  const j3 = A.at(170, 14), j4 = A.at(430, 0);
  (window as any).__Jet = Jet;
  const jets = [new Jet(game.scene, "fighterOrange", j1.x, j1.z, A.yaw), new Jet(game.scene, "fighterSand", j2.x, j2.z, A.yaw),
    new Jet(game.scene, "propPlane", j3.x, j3.z, A.yaw, "prop"), new Jet(game.scene, "airliner", j4.x, j4.z, A.yaw, "airliner")];
  
  (window as any).__jets = jets;
  // the giants on show at the far end of the apron
  {
    // a clear stretch of airfield beside the runway, big enough for each
    const used: { x: number; z: number }[] = [];
    for (const k of ["airliner", "airliner", "colosso", "tita"] as const) {
      const sp = PLANES[k], half = Math.max(sp.length, (sp.twin ?? 0) + sp.length * 0.6) / 2 + 6;
      search: for (let t = 300; t < A.len - 300; t += 40) for (const side of [-130, 130, -180, 180, -240, 240]) {
        const p = A.at(t, side);
        if (used.some((u) => Math.hypot(u.x - p.x, u.z - p.z) < half * 2.5)) continue;
        let ok = true;
        for (let a = 0; a < 8 && ok; a++) for (const r of [0, half * 0.5, half]) {
          const x = p.x + Math.cos(a * 0.785) * r, z = p.z + Math.sin(a * 0.785) * r, g = layout.groundAt(x, z);
          if ((g !== 7 && g !== 11 && g !== 0) || occAt(x, z) || layout.landDistance(x, z) < 5) { ok = false; break; }
        }
        if (!ok) continue;
        used.push(p); jets.push(new Jet(game.scene, "airliner", p.x, p.z, A.yaw, k)); break search;
      }
    }
  }
  const tram = new Tram(game.scene);
  const air = new AirTraffic(game.scene, low);
  game.onFrame.push((dt) => air.update(dt));
  // the map pauses the street, not the sky: aircraft keep flying so you can watch them on the radar
  game.preFrame.push((dt) => { if (game.paused && hud.mapOpen) air.update(dt); });
  Object.assign(window as any, { air });
  const cars: Car[] = [];
  Object.assign(window as any, { signals, air, metro, traffic, peds, jets, metroStations, tram, cars }); console.info('[boot] +', Math.round(performance.now() - t0), 'metro');
  const { player, rig, input } = game;
  // ---- combat, police, shops ----
  const fx = new Fx(game.scene);
  const sky = new Skydive(game.scene);
  const missiles = new Missiles(game.scene, fx);
  (window as any).__missiles = missiles;
  const pedTargets = new Map<Ped, Shootable>();
  const pedTarget = (p: Ped): Shootable => {
    let s = pedTargets.get(p);
    if (!s) {
      s = { get x() { return p.x; }, get y() { return p.y; }, get z() { return p.z; }, h: p.height,
        hurt: (dmg, dir, _at, _head, melee) => {
          if (p.dead) return;
          peds.damage(p, dmg, true);
          if (melee && !p.dead) { p.down = Math.max(p.down, dmg > 25 ? 3 : 1.2); }
          if (!p.dead) police.crime("assault", p.x, p.z);
          void dir;
        } };
      pedTargets.set(p, s);
    }
    return s;
  };
  /** collider → the car it belongs to (loose cars, police cars, or traffic pulled out of the pool) */
  const carOf = (handle: number): Car | null => {
    for (const c of cars) if (c.collider.handle === handle) return c;
    for (const c of police.vehicles) if (c.collider.handle === handle) return c;
    const col = physWorld.getCollider(handle);
    const body = col?.parent();
    if (body) {
      const t = traffic.cars.find((c) => c.alive && c.body.handle === body.handle);
      if (t) { const g = traffic.take(t.x, t.z, 0.5); if (g) { const c = spawnCar({ ...g, v: 0 }); peds.hit(new THREE.Vector3(g.x, 0, g.z), 0.1); return c; } }
    }
    return null;
  };
  void RR;
  const combat: Combat = new Combat(game.scene, fx, player, {
    people: (x, z, r): Shootable[] => {
      const out: Shootable[] = [];
      for (const p of peds.peds) if (p.alive && !p.dead && Math.hypot(p.x - x, p.z - z) < r) out.push(pedTarget(p));
      return out.concat(police.people(x, z, r), heist.people(x, z, r), games.people(x, z, r), crew.people(x, z, r));
    },
    vehicle: (h, dmg, _at, _dir) => {
      const c = carOf(h);
      if (!c) return false;
      c.impactExternal(dmg * 0.4);
      if (c.spec.siren && !c.driven) police.crime("copCar", c.position.x, c.position.z);
      return true;
    },
    noise: (kind, x, z, dir) => {
      if (games.shooting) { if (kind === "shot") { peds.panic(x, z, 70); animals.scare(x, z, 60); traffic.scare(x, z, 60); } return; } // the police leave a shootout between friends alone
      if (kind === "shot") {
        peds.panic(x, z, 70); animals.scare(x, z, 60); traffic.scare(x, z, 60);
        const witnessed = peds.peds.some((p) => p.alive && !p.dead && Math.hypot(p.x - x, p.z - z) < 50);
        police.crime("shot", x, z, witnessed);
      } else if (kind === "aim" && dir) {
        peds.panic(x, z, 0, { x, z, dx: dir.x, dz: dir.z });
        police.aimedAt(x, z, dir.x, dir.z, 0.5);
      }
    },
  });
  const gamesDied = () => { const was = games.down, on = games.died(); if (on && !was) player.knockDown(new THREE.Vector3(), 99); return on; };
  const police: Police = new Police(game.scene, player, combat);
  police.onAdopt = (c) => { cars.push(c); };
  police.ensure = (x, z) => game.chunks.ensurePhysics(x, z);
  peds.onDeath = (p, byPlayer) => {
    if (!byPlayer) return;
    police.crime("kill", p.x, p.z);
    if (Math.random() < 0.85) combat.drop("cash", p.x + 0.4, p.z, 5 + Math.floor(Math.random() * 40));
  };
  const shops = new Shops(game.scene, player, combat, rig);
  shops.ensure = (x, z) => game.chunks.ensurePhysics(x, z);
  progress(0.88, "Opening the shops…"); await nextFrame(); await shops.load();
  // cars that are wrecked burn for a few seconds, then blow up
  const burning = new Map<Car, number>();
  const exploded = new WeakSet<Car>();
  // missile blasts near the ground: people, cars and you
  // something that flies has come down: the airframe breaks up, the fuel goes, and everything near it pays
  const wrecks = new Wrecks(game.scene, fx), later: { t: number; f: () => void }[] = []; let crashView: { p: THREE.Vector3; yaw: number; t: number; r: number } | null = null, stallBeep = 0; const clampN = (x: number) => Math.min(1, Math.max(0, x));
  const blast = (p: THREE.Vector3, R: number, power: number) => {
    peds.hit(p, R, 200, true); traffic.scare(p.x, p.z, R * 6);
    for (const c of [...cars, ...police.vehicles]) { const d = c.position.distanceTo(p); if (d < R * 1.3) { const k = 1 - d / (R * 1.3), m = c.spec.mass; if (!c.wrecked && d < R) c.wreck(); const u = new THREE.Vector3().subVectors(c.position, p).setY(0).normalize(); c.body.applyImpulse({ x: u.x * m * 14 * k, y: m * 9 * k, z: u.z * m * 14 * k }, true); } }
    for (let i = 0; i < 4; i++) { const g = traffic.take(p.x, p.z, R); if (!g) break; spawnCar({ ...g, v: 0 }).wreck(); }
    for (const t of police.people(p.x, p.z, R)) t.hurt(150, new THREE.Vector3(0, 1, 0), p, false, false);
    const d = game.focus.distanceTo(p); if (d < R * 2 && player.health > 0 && mode !== "jet") { player.hurt(power * (1 - d / (R * 2))); if (mode === "foot") player.knockDown(new THREE.Vector3().subVectors(player.pos, p).setY(0).normalize().multiplyScalar(9).setY(5), 2.4); }
  };
  const boom = (p: THREE.Vector3, s: number) => { fx.explosion(p, s); sfx.explosion(p.x, p.z); animals.scare(p.x, p.z, 90); rig.shake = Math.max(rig.shake, 1.7 - Math.min(1.7, p.distanceTo(game.focus) / (90 * s))); };
  downed.hook = (root, vel, len) => {
    const p = root.position.clone(), g = Math.max(0, hm.heightAt(p.x, p.z)), low = p.y - g < 16, s = Math.max(1.3, Math.min(4.4, 0.9 + len / 16)), R = 9 + len * 0.7;
    ensure(p.x, p.z); boom(p, s); wrecks.shatter(root, vel, len);
    if (low) { blast(p, R, 190); wrecks.scorch(p.x, p.z, 5 + len * 0.45); }
    // the tanks go one after another along the way it was heading
    const u = vel.clone().setY(0); const v = Math.min(60, u.length()); u.normalize();
    if (low) for (let i = 1; i <= Math.round(2 + s); i++) later.push({ t: i * 0.22 + Math.random() * 0.2, f: () => { const q = p.clone().addScaledVector(u, v * 0.16 * i + Math.random() * 4).add(new THREE.Vector3((Math.random() - 0.5) * len * 0.4, 0, (Math.random() - 0.5) * len * 0.4)); q.y = Math.max(0, hm.heightAt(q.x, q.z)) + 0.5; boom(q, s * (0.75 - i * 0.07)); blast(q, R * 0.5, 70); } });
  };
  wrecks.onImpact = (p, r) => { boom(p.clone().setY(p.y + 0.5), Math.min(2.4, 0.7 + r * 0.22)); blast(p, 4 + r * 1.3, 110); wrecks.scorch(p.x, p.z, 2 + r); };
  game.onFrame.push((dt) => {
    for (let i = later.length - 1; i >= 0; i--) if ((later[i].t -= dt) <= 0) later.splice(i, 1)[0].f();
    wrecks.update(dt, game.focus);
  });
  missiles.onBoom = (p) => {
    sfx.explosion(p.x, p.z);
    rig.shake = Math.max(rig.shake, 1 - Math.min(1, p.distanceTo(game.focus) / 120));
    if (p.y - Math.max(0, hm.heightAt(p.x, p.z)) > 14) return;
    peds.hit(p, 9, 160, true);
    for (const c of [...cars, ...police.vehicles]) if (!c.wrecked && c.position.distanceTo(p) < 10) c.wreck();
    if (mode === "foot") { const d = player.pos.distanceTo(p); if (d < 9) player.hurt(90 * (1 - d / 9)); }
  };
  const explode = (c: Car) => {
    const p = c.position;
    traffic.scare(p.x, p.z, 110);
    fx.explosion(p); sfx.explosion(p.x, p.z); rig.shake = Math.max(rig.shake, 1.2 - Math.min(1, p.distanceTo(game.focus) / 60));
    c.body.applyImpulse({ x: 0, y: c.spec.mass * 6, z: 0 }, true);
    c.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * c.spec.mass * 3, y: 0, z: (Math.random() - 0.5) * c.spec.mass * 3 }, true);
    // blast damage
    if (mode === "car" && car === c) { player.health = 0; }
    else if (mode === "foot") { const d = player.pos.distanceTo(p); if (d < 7) { player.hurt(70 * (1 - d / 7)); const k = new THREE.Vector3().subVectors(player.pos, p).setY(0).normalize().multiplyScalar(6).setY(4); player.knockDown(k, 1.8); } }
    peds.hit(p, 6, 120, true);
    for (const t of police.people(p.x, p.z, 7)) t.hurt(150, new THREE.Vector3(0, 1, 0), p, false, false);
    for (const o of cars) if (o !== c && !o.wrecked && o.position.distanceTo(p) < 6) o.impactExternal(30);
  };
  // ---- failing: MORTO / PRESO, then wake up at a hospital or a police station
  const fade = document.createElement("div"); fade.className = "hud-fade"; document.getElementById("ui")!.append(fade);
  let failKind: "dead" | "busted" | null = null, failT = 0;
  const fail = (kind: "dead" | "busted") => {
    if (failKind || (kind === "dead" && (gamesDied() || crew.died()))) return;
    failKind = kind; failT = 4.5;
    missions.fail(kind === "dead" ? "You didn't make it" : "They got you"); shops.forceOut();
    if (mode === "car" && car) { const e = car.exitPoint(); car.driven = false; car = null; toFoot(e.x, e.z); }
    if (mode === "jet" && jet) { const pj = jet.pos.clone(); jet.driven = false; jet = null; toFoot(pj.x + 6, pj.z); }
    if (mode === "tram") { const d = tram.doorPoint(); tram.driving = false; toFoot(d.x, d.z); }
    if (mode === "guest") { const g = game.focus; guest = null; toFoot(g.x + 2, g.z); }
    if (mode === "ride") { wonder.coaster.riding = false; toFoot(wonder.coaster.station.x, wonder.coaster.station.z); }
    if (mode === "craft" && craft) { const e = craft.exitPoint(); craft.driven = false; craft = null; toFoot(e.x, e.z); }
    const fee = kind === "dead" ? Math.min(player.money, 200 + Math.floor(player.money * 0.1)) : Math.min(player.money, 100 + police.stars * 150);
    player.money -= fee;
    hud.bigText(kind === "dead" ? "YOU DIED" : "ARRESTED", kind === "dead" ? `Hospital bill: €${fee}` : `Fine: €${fee} · they kept your weapons`);
    if (kind === "dead") player.knockDown(new THREE.Vector3(), 99);
    else { player.knockDown(new THREE.Vector3(), 99); player.person.pose.handsUp = 1; }
  };
  police.onBusted = () => { if (!crew.down) { crew.quit(); fail("busted"); } };
  const updateFail = (dt: number) => {
    if (!failKind) return;
    failT -= dt;
    if (failT < 1.2) fade.classList.add("on");
    if (failT <= 0) {
      const at = shops.nearest(failKind === "dead" ? "hospital" : "policia", player.pos.x, player.pos.z);
      const o = at ? shops.outside(at) : { x: 2050, z: 3030, yaw: 0 };
      const x = o.x, z = o.z;
      player.underground = false; rig.underground = false; metro.leave();
      if (failKind === "busted") combat.strip();
      police.clear();
      player.health = 100; if (failKind === "busted") player.armour = 0;
      toFoot(x, z);
      player.state = "foot"; player.vel.set(0, 0, 0);
      hud.bigText(""); fade.classList.remove("on"); crashView = null;
      hud.notify(failKind === "dead" ? "The <b>hospital</b> let you go" : "You're out of the <b>police station</b>", 4);
      failKind = null;
    }
  };
  Object.assign(window as any, { combat, police, shops, fx }); console.info('[boot] +', Math.round(performance.now() - t0), 'combat');
  type Mode = "foot" | "car" | "jet" | "tram" | "craft" | "ride" | "sky" | "surf" | "guest";
  let guest: Friend | null = null, honks = 0, tuned: { key: string; tune: Tune } | null = null;
  const rideP = new THREE.Vector3();
  let mode: Mode = "foot";
  const skiQ = new THREE.Quaternion(), skiP = new THREE.Vector3();
  const snd = { engine: new Loop("engine"), rotor: new Loop("heli"), siren: new Loop("siren"), birds: new Loop("birds"), city: new Loop("city"), busker: new Loop("cavaquinho", 7), skidT: 0, birdsV: 0, cityV: 0 };
  let jet: Jet | null = null, car: Car | null = null, craft: Craft | null = null, flipT = 0, spawning = false;
  const ensure = (x: number, z: number) => game.chunks.ensurePhysics(x, z);
  // the F that gets you out must not put you straight back in (the on-foot check runs in the same frame)
  let enterCool = 0;
  // ---- vehicle camera views (C / CAMERA): chase, cockpit, side, under, above, cinematic fly-by
  const VIEWS = ["Chase", "Cockpit", "Side", "Underneath", "Above", "Cinematic"];
  let camView = 0, missileCool = 0, lockable: Target[] = [];
  const cine = { p: new THREE.Vector3(), set: false };
  const viewCam = (pos: THREE.Vector3, fwd: THREE.Vector3, up: THREE.Vector3, len: number, speed: number): number[] => {
    const right = new THREE.Vector3().crossVectors(fwd, up).normalize();
    const P = new THREE.Vector3(), T = pos.clone();
    if (camView === 1) { P.copy(pos).addScaledVector(fwd, len * 0.52).addScaledVector(up, Math.max(0.9, len * 0.05)); T.copy(P).addScaledVector(fwd, 60).addScaledVector(up, 2); }
    else if (camView === 2) P.copy(pos).addScaledVector(right, len * 0.85 + 2).addScaledVector(up, len * 0.08).addScaledVector(fwd, -len * 0.1);
    else if (camView === 3) { P.copy(pos).addScaledVector(up, -Math.max(1.5, len * 0.3)).addScaledVector(fwd, -len * 0.45); T.copy(pos).addScaledVector(fwd, len * 0.6); }
    else if (camView === 4) P.copy(pos).addScaledVector(up, len * 1.4 + 4).addScaledVector(fwd, -len * 0.5);
    else {
      // cinematic: a spot ahead beside the path; hold it while the craft passes, then jump ahead again
      const far = len * 6 + 140;
      if (!cine.set || cine.p.distanceTo(pos) > far || (cine.p.clone().sub(pos).dot(fwd) < -far * 0.6)) {
        const side = Math.random() < 0.5 ? -1 : 1;
        cine.p.copy(pos).addScaledVector(fwd, Math.max(len * 3, speed * 2.6) + 20).addScaledVector(right, side * (len * 1.2 + 6)).add(new THREE.Vector3(0, (Math.random() - 0.3) * (len * 0.8 + 4), 0));
        cine.set = true;
      }
      cine.p.y = Math.max(cine.p.y, Math.max(0, hm.heightAt(cine.p.x, cine.p.z)) + 1.5);
      P.copy(cine.p);
    }
    if (camView !== 5) P.y = Math.max(P.y, Math.max(0, hm.heightAt(P.x, P.z)) + 0.6);
    return [P.x, P.y, P.z, T.x, T.y, T.z];
  };
  const groundCam = (pos: THREE.Vector3, heading: number, len: number, speed: number) =>
    viewCam(pos, new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading)), new THREE.Vector3(0, 1, 0), len, speed);
  const toFoot = (x: number, z: number, y?: number) => {
    enterCool = 0.35; camView = 0;
    ensure(x, z); player.setInVehicle(false); player.spawn(x, z, y); rig.setProfile(CAM.foot); mode = "foot";
  };
  // ---- motorbikes, boats and helicopters ----
  const crafts: Craft[] = [];
  const spray = new THREE.Color(0xf2f7f9);
  const splash = (x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number) => {
    for (let k = 0; k < 4; k++) { const j = () => (Math.random() - 0.5) * 1.5; fx.solid.emit(x + j() * 0.15, y, z + j() * 0.15, vx + j(), vy * (0.7 + Math.random() * 0.6), vz + j(), 0.45 + Math.random() * 0.6, size * (0.07 + Math.random() * 0.16), spray, 0.8, 0, 9.8); }
    if (Math.random() < 0.4) fx.solid.emit(x, y, z, vx * 0.7, vy * 0.55, vz * 0.7, 0.8 + Math.random() * 0.5, size * 2.6, spray, 0.17, 1.9, 3.2);
  };
  const addCraft = (key: string, x: number, z: number, yaw: number) => {
    const c = new Craft(game.scene, key, x, z, yaw);
    c.wake = splash;
    crafts.push(c);
    return c;
  };
  // bikes parked round the start and in the Baixa
  for (const [bx, bz] of [[2050, 3030], [2090, 2990], [1990, 2960], [2200, 2600], [1700, 3100]]) {
    const r = roads.nearestRoad(bx + 12, bz + 9, 80);
    if (r.e >= 0) addCraft("motorbike", r.x, r.z, Math.random() * 6.28);
  }
  // boats at the piers nearest the centre
  {
    const piers = worldData.world.piers.map((p) => { const pts = p.poly ?? p.pts ?? []; const n = pts.length || 1; return { x: pts.reduce((a, q) => a + q[0], 0) / n, z: pts.reduce((a, q) => a + q[1], 0) / n }; })
      .filter((p) => Number.isFinite(p.x)).sort((a, b) => Math.hypot(a.x - 1800, a.z - 3200) - Math.hypot(b.x - 1800, b.z - 3200));
    const placed: { x: number; z: number }[] = [];
    const kinds = ["speedboat", "speedboat2", "speedboat", "tug", "speedboat2", "speedboat", "speedboat", "speedboat2", "tug", "speedboat", "speedboat2", "speedboat", "speedboat2", "speedboat", "tug", "speedboat"];
    for (const p of piers) {
      if (placed.length >= kinds.length) break;
      const w = waterSpot(p.x, p.z);
      if (!w || placed.some((q) => Math.hypot(q.x - w.x, q.z - w.z) < 160)) continue;
      addCraft(kinds[placed.length], w.x, w.z, Math.random() * 6.28);
      placed.push(w);
    }
  }
  // Costa da Caparica: jet skis in the shallows, boards in the sand
  const surf = new Surf(game.scene, splash);
  for (const [i, z] of [10960, 11040, 13000, 14980].entries()) {
    let x = -8000; while (hm.heightAt(x, z) <= 0.5 && x < -3000) x += 5;
    addCraft("jetski", x - 42, z, -1.9); addCraft("jetski", x - 44, z + 7, -1.7);
    for (let k = 0; k < 4; k++) surf.addBoard(x + 16, z + 16 + k * 1.1, i + k * 0.13);
  }
  /** white water left behind you, for the sea to draw: 16 fading rings */
  const trail = { n: 0, t: 0 };
  const wakeTrail = (dt: number, p: THREE.Vector3 | null, w: number) => {
    const W = game.water.wakes; for (const q of W) if (q.z > 0) { q.z -= dt * 0.16; q.w += dt * 0.5; }
    trail.t -= dt; if (p && trail.t <= 0) { trail.t = 0.24; W[trail.n = (trail.n + 1) % 16].set(p.x, p.z, 0.95, w); }
  };
  // helicopters (one at the airport, one in town) stand on open ground: the nearest 18 m square with no building on it
  const helipad = (x: number, z: number) => {
    for (let r = 0; r <= 240; r += 12) for (let a = 0; a < (r ? 12 : 1); a++) {
      const px = x + Math.cos(a * 0.524) * r, pz = z + Math.sin(a * 0.524) * r;
      if (footprintFree(px, pz, 18, 18, 0, -1)) return { x: px, z: pz };
    }
    return null;
  };
  { const T = TERMINAL, p = helipad(T.wx(150, -95), T.wz(150, -95)); if (p) addCraft("heli", p.x, p.z, T.yaw); }
  { const p = helipad(1557, 643); if (p) addCraft("heli", p.x, p.z, 0); }
  Object.assign(window as any, { crafts, surf, sky, ride: (c: Craft) => { craft = c; c.driven = true; player.setInVehicle(true); rig.setProfile(c.spec.ski ? CAM.ski : CAM[c.kind]); mode = "craft"; }, goSurf: (x: number, z: number, yaw: number) => { player.setInVehicle(true); surf.start(x, z, yaw); rig.setProfile(CAM.surf); mode = "surf"; }, goSky: (p: THREE.Vector3, v: THREE.Vector3, h: number) => { sky.start(p, v, h); player.setInVehicle(false); rig.setProfile(CAM.sky); mode = "sky"; }, goJet: (j: Jet) => { jet = j; j.driven = true; player.setInVehicle(true); mode = "jet"; } }); console.info('[boot] +', Math.round(performance.now() - t0), 'crafts }');
  /** turn a traffic car into a real, physical one */
  const spawnCar = (t: { key: string; x: number; y: number; z: number; yaw: number; v: number; colour?: number }, vel?: THREE.Vector3) => {
    ensure(t.x, t.z);
    const c = new Car(game.scene, SPEC_FOR_TRAFFIC[t.key] ?? (CAR_SPECS[t.key] ? t.key : "compact"), t.x, t.y + 0.5, t.z, t.yaw, t.colour);
    const v = vel ?? new THREE.Vector3(Math.sin(t.yaw) * t.v, 0, Math.cos(t.yaw) * t.v);
    c.body.setLinvel(v, true);
    cars.push(c);
    // keep a handful of loose cars around
    while (cars.length > 8) {
      const far = cars.filter((o) => o !== car && o !== c && o !== missions.ride).sort((a, b) => b.position.distanceTo(game.focus) - a.position.distanceTo(game.focus))[0];
      if (!far) break;
      far.dispose(); cars.splice(cars.indexOf(far), 1);
    }
    return c;
  };
  /** cars you've run into: their drivers take a moment, then get out to shout at you, or run */
  const bumped = new Map<Car, { t: number; worst: number; horn?: number }>();
  const updateDrivers = (dt: number) => {
    for (const [c, b] of bumped) {
      if (c === car || !cars.includes(c) || c.wrecked) { bumped.delete(c); continue; }
      b.worst = Math.max(b.worst, 100 - c.health);
      if (b.horn !== undefined) { // knocked out, slumped on the horn
        if ((b.horn -= dt) <= 0) { sfx.honk(c.position.x, c.position.z, 3.4, 0.95); b.horn = 3; }
        if ((b.t -= dt) < -25) bumped.delete(c);
        continue;
      }
      if (c.speed > 0.8 || (b.t -= dt) > 0) continue;
      if (b.worst > 24 && Math.random() < 0.4) { b.horn = 0; continue; }
      const e = c.exitPoint(), armed = police.stars >= 2;
      peds.emerge(e.x, e.z, c.heading, armed || b.worst > 30 || Math.random() < 0.2 ? "run" : "angry", game.focus);
      bumped.delete(c);
    }
  };
  Object.assign(window as any, { wrecks, fly: (j: Jet) => { jet = j; j.driven = true; player.setInVehicle(true); mode = "jet"; }, bumped, spawnCar, __mode: () => mode, wonder, toFoot, player, rig, input, heightAt }); console.info('[boot] +', Math.round(performance.now() - t0), 'spawnCar');
  // ?spawn=airport|metro|tram for quick testing
  const sp = new URLSearchParams(location.search).get("spawn");
  const SPAWNS: Record<string, string> = { castle: "castelo", belem: "belem_tower", valsassina: "valsassina", lumiar: "lumiar", cristo: "cristo_rei", oriente: "oriente", rossio: "rossio", marques: "marques" };
  if (sp === "airport") { const p = A.at(90, -40); ensure(p.x, p.z); player.spawn(p.x, p.z); }
  if (sp === "metro") { const st = metroStations.find((s) => s.name === "Rossio") ?? metroStations[0]; const e = st.ent ?? st; ensure(e.x, e.z); player.spawn(e.x + 3, e.z + 3); }
  if (sp && SPAWNS[sp]) {
    const l = worldData.world.landmarks[SPAWNS[sp]];
    if (l) { const r = roads.nearestRoad(l.x, l.z, 300); const x = r.e >= 0 ? r.x : l.x, z = r.e >= 0 ? r.z : l.z; ensure(x, z); player.spawn(x, z); }
  }
  if (sp === "terminal") { const t = terminal.spawn; ensure(t.x, t.z); player.spawn(t.x, t.z, t.y); rig.yaw = t.yaw + Math.PI; player.facing = t.yaw; }
  if (sp === "tram") { const d = tram.doorPoint(); ensure(d.x, d.z); player.spawn(d.x, d.z); }
  const fwd = new THREE.Vector3();
  // ---- HUD ----
  buildMapArt(); console.info('[boot] map art', Math.round(performance.now() - t0));
  const hud = new Hud();
  hud.drawOutside = (g, x, z, k) => islands.drawMini(g, x, z, k);
  (window as any).hud = hud;
  const blips: Blip[] = [];
  const stationBlips: Blip[] = [];
  const festas = new Festas(game.scene, { notify: (h, n) => hud.notify(h, n), player, fx, voice: (n, x, z) => { voice(n, x, z); }, instrument: () => life.instrument(), rain: () => weather.rain }), football = new Football(game.scene, stadium, { notify: (h, n) => hud.notify(h, n), player, earn: (n) => { player.money += n; } });
  Object.assign(window as any, { festas, football, stadium });
  const shopBlips = shops.blips(), stadiumBlip: Blip = { x: STADIUM.x, z: STADIUM.z, color: "#3f9a45", label: "⚽", size: 0.85 }, funBlips: Blip[] = festas.blips(); let funTick = false;
  const wonderBlip: Blip = { x: wonder.blip.x, z: wonder.blip.z, color: "#2bb06a", label: "🎄", size: 0.9 };
  const terminalBlip: Blip = { x: terminal.spawn.x, z: terminal.spawn.z, color: "#1f6fb5", shape: "plane", size: 0.9 };
  const seen = new Set<string>();
  for (const st of metroStations) if (st.ent && !seen.has(st.name)) { seen.add(st.name); stationBlips.push({ x: st.ent.x, z: st.ent.z, color: "#d8262e", shape: "m", size: 0.8 }); }
  const lights = new Headlights(game.scene);
  const litPool: LitCar[] = [];
  const litE = new THREE.Euler();
  let airTick = false, arms: Combat["owned"] | null = null;
  const visiting: (Jet | Craft)[] = [];
  airfield.deps = {
    stars: () => police.stars, armed: () => combat.owned.size > 1, notify: (h, s) => hud.notify(h, s),
    takeArms: () => { arms = new Map(combat.owned); combat.strip(); }, giveArms: () => { if (!arms) return; for (const [k, v] of arms) if (!combat.owned.has(k)) combat.owned.set(k, v); arms = null; combat.refresh(); },
    alarm: () => { police.heat = Math.max(police.heat, 2.05); police.unseenT = 0; sfx.star(); },
    spawn: (key, x, z, _y, yaw, big) => {
      // whatever you ordered here before goes back into storage
      for (const v of [...visiting]) if (!v.driven && Math.hypot(v.pos.x - x, v.pos.z - z) < (big ? 90 : 30)) { visiting.splice(visiting.indexOf(v), 1); v.dispose(game.scene); const i = jets.indexOf(v as Jet), k = crafts.indexOf(v as Craft); if (i >= 0) jets.splice(i, 1); if (k >= 0) crafts.splice(k, 1); }
      if (key === "heli") { addCraft(key, x, z, yaw); visiting.push(crafts[crafts.length - 1]); return; }
      const kind = PLANES[key] ? key : "fighter", j = new Jet(game.scene, (PLANES[kind].model ?? (key === "prop" ? "propPlane" : key)) as ModelKey, x, z, yaw, kind); jets.push(j); visiting.push(j);
    },
  };
  player.barred = (x, z, dx, dz) => airside(x, z) !== airside(x + dx * 2, z + dz * 2);
  Object.assign(window as any, { airfield, police, combat, airside });
  // ---- spawn menu (N): any vehicle in front of you; boats on the nearest water, aircraft on open ground
  const spawnMenu = (() => {
    const L: [string, string][] = [["coupe", "Faísca GT"], ["sports", "Sports car"], ["compact", "Compact"], ["taxi", "Taxi"], ["police", "Police car"], ["van", "Van"], ["suv", "SUV"], ["apex", "Apex GT"], ["wedge", "Wedge V12"], ["brute", "Brute 70"], ["kestrel", "Kestrel R"], ["volt", "Volt EV"], ["ranger", "Ranger 4x4"],
      ["truck", "Truck"], ["delivery", "Delivery van"], ["garbage", "Bin lorry"], ["ambulance", "Ambulance"], ["race", "Race car"], ["raceFuture", "LMP prototype"], ["sedan70", "Classic 70"], ["boxvan", "Box van"], ["bus", "Bus"],
      ["motorbike", "Motorbike"], ["speedboat", "Speedboat"], ["speedboat2", "RIB"], ["tug", "Tug"], ["jetski", "Jet ski"], ["heli", "Helicopter"], ["heliPolice", "Police helicopter"],
      ["ultralight", "Ultralight"], ["prop", "Propeller plane"], ["bizjet", "Business jet"], ["fighterOrange", "Fighter jet"], ["airliner", "Airliner"],
      ["widebody", "Widebody"], ["jumbo", "Jumbo"], ["colosso", "Colosso (record)"], ["tita", "Titã (biggest in the world)"]];
    const root = document.createElement("div"); root.className = "hud-time hud-spawn"; root.style.display = "none";
    root.innerHTML = `<div class="tm-head"><b>SPAWN</b><span>N</span></div><div class="tm-row"></div><div class="tm-foot">Click a vehicle · <kbd>N</kbd> close</div>`;
    const row = root.querySelector(".tm-row")!;
    const spawn = (key: string) => {
      const yaw = rig.yaw + Math.PI, P = player.pos;
      const ahead = (d: number) => ({ x: P.x + Math.sin(yaw) * d, z: P.z + Math.cos(yaw) * d });
      if (CAR_SPECS[key]) {
        load(CAR_SPECS[key].model as ModelKey).catch(() => null).then(() => { const p = ahead(6); ensure(p.x, p.z); cars.push(new Car(game.scene, key, p.x, hm.heightAt(p.x, p.z) + 0.8, p.z, yaw + Math.PI / 2)); });
      } else if (key === "motorbike") { const p = ahead(3); ensure(p.x, p.z); addCraft(key, p.x, p.z, yaw); }
      else if (key.startsWith("speedboat") || key === "tug" || key === "jetski") {
        let w = waterSpot(P.x, P.z);
        for (let r = 60; !w && r <= 600; r += 60) for (let a = 0; a < 8 && !w; a++) w = waterSpot(P.x + Math.cos(a * 0.785) * r, P.z + Math.sin(a * 0.785) * r);
        if (!w) { hud.notify("No water nearby"); return; }
        addCraft(key, w.x, w.z, yaw); hud.waypoint = { x: w.x, z: w.z };
      } else if (key.startsWith("heli")) { const p = ahead(9); ensure(p.x, p.z); addCraft(key, p.x, p.z, yaw); }
      else {
        const kind = PLANES[key] ? key : key === "prop" ? "prop" : "fighter", sp = PLANES[kind];
        const p = ahead(Math.max(14, sp.length * 0.8 + (sp.twin ?? 0) / 2)); ensure(p.x, p.z);
        jets.push(new Jet(game.scene, (sp.model ?? (key === "prop" ? "propPlane" : key)) as ModelKey, p.x, p.z, yaw, kind as string));
      }
      hud.notify(`<b>${L.find((l) => l[0] === key)![1]}</b> delivered · <kbd>F</kbd> to get in`);
      toggle(false);
    };
    for (const [k, n] of L) { const b = document.createElement("button"); b.textContent = n; b.onclick = () => spawn(k); row.append(b); }
    document.getElementById("ui")!.append(root);
    let open = false;
    const toggle = (on = !open) => { open = on && mode === "foot" && !player.underground; root.style.display = open ? "" : "none"; if (open && document.pointerLockElement) document.exitPointerLock(); else if (!open) input.lock(); };
    return { toggle };
  })();
  const timeCtl = new TimeCtl(game.sky, input);
  const settings = new SettingsPanel(input, () => { game.applySettings(); applyRanges(); }, IS_TOUCH);
  game.preFrame.push(() => settings.update(game.fps));
  const wheel = new WeaponWheel(combat, input);
  // ---- the phone (L)
  // ---- dressing for it: a helmet on the motorbike, a wetsuit on the water (kept on till you leave the beach)
  let suited = "", dressT = 0; const hat = helmet(BIKE_PAINT[1]);
  game.onFrame.push((dt) => {
    const onBike = (mode === "craft" && craft?.kind === "bike") || (player.person.hatted && mode === "foot" && player.state === "down"); // it stays on through a fall
    if (onBike !== player.person.hatted) player.person.wear(onBike ? hat : null);
    const wet = mode === "surf" || (mode === "craft" && !!craft?.spec.ski);
    if (wet && !suited && folkLoaded("fato")) { suited = player.person.key; player.setOutfit("fato"); }
    else if (suited && !wet && (mode === "car" || onBike || shops.inside || (mode === "foot" && player.state === "foot" && game.focus.y > 9))) { player.setOutfit(suited); suited = ""; }
    if ((dressT -= dt) < 0) { dressT = 2; const P = game.focus; if (!folkLoaded("fato") && (wet || surf.racks.some((r) => Math.hypot(r.x - P.x, r.z - P.z) < 500) || crafts.some((c) => c.spec.ski && c.pos.distanceTo(P) < 200))) loadFolk("fato"); }
  });
  let hourWas = game.sky.hours, warned = -1, stormOn = false;
  const near = (x: number, z: number) => { let X = x; for (let i = 0; i < 400 && hm.heightAt(X, z) < 1; i++) X += 20; return { x: X, z }; };
  const save = readSave();
  const heist: Heist = new Heist({ scene: game.scene, shops, player, rig, notify: (t, s) => hud.notify(t, s), say: (w, l) => missions.say(w, l), heat: (n) => { police.heat = Math.max(police.heat, n + 0.4); }, shots: () => combat.fired, spark: (x, y, z, k) => { v0.set(x + (Math.random() - 0.5) * 0.5, y + (Math.random() - 0.5) * 0.3, z + (Math.random() - 0.5) * 0.4); fx.impact(v0, null, k === "drill" || Math.random() < 0.4 ? "metal" : "dust"); }, ensure: (x, z) => shops.ensure(x, z), mates: () => crew.mates() }), v0 = new THREE.Vector3();
  Object.assign(window as any, { heist });
  shops.onForce = () => { heist.clear(); missions.fail("They got you"); };
  const missions: Missions = new Missions({
    door: (k) => shops.doorOf(k), rob: heist,
    scene: game.scene, pos: () => (mode === "sky" ? sky.pos : game.focus), mode: () => (failKind ? "fail" : mode), car: () => (mode === "car" ? car : null), boating: () => !!craft && craft.kind === "boat", height: () => game.focus.y - Math.max(0, hm.heightAt(game.focus.x, game.focus.z)), busy: () => !!failKind || player.underground || !!shops.inside || !!title?.open,
    spawn: (key, x, z, yaw) => spawnCar({ key, x, y: hm.heightAt(x, z) + 0.2, z, yaw, v: 0 }),
    boat: (x, z) => { const w = waterSpot(x, z) ?? { x, z }; addCraft("jetski", w.x, w.z, -1.6); hud.setWaypoint(w.x, w.z, true); },
    dive: (x, z) => startDive(x, z), stars: () => police.stars, addHeat: (n) => { police.heat = Math.max(police.heat, n + 0.4); }, clearHeat: () => police.clear(), earn: (n) => { player.money += n; }, setHour: (h) => { hourWas = game.sky.hours = h; },
    waypoint: (x, z) => hud.setWaypoint(x, z, true), crew: { size: () => crew.size(), hot: () => crew.hot(), end: (ok, n) => crew.end(ok, n) }, noWaypoint: () => hud.clearWaypoint(), notify: (t, s) => hud.notify(t, s), saved: () => saveNow(),
  }, save?.done ?? []);
  const saveNow = () => { if (title?.open || failKind || player.health <= 0) return; const P = game.focus; if (!Number.isFinite(P.x)) return; const water = hm.heightAt(P.x, P.z) < 0.6, at = water || player.underground ? lastDry : { x: P.x, z: P.z }; if (!water && !player.underground) lastDry = at;
    writeSave({ v: 1, money: Math.round(player.money), x: at.x, z: at.z, hour: game.sky.hours, armour: player.armour, done: [...missions.done], guns: [...combat.owned].filter(([k]) => k !== "fists").map(([k, s]) => [k, s.clip, s.reserve]), when: Date.now(), ...(tuned ? { tuned } : {}), outfit: suited || player.person.key, wardrobe: [...shops.wardrobe] }); };
  let lastDry = { x: player.pos.x, z: player.pos.z }, saveT = 0;
  const titled = !/[?&]title=0/.test(location.search); let title: Title | null = null;
  const restore = (s: SaveGame) => { for (const k of s.wardrobe ?? []) if ((OUTFITS as readonly string[]).includes(k)) shops.wardrobe.add(k); if (s.outfit && s.outfit !== player.person.key && (OUTFITS as readonly string[]).includes(s.outfit)) { const k = s.outfit; void loadFolk(k).then(() => { player.setOutfit(k); combat.select(combat.current); }); } if (s.tuned && CAR_SPECS[s.tuned.key]) tuned = { key: s.tuned.key, tune: cleanTune(s.tuned.tune) }; player.money = s.money; player.armour = s.armour; hourWas = game.sky.hours = s.hour; toFoot(s.x, s.z); for (const [k, c, r] of s.guns) { const id = k as Parameters<typeof combat.give>[0]; combat.give(id, 0); const q = combat.owned.get(id); if (q) { q.clip = c; q.reserve = r; } } combat.select("fists"); };
  if (titled) {
    ui.classList.add("titled"); game.sky.hours = 17.2; const speed = game.sky.speed; game.sky.speed = 0;
    title = new Title(save, MISSIONS.length, Friends.invited(), {
      play: (fresh) => { ui.classList.remove("titled"); game.sky.speed = speed; unlockAudio(); if (fresh) { clearSave(); missions.done.clear(); missions.offer(); hourWas = game.sky.hours = 16.9; setTimeout(() => missions.say("Zé da Oficina", "Bernardo! You're finally back in Lisbon. Have a look around. When you want work, it's all in your phone, under Jobs."), 1500); } else if (save) restore(save); if (!IS_TOUCH) game.input.lock(); },
      friends: () => { ui.classList.remove("titled"); game.sky.speed = speed; unlockAudio(); if (save) restore(save); if (friends.code) { if (!IS_TOUCH) game.input.lock(); hud.notify(friends.list.size ? "Going to your friends…" : "Looking for your friends…", 5); } else setTimeout(() => { phone.toggle(true); phone.show("friends"); }, 950); },
      settings: () => settings.toggle(true), help: () => hud.toggleHelp(),
    });
  }
  window.addEventListener("pagehide", () => saveNow());
  game.onFrame.push((dt) => { if (heist.on && shops.inside && !game.paused) heist.update(dt, input); missions.update(title?.open ? 0 : dt); if ((saveT += dt) > 12) { saveT = 0; saveNow(); } });
  Object.assign(window as any, { missions, titleUi: title, saveNow });
  /** your own car, the way Zé left it */
  const myCar = () => { const yaw = rig.yaw + Math.PI, inn = shops.inside?.shop, b = inn ? roads.nearestRoad(inn.door.x + inn.nx * 4, inn.door.z + inn.nz * 4, 40) : null, x = b ? b.x : player.pos.x + Math.sin(yaw) * 7, z = b ? b.z : player.pos.z + Math.cos(yaw) * 7, k = tuned?.key ?? "coupe"; const c = spawnCar({ key: k, x, y: hm.heightAt(x, z) + 0.8, z, yaw: yaw + Math.PI / 2, v: 0 }); if (tuned) applyTune(c, tuned.tune); };
  shops.hooks = {
    hours: () => game.sky.hours, sleep: (h) => { hourWas = game.sky.hours; if (h <= game.sky.hours) swell.day++; hourWas = game.sky.hours = h; saveNow(); hud.notify("Saved"); }, car: () => (mode === "car" ? car : null), hasCar: () => !!tuned, bringCar: () => { myCar(); },
    tuned: (c) => { tuned = { key: c.key, tune: c.tune ?? {} }; }, voice: (n, x, z) => { voice(n, x, z); }, instrument: () => life.instrument(), rain: () => weather.rain, songs: () => festas.songs(), sing: (i, end) => festas.sing(i, end),
    repair: (c) => { const p = c.position.clone(), yaw = c.heading, col = c.carro?.paint?.color.getHex(), t = c.tune; c.dispose(); cars.splice(cars.indexOf(c), 1); const n = spawnCar({ key: c.key, x: p.x, y: p.y, z: p.z, yaw, v: 0, colour: col }); if (t) applyTune(n, t); n.driven = true; car = n; },
  };
  // ---- friends online
  friends.notify = (t) => hud.notify(t, 4); friends.onChange = () => phone.refresh();
  friends.onClock = (day, hour, sk, sw) => { if (title?.open) return; swell.day = day; if (Math.abs(((hour - game.sky.hours + 36) % 24) - 12) > 0.12) hourWas = game.sky.hours = hour; weather.set = sk as typeof weather.set; swell.set = sw; };
  const joinFriend = (f: Friend) => { const g = Math.max(0, hm.heightAt(f.to.x, f.to.z)); if (f.to.y > g + 25) { startDive(f.to.x, f.to.z); return; } const a = f.toYaw + Math.PI / 2, x = f.to.x + Math.sin(a) * 2.2, z = f.to.z + Math.cos(a) * 2.2, p = near(x, z); toFoot(p.x, p.z); };
  { const code = Friends.invited(); if (code) { friends.onArrive = (f) => { const go = () => { if (title?.open) { setTimeout(go, 500); return; } if (mode === "foot" && !failKind && !shops.inside) joinFriend(f); }; go(); }; setTimeout(() => friends.join(code), 0); } }
  const mine = () => {
    const v = mode === "car" && car ? { t: "car" as const, k: car.key, q: car.root.quaternion, tune: { ...(car.tune ?? {}) }, siren: car.sirenOn } : mode === "craft" && craft ? { t: "craft" as const, k: Object.keys(CRAFTS).find((k) => CRAFTS[k] === craft!.spec) ?? "motorbike", q: craft.root.quaternion } : mode === "jet" && jet ? { t: "jet" as const, k: Object.keys(PLANES).find((k) => PLANES[k] === jet!.spec) ?? "prop", q: jet.q } : null;
    const P = mode === "car" && car ? car.root.position : mode === "craft" && craft ? craft.root.position : mode === "jet" && jet ? jet.root.position : mode === "sky" ? sky.pos : mode === "foot" ? player.pos : game.focus;
    return { x: P.x, y: P.y, z: P.z, yaw: mode === "car" && car ? car.heading : mode === "craft" && craft ? craft.heading : mode === "jet" && jet ? jet.heading : mode === "sky" ? sky.heading : mode === "surf" ? surf.yaw : player.root.rotation.y, v: mode === "foot" ? player.speed : mode === "car" && car ? car.speed : mode === "craft" && craft ? craft.groundSpeed : mode === "jet" && jet ? jet.speed : 0, mode, outfit: player.person.key, hp: player.health, veh: v, weapon: combat.current, shots: combat.fired, honks, day: swell.day, hour: game.sky.hours, sky: weather.set, swell: swell.set };
  };
  game.onFrame.push((dt) => { if (!title?.open) friends.send(dt, mine); friends.update(dt, game.camera); });
  // ---- games between friends
  let lent = false;
  /** the nearest open spot to stand on: not inside a building, against a wall or in the river */
  const open = (x: number, z: number) => {
    for (let r = 0; r <= 60; r += 3) for (let a = 0; a < (r ? 10 : 1); a++) { const X = x + Math.sin(a * 0.628) * r, Z = z + Math.cos(a * 0.628) * r; if (footprintFree(X, Z, 5, 5, 0, -1)) return { x: X, z: Z }; }
    const q = roads.nearestRoad(x, z, 300); return q.e >= 0 ? { x: q.x, z: q.z } : near(x, z);
  };
  const games: Games = new Games({
    scene: game.scene, friends, pos: () => { const p = mode === "car" && car ? car.position : mode === "foot" ? player.pos : game.focus; return p; }, hit: (k) => input.hit(k), touch: IS_TOUCH,
    busy: () => (failKind ? "Not right now." : crew.joined ? "Finish the heist first." : missions.active ? "Finish your job first." : player.underground || metro.riding || metro.walking ? "Come up from the metro first." : shops.inside ? "Go outside first." : mode === "foot" || mode === "car" || (mode === "craft" && craft!.groundSpeed < 12) ? "" : "Stop and get out first."),
    notify: (t, s) => hud.notify(t, s), big: (t, s) => hud.bigText(t, s), waypoint: (p) => { if (!p) hud.clearWaypoint(); else if (hud.waypoint?.x !== p.x || hud.waypoint?.z !== p.z) hud.setWaypoint(p.x, p.z, true); }, target: () => hud.waypoint,
    place: (x, z, yaw, wheel) => {
      phone.toggle(false); if (mode === "car" && car) { car.driven = false; car = null; } if (mode === "craft" && craft) { craft.driven = false; craft = null; }
      if (!wheel) { const p = open(x, z); toFoot(p.x, p.z); player.facing = yaw; return; }
      ensure(x, z); const k = tuned?.key ?? "coupe", y = roads.deckAt(x, z); car = spawnCar({ key: k, x, y: (Number.isNaN(y) ? hm.heightAt(x, z) : y) + 0.5, z, yaw, v: 0 }); if (tuned) applyTune(car, tuned.tune); car.driven = true; player.setInVehicle(true); rig.setProfile(CAM.car); rig.yaw = yaw + Math.PI; mode = "car"; camView = 0;
    },
    hold: () => { if (mode === "car" && car) { const v = car.body.linvel(); car.body.setLinvel({ x: 0, y: Math.min(0, v.y), z: 0 }, true); } },
    arm: () => { player.health = 100; lent = !combat.owned.has("pistol"); if (lent) combat.give("pistol", 90); else { combat.addAmmo("pistol", 60); combat.select("pistol"); } },
    disarm: () => { player.health = Math.max(player.health, 100); if (lent) { combat.owned.delete("pistol"); combat.select("fists"); lent = false; } },
    hurt: (n, dx, dz) => { player.hurt(n); fx.impact(new THREE.Vector3(player.pos.x, player.pos.y + 1.2, player.pos.z), new THREE.Vector3(-dx, 0, -dz), "blood"); sfx.hitFlesh(player.pos.x, player.pos.z); },
    revive: (x, z) => { player.health = 100; const p = open(x, z); toFoot(p.x, p.z); player.state = "foot"; player.vel.set(0, 0, 0); }, peace: () => police.clear(), prize: (n) => { player.money += n; },
  });
  games.onChange = () => phone.refresh(); game.onFrame.push((dt) => { if (!title?.open) games.update(dt); }); Object.assign(window as any, { games, openSpot: open });
  // ---- heists together
  const crew: Crew = new Crew({
    scene: game.scene, friends, police, heist, missions: () => missions, touch: IS_TOUCH, inside: () => !!shops.inside, pos: () => (mode === "car" && car ? car.position : mode === "foot" ? player.pos : game.focus), health: () => player.health, riding: () => (mode === "guest" && guest ? guest.id : ""), onFoot: () => mode === "foot", hit: (k) => input.hit(k), held: () => input.key("KeyF") || input.btn(3),
    busy: () => (failKind ? "Not right now." : games.kind ? "Finish this game first." : missions.active ? "Finish your job first." : metro.riding || metro.walking || (player.underground && !shops.inside) ? "Come up from the metro first." : shops.inside ? "Go outside first." : mode === "foot" || mode === "car" || mode === "guest" || (mode === "craft" && craft!.groundSpeed < 12) ? "" : "Stop and get out first."),
    notify: (t, s) => hud.notify(t, s), big: (t, s) => hud.bigText(t, s), place: (x, z, yaw) => { guest = null; games.d.place(x, z, yaw, false); }, grip: () => { enterCool = Math.max(enterCool, 0.4); },
    fall: () => { if (mode !== "foot") { const g = mode === "car" && car ? car.exitPoint() : game.focus.clone(); if (car) { car.driven = false; car = null; } if (craft) { craft.driven = false; craft = null; } guest = null; toFoot(g.x, g.z); } player.knockDown(new THREE.Vector3(), 99); },
    up: (hp) => { const p = player.pos.clone(), under = player.underground; player.spawn(p.x, p.z, under ? shops.inside ? -149.95 : p.y : undefined); player.underground = under; player.health = hp; player.vel.set(0, 0, 0); },
  });
  crew.onChange = () => phone.refresh(); game.onFrame.push((dt) => { if (!title?.open) crew.update(dt); }); Object.assign(window as any, { crew });
  const phone: Phone = new Phone({
    crew: () => crew, games: () => games, friends, join: joinFriend,
    input, clock: () => game.sky.clock, hours: () => game.sky.hours, setHours: (h) => { hourWas = game.sky.hours = h; }, money: () => player.money, pay: (n) => { if (player.money < n) return false; player.money -= n; return true; }, earn: (n) => { player.money += n; },
    pos: () => game.focus, onFoot: () => mode === "foot" && !player.underground && !shops.inside && !failKind && player.state === "foot", notify: (t) => hud.notify(t), waypoint: (x, z) => hud.setWaypoint(x, z), map: () => { hud.openMap(true); game.paused = true; },
    go: (x, z) => { const T = terminal.spawn; if (Math.hypot(T.x - x, T.z - z) < 60) { toFoot(T.x, T.z, T.y); return; } const p = near(x, z); toFoot(p.x, p.z); }, photo: () => new Promise((ok) => game.afterRender.push(() => ok(game.renderer.domElement.toDataURL("image/jpeg", 0.92)))),
    missions: () => ({ list: () => MISSIONS.map((m) => ({ id: m.id, name: m.name, brief: m.brief, pay: m.pay, done: missions.done.has(m.id), open: missions.unlocked(m) })), active: () => !!missions.active || crew.joined, picked: () => missions.picked, pick: (id) => { missions.pick(id); }, quit: () => { if (crew.joined) crew.quit(); else { heist.expel(); missions.fail("You gave up"); }; } }),
    heal: () => { player.health = 100; }, stars: () => police.stars, clearStars: () => police.clear(),
    car: () => myCar(),
    jetski: () => { let w = null as { x: number; z: number } | null; const P = player.pos; for (let r = 0; !w && r <= 900; r += 60) for (let a = 0; a < 8 && !w; a++) w = waterSpot(P.x + Math.cos(a * 0.785) * r, P.z + Math.sin(a * 0.785) * r); if (!w) return false; addCraft("jetski", w.x, w.z, rig.yaw); hud.setWaypoint(w.x, w.z); return true; },
    fun: () => [{ n: "Football at the stadium", at: "Alfama v Marvila · 15:00 and 20:30", on: Football.minute(game.sky.hours) >= 0, x: STADIUM.x, z: STADIUM.z + 78 }, ...festas.list(game.sky.hours)],
    tsunami: () => { if (flood.on) flood.stop(); else flood.start(); return flood.on; },
    skydive: () => startDive(player.pos.x, player.pos.z),
  });
  function startDive(X: number, Z: number) { sky.start(new THREE.Vector3(X, player.pos.y + 1700, Z), new THREE.Vector3(Math.sin(player.facing) * 30, 0, Math.cos(player.facing) * 30), player.facing); player.setInVehicle(false); rig.setProfile(CAM.sky); mode = "sky"; camView = 0; hud.notify("Free fall · WASD to steer · <kbd>F</kbd> / <kbd>Space</kbd> opens the parachute", 5); }
  // falling: a drop you can walk off, a drop that hurts, a drop that kills
  player.onLand = (v) => { sfx.thud(player.pos.x, player.pos.z); if (v > 9) { player.hurt(Math.min(140, (v - 8) ** 1.7 * 2.1)); rig.shake = Math.max(rig.shake, Math.min(1.2, (v - 7) * 0.09)); } };
  const flood = new Flood({ peds, cars: () => [...cars, ...police.vehicles], player, foot: () => mode === "foot", dry: () => !!shops.inside || (player.underground && mode === "foot") || !!metro.riding, you: game.focus, notify: (h, s) => hud.notify(h, s), shake: (k) => { rig.shake = Math.max(rig.shake, k); },
    // the water reaches a car in traffic or at the kerb: it becomes a loose one, a few at a time
    sweep: (x, z, depth) => { const g = traffic.take(x, z, 60, (c) => depth(c.x, c.z) > 0.5); if (g) spawnCar({ ...g, v: 0 }); } });
  flood.wreck = new Wreckage({ game, fx, life, cars: () => [...cars, ...police.vehicles], flow: (x, z, o) => flood.flow(x, z, o), you: game.focus, notify: (h, s) => hud.notify(h, s), shake: (k) => { rig.shake = Math.max(rig.shake, k); }, tow: (at) => { for (let i = cars.length - 1; i >= 0; i--) { const c = cars[i], p = c.position, q = c.body.rotation(); if (c !== car && !missions.owns(c) && at(p.x, p.z) && (c.wrecked || 1 - 2 * (q.x * q.x + q.z * q.z) < 0.6 || p.y - heightAt(p.x, p.z) > 1.7)) { c.dispose(); cars.splice(i, 1); } } } });
  game.onFrame.push((dt) => {
    const h = game.sky.hours; if (h < hourWas - 12) swell.day++; hourWas = h;
    const f = swell.set ? { h: Math.min(4.4, swell.set), big: swell.set > 5 ? swell.set : 0 } : forecast(swell.day * 24 + h), ks = Math.min(1, dt * 0.3); sea.h += (f.h - sea.h) * ks; sea.big += (f.big - sea.big) * ks; if (sea.big < 0.05 && !f.big) sea.big = 0; sea.wind += (0.75 + weather.rain * 0.55 + Math.min(1, sea.big / 12) * 0.8 - sea.wind) * ks * 0.5; flood.update(dt, swell.day * 24 + h);
    const warn = Math.floor(swell.day * 24 + h); if (warn !== warned) { warned = warn; let top = 0; for (let i = 0; i < 8; i++) top = Math.max(top, storm(warn + i)); if (top > 5 && !stormOn) { stormOn = true; hud.notify(`📱 <b>Waves</b> · Storm swell on its way: up to <b>${Math.round(Math.min(20, top * 1.35))} m</b>`, 8); } else if (!top) stormOn = false; }
    phone.update(dt, player.person, mode === "foot");
  });
  sea.h = forecast(game.sky.hours).h;
  Object.assign(window as any, { timeCtl, wheel, phone, sea, swell, flood, tsunami, __storm: storm }); console.info('[boot] +', Math.round(performance.now() - t0), 'timeCtl');
  game.preFrame.push(() => {
    if (!hud.mapOpen) timeCtl.update();
    const w = wheel.update(!game.paused && mode === "foot" && !metro.riding && !metro.walking && !failKind && player.state !== "down" && !shops.inside);
    game.timeScale = w ? 0.25 : 1;
  });
  game.preFrame.push((dt) => {
    if (input.mapHit || (hud.mapOpen && input.pauseHit)) { hud.openMap(!hud.mapOpen); game.paused = hud.mapOpen; }
    if (input.hit("F1")) hud.toggleHelp();
    blips.length = 0;
    blips.push(...stationBlips);
    blips.push(terminalBlip, wonderBlip, stadiumBlip, ...funBlips);
    for (const b of trains.blips()) blips.push({ x: b.x, z: b.z, color: "#1f8a4c", label: "🚆", size: 0.75 });
    for (const c of crafts) if (c !== craft && c.crashed <= 0) blips.push(c.kind === "bike" ? { x: c.pos.x, z: c.pos.z, color: "#f0a030", shape: "square", size: 0.45 } : { x: c.pos.x, z: c.pos.z, color: c.kind === "boat" ? "#2fa3c8" : "#7a5cff", label: c.kind === "boat" ? "⛵" : "🚁", size: 0.7 });
    for (const j of jets) if (j !== jet && j.crashed <= 0) blips.push({ x: j.pos.x, z: j.pos.z, color: "#f08a24", shape: "plane", size: 0.8, yaw: j.heading });
    for (const b of air.blips()) {
      const col = b.cls === "heli" ? "#b98cff" : b.cls === "fighter" ? "#ff6a5a" : b.cls === "light" ? "#ffd75a" : b.cls === "bizjet" ? "#7fe0c8" : b.cls === "heavy" ? "#7fb4ff" : "#f2f2f2";
      blips.push({ x: b.x, z: b.z, color: col, shape: b.cls === "heli" ? "heli" : "plane", size: b.cls === "heavy" ? 0.95 : b.cls === "light" || b.cls === "heli" ? 0.6 : 0.75,
        yaw: b.yaw, trail: b.trail, tag: `${b.call}\n${Math.round(b.alt)} m · ${Math.round(b.kmh)} km/h` });
    }
    if (mode !== "tram") blips.push({ x: tram.pos.x, z: tram.pos.z, color: "#e0a800", shape: "tram", size: 0.8 });
    for (const c of cars) if (c !== car && !c.wrecked) blips.push({ x: c.position.x, z: c.position.z, color: "#6fa3ff", shape: "square", size: 0.6 });
    blips.push(...shopBlips, ...friends.blips()); { const b = missions.blip(); if (b) blips.push(b); }
    for (const b of [...police.blips(), ...crew.blips()]) blips.push({ x: b.x, z: b.z, color: Math.sin(performance.now() * 0.012) > 0 ? "#3a6bff" : "#ff3b3b", size: 0.7 });
    player.hurtT = Math.max(0, player.hurtT - dt);
    const vstats: VehicleStats | null = mode === "car" && car ? car.stats() : mode === "jet" && jet ? jet.stats() : mode === "tram" ? tram.stats() : mode === "craft" && craft ? craft.stats() : null;
    const head = mode === "car" && car ? car.heading : mode === "jet" && jet ? jet.heading : mode === "tram" ? tram.heading : mode === "craft" && craft ? craft.heading : player.root.rotation.y;
    const speed = mode === "car" && car ? car.speed : mode === "jet" && jet ? Math.min(60, jet.speed) : mode === "tram" ? tram.v : mode === "craft" && craft ? Math.min(60, craft.groundSpeed) : player.speed;
    hud.update(dt, {
      x: game.focus.x, z: game.focus.z, heading: head, camYaw: rig.yaw, speed, health: player.health, armour: player.armour,
      money: player.money, wanted: police.stars, searching: police.searching, hurt: player.hurtT, clock: game.sky.clock, district: player.underground && mode === "foot" ? "" : game.districtName(),
      vehicle: vstats, blips, driving: mode !== "foot",
    });
  });
  game.onFrame.push((dt) => {
    game.camOverride = null;
    for (const j of jets) {
      const jr = j.update(dt, j === jet ? input : null);
      if (jr === "hard" && j === jet) { player.hurt(35); rig.shake = 1.4; sfx.crash(28, j.pos.x, j.pos.z); hud.notify("The landing gear <b>collapsed</b>"); if (player.health <= 0) { jet.driven = false; jet = null; toFoot(j.pos.x + 6, j.pos.z); } }
      if (j.belly && j.onGround && j.speed > 6) for (let i = 0; i < 2; i++) fx.sparks(new THREE.Vector3(j.pos.x + (Math.random() - 0.5) * 2, j.pos.y + 0.1, j.pos.z + (Math.random() - 0.5) * 2), j.forward.x * j.speed * 0.4, j.forward.z * j.speed * 0.4);
      if (j === jet && !j.onGround) {
        const f = clampN((j.n - (j.spec.burner ? 4.2 : 3)) / 3); if (f > 0 && j.speed > 90) for (const s of [-1, 1]) for (let i = 0; i < 8; i++) { const q = new THREE.Vector3(j.wingTip * s, j.spec.burner ? 1.95 : j.length * 0.06, -j.length * 0.14).applyQuaternion(j.q).add(j.pos).addScaledVector(j.forward, -j.speed * dt * i / 8); fx.vapour(q.x, q.y, q.z, 0.22 * f, 0.4); }
        const low = j.speed < j.stallV * 1.08; rig.shake = Math.max(rig.shake, low ? 0.12 : 0, j.brake * 0.05 * Math.min(1, j.speed / 150), f * 0.06); if (low && (stallBeep -= dt) < 0) { stallBeep = 0.32; sfx.seeker(false); }
      }
      if (jr === "crash") {
        if (j === jet) { const v = j.velocity; jet.driven = false; jet = null; toFoot(j.pos.x, j.pos.z); player.health = 0; crashView = { p: j.pos.clone(), yaw: Math.atan2(v.x, v.z), t: 0, r: 16 + j.length * 0.8 }; }
      }
    }
    if (input.cameraHit && (mode === "jet" || mode === "car" || mode === "craft")) { camView = (camView + 1) % VIEWS.length; cine.set = false; hud.notify(`Camera: <b>${VIEWS[camView]}</b>`, 1.5); }
    missileCool -= dt;
    {
      const nose = mode === "jet" && jet && jet.spec.burner && !jet.onGround ? { pos: jet.pos, fwd: jet.forward.clone() } : null;
      const targets: Target[] = [];
      if (nose || missiles.list.length) {
        for (const pl of air.planes) if (pl.root.visible) targets.push({ ref: pl, pos: pl.p, hit: () => air.kill(pl) });
        for (const j of jets) if (j !== jet && j.crashed <= 0) targets.push({ ref: j, pos: j.pos, hit: () => { j.crash(); } });
        for (const c of crafts) if (c !== craft && c.crashed <= 0) targets.push({ ref: c, pos: c.pos, hit: () => { c.crash(); } });
        if (police.heli) { const h = police.heli; targets.push({ ref: h, pos: h.pos, hit: () => { h.crash(); } }); }
        for (const c of [...cars, ...police.vehicles]) if (c !== car && !c.wrecked) targets.push({ ref: c, pos: c.position, hit: () => c.wreck() });
        for (const t of traffic.cars) if (t.alive) targets.push({ ref: t, pos: new THREE.Vector3(t.x, t.y + 1, t.z), hit: () => { const g = traffic.take(t.x, t.z, 1); if (g) spawnCar({ ...g, v: 0 }).wreck(); } });
      }
      lockable = targets; missiles.update(dt, nose, targets, game.camera);
    }
    // the tram stops for whatever is in front of it (unless you're driving it)
    fwd.set(Math.sin(tram.heading), 0, Math.cos(tram.heading)).multiplyScalar(8).add(tram.pos);
    const near3 = (x: number, z: number) => Math.hypot(x - fwd.x, z - fwd.z) < 3.4;
    const blocked = (mode === "foot" && near3(player.pos.x, player.pos.z)) || (car !== null && near3(car.position.x, car.position.z))
      || peds.points.some((p) => near3(p.x, p.z)) || traffic.cars.some((c) => c.alive && near3(c.x, c.z));
    tram.update(dt, mode === "tram" && tram.driving ? input : null, blocked && !(mode === "tram" && tram.driving));
    for (const c of cars) c.update(dt, c === car ? input : null);
    craftCam.x = game.focus.x; craftCam.z = game.focus.z;
    wakeTrail(dt, mode === "craft" && craft?.kind === "boat" && craft.groundSpeed > 3 && !craft.flying ? craft.pos : mode === "surf" && surf.speed > 3 ? surf.pos : null, mode === "surf" ? 0.45 : craft ? craft.spec.box[0] * 1.2 : 1);
    for (const c of crafts) {
      const r = c.update(dt, c === craft ? input : null);
      if (r === "crash") {
        if (c === craft) { crashView = { p: c.pos.clone(), yaw: c.heading, t: 0, r: 20 }; craft = null; c.driven = false; toFoot(c.pos.x, c.pos.z); player.health = 0; }
      } else if (r === "eject" && c === craft) {
        craft = null; c.driven = false;
        const fx_ = Math.sin(c.heading), fz_ = Math.cos(c.heading);
        toFoot(c.pos.x - fx_ * 0.5, c.pos.z - fz_ * 0.5);
        const v = c.impact; player.knockDown(new THREE.Vector3(fx_ * v * 0.35, 3 + v * 0.13, fz_ * v * 0.35), 2.2 + v * 0.03); player.hurt(Math.min(130, 8 + Math.max(0, v - 9) ** 1.35)); rig.shake = 0.5 + v * 0.03; sfx.crash(v, c.pos.x, c.pos.z); fx.sparks(c.pos.clone().setY(c.pos.y + 0.4), -fx_ * 3, -fz_ * 3); fx.sparks(c.pos.clone().setY(c.pos.y + 0.6), -fx_ * 2, -fz_ * 2);
      }
    }
    traffic.blockers.length = 0;
    { const h = tram.heading ?? 0; traffic.blockers.push({ x: tram.pos.x, z: tram.pos.z, vx: 0, vz: 0, yaw: h, hw: 1.2, hl: 4.5, kind: "tram" }); }
    for (const c of [...cars, ...police.vehicles]) {
      if (Math.abs(c.position.x - game.focus.x) > 330 || Math.abs(c.position.z - game.focus.z) > 330) continue;
      const v = c.body.linvel();
      traffic.blockers.push({ x: c.position.x, z: c.position.z, vx: v.x, vz: v.z, yaw: c.heading, hw: c.size.x / 2, hl: c.size.z / 2, kind: c === car && mode === "car" ? "you" : "car", siren: c.sirenOn });
    }
    for (const f of friends.list.values()) if (Math.abs(f.pos.x - game.focus.x) < 330 && Math.abs(f.pos.z - game.focus.z) < 330 && f.mode !== "guest") traffic.blockers.push({ x: f.pos.x, z: f.pos.z, vx: f.vel.x, vz: f.vel.z, yaw: f.yaw, hw: f.veh ? f.veh.size.x / 2 : 0.35, hl: f.veh ? f.veh.size.z / 2 : 0.35, kind: f.veh ? "car" : "foot" });
    if (mode === "foot" && !player.underground) traffic.blockers.push({ x: player.pos.x, z: player.pos.z, vx: player.vel?.x ?? 0, vz: player.vel?.z ?? 0, yaw: 0, hw: 0.35, hl: 0.35, kind: "foot" });
    updateDrivers(dt);
    { // everything hard that bodies can hit, and who is in the way of whom
      solids.length = 0; const F = game.focus, near = (x: number, z: number) => Math.abs(x - F.x) < 75 && Math.abs(z - F.z) < 75, low = (y: number) => Math.abs(y - F.y) < 40;
      const mePed = mode === "foot" && !player.underground && !shops.inside && player.state !== "climb" && player.health > 0;
      const strike = (x: number, y: number, z: number, yaw: number, hw: number, hl: number, vx: number, vz: number, mine: boolean) => { // a moving car against anybody standing
        const v = Math.hypot(vx, vz); const s = Math.sin(yaw), k = Math.cos(yaw), touch = (px: number, pz: number) => { const dx = px - x, dz = pz - z; return Math.abs(dx * s + dz * k) < hl + 0.28 && Math.abs(dx * k - dz * s) < hw + 0.2; };
        if (v < 2.6 && mePed && !player.rag && player.pos.y < y + 0.7 && player.pos.y > y - 1.2) { // landed or got up inside its box: out by the nearest side, not leaning through the metal
          const dx = player.pos.x - x, dz = player.pos.z - z, f = dx * s + dz * k, q = dx * k - dz * s, of = hl - 0.12 - Math.abs(f), oq = hw - 0.12 - Math.abs(q);
          if (of > 0 && oq > 0) { const e = oq < of + 0.6 ? [k * (q < 0 ? -1 : 1), -s * (q < 0 ? -1 : 1)] : [s * (f < 0 ? -1 : 1), k * (f < 0 ? -1 : 1)]; player.shove.x = vx + e[0] * 4; player.shove.z = vz + e[1] * 4; player.freed = 0.25; return; }
        }
        if (v < 0.15) return; if (v < 2.6) { if (mePed && !player.rag && Math.abs(player.pos.y - y) < 1.6 && touch(player.pos.x, player.pos.z)) { player.shove.x = vx * 1.25; player.shove.z = vz * 1.25; } return; }
        if (!mine && peds.points.some((p) => touch(p.x, p.z))) peds.hit(new THREE.Vector3(x, y, z), 8, 0, false, { x: vx, y: 0, z: vz }, touch);
        if (mePed && !player.rag && Math.abs(player.pos.y - y) < 2 && touch(player.pos.x, player.pos.z)) { player.knockDown(new THREE.Vector3(vx * 0.3, 0.4, vz * 0.3), 1.6 + v * 0.06); player.hurt(Math.min(120, Math.max(3, (v - 3) * 5.5))); sfx.thud(x, z); rig.shake = Math.max(rig.shake, Math.min(1, v * 0.05)); }
      };
      for (const c of [...cars, ...police.vehicles]) {
        const p = c.body.translation(); if (!near(p.x, p.z) || !low(p.y)) continue; const v = c.body.linvel(), m = c.spec.mass, up = !c.upsideDown, h = c.size.y, big = !!c.spec.heavy || h > 2;
        solids.push({ x: p.x, y: up ? p.y : p.y - h * 0.85, z: p.z, yaw: c.heading, hw: c.size.x / 2 * 0.95, hl: c.size.z / 2, hood: big ? h : h * 0.62, roof: h, vx: v.x, vy: v.y, vz: v.z, hitBy: (nx, nz, dv) => { const i = Math.min(3, dv) * 9; if (m < 4000) c.body.applyImpulse({ x: -nx * i, y: 0, z: -nz * i }, true); } });
        if (c !== car || mode !== "car") strike(p.x, p.y, p.z, c.heading, c.size.x / 2, c.size.z / 2, v.x, v.z, false);
        // a loose or police car that runs into traffic knocks it loose too
        if (c !== car && Math.hypot(v.x, v.z) > 2.5) { const g = traffic.touching(p.x, p.z, c.heading, c.size.x / 2, c.size.z / 2, v.x, v.z, dt * 2); if (g) bumped.set(spawnCar(g), { t: 1.6 + Math.random() * 1.8, worst: 0 }); }
      }
      for (const c of traffic.cars) if (c.alive && near(c.x, c.z) && low(c.y)) { const s = Math.sin(c.yaw) * c.v, k = Math.cos(c.yaw) * c.v, h = c.half.y * 2; solids.push({ x: c.x, y: c.y, z: c.z, yaw: c.yaw, hw: c.half.x * 0.95, hl: c.half.z, hood: c.heavy || c.bike ? h : h * 0.62, roof: h, vx: s, vy: 0, vz: k }); if (!c.still) strike(c.x, c.y, c.z, c.yaw, c.half.x, c.half.z, s, k, false); }
    }

    if (mode === "jet" && jet) {
      metro.update(dt, input, player, rig, ensure, false);
      if (input.enterHit && jet.canExit) {
        const r = jet.heading + Math.PI / 2, off = 4 + jet.length * 0.3, x = jet.pos.x + Math.sin(r) * off, z = jet.pos.z + Math.cos(r) * off;
        jet.driven = false; jet = null; toFoot(x, z);
      } else if (input.enterHit && !jet.onGround) {
        // bail out: the plane flies on without you (and soon comes down), you fall clear of it
        const v = jet.forward.multiplyScalar(jet.speed * 0.6), side = new THREE.Vector3(Math.cos(jet.heading), 0, -Math.sin(jet.heading));
        const p = jet.pos.clone().addScaledVector(side, 3 + (jet.spec.twin ?? 0) / 2 + jet.length * 0.15).add(new THREE.Vector3(0, -2, 0));
        sky.start(p, v, jet.heading);
        jet.driven = false; jet = null;
        player.setInVehicle(false); rig.setProfile(CAM.sky); mode = "sky"; camView = 0;
        hud.notify("Free fall · WASD to steer · <kbd>F</kbd> / <kbd>Space</kbd> opens the parachute", 5);
      } else {
        game.focus.copy(jet.pos);
        rig.update(dt, input, jet.pos, jet.heading, jet.speed, jet.roll, jet.pitch);
        const fighter = jet.spec.burner;
        if (fighter && input.hit("KeyX")) missiles.cycle({ pos: jet.pos, fwd: jet.forward.clone() }, lockable);
        if (fighter && (input.hit("KeyR") || input.fireHit) && missileCool <= 0) {
          const f = jet.forward, up = new THREE.Vector3(0, 1, 0).applyQuaternion(jet.q);
          const away = missiles.fire(jet.pos.clone().addScaledVector(up, -1.2).addScaledVector(f, jet.length * 0.1), f.clone(), jet.speed);
          missileCool = 0.6; if (away) sfx.explosion(jet.pos.x, jet.pos.z);
        }
        metro.setPrompt(jet.canExit ? "<kbd>F</kbd> Exit" : jet.onGround ? "" : `<kbd>F</kbd> Bail out${fighter ? ` · <kbd>R</kbd> missile (${missiles.ammo}) · <kbd>X</kbd> next target` : ""} · <kbd>Space</kbd> air brake · <kbd>V</kbd> flaps${jet.flaps ? ` ${jet.flaps}` : ""} · <kbd>G</kbd> gear · <kbd>C</kbd> camera`);
        if (camView) game.camOverride = viewCam(jet.pos, jet.forward.clone(), new THREE.Vector3(0, 1, 0).applyQuaternion(jet.q), jet.length + (jet.spec.twin ?? 0), jet.speed);
      }
    } else if (mode === "sky") {
      const r = sky.update(dt, input, rig.yaw), sp = sky.pos;
      if (sky.agl < 200) ensure(sp.x, sp.z);
      if (!r) sky.place(player, dt);
      game.focus.copy(sp);
      rig.update(dt, input, sp, sky.heading, Math.hypot(sky.vel.x, sky.vel.z));
      metro.setPrompt(`Altitude <b>${Math.round(sky.agl)} m</b> · ${sky.open ? "A/D steer · W faster · S slower" : "<kbd>F</kbd> open the parachute"}`);
      if (r) {
        toFoot(sp.x, sp.z);
        if (r === "dead") { player.health = 0; } else hud.notify("Nice landing");
      }
    } else if (mode === "car" && car) {
      metro.update(dt, input, player, rig, ensure, false);
      const cp = car.position;
      ensure(cp.x, cp.z);
      if (input.enterHit && car.speed < 7) {
        const e = car.exitPoint(); car.driven = false; car = null; toFoot(e.x, e.z);
      } else {
        game.focus.copy(cp);
        rig.update(dt, input, cp, car.heading, car.speed, car.roll * 0.3);
        if (camView) game.camOverride = groundCam(cp, car.heading, 4.6, car.speed);
        // stuck on its roof: put it back on its wheels
        flipT = car.upsideDown && car.speed < 2 ? flipT + dt : 0;
        if (flipT > 2.5) { car.rightUp(); flipT = 0; }
        // ramming traffic knocks those cars loose as real physics bodies
        {
          const lv = car.body.linvel();
          const hitCar = traffic.touching(cp.x, cp.z, car.heading, car.size.x / 2, car.size.z / 2, lv.x, lv.z, dt * 2);
          // it becomes a real car with the speed it had, and the physics settles the crash between the two
          if (hitCar) { const other = spawnCar(hitCar); bumped.set(other, { t: 1.6 + Math.random() * 1.8, worst: 0 }); rig.shake = Math.min(1, car.speed / 30); }
          // only people the car's body actually touches: its footprint, not a circle around it
          const hd = car.heading, fx = Math.sin(hd), fz = Math.cos(hd), hl = car.size.z / 2 + 0.3, hwd = car.size.x / 2 + 0.15;
          const touch = (x: number, z: number) => { const dx = x - cp.x, dz = z - cp.z; return Math.abs(dx * fx + dz * fz) < hl && Math.abs(dx * fz - dz * fx) < hwd; };
          if (car.speed > 3 && peds.points.some((p) => touch(p.x, p.z))) peds.hit(cp, 8, 0, true, lv, touch);
        }
        metro.setPrompt([car.speed < 7 ? "<kbd>F</kbd> Exit" : "", car.spec.siren ? "<kbd>H</kbd> Siren" : "<kbd>H</kbd> Horn"].filter(Boolean).join(" · "));
        if (car.spec.siren && input.hit("KeyH")) car.sirenOn = !car.sirenOn;
        else if (!car.spec.siren && input.hit("KeyH")) { sfx.horn(); honks++; }
      }
    } else if (mode === "guest") { // riding along in a friend's car
      const f = guest, ok = f && friends.list.get(f.id) === f && f.veh; if (f) { game.focus.copy(f.pos); ensure(f.pos.x, f.pos.z); }
      if (!f || !ok || input.enterHit) { const g = game.focus.clone(), a = (f?.yaw ?? 0) - Math.PI / 2, hi = g.y > Math.max(0, hm.heightAt(g.x, g.z)) + 25; guest = null; if (hi) { sky.start(g.clone().setY(g.y - 3), new THREE.Vector3(Math.sin(a) * 10, 0, Math.cos(a) * 10), a); player.setInVehicle(false); rig.setProfile(CAM.sky); mode = "sky"; camView = 0; } else { const v = f?.v ?? 0; toFoot(g.x + Math.sin(a) * 2, g.z + Math.cos(a) * 2); if (v > 8) player.knockDown(new THREE.Vector3(Math.sin(a) * v * 0.3, 3, Math.cos(a) * v * 0.3), 1.6); } }
      else { rig.update(dt, input, f.pos, f.yaw, f.v); metro.setPrompt(`Riding with <b>${f.name}</b> · <kbd>F</kbd> Get out`); }
    } else if (mode === "surf") {
      surf.update(dt, input, player); const p = surf.pos; ensure(p.x, p.z); game.focus.copy(p);
      rig.update(dt, input, p, surf.yaw, Math.max(surf.speed, 2));
      if (input.enterHit && surf.canLeave) { const e = surf.leave(); toFoot(e.x, e.z); }
      metro.setPrompt(surf.up ? `<b>${Math.round(surf.ride)} m</b> · A/D turn · W pump · S stall · <kbd>Space</kbd> lie down` : surf.down > 0 ? "Wipeout!" : `W paddle · Shift hard · ${surf.can ? "<kbd>Space</kbd> <b>STAND UP</b>" : "point at the beach and catch a wave"}${surf.canLeave ? " · <kbd>F</kbd> beach" : ""}`);
    } else if (mode === "craft" && craft) {
      metro.update(dt, input, player, rig, ensure, false);
      const cp = craft.pos;
      ensure(cp.x, cp.z);
      if (input.enterHit && craft.canExit) {
        const e = craft.exitPoint(), k = craft.kind, v = craft.groundSpeed, h = craft.heading; craft.driven = false; craft = null;
        toFoot(e.x, e.z, k === "heli" ? e.y + 0.1 : undefined);
        // jumping off a moving bike: tumble along the road
        if (k === "bike" && v > 8) { player.knockDown(new THREE.Vector3(Math.sin(h) * v * 0.4, 3, Math.cos(h) * v * 0.4), 1.6); player.hurt(Math.min(30, v * 0.6)); }
      } else {
        game.focus.copy(cp);
        rig.update(dt, input, cp, craft.heading, craft.groundSpeed, craft.kind === "bike" ? craft.roll : craft.roll * 0.3);
        if (camView) game.camOverride = groundCam(cp, craft.heading, craft.spec.length, craft.groundSpeed);
        if (craft.spec.ski) {
          const q = craft.quat(skiQ), hard = craft.flying ? 0.7 : craft.slam;
          player.stunt(dt, "ski", skiP.set(0, -0.04, -0.34).applyQuaternion(q).add(cp), q, craft.steer, hard);
        }
        if (craft.kind === "bike") {
          // the rider stays on the bike
          const q = skiQ.setFromEuler(new THREE.Euler(craft.pitch, craft.heading, craft.roll, "YXZ"));
          player.stunt(dt, "moto", skiP.set(0, 0, 0).applyQuaternion(q).add(cp), q, craft.roll * 1.1, Math.min(1, craft.groundSpeed / 40));
          if (craft.groundSpeed > 5 && peds.points.some((p) => Math.hypot(p.x - cp.x, p.z - cp.z) < 1.1)) peds.hit(cp, 1.1, 0, true, { x: Math.sin(craft.heading) * craft.groundSpeed, y: 0, z: Math.cos(craft.heading) * craft.groundSpeed });
        }
        metro.setPrompt(craft.canExit ? "<kbd>F</kbd> Exit" : "");
      }
    } else if (mode === "ride") {
      // on the roller coaster: the camera rides the front car; get off when it's back at the platform
      const co = wonder.coaster, st = co.seat(rideP);
      ensure(rideP.x, rideP.z);
      if (input.enterHit && co.boarding()) { co.riding = false; toFoot(co.station.x, co.station.z); }
      else {
        game.focus.copy(rideP);
        rig.update(dt, input, rideP, st.heading, st.speed);
        metro.setPrompt(co.boarding() ? "<kbd>F</kbd> Get off" : "");
      }
    } else if (mode === "tram") {
      metro.update(dt, input, player, rig, ensure, false);
      ensure(tram.pos.x, tram.pos.z);
      if (input.hit("KeyG") && !tram.driving) { tram.driving = true; peds.hit(tram.pos, 0.1); hud.notify("You hijacked <b>tram 28</b>"); }
      if (input.enterHit && (tram.driving ? tram.v < 3 : tram.stopped)) {
        const d = tram.doorPoint(); tram.driving = false; toFoot(d.x, d.z);
      } else {
        game.focus.copy(tram.pos);
        rig.update(dt, input, tram.pos, tram.heading, tram.v);
        metro.setPrompt(tram.driving ? (tram.v < 3 ? "<kbd>F</kbd> Exit" : "") : "<kbd>G</kbd> Take the controls · <kbd>F</kbd> Get off");
      }
    }
    enterCool -= dt;
    const canEnter = input.enterHit && enterCool <= 0 && !trains.active && !flights.active;
    if (mode === "foot") {
      // what's within reach? jets, loose cars, traffic, the tram
      const pp = player.pos;
      let nearJet: Jet | null = null, nearCar: Car | null = null;
      if (!player.underground && !metro.riding && !metro.walking && !failKind) {
        for (const j of jets) if (j.crashed <= 0 && j.pos.distanceTo(pp) < Math.max(11, j.length * 0.45)) nearJet = j;
        for (const c of cars) if (!c.wrecked && c.position.distanceTo(pp) < 3.6) nearCar = c;
      }
      const trafficNear = !failKind && !player.underground && !metro.riding && !metro.walking && !nearJet && !nearCar && traffic.cars.some((c) => c.alive && Math.hypot(c.x - pp.x, c.z - pp.z) < 4.2);
      const co = wonder.coaster;
      const coasterNear = !failKind && !player.underground && Math.hypot(co.station.x - pp.x, co.station.z - pp.z) < 4;
      const tramNear = !failKind && !player.underground && !metro.riding && !metro.walking && tram.stopped && Math.hypot(tram.pos.x - pp.x, tram.pos.z - pp.z) < 6;
      let nearCraft: Craft | null = null;
      if (!player.underground && !metro.riding && !metro.walking && !failKind && !nearJet && !nearCar) {
        let bd = Infinity;
        for (const c of crafts) {
          if (c.crashed > 0) continue;
          const reach = c.kind === "bike" ? 2.4 : c.kind === "boat" ? c.spec.box[2] + 3 : 6.5;
          const d = Math.hypot(c.pos.x - pp.x, c.pos.z - pp.z);
          if (d < reach && d < bd && Math.abs(c.pos.y - pp.y) < 3.5) { bd = d; nearCraft = c; }
        }
      }
      const platform = !failKind && !player.underground && !metro.riding && !metro.walking && !trains.active ? trains.at(pp.x, pp.z) : null;
      if (!platform && trains.menuOpen) trains.closeMenu();
      const cabin = !failKind && !flights.active && flights.inCabin(pp.x, pp.z, pp.y);
      const desk = !failKind && !flights.active && !cabin ? flights.deskAt(pp.x, pp.z) : null;
      if (!cabin && !desk && flights.menuOpen) flights.closeMenu();
      if (cabin && !cabinWas) flights.openMenu("lisbon", player.money); // step aboard: where to?
      cabinWas = cabin;
      const anything = !!nearJet || !!nearCar || trafficNear || tramNear || !!nearCraft || !!platform || cabin || !!desk;
      const riding = metro.update(dt, input, player, rig, ensure, !anything && !festas.busy);
      const fun = festas.busy || (!player.underground && !metro.riding && !metro.walking) ? festas.update(dt, game.sky.hours, game.focus, game.sky.night, input, !failKind && !anything && !shops.inside, canEnter) : null; funTick = true; if (failKind && festas.busy) festas.quit();
      const gateMsg = failKind || player.underground || metro.riding || metro.walking ? null : airfield.update(dt, pp, canEnter, game.focus); airTick = true;
      const board = !failKind && !nearJet && !nearCraft && !nearCar && !player.underground ? surf.near(pp.x, pp.z) : null;
      const lift = !failKind && !player.underground && !metro.riding && !metro.walking ? friends.lift(pp.x, pp.z) : null, pet = !anything && !board && !failKind && !player.underground ? animals.near(pp.x, pp.z) : null;
      if (gateMsg !== null) metro.setPrompt(gateMsg);
      else if (fun !== null) metro.setPrompt(fun);
      else if (lift) {
        metro.setPrompt(`<kbd>F</kbd> Ride with <b>${lift.name}</b>`); if (canEnter) { guest = lift; player.setInVehicle(true); rig.setProfile(lift.veh!.t === "car" ? CAM.car : CAM.heli); mode = "guest"; camView = 0; }
      }
      else if (board) {
        metro.setPrompt("<kbd>F</kbd> Take the board and go surfing");
        if (canEnter) { player.setInVehicle(true); surf.take(board); rig.setProfile(CAM.surf); rig.yaw = surf.yaw + Math.PI; mode = "surf"; camView = 0; }
      } else if (nearJet) {
        metro.setPrompt(`<kbd>F</kbd> Fly the ${nearJet.name.toLowerCase()} · Shift throttle · W/S pitch · A/D roll`);
        if (canEnter) { jet = nearJet; jet.driven = true; player.setInVehicle(true); rig.setProfile({ ...CAM.plane, dist: Math.max(CAM.plane.dist, jet.length * 0.75 + (jet.spec.twin ?? 0) * 0.6), height: Math.max(CAM.plane.height, jet.length * 0.14) }); mode = "jet"; }
      } else if (nearCraft) {
        const k = nearCraft.kind;
        metro.setPrompt(`<kbd>F</kbd> ${k === "heli" ? "Fly" : k === "boat" && !nearCraft.spec.ski ? "Drive" : "Ride"} the ${nearCraft.name}${k === "heli" ? " · Shift/Ctrl up/down · W/S fly · A/D turn · Q/E strafe" : ""}`);
        if (canEnter) { craft = nearCraft; craft.driven = true; player.setInVehicle(true); rig.setProfile(craft.spec.ski ? CAM.ski : CAM[k]); mode = "craft"; }
      } else if (nearCar) {
        metro.setPrompt(`<kbd>F</kbd> Drive the ${nearCar.spec.name}`);
        if (canEnter) { car = nearCar; car.driven = true; player.setInVehicle(true); rig.setProfile(CAM.car); mode = "car"; }
      } else if (trafficNear) {
        metro.setPrompt("<kbd>F</kbd> Steal this car");
        if (canEnter) {
          const t = traffic.take(pp.x, pp.z, 4.2);
          if (t) { car = spawnCar({ ...t, v: 0 }); car.driven = true; player.setInVehicle(true); rig.setProfile(CAM.car); mode = "car"; { const e = car.exitPoint(); peds.emerge(e.x, e.z, car.heading, "thrown", car.position); } peds.hit(pp, 0.1); hud.notify(`Stole a <b>${car.spec.name}</b>`); police.crime("carjack", pp.x, pp.z); }
        }
      } else if (coasterNear) {
        metro.setPrompt(co.boarding() ? "<kbd>F</kbd> Ride the roller coaster" : "The train is out: wait for it to come back");
        if (canEnter && co.boarding()) { co.riding = true; player.setInVehicle(true); rig.setProfile(CAM.coaster); mode = "ride"; hud.notify("Hands up on the drops!"); }
      } else if (tramNear) {
        metro.setPrompt("<kbd>F</kbd> Ride tram 28");
        if (canEnter) { player.setInVehicle(true); rig.setProfile(CAM.tram); mode = "tram"; }      } else if (platform) {
        metro.setPrompt(trains.menuOpen ? "Pick a destination · <kbd>F</kbd> close" : `<kbd>F</kbd> Trains · ${platform.name}`);
        if (canEnter) { if (trains.menuOpen) trains.closeMenu(); else trains.openMenu(platform, player.money); }
      } else if (cabin || desk) {
        metro.setPrompt(flights.menuOpen ? "Where to? · <kbd>F</kbd> close" : "<kbd>F</kbd> Flights · Madeira · Azores · Lisbon");
        if (canEnter) { if (flights.menuOpen) flights.closeMenu(); else flights.openMenu(cabin ? "lisbon" : desk!.key, player.money); }
      }
      if (pet && gateMsg === null && !lift && !riding && !coasterNear) { metro.setPrompt(`<kbd>F</kbd> Pet the ${pet.name}`); if (canEnter) pet.pet(); }
      // B: a motorbike in front of you
      if (input.hit("KeyB") && !player.underground && !metro.riding && !metro.walking) {
        const yaw = rig.yaw + Math.PI, x = player.pos.x + Math.sin(yaw) * 3, z = player.pos.z + Math.cos(yaw) * 3;
        ensure(x, z);
        const old = crafts.filter((c) => c.kind === "bike" && c !== craft && c.pos.distanceTo(player.pos) > 150);
        if (old.length) { old[0].dispose(game.scene); crafts.splice(crafts.indexOf(old[0]), 1); }
        addCraft("motorbike", x, z, yaw);
        hud.notify("<b>Motorbike</b> delivered · <kbd>F</kbd> to ride");
      }
      if (input.hit("KeyN")) spawnMenu.toggle();
      // V: spawn the Faísca GT sports car in front of you
      if (input.hit("KeyV") && !player.underground && !metro.riding && !metro.walking && !spawning) {
        spawning = true;
        load("coupe").catch(() => null).then(() => {
          spawning = false;
          const yaw = rig.yaw + Math.PI, d = 6;
          const x = player.pos.x + Math.sin(yaw) * d, z = player.pos.z + Math.cos(yaw) * d;
          ensure(x, z);
          const c = new Car(game.scene, "coupe", x, hm.heightAt(x, z) + 0.8, z, yaw + Math.PI / 2);
          cars.push(c);
          hud.notify("<b>Faísca GT</b> delivered · <kbd>F</kbd> to drive");
        });
      }
      if (mode === "foot") {
        if (flights.active) {
          const sp = flights.update(dt);
          if (sp) player.puppet(sp.x, sp.y, sp.z, player.facing, dt, 0);
          player.root.visible = !flights.active;
          document.body.classList.toggle("cutscene", flights.active);
          metro.setPrompt("");
          if (sp?.done) { player.spawn(sp.x, sp.z, sp.y); cabinWas = true; hud.notify(`Welcome · <b>${flights.destName}</b>`); }
          game.focus.copy(player.pos);
          game.camOverride = flights.cam;
        } else if (trains.active) {
          const sp = trains.update(dt);
          if (sp) player.puppet(sp.x, sp.y, sp.z, sp.facing, dt, 0);
          player.root.visible = !trains.active;
          document.body.classList.toggle("cutscene", trains.active);
          metro.setPrompt("");
          if (!trains.active && sp) { player.spawn(sp.x, sp.z, sp.y); player.facing = sp.facing; rig.yaw = sp.facing + Math.PI; hud.notify(`Welcome to <b>${trains.stations.find((t) => Math.hypot(t.px - sp.x, t.pz - sp.z) < 5)?.name ?? ""}</b>`); }
          game.focus.copy(player.pos);
          game.camOverride = trains.cam;
        } else if (metro.walking) {
          game.focus.copy(player.pos);
          rig.update(dt, input, player.pos, null, 2);
        } else if (riding) {
          game.focus.copy(metro.ridePos);
          metro.camera(dt, input, rig);
        } else {
          if (festas.busy !== "fish") player.update(dt, failKind || festas.busy ? null : input, rig.yaw);
          game.focus.copy(player.pos);
          rig.update(dt, input, player.pos, null, player.speed);
        }
      }
    }
    // ---- combat, police, wrecks, shops
    const onFoot = mode === "foot" && !metro.riding && !metro.walking && !player.underground && !failKind;
    combat.update(dt, input, game.camera, onFoot && player.state !== "down" && !wheel.open);
    combat.visible(mode === "foot" && !failKind);
    rig.aimTarget = onFoot && combat.aiming ? 1 : 0;
    police.update(dt, rig.yaw, game.focus, mode === "car" ? car : null);
    for (const c of [...cars, ...police.vehicles]) {
      if (c.wrecked && !exploded.has(c)) { const t = (burning.get(c) ?? 4) - dt; burning.set(c, t); fx.burn(c.position, dt); if (t <= 0) { exploded.add(c); explode(c); burning.set(c, 12); } }
      else if (exploded.has(c) && (burning.get(c) ?? 0) > 0) { burning.set(c, burning.get(c)! - dt); fx.burn(c.position, dt); }
    }
    fx.update(dt);
    if (!airTick) { airfield.update(dt, null, false, game.focus); if (mode === "jet" || mode === "craft") airfield.cleared = true; else if (mode === "car" && car && !airfield.cleared && airside(car.position.x, car.position.z) && police.stars < 2) { police.heat = 2.05; sfx.star(); hud.notify("🚨 <b>Restricted area!</b> No cars on the airfield", 5); } } airTick = false;
    game.sky.inside += (indoors(game.camera.position) - game.sky.inside) * Math.min(1, dt * 3);
    terminal.crowd.update(dt, game.focus.x, game.focus.z);
    wonder.update(dt, game.focus.x, game.focus.z);
    if (!funTick) { if (festas.busy) festas.quit(); festas.update(dt, game.sky.hours, game.focus, game.sky.night, input, false, false); } funTick = false;
    { const V = mode === "car" && car ? car : null, v = V?.body.linvel(); football.update(dt, game.sky.hours, game.focus, game.sky.night, mode === "foot" && !player.underground && !shops.inside, V && v ? { x: V.position.x, z: V.position.z, vx: v.x, vz: v.z, r: Math.hypot(v.x, v.z) > 2 ? 1.9 : 0 } : null); }
    setListener(game.focus.x, game.focus.z, rig.yaw + Math.PI);
    { // the weather and everything that feels it
      const below = !!shops.inside || (player.underground && mode === "foot") || !!metro.riding, W = weather; rainfall.update(dt, swell.day * 24 + game.sky.hours, game.camera, game.focus, below || game.sky.inside > 0.5, game.sky.night, game.focus.y);
      game.sky.rain = below ? 0 : W.rain; game.sky.flash = W.flash; wetness.value = W.wet; pour.value.set(W.rain, (pour.value.y + dt) % 1000); road.grip = 1 - 0.22 * W.rain; peds.rain = W.rain;
      voices.update(dt, game.focus, mode === "foot" && !shops.inside, W.rain, police.cops, mode === "foot" ? police.stars : 0);
      animals.update(dt, game.focus, { x: game.focus.x, z: game.focus.z, v: mode === "foot" ? player.speed : mode === "car" && car ? car.speed : mode === "craft" && craft ? craft.groundSpeed : 0, car: mode === "car" || mode === "craft" }, peds, W.rain, !below);
    }
    // ---- sound: the engine you're driving, your siren, tyres, the city and the parks around you
    {
      const drive = mode === "car" && car && !car.wrecked ? car : null;
      const sp = drive ? Math.abs(drive.speed) : mode === "craft" && craft && craft.spec.kind !== "heli" ? Math.min(40, craft.groundSpeed) : -1;
      snd.engine.set(sp >= 0 ? 0.32 : 0, 0.75 + Math.min(1.3, sp / 28) + (input.throttle > 0 ? 0.08 : 0));
      snd.rotor.set(mode === "craft" && craft && craft.spec.kind === "heli" ? 0.55 : 0, 1);
      snd.siren.set(drive && drive.sirenOn ? 0.3 : 0);
      snd.skidT -= dt;
      if (drive && input.handbrake && Math.abs(drive.speed) > 9 && snd.skidT <= 0) { sfx.screech(); snd.skidT = 1.1; }
      const fx0 = game.focus.x, fz0 = game.focus.z, gk = groundAt(fx0, fz0), hr = game.sky.hours, day = hr > 6 && hr < 20.5;
      const green = gk === G.Park || gk === G.Forest || gk === G.Cemetery;
      snd.birdsV += ((green && day && !player.underground ? 0.3 : 0) - snd.birdsV) * Math.min(1, dt * 0.8);
      snd.cityV += ((player.underground || shops.inside ? 0.04 : green ? 0.06 : day ? 0.16 : 0.09) - snd.cityV) * Math.min(1, dt * 0.8);
      { const b = life.posts.find((q) => q.act === "play" && q.busy); snd.busker.set(b && !player.underground ? 0.5 : 0, 1, b?.x ?? 0, b?.z ?? 0); }
      snd.birds.set(snd.birdsV); snd.city.set(snd.cityV);
    }
    shops.update(dt, game.focus.x, game.focus.z, mode === "foot" && !metro.riding && !metro.walking && !failKind, (c) => input.hit(c));
    police.hidden = !!shops.inside;
    if (player.health <= 0 && !failKind) fail("dead");
    updateFail(dt);
    const avoid = mode === "jet" && jet ? jet.pos : mode === "car" && car ? car.position : player.pos;
    setView(game.camera); traffic.update(dt, game.focus, peds.points); far.update(dt, game.focus, traffic.range - 14, traffic.kerbs);
    peds.posts = life.posts; peds.instrument ??= () => life.instrument();
    if (!player.underground || mode !== "foot") peds.update(dt, game.focus, mode === "foot" ? player.pos : avoid);
    // forget wrecks and loose cars far away
    for (let i = cars.length - 1; i >= 0; i--) if (cars[i] !== car && cars[i].position.distanceTo(game.focus) > 350) { cars[i].dispose(); cars.splice(i, 1); }
     // ---- head and tail lights
    {
      const L = lights.begin();
      let k = 0, mine: LitCar | null = null;
      const slot = () => { const o = litPool[k] ?? (litPool[k] = { x: 0, y: 0, z: 0, q: new THREE.Quaternion(), w: 1, h: 1, l: 1 }); k++; o.brake = false; o.bike = false; return o; };
      for (const t of traffic.cars) {
        if (!t.alive) continue;
        const o = slot(); o.x = t.x; o.y = t.y; o.z = t.z; o.q.setFromEuler(litE.set(t.pitch, t.yaw, 0, "YXZ")); o.w = t.half.x * 2; o.h = t.half.y * 2; o.l = t.half.z * 2; o.brake = t.v < 1; o.bike = t.bike;
        L.push(o);
      }
      const seenCars = new Set<Car>();
      for (const c of [...cars, ...police.vehicles]) {
        if (seenCars.has(c) || c.wrecked) continue; seenCars.add(c);
        const o = slot(); o.x = c.root.position.x; o.y = c.root.position.y; o.z = c.root.position.z; o.q.copy(c.root.quaternion); o.w = c.size.x; o.h = c.size.y; o.l = c.size.z;
        if (c === car) { o.brake = input.brake > 0 && c.speed > 1; mine = o; }
        L.push(o);
      }
      for (const c of crafts) {
        if (c.crashed > 0 || c.kind === "heli") continue;
        const o = slot(); o.x = c.root.position.x; o.y = c.root.position.y; o.z = c.root.position.z; o.q.copy(c.root.quaternion); o.w = c.spec.box[0] * 2; o.h = c.spec.box[1] * 2; o.l = c.spec.box[2] * 2; o.bike = c.kind === "bike";
        if (c === craft) mine = o;
        L.push(o);
      }
      lights.update(game.camera, game.sky.night, mine);
    }
  });
  game.onFrame.push((dt) => {
    if (!crashView) return; if (!failKind && crashView.t > 1) { crashView = null; return; }
    // you see where it ended, from a little way off, slowly going round
    const v = crashView; if (v.t === 0) { // look from where there's room: the way it came in first, then round either side
      const o = v.p.clone().add(new THREE.Vector3(-Math.sin(v.yaw) * 10, 0, -Math.cos(v.yaw) * 10)); o.y = Math.max(o.y, Math.max(0, hm.heightAt(o.x, o.z)) + 4); let best = 0, far = 0;
      for (let k = 0; k < 14 && far < v.r + 9; k++) { const a = v.yaw + Math.PI + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.42, d = new THREE.Vector3(Math.sin(a), 0.42, Math.cos(a)).normalize(), h = rayStatic(o.x, o.y, o.z, d.x, d.y, d.z, v.r + 10), q = h < 0 ? v.r + 10 : h; if (q > far + 2) { far = q; best = a; } }
      v.yaw = best; v.r = Math.max(5, Math.min(v.r, far - 2.5)); o.lerp(v.p, 0.35); v.p.copy(o);
    }
    const a = v.yaw + Math.sin((v.t += dt) * 0.12) * 0.16, r = v.r + Math.min(1.5, v.t * 0.3), x = v.p.x + Math.sin(a) * r * 0.92, z = v.p.z + Math.cos(a) * r * 0.92, y = Math.max(v.p.y + r * 0.39, Math.max(0, hm.heightAt(x, z)) + 2);
    player.root.visible = false; game.camOverride = [x, y, z, v.p.x, Math.max(v.p.y - 6, Math.max(0, hm.heightAt(v.p.x, v.p.z)) + 1.5), v.p.z];
  });
  game.onFrame.push((dt) => { if (title?.open) game.camOverride = title.camera(dt); });
  canvas.addEventListener("click", () => { unlockAudio(); game.input.lock(); });
  if (IS_TOUCH) {
    if (wentLighter) hud.notify("Your phone ran out of memory last time, so the graphics are set to Potato");
    const tc = new TouchControls(game.input, ui, () => (mode === "sky" ? "jet" : mode === "surf" ? "craft" : mode === "guest" ? "car" : mode), () => unlockAudio(), (f) => hud.zoomBy(f), () => hud.mapOpen);
    game.onFrame.push(() => tc.update());
    game.preFrame.push(() => tc.update());
  }
  shed(game.scene); progress(1, "Welcome to Lisbon"); ready = true; await nextFrame(); await nextFrame(); await nextFrame(); // the first real picture is up
  loading.classList.add("done"); setTimeout(() => loading.remove(), 1000); at("playing");
}

/** a phone that shut the game down opens the page again by itself: ask first, or it goes round until the browser gives up */
const again = () => new Promise<void>((go) => {
  if (!wentLighter) return go();
  const b = document.createElement("div"); b.className = "ld-again";
  b.innerHTML = `<p>Your phone closed the game, most likely because it ran out of memory. Close your other tabs and apps, then try again with the lightest graphics.</p><button>Try again</button><small>Stopped at: ${stoppedAt.replace(/[<&]/g, "")}</small>`;
  loading.classList.add("asking"); loading.append(b);
  b.querySelector("button")!.addEventListener("click", () => { b.remove(); loading.classList.remove("asking"); go(); });
});

again().then(boot).catch((e) => {
  console.error(e);
  hint.textContent = "Something went wrong while loading: " + (e?.message ?? e);
});
