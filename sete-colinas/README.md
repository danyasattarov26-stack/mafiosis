# Lisbon open world

A stylised, open-world Lisbon you can walk, drive, fly and sail across, in the browser. The map is the real
city at 1:1: 14 × 14 km from Belém to Parque das Nações and from Lumiar to Almada, built from OpenStreetMap
(via Overture Maps) and real elevation: 118,000 buildings, 97,000 road nodes, the four metro lines, tram 28,
the Ponte 25 de Abril and the Cristo Rei.
The title lives in `src/config.ts` (`GAME_TITLE`).

## Run

```bash
npm install
npm run dev      # http://127.0.0.1:5173
npm run build    # dist/
```

## Controls

| | Keyboard / mouse | Controller |
| --- | --- | --- |
| Move | W A S D | left stick |
| Look | mouse (click to lock) | right stick |
| Sprint | Shift | left stick press / right button |
| Jump / climb | Space | bottom button |
| Use / enter / exit | F | top button |
| Map (click to set a waypoint) | M | |
| Spawn the Faísca GT sports car | V | |
| Controls card | F1 | |
| Debug overlay | F3 | |

**Cars.** Walk up to any car in traffic and press **F** to pull the driver out and take it. **W** throttle,
**S** brake / reverse, **A/D** steer, **Space** handbrake (the rear lets go for a drift), **H** siren in a
police car, **F** to get out when slow. Ramming traffic knocks those cars loose; cars take damage, smoke and
can be wrecked, and a car stuck on its roof rights itself after a few seconds.

**Tram 28.** The yellow tram runs between Graça and Prazeres and stops at its stops. When it's stopped, **F**
rides along; **G** takes the controls (**W/S** speed, **H** bell), **F** gets off.

**Metro.** Walk into any entrance with the red **M** and press **F** to go down. Board a train that is
stopped at the platform with **F**, and press **F** at any station to get off. The *Saída* sign at the end
of the platform takes you back up to the street. Three lines: Azul, Verde and Vermelha (which runs to the airport).

**Fighter jets.** Two jets wait on the taxiway at the airport (Metro: Aeroporto). **F** to get in,
**Shift**/**Ctrl** throttle (afterburner above 85 %), **W/S** pitch, **A/D** roll (steer on the ground),
**Q/E** rudder, **Space** brakes. Pull back with **S** above 260 km/h to take off; land gently on
the runway and press **F** to get out. Testing shortcuts: `?spawn=airport`, `?spawn=metro`, `?spawn=tram`.

## Map data

`tools/osm/` fetches Overture Maps layers and Terrarium elevation tiles for a 14.08 km square centred on
38.735 N, 9.16 W and bakes them into `public/data/` (height grid, ground cover and parish rasters, road graph,
building boxes, places). Rebuild with `python3 -I tools/osm/fetch_overture.py tools/osm/raw`, then
`python3 -I tools/osm/fetch_elevation.py tools/osm/raw tools/osm/raw/height_raw.bin` and `python3 -I tools/osm/bake.py tools/osm/raw public/data`. Credits and licences: CREDITS.md.

Test spawns: `?spawn=valsassina`, `lumiar`, `castle`, `belem`, `cristo`, `oriente`, `rossio`, `marques`, `airport`, `metro`, `tram`.

## Milestones

- [x] M1 project, terrain heightmap, river water, camera, character (walk, sprint, jump, climb, swim)
- [x] M2 chunk streaming, city built from Patch models, road markings, airport, castle
- [x] M3 drivable cars with carjacking, traffic, pedestrians, tram 28 (ride and hijack), metro
- [ ] M4 bikes, boats, helicopters, planes
- [x] M5 the real city at 1:1 (OSM/Overture data), bridges, landmarks, four metro lines
- [ ] M6 wanted system, HUD, minimap, map
- [ ] M7 missions, radio, day/night, polish
- [ ] M8 performance pass and bug sweep
