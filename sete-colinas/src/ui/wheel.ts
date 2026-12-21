// Weapon wheel: hold Tab on foot. Time slows, the mouse (or right stick)
// points at a slot, releasing picks it. Weapons not owned yet are shown dimmed.
import { WEAPONS, ORDER, type WeaponId, type Combat } from "../game/weapons";
import type { Input } from "../core/input";

const NS = "http://www.w3.org/2000/svg";
const SHORT: Partial<Record<WeaponId, string>> = { smg: "Metralhadora", rifle: "Espingarda" };
const ICON: Record<WeaponId, string> = { fists: "✊", knife: "🔪", bat: "🏏", pistol: "🔫", smg: "🔫", shotgun: "💥", rifle: "🎯" };

export class WeaponWheel {
  root: HTMLElement;
  open = false;
  private segs: SVGPathElement[] = [];
  private names: SVGTextElement[] = [];
  private ammo: SVGTextElement[] = [];
  private mid: SVGTextElement;
  private aim = { x: 0, y: 0 };
  private pick: WeaponId | null = null;

  constructor(private combat: Combat, private input: Input) {
    this.root = document.createElement("div");
    this.root.className = "hud-wheel";
    this.root.style.display = "none";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "-260 -260 520 520");
    const n = ORDER.length, R1 = 95, R2 = 250, gap = 0.025;
    ORDER.forEach((id, i) => {
      const a0 = (i / n) * Math.PI * 2 - Math.PI / 2 - Math.PI / n + gap, a1 = a0 + (Math.PI * 2) / n - gap * 2;
      const p = (r: number, a: number) => `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
      const seg = document.createElementNS(NS, "path");
      seg.setAttribute("d", `M ${p(R1, a0)} L ${p(R2, a0)} A ${R2} ${R2} 0 0 1 ${p(R2, a1)} L ${p(R1, a1)} A ${R1} ${R1} 0 0 0 ${p(R1, a0)} Z`);
      seg.setAttribute("class", "wh-seg");
      const am = (a0 + a1) / 2, cx = Math.cos(am) * 172, cy = Math.sin(am) * 172;
      const ic = document.createElementNS(NS, "text"); ic.setAttribute("x", String(cx)); ic.setAttribute("y", String(cy - 22)); ic.setAttribute("font-size", "30"); ic.textContent = ICON[id];
      const nm = document.createElementNS(NS, "text"); nm.setAttribute("x", String(cx)); nm.setAttribute("y", String(cy + 12)); nm.textContent = SHORT[id] ?? WEAPONS[id].name;
      const amm = document.createElementNS(NS, "text"); amm.setAttribute("x", String(cx)); amm.setAttribute("y", String(cy + 32)); amm.setAttribute("class", "ammo");
      svg.append(seg, ic, nm, amm);
      this.segs.push(seg); this.names.push(nm); this.ammo.push(amm);
    });
    const c = document.createElementNS(NS, "circle"); c.setAttribute("r", String(R1 - 8)); c.setAttribute("class", "wh-mid");
    this.mid = document.createElementNS(NS, "text"); this.mid.setAttribute("y", "2");
    svg.append(c, this.mid);
    this.root.append(svg);
    document.getElementById("ui")!.append(this.root);
  }

  /** every frame (real time). Returns true while the wheel is open (the caller slows time and holds the camera). */
  update(allowed: boolean) {
    const want = allowed && (this.input.key("Tab"));
    if (want && !this.open) { this.open = true; this.aim.x = 0; this.aim.y = 0; this.pick = null; this.root.style.display = ""; }
    if (!want && this.open) {
      this.open = false; this.root.style.display = "none";
      if (this.pick && this.pick !== this.combat.current) this.combat.select(this.pick);
    }
    if (!this.open) return false;
    // steer the pointer, then swallow the look input so the camera holds still
    const [sx, sy] = this.input.rightStick;
    this.aim.x += this.input.mouseDX + sx * 40; this.aim.y += this.input.mouseDY + sy * 40;
    this.input.mouseDX = 0; this.input.mouseDY = 0;
    const m = Math.hypot(this.aim.x, this.aim.y);
    if (m > 120) { this.aim.x *= 120 / m; this.aim.y *= 120 / m; }
    if (m > 25) {
      const a = Math.atan2(this.aim.y, this.aim.x) + Math.PI / 2 + Math.PI / ORDER.length;
      const i = Math.floor((((a / (Math.PI * 2)) % 1 + 1) % 1) * ORDER.length);
      if (this.combat.owned.has(ORDER[i])) this.pick = ORDER[i];
    }
    const sel = this.pick ?? this.combat.current;
    ORDER.forEach((id, i) => {
      const own = this.combat.owned.get(id), d = WEAPONS[id];
      this.segs[i].setAttribute("class", "wh-seg" + (id === sel ? " sel" : own ? " own" : ""));
      this.names[i].setAttribute("class", id === sel ? "sel" : own ? "" : "dim");
      this.ammo[i].setAttribute("class", "ammo" + (id === sel ? " sel" : own ? "" : " dim"));
      this.ammo[i].textContent = !own ? "—" : d.melee ? "" : `${own.clip + own.reserve}`;
    });
    this.mid.textContent = WEAPONS[sel].name;
    return true;
  }
}
