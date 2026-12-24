/** Rename the game here before any public release. */
export const GAME_TITLE = "Grand Lisbon Recreation 7";

/** Greater Lisbon at 1:1: 47.36 x 37.76 km, Cabo da Roca to Montijo, Mafra to Costa da Caparica. x east, z south, metres from 38.735 N, 9.16 W. */
export const WORLD_X0 = -29120, WORLD_Z0 = -42240, WORLD_W = 54720, WORLD_D = 68160;
export const WORLD_X1 = WORLD_X0 + WORLD_W, WORLD_Z1 = WORLD_Z0 + WORLD_D;
export const CHUNK_SIZE = 320;           // streaming chunk size in metres
export const CHUNKS_X = WORLD_W / CHUNK_SIZE, CHUNKS_Z = WORLD_D / CHUNK_SIZE; // 171 x 213
export const CHUNK_COUNT = CHUNKS_X * CHUNKS_Z;
export const HEIGHT_RES = 20;            // heightfield grid spacing (m), the baked elevation grid
export const WATER_LEVEL = 0;
export const PHYSICS_RADIUS = 300;       // static colliders / dynamic bodies only within this of the player
export const DAY_LENGTH_SECONDS = 24 * 60; // 24 in-game hours = 24 real minutes

import { preset } from "./core/settings";
export type Quality = "low" | "medium" | "high";
/** a phone or tablet: touch controls, lighter graphics */
/** phones get a map worked out beforehand (tools/lite.cjs): finished ground heights, coast and sea depth, and only the part of the city they keep */
export const LITE = () => IS_TOUCH && !(import.meta.env.DEV && location.search.includes("full"));
export const IS_TOUCH = typeof window !== "undefined" && (matchMedia("(pointer: coarse)").matches || (navigator.maxTouchPoints > 1 && !matchMedia("(pointer: fine)").matches));
export function initialQuality(): Quality { return preset().quality; }
