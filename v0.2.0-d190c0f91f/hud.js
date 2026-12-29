import { Reports } from './reports.js';
import { Overlay } from './overlay.js';
import { message, t } from './i18n.js';
import { clamp, interpolate } from './render.js';
import { FieldTouches } from './gestures.js';
import { touchUI } from './tablet.js';

const $ = (id) => document.getElementById(id);
const buttonMask = [1, 4, 2]; // PointerEvent.button to PointerEvent.buttons
const dragThreshold = 5;
export const kinds = ['Rifle', 'Grenadier', 'Rocket', 'Car', 'Tank', 'Sniper', 'Gun'];
const vehicle = (k) => ['Car', 'Tank', 'Gun'].includes(k);
const heavy = (u) => ['Rocket', 'Tank', 'Grenadier'].includes(u.kind);
const quantity = (k) => (vehicle(k) || k === 'Sniper' ? 1 : 3);
const byId = (a, b) => a.id - b.id;
const radioMessage = (key, ...args) =>
  message(touchUI() && Object.hasOwn(t.touch, key) ? t.touch : t.radio, key, ...args);
export const team = ['#ffdb88', '#ff6552', '#51d4ff'];
export const healthColor = (fraction) => (fraction < 0.25 ? '#ffae31' : '#64e884');
function setHealthBar(el, hp, maxHp) {
  el.style.setProperty('--fill', (100 * hp) / maxHp + '%');
  el.style.color = healthColor(hp / maxHp);
}
export const symbol = ['▢', '●', '◆'];
export const time = (sec) =>
  [Math.floor(sec / 60), Math.floor(sec % 60)].map((n) => String(n).padStart(2, '0')).join(':');
export function portrait(k) {
  const bot = `<path fill="#121b26" d="M13 40v-7q0-5 10-5h17q10 0 10 5v7"/><path stroke="#ffa191" stroke-width="2" d="M19 14V3"/><path fill="#e33221" stroke="#ffa191" d="M14 9l4-3h28l5 5v15l-4 4H16l-4-5V11z"/><rect x="16" y="13" width="32" height="12" rx="4" fill="#0b2034"/><path fill="#fff" d="M20 6h4l-4 5h-4zm7 0h4l-4 5h-4z"/><path fill="#ffbd52" d="M23 16h4v6h-4zm13 0h4v6h-4z"/>`;
  const weapon =
    k === 'Grenadier'
      ? '<path stroke="#ffbc22" stroke-width="7" stroke-linecap="round" stroke-dasharray=".1 8" d="M18 36h28"/>'
      : k === 'Rocket'
        ? '<path fill="#696f7d" d="M2 13h10v23H2zM51 13h10v23H51z"/><path fill="#ff6641" d="M2 13l5-8 5 8zm49 0 5-8 5 8z"/>'
        : '<path fill="#53677b" stroke="#111924" d="M27 31h18v2h13v5H27z"/>';
  const hull = `<rect fill="#101923" x="5" y="24" width="52" height="15" rx="7"/><path fill="#e33221" stroke="#ffa191" d="M5 28l4-10h38l10 10zM16 18V9h20l6 9z"/><path stroke="#b1c6d5" stroke-width="${k === 'Tank' ? 5 : 3}" d="M36 13h23"/><path stroke="#648399" stroke-linecap="round" stroke-dasharray=".1 ${k === 'Tank' ? 10 : 18}" stroke-width="7" d="M12 33h39"/>`;
  return (
    '<svg viewBox="0 0 64 42" aria-hidden="true">' +
    (k === 'Gun'
      ? '<path fill="#e45242" d="M3 34h57v6H3zM10 17l6-6h22l6 19H8Z"/><path stroke="#a3b8ce" stroke-width="6" d="M27 17L58 6"/>'
      : vehicle(k)
        ? hull
        : bot +
          weapon +
          (k === 'Sniper'
            ? '<circle cx="41" cy="18" r="8" fill="#3fcedf" stroke="#14233a" stroke-width="4"/>'
            : '')) +
    '</svg>'
  );
}
function describe({ action, aim }) {
  if (action === 'Idle') return t.idle;
  if (action === 'Hold') return t.holding;
  if (action === 'Assault') return t.assaulting;
  if (action.Snipe) return aim ? t.ops.aim : t.moving;
  if (action.Repair) return t.ops.workshop;
  if (action.Breach != null) return t.ops.breach;
  if (action.Bombard) return t.ops.bombard;
  if (action.Board) return t.boarding;
  if (action.Capture) return t.capturing(action.Capture);
  if (action.Attack) return t.attacking;
  return t.moving;
}
export class Hud {
  constructor(camera, cfg, issue, active, selectionTime) {
    this.camera = camera;
    this.cfg = cfg;
    this.issue = issue;
    this.active = active;
    this.selectionTime = selectionTime;
    this.listener = new AbortController();
    const on = (el, type, fn) => el.addEventListener(type, fn, { signal: this.listener.signal });
    this.reports = new Reports(this, on);
    const field = $('field'),
      radar = $('radar');
    const touches = new FieldTouches(camera);
    this.touches = touches;
    this.overlay = new Overlay($('overlay'), radar, camera, cfg);
    $('hud').toggleAttribute('data-wide', cfg.map.sectors.length > 8);
    const startDrag = (e) => {
      const { pointerId, button, clientX: x, clientY: y } = e;
      if (!active() || !buttonMask[button]) return;
      field.setPointerCapture(pointerId);
      const hit = button === 0 ? this.pick(x, y) : null;
      this.drag = {
        pointerId,
        button,
        x,
        y,
        hit,
        end: [x, y],
        panning: button === 1,
        center: [...camera.center],
      };
    };
    on(field, 'pointerdown', (e) => {
      if (e.pointerType === 'touch') {
        if (!active() || (this.drag && !this.drag.touch) || this.radarPointer != null) return;
        // A gesture begun on the HUD or canceled mid-flight must wait for
        // all fingers to lift before starting a new selection or order.
        if (!e.isPrimary && !touches.points.size) return;
        this.hover = null;
        this.drag = touches.down(e);
        if (this.drag) this.drag.hit = this.pick(e.clientX, e.clientY, this.aiming === 'bombard', true);
      } else if (!this.drag && !touches.points.size) startDrag(e);
    });
    const updatePointer = (e) => {
      if (e.pointerType === 'touch') {
        if (e.type === 'pointermove') return touches.move(e);
        const drag = touches.up(e);
        if (drag) finishDrag(drag, e);
        else if (this.drag?.pointerId === e.pointerId) this.drag = null;
        return;
      }
      if (touches.points.size) return;
      const { clientX: x, clientY: y } = e,
        d = this.drag;
      if (d && d.pointerId !== e.pointerId) return;
      this.hover = [x, y];
      if (d) {
        // A left press while panning arrives as pointermove. Start the new
        // selection and discard any pending right click for the old one.
        if (d.button === 2 && e.button === 0 && e.buttons & 1) return startDrag(e);
        d.end = [x, y];
        // Returning to the press point after panning must not issue an order.
        if (d.button === 2 && Math.hypot(d.x - x, d.y - y) >= dragThreshold) d.panning = true;
        if (d.panning) {
          camera.anchor = null;
          camera.center = [
            d.center[0] + (d.x - x) / camera.scale,
            d.center[1] + (d.y - y) / (camera.scale * camera.sin),
          ];
        }
        // Releasing one button while another is down produces pointermove.
        if (!(e.buttons & buttonMask[d.button])) finishDrag(d, e);
      }
      field.style.cursor = this.drag?.panning ? 'grabbing' : this.pick(x, y) ? 'pointer' : 'crosshair';
    };
    const finishDrag = (d, e) => {
      this.drag = null;
      if (d.panning || !active()) return;
      if (d.button === 2) return this.context(d.x, d.y);
      const { clientX: x, clientY: y } = e;
      const add = e.shiftKey || this.adding;
      if (d.touch ? !d.box : Math.hypot(d.x - x, d.y - y) < dragThreshold) {
        const unit = d.hit?.unit && this.state.units.find((u) => u.id === d.hit.unit.id);
        if (d.touch && d.hit?.unit && !unit) return;
        if (d.touch && this.selection.size && !add && (this.aiming || unit?.team !== 1))
          return this.context(d.x, d.y, unit ? { unit } : d.hit ?? null);
        if (unit?.team === 1) this.select(this.squadSelection(unit), null, add);
        else if (this.adding) this.select([], null, true);
        else if (d.hit?.sector) this.select([], d.hit.sector.id);
        else if (d.hit?.pad != null) this.select([], d.hit.pad);
        else {
          if (!e.shiftKey) this.select([]);
          if (unit?.team === 0) this.say('boardHint');
        }
      } else {
        const ids = this.state.units
          .filter((u) => {
            const [a, b] = this.unitScreen(u);
            return u.team === 1 && (a - x) * (a - d.x) <= 0 && (b - y) * (b - d.y) <= 0;
          })
          .map((u) => u.id);
        this.select(ids, null, add);
      }
    };
    on(field, 'pointermove', updatePointer);
    on(field, 'pointerup', updatePointer);
    const cancelDrag = (e) => {
      if (this.drag?.pointerId === e.pointerId || touches.points.has(e.pointerId)) this.resetInput();
    };
    on(field, 'pointercancel', cancelDrag);
    on(field, 'lostpointercapture', cancelDrag);
    on(field, 'contextmenu', (e) => e.preventDefault());
    on(field, 'wheel', (e) => {
      e.preventDefault();
      if (active()) camera.wheel(e.clientX, e.clientY, e.deltaY * (e.deltaMode ? 22 : 1));
    });
    const moveRadar = (e) => {
      const [w, h] = cfg.map.size;
      this.focus([clamp(e.offsetX / radar.clientWidth, 0, 1) * w, clamp(e.offsetY / radar.clientHeight, 0, 1) * h]);
    };
    on(radar, 'pointerdown', (e) => {
      if (!active() || e.button !== 0 || this.radarPointer != null || touches.points.size) return;
      if (e.pointerType === 'touch') {
        if (!e.isPrimary) return;
        this.radarPointer = e.pointerId;
      }
      moveRadar(e);
    });
    on(radar, 'pointermove', (e) => {
      if (active() && this.radarPointer === e.pointerId) moveRadar(e);
    });
    const endRadar = (e) => {
      if (this.radarPointer === e.pointerId) this.radarPointer = null;
    };
    on(radar, 'pointerup', endRadar);
    on(radar, 'pointercancel', endRadar);
    on(radar, 'lostpointercapture', endRadar);
    on(window, 'pointerdown', (e) => {
      // A finger landing on the HUD must not complete a pending field tap.
      if (e.pointerType === 'touch' && e.target !== field && touches.points.size) this.resetInput();
    });
    on(window, 'keydown', (e) => {
      if (!active()) return;
      if (!e.repeat) {
        if (
          e.code === 'KeyV' &&
          this.state.units.some((u) => this.selection.has(u.id) && u.kind === 'Sniper')
        )
          this.toggleAim('snipe');
        if (e.code === 'KeyB' && this.state.units.some((u) => this.selection.has(u.id) && heavy(u)))
          this.toggleAim('bombard');
        if (e.code === 'KeyH') this.order('Hold');
        if (e.code === 'KeyX' && this.selection.size) this.order('Idle');
        if (e.code === 'Escape') this.select([]);
        if (e.code === 'KeyF') this.locate();
      }
      this.keys.add(e.code);
    });
    on(window, 'keyup', (e) => this.keys.delete(e.code));
    on(window, 'blur', () => this.resetInput());
    on(window, 'resize', () => {
      if (touches.points.size || this.radarPointer != null) this.resetInput();
    });
    on($('orders'), 'click', (e) => {
      const cmd = e.target.closest('button')?.dataset.cmd;
      if (!active()) return;
      if (cmd === 'clear') return this.select([]);
      if (cmd === 'add') {
        this.adding = !this.adding;
        this.aiming = null;
        this.until = 0;
        this.lastDraw = -1;
        return;
      }
      if (cmd === 'snipe' || cmd === 'bombard') return this.toggleAim(cmd);
      if (cmd === 'demolish' || cmd === 'confirm' || cmd === 'disarm') {
        if (cmd === 'confirm' && this.armed === this.sector && this.sector != null)
          this.issue([], { Demolish: this.sector });
        this.armed = cmd === 'demolish' ? this.sector : null;
        if (cmd === 'demolish') this.say('warning', this.sector);
        else this.until = 0;
        this.lastDraw = -1;
        return;
      }
      if (cmd === 'cancelTask') {
        const task = this.state.units.find((u) => this.selection.has(u.id) && u.task)?.task;
        if (task) this.issue([], { CancelGroup: task });
        return;
      }
      if (cmd === 'focus') this.locate();
      else if (cmd) this.order(cmd);
    });
    on($('tray'), 'click', (e) => {
      const button = e.target.closest('button');
      if (!button || !active()) return;
      this.armed = null;
      if (button.dataset.unit) this.select([+button.dataset.unit], null, this.adding);
      if (button.hasAttribute('data-replace')) {
        this.replace = this.replace == null ? +button.dataset.replace : null;
        this.say(this.replace == null ? 'cancel' : 'reset');
        this.lastDraw = -1;
        return;
      }
      if (button.dataset.kind) {
        const k = button.dataset.kind;
        if (this.replace != null) {
          issue([], { ReplaceReady: [this.sector, k, this.replace] });
          this.replace = null;
        } else issue([], { Produce: [this.sector, k] });
        this.say('queued', k);
      }
    });
    this.reset();
  }
  toggleAim(mode) {
    this.adding = false;
    this.aiming = this.aiming === mode ? null : mode;
    this.say(!this.aiming ? 'cancel' : mode === 'snipe' ? 'selectAim' : 'selectBuilding');
    this.lastDraw = -1;
  }
  resetInput() {
    this.armed = null;
    this.adding = false;
    this.touches.reset();
    this.radarPointer = null;
    this.lastDraw = -1;
    this.keys = new Set();
    this.drag = null;
    this.hover = null;
    $('field').style.cursor = '';
  }
  reset() {
    this.reports.reset();
    this.replace = null;
    this.aiming = null;
    this.selection = new Set();
    this.pendingOrders = new Map();
    this.sector = null;
    this.state = null;
    this.resetInput();
    this.overlay.reset();
    this.invalidatePanels();
    this.warned = new Set();
    this.lastDraw = -1;
    this.until = 0;
    for (const el of ['radio', 'orders', 'tray']) $(el).textContent = '';
  }
  close() {
    this.listener.abort();
    this.overlay.reset();
  }
  say(key, ...args) {
    this.notice = [key, ...args];
    $('radio').textContent = radioMessage(...this.notice);
    this.until = performance.now() + 3000;
  }
  invalidatePanels() {
    this.lastKey = this.lastOrders = '';
    for (const id of ['red', 'blue']) delete $(id).dataset.hp;
  }
  localize() {
    this.invalidatePanels();
    if ($('radio').textContent) $('radio').textContent = radioMessage(...this.notice);
    this.reports.soundLabel();
    this.reports.update(this.state);
    this.panels(this.state);
    this.overlay.redraw(this);
  }
  focus(p) {
    this.camera.anchor = null;
    this.camera.center = [...p];
    this.camera.target = Math.max(1.65, this.camera.target);
  }
  locate() {
    const u = this.state.units.find((u) => this.selection.has(u.id));
    if (u) this.focus(u.pos);
  }
  squadSelection(unit) {
    // A pending order can split a squad immediately. Only an accepted
    // order can reunite it, since the destination may be blocked.
    const pending = this.pendingOrders.get(unit.id);
    return this.state.units
      .filter(
        (u) =>
          u.team === 1 &&
          u.squad === unit.squad &&
          u.order_id === unit.order_id &&
          this.pendingOrders.get(u.id) === pending,
      )
      .map((u) => u.id);
  }
  select(ids, sector = null, add = false) {
    this.armed = null;
    this.adding = false;
    this.aiming = null;
    this.replace = null;
    this.selectionTime();
    if (!add) this.selection.clear();
    for (const id of ids) this.selection.add(id);
    this.sector = sector;
    this.lastDraw = -1;
    this.until = 0;
  }
  pan(dt) {
    const key = (...codes) => +codes.some((k) => this.keys.has(k));
    const dx = key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft');
    const dy = key('ArrowDown', 'KeyS') - key('KeyW', 'ArrowUp');
    const cam = this.camera;
    if (dx || dy) {
      cam.anchor = null;
      cam.center[0] += (dx * dt * 690) / cam.scale;
      cam.center[1] += (dy * dt * 690) / (cam.scale * cam.sin);
    }
  }
  unitScreen(u) {
    return this.camera.screen(interpolate(u, this.alpha), 1.1);
  }
  pick(x, y, buildingsOnly = false, touch = false) {
    if (!this.state) return;
    const cam = this.camera;
    // A nearby unit should be easier to tap without obscuring a factory,
    // flag or workshop that would otherwise be directly under the finger.
    let closest = 1,
      hit,
      near,
      radius = touch && !buildingsOnly ? 21 : 0;
    for (const u of this.state.units) {
      const [a, b] = this.unitScreen(u);
      const distance = Math.hypot(x - a, y - b);
      const d = distance / Math.max(12, cam.scale * (vehicle(u.kind) ? 2 : 1.23));
      if (d < closest) {
        hit = { unit: u };
        closest = d;
      } else if (distance < radius) {
        near = { unit: u };
        radius = distance;
      }
    }
    if (hit && !buildingsOnly) return hit;
    const [gx, gy] = cam.ground(x, y);
    const wall = this.cfg.map.walls.findIndex(
      ([l, t, r, b], i) => this.state.walls[i] > 0 && gx >= l && gx <= r && gy >= t && gy <= b,
    );
    if (wall >= 0) return { wall };
    for (const [i, [pad, p]] of this.cfg.map.workshops.entries()) {
      const [a, b] = cam.screen(p, 1.7);
      const [, ly] = cam.screen(p, 3.9);
      if (
        (Math.abs(p[0] - gx) < 3 &&
          (Math.abs(p[1] - gy) < 2.8 || Math.hypot(x - a, y - b) < cam.scale * 3.2)) ||
        (Math.abs(x - a) < (this.overlay.compact ? 13 : 44) && Math.abs(y - ly) < 12) ||
        (touch && Math.hypot(x - a, y - ly) < 21)
      )
        return { pad, p, workshop: i };
    }
    for (const s of this.state.sectors) {
      const f = this.state.factories.find((f) => f.sector === s.id);
      const [a, b] = cam.screen(s.point),
        [cx, cy] = cam.screen(f?.pos ?? s.point, f || s.locked ? 1.9 : 0);
      const [lx, ly] = this.overlay.label(s);
      if (
        Math.hypot(x - a, y - b) < Math.max(touch ? 22 : 19, cam.scale * (s.locked ? 5 : 3.2)) ||
        Math.hypot(x - cx, y - cy) < Math.max(touch ? 22 : 18, cam.scale * 3.7) ||
        (Math.abs(x - lx) < 44 && Math.abs(y - ly) < (touch ? 20 : 14))
      )
        return { sector: s, factory: f };
    }
    return near;
  }
  context(x, y, hit = this.pick(x, y, this.aiming === 'bombard')) {
    const p = this.camera.ground(x, y);
    if (!this.selection.size) {
      this.say('selectFirst');
      return;
    }
    if (this.aiming === 'bombard') {
      this.aiming = null;
      this.until = 0;
      this.lastDraw = -1;
      if (hit?.factory?.hp) this.order({ Bombard: { Factory: hit.factory.sector } }, hit.factory.pos);
      else if (this.state.workshops[hit?.workshop]?.hp)
        this.order({ Bombard: { Workshop: hit.workshop } }, hit.p);
      else if (hit?.sector?.locked && hit.sector.owner === 2) this.order('Assault', hit.sector.point);
      else this.say('targetUnavailable');
      return;
    }
    if (this.aiming === 'snipe') {
      this.aiming = null;
      this.until = 0;
      this.lastDraw = -1;
      if (hit?.unit?.team === 2 && vehicle(hit.unit.kind)) this.order({ Snipe: hit.unit.id }, hit.unit.pos);
      else this.say('aimBlocked');
      return;
    }
    if (hit?.wall != null) this.order({ Breach: hit.wall }, p);
    else if (hit?.pad != null && this.state.workshops[hit.workshop].hp) {
      if (!this.state.sectors.some((s) => s.id === hit.pad && s.owner === 1))
        return this.say('workshopUnavailable');
      const canRepair = this.state.units.some(
        (u) => this.selection.has(u.id) && u.team === 1 &&
          (u.kind === 'Car' || u.kind === 'Tank') && u.hp < this.cfg.balance.units[kinds.indexOf(u.kind)].hp,
      );
      if (!canRepair) return this.say('damagedVehicleRequired');
      this.order({ Repair: hit.pad }, hit.p);
    } else if (hit?.unit?.team === 0) this.order({ Board: hit.unit.id }, hit.unit.pos);
    else if (hit?.unit?.team === 2) this.order({ Attack: hit.unit.id }, hit.unit.pos);
    else if (hit?.sector?.locked && hit.sector.owner === 2) this.order('Assault', hit.sector.point);
    else if (hit?.sector && !hit.sector.locked) this.order({ Capture: hit.sector.id }, hit.sector.point);
    else this.order({ Move: p }, p);
  }
  order(action, p) {
    if (!this.active() || !this.selection.size) return;
    this.adding = false;
    this.aiming = null;
    let ids = [...this.selection];
    if (action === 'Idle') {
      const groups = new Set(
        [...this.state.tasks, ...this.state.musters]
          .filter((m) => m.team === 1 && this.selection.has(m.leader))
          .map((m) => m.id),
      );
      for (const id of groups) this.issue([], { CancelGroup: id });
      if (groups.size) {
        ids = ids.filter((id) => !groups.has(this.state.units.find((u) => u.id === id)?.task));
        if (!ids.length) return this.say('cancel');
      }
    }
    this.issue(ids, action);
    // Each click has a distinct recipient list, even within a single tick.
    for (const id of ids) this.pendingOrders.set(id, ids);
    this.overlay.ping = p ? { p, start: performance.now() } : null;
    if (
      action.Capture &&
      this.state.units.filter((u) => this.selection.has(u.id)).every((u) => vehicle(u.kind))
    )
      this.say('needInfantry');
    else if (
      action === 'Assault' &&
      this.state.units.filter((u) => this.selection.has(u.id)).every((u) => !heavy(u))
    )
      this.say('needHeavy');
    else if (action === 'Hold') this.say('hold');
    else if (action === 'Idle') this.say('cancel');
  }
  draw(s, alpha, events, fx) {
    if (s.tick !== this.state?.tick) this.pendingOrders.clear();
    const changed = s.tick !== this.state?.tick;
    this.state = s;
    if (changed || events.length) this.reports.update(s, events);
    this.alpha = alpha;
    for (const e of events) {
      if (e.Left && this.selection.delete(e.Left[0])) this.selection.add(e.Left[1]);
      if (e.Ejected) this.selection.delete(e.Ejected[0]);
      if (e.Notice?.[0] === 1) this.say(e.Notice[1]);
      if (e.Taken) this.say(e.Taken[1] === 1 ? 'taken' : 'lost', e.Taken[0]);
      if (e.Destroyed) {
        const [site] = e.Destroyed;
        this.say('destroyed', site.Factory ?? this.cfg.map.workshops[site.Workshop][0], site.Factory != null);
      }
      if (e.Spawn?.[1] === 1) this.say('spawn', e.Spawn[0], e.Spawn[2]);
      if (e.Boarded && s.units.find((u) => u.id === e.Boarded[1])?.team === 1) {
        this.say(s.units.find((u) => u.id === e.Boarded[1]).kind === 'Gun' ? 'abandoned' : 'boarded');
        if (this.selection.delete(e.Boarded[0]) && !this.selection.size) this.selection.add(e.Boarded[1]);
      }
      if (e.Reserve === 1) this.say('reserve');
    }
    if (performance.now() > this.until) $('radio').textContent = '';
    for (const id of this.selection)
      if (!s.units.some((u) => u.id === id && u.team === 1)) this.selection.delete(id);
    if (!this.selection.size) this.adding = false;
    if (this.lastDraw !== s.tick || this.selectionKey !== [...this.selection].join()) {
      this.lastDraw = s.tick;
      this.selectionKey = [...this.selection].join();
      this.panels(s);
    }
    this.overlay.draw(s, alpha, events, fx, this);
  }
  panels(s) {
    const b = this.cfg.balance;
    const selected = s.units.filter((u) => this.selection.has(u.id)).sort(byId);
    const sector = s.sectors.find((v) => v.id === this.sector),
      f = s.factories.find((v) => v.sector === this.sector);
    const spec = (k) => b.units[kinds.indexOf(k)];
    $('timer').textContent = time(s.tick / 20);
    for (const base of s.bases) {
      const el = $(base.team === 1 ? 'red' : 'blue');
      if (el.dataset.hp !== String(base.hp)) {
        const level = base.team === 2 && this.cfg.difficulty;
        const difficulty = level ? t.skirmish.levels[level][0] : '';
        const label = base.team === 1 ? t.ourBase : t.enemyBase;
        const rank = difficulty ? `<span class="ai-level"> · ${difficulty}</span>` : '';
        el.title = difficulty ? t.skirmish.difficulty + ' · ' + difficulty : '';
        const percent = Math.ceil((100 * base.hp) / b.base_hp);
        el.innerHTML = `<strong>${symbol[base.team]} ${label}${rank}</strong><em>${percent}%</em><i></i>`;
        setHealthBar(el.querySelector('i'), base.hp, b.base_hp);
        el.dataset.hp = base.hp;
      }
    }
    const army = s.units.filter((u) => u.team === 1).length;
    const free = this.cfg.limit - army;
    $('army').textContent = t.ops.army + '  ' + army + '/' + this.cfg.limit;
    $('army').classList.toggle('full', free < 3);
    const bonus =
      5 * this.cfg.map.workshops.filter(([id]) => s.sectors.find((v) => v.id === id)?.owner === 1).length;
    for (const plant of s.factories) {
      if (
        !s.sectors.some(
          (v) => v.id === plant.sector && v.owner === 1 && plant.work >= spec(plant.kind).seconds * 2000,
        )
      ) {
        this.warned.delete(plant.sector);
        continue;
      }
      if (!this.warned.has(plant.sector)) {
        this.warned.add(plant.sector);
        if (free >= quantity(plant.kind)) this.say('blocked', plant.sector);
      }
    }
    const num = s.sectors.filter((v) => v.owner === 1).length,
      activePlants = s.factories.filter((f) => f.hp > 0),
      plants = activePlants.filter((f) => s.sectors.find((a) => a.id === f.sector).owner === 1).length;
    $('counts').innerHTML =
      `<span>${t.sectors} ${num}/${s.sectors.length}</span>` +
      `<span class="red">${t.factories} ${plants}/${activePlants.length}</span>`;
    const tray = $('tray');
    const touch = touchUI();
    const specials = [];
    if (selected.some((u) => u.kind === 'Sniper'))
      specials.push(['snipe', this.aiming === 'snipe' ? '◎ ' + t.cancel : t.ops.snipe + (touch ? '' : ' · V')]);
    if (selected.some(heavy))
      specials.push(['bombard', this.aiming === 'bombard' ? '◎ ' + t.cancel : t.ops.bombard + (touch ? '' : ' · B')]);
    if (selected.some((u) => u.kind === 'Gun')) specials.push(['LeaveGun', t.ops.leave]);
    if (selected.some((u) => u.task)) specials.push(['cancelTask', t.ops.cancelGroup]);
    if (sector?.owner === 1 && f?.hp) {
      if (this.armed === sector.id)
        specials.push(['confirm', t.ops.confirm + ' · ' + t.factoryLabel(sector.id)], ['disarm', t.cancel]);
      else specials.push(['demolish', t.ops.demolish]);
    } else this.armed = null;
    const cmd = selected.length || specials.length ? JSON.stringify([selected.length > 0, specials, touch, this.adding]) : '';
    if (this.lastOrders !== cmd) {
      $('orders').innerHTML = cmd
        ? specials
            .map(([key, label]) => `<button data-cmd="${key}" class="special">${label}</button>`)
            .join('') +
          (selected.length
            ? `<button data-cmd="Hold">${t.hold} <kbd>H</kbd></button>
           <button data-cmd="Idle">${t.cancel} <kbd>X</kbd></button>
           <button data-cmd="focus">${t.focus} <kbd>F</kbd></button>`
            : '') +
          (selected.length && touch
            ? `<button data-cmd="add" aria-pressed="${this.adding}">${t.touch.add}</button>
               <button data-cmd="clear">${t.touch.clear}</button>`
            : '')
        : '';
      this.lastOrders = cmd;
    }
    let html, key;
    if (sector) {
      const ours = sector.owner === 1;
      const pad = s.workshops[this.cfg.map.workshops.findIndex(([id]) => id === sector.id)];
      if (!ours || f?.ready_since == null || this.replace !== f.serial) this.replace = null;
      key =
        's' +
        sector.id +
        sector.owner +
        f?.kind +
        f?.next +
        ':' +
        f?.serial +
        ':' +
        f?.blocked +
        ':' +
        this.replace;
      const label = t.ownership[sector.owner];
      const title = sector.locked ? t.base : f ? t.factory : t.point;
      html = `<div><small style="color:${team[sector.owner]}">${symbol[sector.owner]} ${label.toUpperCase()} &nbsp; / &nbsp; ${sector.id}</small><h3>${title} <span id="condition"></span></h3><p id="job"></p></div>`;
      if (ours && f?.hp)
        html +=
          '<div class="members">' +
          (this.cfg.campaign?.production ?? kinds.filter((k) => k !== 'Gun'))
            .map(
              (k) =>
                `<button data-qty="×${quantity(k)}" title="${t.roles[k]} · ${t.seconds(spec(k).seconds)}" class="${k === f.next ? 'queued' : ''}" data-kind="${k}">${portrait(k)}${t.units[k]}</button>`,
            )
            .join('') +
          '</div>';
      if (ours && f?.blocked)
        html += `<button class="replace" data-replace="${f.serial}">${this.replace != null ? t.cancel : t.ops.replace}</button>`;
      if (key !== this.lastKey) {
        const scroll = touch && this.lastPlant === sector.id ? tray.querySelector('.members')?.scrollLeft : 0;
        tray.innerHTML = html;
        const list = tray.querySelector('.members');
        if (list && scroll) list.scrollLeft = scroll;
      }
      const job = $('job');
      if (f) $('condition').textContent = f.hp ? Math.ceil((100 * f.hp) / b.factory_hp) + '%' : t.ops.ruins;
      if (f?.hp === 0) job.textContent = t.ops.offline;
      else if (f && ours) {
        const seconds = Math.ceil((spec(f.kind).seconds * 2000 - f.work) / (f.rate * 20));
        const remaining = seconds
          ? t.seconds(seconds)
          : free < quantity(f.kind)
            ? t.ops.need + ' ' + quantity(f.kind) + ' · ' + t.ops.free + ' ' + free
            : t.clearExit;
        job.innerHTML =
          `${t.units[f.kind]} · <b>${remaining}</b> ×${t.rate(f.rate / 100)}` +
          `<br>${t.next} · ${t.units[f.next]} · ${t.ops.postBonus} +${bonus}%`;
      } else if (pad && !sector.locked) {
        job.textContent =
          t.ops.workshop +
          ' · ' +
          (pad.hp ? Math.ceil((100 * pad.hp) / b.workshop_hp) + '%' : t.ops.ruins) +
          ' · ' +
          (ours ? t.ops.postBonus + ' +5%' : t.capture);
      } else job.textContent = sector.locked ? t.armor : ours ? t.controlled : t.capture;
    } else if (selected.length) {
      const u = selected[0],
        squad = selected.every((a) => a.squad === u.squad);
      const members = squad ? s.units.filter((a) => a.squad === u.squad).sort(byId) : selected;
      key = 'u' + this.selectionKey + '|' + members.map((a) => a.id + '-' + a.rank).join();
      if (key !== this.lastKey) {
        tray.innerHTML = `<div><small>${squad ? t.squad(u.squad) : t.group} &nbsp; / &nbsp; ${t.selected(selected.length)}</small><h3>${squad ? t.units[u.kind] : t.multiple}</h3><p id="job"></p><p id="attributes"></p></div><div class="members">${members
          .map(
            (a) =>
              `<button class="${this.selection.has(a.id) ? 'active' : ''}" title="${t.select} ${t.unitId(a.id)} · ${t.roles[a.kind]}" data-unit="${a.id}">${portrait(a.kind)}${t.unitId(a.id)}${'★'.repeat(a.rank)}<i class="progress"></i></button>`,
          )
          .join('')}</div>`;
      }
      const job =
        u.workshop != null
          ? u.repair_at > s.tick
            ? t.ops.paused + ' ' + ((u.repair_at - s.tick) / 20).toFixed(1)
            : t.ops.repair
          : u.manual && u.action === 'Hold'
            ? t.ops.busy
            : describe(u);
      const operator = u.pilot != null ? t.ops.crew + ' №' + u.pilot + ' · ' : '';
      $('job').textContent = job + (u.task ? ' · ' + t.ops.task + ' ' + u.task : '');
      $('attributes').innerHTML =
        operator +
        '<b>' +
        '★'.repeat(u.rank) +
        ' ' +
        t.ops.xp +
        ' ' +
        Math.floor(u.xp + 1e-8) +
        (u.rank === 2 ? '' : '/' + (u.rank === 1 ? 250 : 100)) +
        '</b> · ' +
        u.hp +
        '/' +
        spec(u.kind).hp;
      tray.querySelectorAll('.progress').forEach((el, i) => {
        const member = members[i];
        setHealthBar(el, member.hp, spec(member.kind).hp);
      });
    } else {
      key = touch ? 'touch' : 'empty';
      if (key !== this.lastKey) {
        const chapter = this.cfg.campaign && t.story.chapters[this.cfg.campaign.mission - 1];
        const tip = this.cfg.map.empty.some((u) => u.kind === 'Tank') ? t.tip : t.skirmish.tip;
        const hint = touch
          ? t.touch.hint
          : `<b>${t.left}</b> &nbsp; ${t.selectHint} &nbsp; · &nbsp; <b>${t.right}</b> &nbsp; ${t.orderHint}`;
        tray.innerHTML =
          `<div><small>${t.objective} &nbsp; / &nbsp; ${t.redTeam}</small><h3>${chapter?.short ?? t.mission}</h3>` +
          `<p>${hint}<br>${chapter?.goal ?? tip}</p></div>`;
      }
    }
    this.lastPlant = sector?.id;
    this.lastKey = key;
  }
}
