import type { Game } from "../game/game";
import { world } from "../core/physics";

export class Debug {
  el: HTMLDivElement;
  on = false;
  private t = 0;
  constructor() {
    this.el = document.createElement("div");
    this.el.id = "debug";
    document.getElementById("ui")!.appendChild(this.el);
    if (new URLSearchParams(location.search).has("debug")) this.toggle();
  }
  toggle() { this.on = !this.on; this.el.classList.toggle("on", this.on); }
  update(g: Game) {
    const now = performance.now();
    if (now - this.t < 250) return;
    this.t = now;
    const info = g.renderer.info;
    let dyn = 0, fixed = 0, sleeping = 0;
    world.bodies.forEach((b) => { if (b.isDynamic()) { dyn++; if (b.isSleeping()) sleeping++; } else fixed++; });
    const p = g.focus;
    this.el.textContent =
      `FPS        ${g.fps.toFixed(0)}   (cpu ${g.frameMs.toFixed(1)} ms, worst ${g.worstMs.toFixed(0)} ms / 5 s)\n` +
      `Draw calls ${info.render.calls}\n` +
      `Triangles  ${(info.render.triangles / 1000).toFixed(0)}k\n` +
      `Physics    ${world.bodies.len()} bodies (${dyn} dynamic, ${sleeping} asleep) · ${world.colliders.len()} colliders\n` +
      `Streaming  ${g.chunks.loadedPhysicsChunks} physics chunks · ${g.chunks.lastWorkMs.toFixed(1)} ms\n` +
      `Geometries ${info.memory.geometries}  Textures ${info.memory.textures}\n` +
      `Position   ${p.x.toFixed(0)}, ${p.y.toFixed(1)}, ${p.z.toFixed(0)}  ${g.districtName()}\n` +
      `Time       ${g.sky.clock}`;
  }
}
