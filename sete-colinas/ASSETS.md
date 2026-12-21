# Assets

Every file shipped with the game, where it came from and its licence. Models were fetched from
Patch's asset library (patch.gg, `pch assets add`), which keeps each source's licence in
`public/models/*/LICENSES` and credits in `public/models/*/CREDITS.md`.

## 3D models (public/models)

| File | Used for | Source | Licence |
| --- | --- | --- | --- |
| cars/sedan.glb | compact car, traffic | Kenney Car Kit via Patch | CC0 1.0 |
| cars/hatchback-sports.glb | sports car | Kenney Car Kit via Patch | CC0 1.0 |
| cars/taxi.glb | Lisbon taxi (yellow recoloured black in code) | Kenney Car Kit via Patch | CC0 1.0 |
| cars/police.glb | police car (siren light added in code) | Kenney Car Kit via Patch | CC0 1.0 |
| cars/van.glb, cars/suv.glb | traffic | Kenney Car Kit via Patch | CC0 1.0 |
| boats/boat-speed-a.glb, boat-speed-e.glb | speedboats | Kenney Watercraft Kit via Patch | CC0 1.0 |
| boats/boat-tug-a.glb, ship-small.glb, ship-ocean-liner-small.glb, boat-fan.glb, buoy.glb | river traffic / props | Kenney Watercraft Kit via Patch | CC0 1.0 |
| tram/train-tram-classic.glb | tram 28 (rescaled, recoloured yellow in code; rails drawn in code) | Kenney Train Kit via Patch | CC0 1.0 |
| folk/*.glb (22 characters: civilians, police, airport staff, shopkeeper, player outfits) | player, pedestrians, police, staff (bones fixed, compressed, merged and animated in code) | Polyfork via Patch | CC BY 4.0 (credits in CREDITS.md) |
| weapons/knife.glb, pistol.glb, hunting.glb, rifle.glb | knife, pistol + machine pistol, shotgun, rifle | Polyfork via Patch | CC BY 4.0 |
| weapons/bat.glb | baseball bat | Poly Haven via Patch | CC0 1.0 |
| people/criminalMaleA.glb | player | Kenney Animated Characters (Protagonists) via Patch | CC0 1.0 |
| people/humanMaleA, humanFemaleA, skaterMaleA, skaterFemaleA, survivorMaleB, survivorFemaleA, cyborgFemaleA .glb | pedestrians | Kenney Animated Characters (Retro, Protagonists, Survivors) via Patch | CC0 1.0 |
| kaykit/building_A–H.glb, bench, firehydrant, trash_A, bush, trafficlight_A, streetlight | Baixa/Bairro façades, street furniture | KayKit City Builder Bits via Patch | CC0 1.0 |
| modular/building-sample-house-a–c, tower-a–d .glb | Alfama/Baixa houses and narrow towers | Kenney Modular Buildings via Patch | CC0 1.0 |
| commercial/building-a–n, building-skyscraper-a–e .glb | Avenidas, Alcântara, south bank, Parque das Nações | Kenney City Kit (Commercial) via Patch | CC0 1.0 |
| suburban/building-type-a–u .glb | Belém, Restelo, Cascais villas (green roofs recoloured terracotta in the shader) | Kenney City Kit (Suburban) via Patch | CC0 1.0 |
| roads/traffic-light, light-curved, light-square-double, road-sign-stop, road-sign-street, sign-highway(-wide), construction-cone, construction-barrier, dumpster, bridge-pillar-wide .glb | traffic lights, signs, roadworks | Kenney City Kit (Roads) via Patch | CC0 1.0 |
| castle/wall, wall-corner, tower-square(-top-color), tower-hexagon-base/mid/top, gate, flag, wall-doorway .glb | Castelo de São Jorge | Kenney Castle Kit via Patch | CC0 1.0 |
| town/stall-red, stall-green, lantern, banner-red, fountain-round-detail .glb | Alfama festa lanterns and stalls, Comércio fountain | Kenney Fantasy Town Kit via Patch | CC0 1.0 |
| poly/*.glb (prewar apartment, apartment block, slab blocks, townhouse, brownstone, parish church, brick church, lighthouse, plaza fountain, three kiosks, castle gatehouse, arched passage) | apartment blocks, churches (Sé, Graça, São Roque), Cascais lighthouse, Rossio fountains, miradouro kiosks | Polyfork via Patch | CC BY 4.0 (credit: Polyfork) |
| airport/control-tower, airfield-control-tower, vehicle-depot-hangar, shuttle-hangar, windsock, widebody-airliner, twin-engine-piston-light, runway-guard-light .glb | airport | Polyfork via Patch | CC BY 4.0 (credit: Polyfork) |
| metro/train-electric-subway-a.glb, train-electric-subway-c.glb | metro trains | Kenney Train Kit via Patch | CC0 1.0 |
| jets/fighter-orange.glb | fighter jet | "Orange fighter jet" by Scenario (AI-generated with Meshy) via Patch, decimated to 3% with gltf-transform | CC BY 4.0 (credit: Scenario) |
| jets/fighter-sand.glb | fighter jet | "Sand-coloured sci-fi fighter" by Scenario (AI-generated with Meshy) via Patch, decimated to 3% with gltf-transform | CC BY 4.0 (credit: Scenario) |
| heli/helicopter-9d1986.glb | civil helicopter | "Helicopter" by Polyfork via Patch | CC BY 4.0 (credit: Polyfork) |
| heli/air-ambulance-helicopter-ed9acc.glb | police helicopter (recoloured) | "Air Ambulance Helicopter" by Polyfork via Patch | CC BY 4.0 (credit: Polyfork) |
| planes/single-engine-light-aircraft-24478f.glb | prop plane | "Single-Engine Light Aircraft" by Polyfork via Patch | CC BY 4.0 (credit: Polyfork) |
| planes/business-jet-684611.glb | jet | "Business Jet" by Polyfork via Patch | CC BY 4.0 (credit: Polyfork) |
| planes/narrow-body-airliner-619183.glb | parked airliners at the airport | "Narrow-Body Airliner" by Polyfork via Patch | CC BY 4.0 (credit: Polyfork) |
| bikes/touring-motorcycle-3b1ad3.glb | motorbike | "Touring Motorcycle" by Polyfork via Patch | CC BY 4.0 (credit: Polyfork) |

## Built in code (procedural, original)

- Metro tunnels, tiled stations, platforms, name signs, street entrances and the red "M" sign (Canvas 2D textures).
- Road paint: lane lines, zebra crossings, runway and taxiway markings.

Terrain and heightmap, river and sea, sky, all city buildings (instanced boxes with a façade shader for
windows, shutters and azulejo tiles), hip roofs, calçada pavements, umbrella pines / jacarandas / palms,
street lamps, the yellow route-28-style tram, the scooter, the jet ski, the ferry, the red suspension bridge,
the riverside tower, the monastery, the triumphal arch, the castle, the statue on the south bank, the
cable car, the funicular and the airport. All sounds are synthesised at runtime with Web Audio.

## Fonts

Fraunces and Space Grotesk from Google Fonts (SIL Open Font License 1.1), with system fallbacks.

## Faísca GT (V to spawn)

| File | Source | Licence | Credit |
|---|---|---|---|
| public/models/cars/coupe.glb | Patch library `scenario:asset_pbWDJ1JV2yRLkgSaZLcK5Zhx` | CC-BY-4.0 | see CREDITS.md |

The file has no normals and no separate wheels: the game smooths its normals at load, turns it to face +Z,
scales it to 4.3 m and puts the raycast wheels at the arches (front 1.33 m, rear -1.16 m, track 1.5 m).

## Not used / placeholders

- No 3D-generation MCP tool (e.g. Meshy) was connected to this session, so hero assets (tram, bridge,
  tower, monastery) are procedural models of the right size, as the spec's fallback allows.
- Greater Lisbon map data: Overture Maps release 2026-11-18.0 (ODbL, OpenStreetMap contributors) and AWS Terrarium elevation tiles, re-baked for the 55 x 68 km area (Torres Vedras to Setúbal).
- Madeira and São Miguel (Azores): the same sources (Overture buildings, roads, land use and lakes; Terrarium elevation at zoom 13), baked by tools/osm/islands.py into public/data/isl_*.bin, isl_*.jpg and islands.json.

## Traffic additions
- Kenney Car Kit (CC0, via Patch): truck, delivery, garbage-truck, ambulance → public/models/cars (credits in its CREDITS.md).
- Road Dodger 3D cars (same author, db10): six car bodies extracted from its build into public/models/rd/cars.json (tools: scratch extractor, polygons + colour groups).

## More vehicles (Patch library)
- `public/models/cars/race.glb`, `race-future.glb`: Kenney Car Kit, CC0 (race car "Bólide", prototype "Protótipo LMP"; also in traffic).
- `public/models/cars/sedan70.glb`, `bus.glb`, `boxvan.glb`: Polyfork, CC BY 4.0 (Clássico 70, Autocarro articulado, Furgão). Credits in public/models/cars/CREDITS.md.

## Sounds (Freesound, CC0)
19 recorded effects and ambiences in `public/sounds/` (engine, city, birds, guns, punch, explosion, crash, horn, siren, tram bell, body thud, tyre screech, helicopter, coaster chain and scream, reload, cash). All CC0 1.0, authors and links in `public/sounds/CREDITS.md`. Downloaded as Freesound MP3 previews; the API key was used only to download and is not in the repo.
