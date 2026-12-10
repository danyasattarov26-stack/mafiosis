/*
  Everything on screen over the game, all in pictures (he can't read yet):
  the growth ring around his own picture, the next animal's shadow, the big buttons,
  the three-vine picker, the picture tree, the dino book, the title, and the grown-up menu
  (hold the corner for 3 seconds, or Esc).
*/
import * as P from '../game/progress';
import { BY_KEY, VINE_ORDER, VINE_INFO, VINES, BUGS, vineOf, type Animal, type Vine } from '../data/tree';
import { portrait, portraitNow } from '../render/portraits';
import { sound } from '../audio';
import { wipe, save } from '../save';
import type { Game } from '../game/game';
import { canPlayOnline, myName, setMyName, type Net } from '../net/room';
import { MODELS_CREDITS, SOUND_CREDITS, MUSIC_CREDITS, VOICE_CREDIT } from '../credits';

const TOPS: Record<Vine, string> = { fly: 'skyking', plant: 'argentinosaurus', omni: 'kingrex', sea: 'seaking' };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', parent?: HTMLElement, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; parent?.appendChild(e); return e;
}
/** an <img> that fills in when the animal's picture is drawn */
function pic(key: string, dark: boolean, cls = 'pic') {
  const img = el('img', cls); img.alt = ''; img.draggable = false;
  const set = (p: { color: string; shadow: string }) => { const src = dark ? p.shadow : p.color; if (src) img.src = src; };
  const now = portraitNow(key); if (now) set(now); else portrait(key).then(set);
  return img;
}
/** a press that works for small fingers: fires on pointerup, with a little bounce */
function press(e: HTMLElement, fn: (ev: PointerEvent) => void) {
  e.addEventListener('pointerdown', ev => { ev.stopPropagation(); e.classList.add('down'); });
  e.addEventListener('pointerup', ev => { ev.stopPropagation(); e.classList.remove('down'); fn(ev); });
  e.addEventListener('pointerleave', () => e.classList.remove('down'));
  e.addEventListener('pointercancel', () => e.classList.remove('down'));
}

export class UI {
  root = document.getElementById('ui')!;
  private hud = el('div', 'hud');
  private ring!: SVGCircleElement;
  private me = el('div', 'me');
  private dots = el('div', 'dots');
  private nextBox = el('div', 'next');
  private stick = el('div', 'stick');
  private overlay: HTMLElement | null = null;
  private bookSaid = false;
  private shownKey = '';

  constructor(private g: Game, private net: Net) {
    this.root.appendChild(this.hud);
    this.buildHud();
    g.hooks = {
      changed: () => this.refresh(),
      pick: () => this.picker(),
      became: a => this.card(a),
      top: all => this.topParty(all),
      hurt: shrink => this.ouch(shrink),
    };
    net.onChange = () => this.refresh();
    addEventListener('keydown', e => { if (e.key === 'Escape') { if (this.overlay?.dataset.kind === 'menu') this.close(); else this.menu(); } });
    addEventListener('blur', () => { if (!this.overlay) this.menu(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && !this.overlay) this.menu(); });
    // no pinch zoom or double-tap zoom on the iPad
    document.addEventListener('gesturestart', e => e.preventDefault());
    document.addEventListener('dblclick', e => e.preventDefault());
    const tick = () => { this.drawStick(); this.drawButtons(); requestAnimationFrame(tick); }; tick();
  }

  // ---------- the HUD ----------
  private buildHud() {
    const h = this.hud;
    const ringBox = el('div', 'ringbox', h);
    ringBox.innerHTML = `<svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" class="track"/><circle cx="60" cy="60" r="52" class="fill"/></svg>`;
    this.ring = ringBox.querySelector('.fill')!;
    ringBox.appendChild(this.me);
    ringBox.appendChild(this.dots);
    press(ringBox, () => sound.say('name-' + this.g.animal.key, true));
    h.appendChild(this.nextBox);
    press(this.nextBox, () => { const n = P.next(this.g.p); sound.say(n && this.g.p.seen.includes(n.key) ? 'name-' + n.key : 'secret', true); });

    const roar = el('button', 'big roar', h, '<svg viewBox="0 0 160 160"><circle cx="80" cy="80" r="72" class="charge"/></svg><span>🦖</span>');
    press(roar, () => this.g.roar());
    this.roarBtn = roar; this.charge = roar.querySelector('.charge')!;
    // flyers: land to walk, or take off again
    const fly = el('button', 'big flybtn', h, '<span></span>');
    press(fly, () => { this.g.toggleFly(); sound.say(this.g.airborne ? 'takeoff' : 'land', true); });
    this.flyBtn = fly;
    const tree = el('button', 'big tree', h, '<span>🌳</span>');
    press(tree, () => this.tree());
    const book = el('button', 'big book', h, '<span>📖</span>');
    press(book, () => this.book());
    this.bookBtn = book;

    // the grown-ups' corner: hold for 3 seconds
    const gear = el('button', 'gear', h, '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" class="hold"/></svg><span>⚙︎</span>');
    let timer = 0;
    gear.addEventListener('pointerdown', e => { e.stopPropagation(); gear.classList.add('holding'); timer = window.setTimeout(() => { gear.classList.remove('holding'); this.menu(); }, 3000); });
    const stop = () => { clearTimeout(timer); gear.classList.remove('holding'); };
    gear.addEventListener('pointerup', e => { e.stopPropagation(); stop(); }); gear.addEventListener('pointerleave', stop); gear.addEventListener('pointercancel', stop);

    this.friendsBox = el('div', 'friends', h);
    this.root.appendChild(this.stick);
    this.stick.innerHTML = '<div class="knob"></div>';
    this.refresh();
  }
  private bookBtn!: HTMLElement;
  private roarBtn!: HTMLElement;
  private charge!: SVGCircleElement;
  private flyBtn!: HTMLElement;
  private drawButtons() {
    const c = this.g.roarCharge, C = 2 * Math.PI * 72;
    this.charge.style.strokeDasharray = `${C}`; this.charge.style.strokeDashoffset = `${C * (1 - c)}`;
    this.roarBtn.classList.toggle('ready', c >= 1);
    this.flyBtn.style.display = this.g.flyer ? '' : 'none';
    const icon = this.g.airborne ? '👣' : '🪶';
    const sp = this.flyBtn.firstElementChild as HTMLElement;
    if (sp.textContent !== icon) sp.textContent = icon;
  }
  /** a red flash when a meat-eater bites */
  private ouch(shrink: boolean) {
    this.refresh();
    const v = el('div', 'ouch' + (shrink ? ' shrink' : ''), this.root);
    setTimeout(() => v.remove(), 700);
  }
  private friendsBox!: HTMLElement;

  refresh() {
    const p = this.g.p, a = this.g.animal;
    const f = p.top ? 1 : Math.min(1, p.food / P.need(p));
    const C = 2 * Math.PI * 52;
    this.ring.style.strokeDasharray = `${C}`; this.ring.style.strokeDashoffset = `${C * (1 - f)}`;
    this.ring.style.stroke = p.vine ? VINE_INFO[p.vine].color : '#ffb52e';
    if (this.shownKey !== a.key) {
      this.shownKey = a.key;
      this.me.replaceChildren(pic(a.key, false));
      const n = P.next(p);
      this.nextBox.replaceChildren();
      if (n) { el('div', 'arrow', this.nextBox, '➜'); this.nextBox.appendChild(pic(n.key, !p.seen.includes(n.key))); }
      else if (p.vine === null && p.stage === 1) { el('div', 'arrow', this.nextBox, '➜'); el('div', 'q', this.nextBox, '❓'); }
    }
    this.nextBox.style.display = p.top ? 'none' : '';
    this.dots.innerHTML = Array.from({ length: P.SIZES }, (_, i) => `<i class="${i < p.grow || p.top ? 'on' : i === p.grow ? 'now' : ''}"></i>`).join('');
    // a heart for each family member online: tap it to go to them
    const fl = this.net.list(), sig = fl.map(f => f.id + f.key).join();
    if (this.friendsBox.dataset.sig !== sig) {
      this.friendsBox.dataset.sig = sig; this.friendsBox.replaceChildren();
      for (const f of fl) {
        const b = el('button', 'friend', this.friendsBox); b.appendChild(pic(f.key, false)); el('i', '', b, '❤');
        press(b, () => { sound.tap(); this.net.goTo(f.id); });
      }
    }
  }

  private drawStick() {
    const s = this.g.stick;
    this.stick.style.display = s.on && !this.overlay ? 'block' : 'none';
    if (s.on) { this.stick.style.transform = `translate(${s.x}px, ${s.y}px)`; (this.stick.firstElementChild as HTMLElement).style.transform = `translate(${s.kx - s.x}px, ${s.ky - s.y}px)`; }
  }

  // ---------- overlays ----------
  private open(kind: string, cls = ''): HTMLElement {
    this.close();
    const o = el('div', 'overlay ' + cls, this.root); o.dataset.kind = kind;
    this.overlay = o; this.g.paused = true;
    o.addEventListener('pointerdown', e => e.stopPropagation());
    return o;
  }
  close() {
    if (!this.overlay) return;
    const kind = this.overlay.dataset.kind;
    this.overlay.remove(); this.overlay = null;
    if (kind === 'menu') sound.pause(false);
    if (kind !== 'title') this.g.paused = false;
    if (kind === 'menu' && P.mustPick(this.g.p)) this.picker();
  }
  private closeBtn(o: HTMLElement) { const b = el('button', 'close', o, '✕'); press(b, () => { sound.tap(); this.close(); }); }

  title(onPlay: () => void) {
    const o = this.open('title', 'title');
    el('div', 'logo', o, 'Расти, Дино!');
    const go = el('button', 'play', o, '▶');
    const showcase = el('div', 'parade', o);
    for (const k of ['ant', 'beetle', 'velociraptor', 'stegosaurus', 'trex', 'pteranodon']) showcase.appendChild(pic(k, false));
    press(go, () => { sound.tap(); this.levels(onPlay); });
  }

  /** easy, normal or hard, in pictures: tap to hear, tap again (or ✔) to play */
  levels(onPlay: () => void) {
    const o = this.open('title', 'title levels');
    const row = el('div', 'lvrow', o);
    const LV: { lv: P.Level; pic: string; stars: number; c: string }[] = [
      { lv: 'easy', pic: 'compsognathus', stars: 1, c: '#5cc45a' },
      { lv: 'normal', pic: 'velociraptor', stars: 2, c: '#f3b62e' },
      { lv: 'hard', pic: 'trex', stars: 3, c: '#e8524a' },
    ];
    let chosen: P.Level = this.g.p.level;
    const go = () => { this.g.p.level = chosen; save(this.g.p, true); this.overlay = null; o.remove(); onPlay(); };
    for (const L of LV) {
      const card = el('div', 'lvcard' + (L.lv === chosen ? ' sel' : ''), row); card.style.setProperty('--c', L.c);
      card.appendChild(pic(L.pic, false, 'pic'));
      el('div', 'stars', card, '★'.repeat(L.stars));
      const ok = el('button', 'ok', card, '✔');
      press(card, () => {
        if (chosen === L.lv && card.classList.contains('heard')) { go(); return; }
        chosen = L.lv; row.querySelectorAll('.lvcard').forEach(c => c.classList.toggle('sel', c === card));
        card.classList.add('heard'); sound.say('level-' + L.lv, true);
      });
      press(ok, () => { chosen = L.lv; go(); });
    }
  }

  /** the vines: tap to hear, tap again (or the big tick) to choose */
  picker() {
    if (this.overlay?.dataset.kind === 'picker') return;
    const o = this.open('picker', 'picker');
    sound.say('pick', true);
    const row = el('div', 'vines', o);
    let chosen: Vine | null = null;
    for (const v of VINE_ORDER) {
      const info = VINE_INFO[v];
      const card = el('div', 'vinecard', row); card.style.setProperty('--c', info.color);
      el('div', 'icon', card, info.icon);
      card.appendChild(pic(TOPS[v], false, 'pic hero'));
      const first = el('div', 'first', card); first.appendChild(pic(VINES[v][0].key, false));
      const ok = el('button', 'ok', card, '✔');
      press(card, () => {
        if (chosen === v) { pickIt(); return; }
        chosen = v; row.querySelectorAll('.vinecard').forEach(c => c.classList.toggle('sel', c === card));
        sound.say('vine-' + v, true); sound.call(BY_KEY[TOPS[v]].sound, 3, 0.6);
      });
      press(ok, () => { chosen = v; pickIt(); });
    }
    const pickIt = () => {
      if (!chosen) return;
      const v = chosen; this.close(); this.g.paused = false; this.g.choose(v);
    };
    // reopen if he closes the iPad with the picker up: no close button here, he has to pick
  }

  /** the picture tree */
  tree() {
    sound.tap();
    const o = this.open('tree', 'treeview');
    this.closeBtn(o);
    const p = this.g.p, cur = this.g.animal.key;
    const scroll = el('div', 'treescroll', o);
    const wrap = el('div', 'treewrap', scroll);
    const cols = el('div', 'treecols', wrap);
    const node = (a: Animal, parent: HTMLElement, i: number, color: string) => {
      const seen = p.seen.includes(a.key);
      const n = el('div', 'node' + (seen ? ' seen' : '') + (a.key === cur ? ' cur' : ''), parent);
      n.style.setProperty('--c', color); n.style.setProperty('--off', `${(i % 2 ? 1 : -1) * 18}px`);
      n.appendChild(pic(a.key, !seen));
      if (seen && a.key !== cur) el('i', 'star', n, '★');
      press(n, () => { if (seen) { sound.say('name-' + a.key, true); sound.call(a.sound, 1, 0.5); } else sound.say('secret', true); });
      return n;
    };
    for (const v of VINE_ORDER) {
      const info = VINE_INFO[v];
      const col = el('div', 'vinecol', cols); col.style.setProperty('--c', info.color);
      el('div', 'vinehead', col, info.icon);
      const list = el('div', 'nodes', col);
      VINES[v].forEach((a, i) => node(a, list, i, info.color));
      // a new vine to start, once he has reached a top
      if (p.top && p.vine !== v) {
        const go = el('button', 'startvine', col, '▶'); go.style.background = info.color;
        press(go, () => { this.close(); this.g.choose(v); });
      }
    }
    const trunk = el('div', 'trunk', wrap);
    [...BUGS].reverse().forEach((a, i) => node(a, trunk, i, '#9b6a3c'));
    // scroll so his animal is in view
    requestAnimationFrame(() => { const c = o.querySelector('.cur') as HTMLElement | null; c?.scrollIntoView({ block: 'center', inline: 'center' }); });
  }

  /** the dino book: every animal as a big card; tap to hear, ▶ to play as it */
  book() {
    sound.tap();
    const o = this.open('book', 'bookview');
    this.closeBtn(o);
    if (!this.bookSaid) { this.bookSaid = true; sound.say('book', true); }
    const grid = el('div', 'cards', o);
    const p = this.g.p;
    for (const a of [...BUGS, ...VINE_ORDER.flatMap(v => VINES[v])]) {
      const seen = p.seen.includes(a.key), v = vineOf(a.key);
      const c = el('div', 'card' + (seen ? '' : ' dark'), grid); c.style.setProperty('--c', v ? VINE_INFO[v].color : '#b07a45');
      c.appendChild(pic(a.key, !seen));
      if (seen) {
        press(c, () => { sound.say('name-' + a.key, true); sound.say('fact-' + a.key); sound.call(a.sound, 1, 0.5); c.classList.add('wiggle'); setTimeout(() => c.classList.remove('wiggle'), 600); });
        if (a.key !== this.g.animal.key) {
          const b = el('button', 'become', c, '▶');
          press(b, () => { this.close(); this.g.become(a.key); });
        } else el('i', 'here', c, '★');
      } else press(c, () => sound.say('secret', true));
    }
  }

  /** a sticker card of his new animal pops up and flies into the book */
  private card(a: Animal) {
    this.refresh();
    const c = el('div', 'sticker', this.root); c.appendChild(pic(a.key, false));
    const v = vineOf(a.key); c.style.setProperty('--c', v ? VINE_INFO[v].color : '#b07a45');
    setTimeout(() => {
      const b = this.bookBtn.getBoundingClientRect(), r = c.getBoundingClientRect();
      c.style.transform = `translate(${b.left + b.width / 2 - (r.left + r.width / 2)}px, ${b.top + b.height / 2 - (r.top + r.height / 2)}px) scale(0.15)`;
      c.style.opacity = '0.3';
    }, 2200);
    setTimeout(() => { c.remove(); this.bookBtn.classList.add('bump'); setTimeout(() => this.bookBtn.classList.remove('bump'), 500); }, 3000);
  }

  private topParty(all: boolean) {
    this.refresh();
    const c = el('div', 'party', this.root, all ? '🏆' : '👑');
    setTimeout(() => c.remove(), 5000);
    // after the party, show the tree with the other vines open
    setTimeout(() => { if (!this.overlay) this.tree(); }, 5500);
  }

  // ---------- the grown-up menu ----------
  menu() {
    if (this.overlay?.dataset.kind === 'menu') return;
    const o = this.open('menu', 'menu');
    sound.pause(true);
    const box = el('div', 'panel', o);
    el('h2', '', box, 'Для взрослых');
    const p = this.g.p;
    el('p', 'muted', box, `Сейчас: ${this.g.animal.ru} · животных: ${p.seen.length} из ${BUGS.length + VINE_ORDER.reduce((n, v) => n + VINES[v].length, 0)} · ветки: ${p.done.length}/${VINE_ORDER.length} · в игре ${Math.round(p.played / 60)} мин`);
    const lvRow = el('label', 'row', box, '<span>Сложность</span>');
    const lvSel = el('select', '', lvRow);
    for (const [v, t] of [['easy', 'Легко — никто не обижает'], ['normal', 'Средне — хищники кусают'], ['hard', 'Трудно — можно уменьшиться']]) { const op = el('option', '', lvSel, t); op.value = v; }
    lvSel.value = p.level; lvSel.onchange = () => { p.level = lvSel.value as P.Level; save(p, true); };

    const vol = el('label', 'row', box, '<span>Громкость</span>');
    const r = el('input', '', vol); r.type = 'range'; r.min = '0'; r.max = '1'; r.step = '0.05'; r.value = String(sound.volume);
    r.oninput = () => sound.setVolume(Number(r.value));
    const mus = el('label', 'row', box, '<span>Музыка</span>');
    const m = el('input', '', mus); m.type = 'checkbox'; m.checked = sound.musicOn; m.onchange = () => sound.setMusic(m.checked);

    const fam = el('div', 'row col', box);
    el('h3', '', fam, '👨‍👩‍👦 Играть вместе');
    const nameRow = el('label', 'row', fam, '<span>Имя</span>');
    const nm = el('input', '', nameRow); nm.type = 'text'; nm.maxLength = 16; nm.placeholder = 'Друг'; nm.value = myName();
    nm.onchange = () => setMyName(nm.value);
    const famBtn = el('button', 'btn', fam, this.net.code ? '📨 Отправить ссылку ещё раз' : '📨 Пригласить семью');
    const famMsg = el('div', 'muted', fam);
    const status = () => { famMsg.textContent = this.net.code ? `Комната: ${this.net.code} · игроков: ${this.net.players}` : 'Отправьте ссылку или код. Кто его откроет, появится в игре рядом с ребёнком.'; };
    status();
    famBtn.onclick = async () => { setMyName(nm.value); famBtn.disabled = true; famMsg.textContent = 'Готовлю ссылку…'; famMsg.textContent = await this.net.invite(); famBtn.disabled = false; };
    const joinRow = el('div', 'row', fam);
    const codeIn = el('input', '', joinRow); codeIn.type = 'text'; codeIn.maxLength = 8; codeIn.placeholder = 'Код комнаты'; codeIn.autocapitalize = 'characters';
    const joinBtn = el('button', 'btn', joinRow, 'Войти');
    joinBtn.onclick = () => { setMyName(nm.value); if (this.net.joinCode(codeIn.value)) { codeIn.value = ''; famMsg.textContent = `Вы в комнате ${this.net.code}. Ждём остальных…`; } else famMsg.textContent = 'Код — это 4–8 букв и цифр.'; };
    if (this.net.code) { const lv = el('button', 'btn', fam, 'Выйти из комнаты'); lv.onclick = () => { this.net.leave(); this.menu(); }; }
    if (!canPlayOnline()) { famBtn.disabled = true; joinBtn.disabled = true; famMsg.textContent = 'Этот браузер не умеет играть по сети.'; }

    const reset = el('button', 'btn danger', box, 'Начать заново…');
    let step = 0;
    reset.onclick = () => {
      if (step === 0) { step = 1; reset.textContent = 'Точно? Весь прогресс пропадёт. Нажмите ещё раз'; return; }
      wipe(); location.reload();
    };
    const credits = el('button', 'btn', box, 'Авторы');
    credits.onclick = () => this.credits();
    const go = el('button', 'btn go', box, '▶ Продолжить');
    go.onclick = () => this.close();
  }

  private credits() {
    const o = this.open('menu', 'menu');
    const box = el('div', 'panel credits', o);
    el('h2', '', box, 'Авторы');
    el('p', '', box, 'Игра сделана для маленького любителя динозавров. Модели, звуки и музыка — от этих авторов:');
    const list = (title: string, xs: { title: string; author: string; source: string; license: string }[]) => {
      el('h3', '', box, title);
      const ul = el('ul', '', box);
      for (const x of xs) el('li', '', ul, `«${esc(x.title)}» — ${esc(x.author)}, ${esc(x.license)} · <a href="${esc(x.source)}" target="_blank" rel="noopener">источник</a>`);
    };
    list('3D-модели (изменены: сжаты, перекрашены, из них сделаны родственные виды)', MODELS_CREDITS);
    list('Звуки (CC0)', SOUND_CREDITS);
    list('Музыка', MUSIC_CREDITS);
    el('p', '', box, VOICE_CREDIT);
    el('p', 'muted', box, 'CC BY 4.0: https://creativecommons.org/licenses/by/4.0/');
    const back = el('button', 'btn go', box, '← Назад'); back.onclick = () => this.menu();
  }
}
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
