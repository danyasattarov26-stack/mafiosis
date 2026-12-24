// On-screen controls for phones and tablets: a floating stick on the left, look by dragging on the right,
// buttons that press the same virtual pad the game already reads (standard gamepad indices).
import type { Input } from "../core/input";

type Btn = { el: HTMLElement; pad: number[]; key?: string; hold?: boolean; labels: Record<string, string> };

export class TouchControls {
  root: HTMLElement;
  private bar: HTMLElement;
  private stickBase: HTMLElement;
  private stickKnob: HTMLElement;
  private stickId = -1; private sx = 0; private sy = 0;
  private looks = new Map<number, { x: number; y: number }>();
  private btns: Btn[] = [];
  private mode = "";
  private zooms: HTMLElement[] = [];

  constructor(private input: Input, ui: HTMLElement, private getMode: () => string, onFirst: () => void, zoomMap: (f: number) => void = () => {}, private mapOpen: () => boolean = () => false) {
    input.touch = true;
    input.locked = true;
    const style = document.createElement("style");
    style.textContent = `
      html, body { touch-action: none; overscroll-behavior: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
      .touch { position: absolute; inset: 0; pointer-events: auto; z-index: 0; }
      .touch-stick { position: absolute; width: 120px; height: 120px; margin: -60px 0 0 -60px; border-radius: 50%; background: rgba(255,255,255,.12); border: 2px solid rgba(255,255,255,.35); display: none; pointer-events: none; }
      .touch-stick i { position: absolute; left: 35px; top: 35px; width: 50px; height: 50px; border-radius: 50%; background: rgba(255,255,255,.55); }
      .touch-btns { position: absolute; right: max(14px, env(safe-area-inset-right)); bottom: 16px; width: 230px; height: 210px; pointer-events: none; }
      .touch-b { position: absolute; width: 64px; height: 64px; border-radius: 50%; background: rgba(20,24,30,.45); border: 2px solid rgba(255,255,255,.5); color: #fff;
        font: 700 11px/1 var(--ui, system-ui); display: flex; align-items: center; justify-content: center; text-align: center; pointer-events: auto; letter-spacing: .04em; }
      .touch-b.on { background: rgba(240,180,40,.75); }
      .touch-b.big { width: 82px; height: 82px; font-size: 13px; }
      .touch-b[data-hide="1"] { display: none; }
      .touch-bar { position: absolute; left: 50%; top: max(8px, env(safe-area-inset-top)); transform: translateX(-50%); display: flex; gap: 8px; z-index: 60; pointer-events: none; }
      .touch-bar .touch-zoom { width: 34px; padding: 0; font-size: 20px; }
      .touch-bar .touch-b { position: static; width: auto; height: 34px; padding: 0 12px; border-radius: 17px; font-size: 12px; }
      .touch-rotate { display: none; position: absolute; left: 50%; top: 40%; transform: translate(-50%,-50%); background: rgba(0,0,0,.7); color: #fff; padding: 14px 18px; border-radius: 12px; font: 600 15px var(--ui, system-ui); z-index: 70; pointer-events: none; }
      @media (orientation: portrait) { .touch-rotate { display: block; } }
      .hud-help { display: none !important; }
      .hud-veh { right: auto !important; left: 50% !important; bottom: 4px !important; margin-left: -95px; transform: scale(.62) !important; transform-origin: 50% 100%; }
      .hud-left { transform: scale(.6); transform-origin: 0 100%; }
      .hud-tr { transform: scale(.75); transform-origin: 100% 0; }
      .hud-district { right: auto !important; left: 50% !important; bottom: auto !important; top: 26% !important; transform: translateX(-50%) scale(.6) !important; white-space: nowrap; }
      .hud-weapon { top: 62px !important; right: 150px !important; transform: scale(.75); transform-origin: 100% 0; }
    `;
    document.head.appendChild(style);
    this.root = document.createElement("div");
    this.root.className = "touch";
    ui.prepend(this.root);
    this.stickBase = document.createElement("div"); this.stickBase.className = "touch-stick";
    this.stickKnob = document.createElement("i"); this.stickBase.appendChild(this.stickKnob);
    this.root.appendChild(this.stickBase);
    const cluster = document.createElement("div"); cluster.className = "touch-btns"; this.root.appendChild(cluster);
    this.bar = document.createElement("div"); this.bar.className = "touch-bar"; ui.appendChild(this.bar);
    const rot = document.createElement("div"); rot.className = "touch-rotate"; rot.textContent = "Turn your phone sideways ↻"; ui.appendChild(rot);

    // [label by mode (foot / car / craft / jet), pad buttons, position right/bottom, big]
    const add = (parent: HTMLElement, labels: Record<string, string>, pad: number[], pos?: [number, number], big = false, key?: string, hold = true) => {
      const el = document.createElement("div");
      el.className = "touch-b" + (big ? " big" : "");
      if (pos) { el.style.right = pos[0] + "px"; el.style.bottom = pos[1] + "px"; }
      parent.appendChild(el);
      const b: Btn = { el, pad, key, hold, labels };
      this.btns.push(b);
      const set = (on: boolean) => {
        el.classList.toggle("on", on);
        for (const i of pad) input.touchBtn[i] = on;
        if (key) { if (hold) input.holdKey(key, on); else if (on) input.tapKey(key); }
      };
      el.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId); set(true); });
      const up = (e: PointerEvent) => { e.preventDefault(); set(false); };
      el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
      return b;
    };
    add(cluster, { foot: "FIRE", car: "GAS", craft: "UP", jet: "THRUST" }, [7, 2], [0, 40], true);
    add(cluster, { foot: "AIM", car: "BRAKE", craft: "DOWN", jet: "BRAKE" }, [6], [92, 0]);
    add(cluster, { foot: "JUMP", car: "DRIFT", craft: "", jet: "" }, [0], [96, 76]);
    add(cluster, { foot: "", car: "", craft: "", jet: "AIR BRAKE" }, [0], [166, 190]);
    add(cluster, { foot: "", car: "", craft: "", jet: "FLAPS" }, [], [236, 60], false, "KeyV", false);
    add(cluster, { foot: "ENTER", car: "EXIT", craft: "EXIT", jet: "EXIT" }, [3], [8, 136]);
    add(cluster, { foot: "RUN", car: "HORN", craft: "", jet: "" }, [1, 11], [166, 30]);
    add(cluster, { foot: "", car: "", craft: "◀ TURN", jet: "◀ YAW" }, [4], [166, 110]);
    add(cluster, { foot: "", car: "", craft: "", jet: "GEAR" }, [], [96, 76], false, "KeyG", false);
    add(cluster, { foot: "", car: "", craft: "", jet: "MISSILE" }, [], [166, 30], false, "KeyR", false);
    add(cluster, { foot: "", car: "", craft: "TURN ▶", jet: "YAW ▶" }, [5], [84, 150]);
    const tab = (label: string, key: string, hold = false, pad: number[] = []) => add(this.bar, { foot: label, car: label, craft: label, jet: label }, pad, undefined, false, key, hold);
    tab("MAP", "", false, [8]);
    // map zoom buttons (shown while the map is open)
    for (const [label, f] of [["−", 1 / 1.5], ["+", 1.5]] as const) {
      const z = document.createElement("div"); z.className = "touch-b touch-zoom"; z.textContent = label;
      z.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); zoomMap(f); });
      this.bar.appendChild(z); this.zooms.push(z);
    }
    tab("CAMERA", "KeyC");
    tab("WEAPONS", "Tab", true);
    tab("PHONE", "KeyL");
    tab("SPAWN", "KeyN");
    tab("TIME", "KeyT");
    tab("⚙", "KeyO");

    // stick on the left 45%, look anywhere else
    let first = true;
    this.root.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (first) { first = false; onFirst(); this.fullscreen(); }
      if (e.clientX < window.innerWidth * 0.45 && this.stickId < 0) {
        this.stickId = e.pointerId; this.sx = e.clientX; this.sy = e.clientY;
        this.stickBase.style.display = "block"; this.stickBase.style.left = this.sx + "px"; this.stickBase.style.top = this.sy + "px";
        this.moveStick(e.clientX, e.clientY);
      } else this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.root.setPointerCapture(e.pointerId);
    });
    this.root.addEventListener("pointermove", (e) => {
      if (e.pointerId === this.stickId) { this.moveStick(e.clientX, e.clientY); return; }
      const l = this.looks.get(e.pointerId);
      if (!l) return;
      input.mouseDX += (e.clientX - l.x) * 2.0; input.mouseDY += (e.clientY - l.y) * 2.0;
      l.x = e.clientX; l.y = e.clientY;
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.stickId) { this.stickId = -1; input.touchAxes[0] = input.touchAxes[1] = 0; this.stickBase.style.display = "none"; }
      this.looks.delete(e.pointerId);
    };
    this.root.addEventListener("pointerup", end); this.root.addEventListener("pointercancel", end);
    window.addEventListener("blur", () => { input.touchBtn.fill(false); input.touchAxes.fill(0); });
  }

  private moveStick(x: number, y: number) {
    const R = 55;
    let dx = x - this.sx, dy = y - this.sy;
    const m = Math.hypot(dx, dy);
    if (m > R) { dx *= R / m; dy *= R / m; }
    this.input.touchAxes[0] = dx / R; this.input.touchAxes[1] = dy / R;
    this.stickKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  private fullscreen() {
    const d = document.documentElement as any;
    try { (d.requestFullscreen ?? d.webkitRequestFullscreen)?.call(d)?.catch?.(() => {}); } catch { /* not allowed */ }
    try { (screen.orientation as any)?.lock?.("landscape")?.catch?.(() => {}); } catch { /* not supported */ }
  }

  /** every frame: relabel for the current vehicle */
  update() {
    for (const z of this.zooms) z.style.display = this.mapOpen() ? "" : "none";
    const m = this.getMode();
    const k = m === "car" ? "car" : m === "craft" ? "craft" : m === "jet" ? "jet" : "foot";
    if (k === this.mode) return;
    this.mode = k;
    for (const b of this.btns) { const t = b.labels[k]; b.el.textContent = t; b.el.dataset.hide = t ? "0" : "1"; }
  }
}
