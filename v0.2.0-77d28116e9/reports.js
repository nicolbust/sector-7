import { t } from './i18n.js';
import { portrait } from './hud.js';
import { audio } from './audio.js';

const $ = (id) => document.getElementById(id);
const operator = (u) => u.pilot ?? u.id;
const at = (s, id) => s.units.find((u) => u.id === id);
const reporter = (s, id) => s.units.find((u) => u.team === 1 && operator(u) === id);

// Keep game ticks and robot IDs, so paused alerts and transferred pilots stay valid.
export class Reports {
  constructor(hud, on) {
    this.hud = hud;
    this.reset();
    on($('sound'), 'click', () => {
      if (audio.toggleEffects()) audio.signal(false);
      this.soundLabel();
    });
    on($('reports'), 'click', (e) => {
      const btn = e.target.closest('button');
      if (!btn || !hud.active()) return;
      const s = hud.state,
        r = this.current.get(btn.dataset.key);
      if (!r) return;
      const u = reporter(s, r.robot);
      if (btn.dataset.op === 'cancel') {
        if ([...s.tasks, ...s.musters].some((task) => task.id === r.task && task.team === 1))
          hud.issue([], { CancelGroup: r.task });
        return;
      }
      if (btn.dataset.op === 'group') {
        const ids = s.units
          .filter((v) => v.team === 1 && (r.lost ? v.waiting === r.task : v.task === r.task))
          .map((v) => v.id);
        if (ids.length) hud.select(ids);
      }
      if (btn.dataset.op === 'unit' && u) hud.select([u.id]);
      hud.focus(btn.dataset.op === 'unit' && u ? u.pos : r.pos);
    });
  }
  soundLabel() {
    const sound = $('sound');
    sound.textContent = audio.effects ? '◖))' : '◖×';
    sound.title = t.ops.sound;
    sound.setAttribute('aria-label', t.ops.sound);
    sound.setAttribute('aria-pressed', String(audio.effects));
  }
  reset() {
    this.notes = [];
    this.current = new Map();
    this.serial = 0;
    this.last = '';
    $('reports').replaceChildren();
    this.soundLabel();
  }
  update(s, events = []) {
    const unit = (id) => at(s, id);
    const note = (kind, u, detail = '', pos = u?.pos, extra = {}) => {
      if (!pos) return;
      this.notes.unshift({
        key: 'n' + ++this.serial,
        kind,
        detail,
        pos,
        robot: u ? operator(u) : null,
        until: s.tick + 130,
        ...extra,
      });
    };
    for (const e of events) {
      if (e.Promoted?.[1] === 1) note('promoted', unit(e.Promoted[0]), '★'.repeat(e.Promoted[2]));
      if (e.Boarded) {
        const u = unit(e.Boarded[1]);
        if (u?.team === 1) note(u.kind === 'Gun' ? 'abandoned' : 'boarded', u);
      }
      if (e.Breached?.[2] === 1) {
        const [l, y, r, b] = this.hud.cfg.map.walls[e.Breached[0]];
        note('clear', reporter(s, e.Breached[1]), '', [(l + r) / 2, (y + b) / 2]);
      }
      if (e.Serviced?.[1] === 1) note('done', unit(e.Serviced[0]));
      if (e.CommanderLost?.[1] === 1) {
        const [id, , p, task] = e.CommanderLost;
        note('lost', unit(id), '', p, { lost: true, task });
      }
      if (e.Ejected?.[2] === 1) note('open', null, '', e.Ejected[3]);
      if (e.Ejected?.[2] === 2) note('crewHit', unit(e.Ejected[1]), '', e.Ejected[3]);
    }
    this.notes = this.notes.filter((n) => n.until > s.tick).slice(0, 3);
    const rows = [];
    const base = s.bases.find((b) => b.team === 1);
    if (base?.hit != null && s.tick - base.hit < 100)
      rows.push({ key: 'base', urgent: true, text: t.underFire, pos: base.pos });
    for (const f of s.factories) {
      if (
        f.hp &&
        f.hit != null &&
        s.tick - f.hit < 100 &&
        s.sectors.some((v) => v.id === f.sector && v.owner === 1)
      ) {
        const percent = Math.ceil((100 * f.hp) / this.hud.cfg.balance.factory_hp);
        rows.push({
          key: 'factory' + f.sector,
          urgent: true,
          text: t.factory + ' ' + f.sector + ' · ' + percent + '%',
          pos: f.pos,
        });
      }
    }
    for (const f of s.sectors)
      if (f.owner === 1 && f.claimant === 2)
        rows.push({ key: 'flag' + f.id, urgent: true, text: t.losing(f.id), pos: f.point });
    for (const a of s.units) {
      if (!a.aim || a.team !== 2) continue;
      const u = unit(a.action.Snipe);
      if (u?.team !== 1) continue;
      rows.push({
        key: 'aim' + a.id + '-' + u.id,
        robot: operator(u),
        urgent: true,
        text: t.ops.danger + ' ' + ((60 - a.aim) / 20).toFixed(1),
        pos: u.pos,
      });
    }
    for (const m of s.musters) {
      if (m.team !== 1 || s.tasks.some((task) => task.id === m.id) || !reporter(s, m.robot)) continue;
      rows.push({
        key: 'mission' + m.id,
        task: m.id,
        forming: true,
        robot: m.robot,
        pos: m.at,
        text: t.ops.forming + ' ' + m.sector,
      });
    }
    for (const m of s.tasks) {
      if (m.team !== 1) continue;
      const message = m.reason ?? m.phase.toLowerCase();
      rows.push({
        key: 'mission' + m.id,
        counter: m.counter,
        task: m.id,
        robot: m.robot,
        pos: m.at,
        text:
          t.ops[message] +
          ' ' +
          m.sector +
          ' · ' +
          s.units.filter((v) => v.task === m.id).length,
      });
    }
    rows.push(...this.notes.slice(0, Math.max(0, 3 - rows.length)));
    // A counterattack can reuse the defensive task and its buttons.
    const fresh = rows.find((r) => !this.current.has(r.key) || (r.counter && !this.current.get(r.key).counter));
    if (fresh) audio.signal(fresh.urgent);
    this.current = new Map(rows.map((r) => [r.key, r]));
    const html = rows
      .map((r) => {
        const u = reporter(s, r.robot);
        const button = (op, label, title = '') =>
          '<button data-op="' +
          op +
          '" data-key="' +
          r.key +
          '" title="' +
          title +
          '">' +
          label +
          '</button>';
        return (
          '<div class="dispatch' +
          (r.urgent ? ' urgent' : '') +
          '">' +
          (u ? button('unit', portrait(u.crew?.kind ?? u.kind), t.select + ' №' + r.robot) : '') +
          button('text', r.text ?? t.ops[r.kind] + ' ' + r.detail) +
          (r.task
            ? (r.forming ? '' : button('group', t.ops.selectGroup)) + (r.lost ? '' : button('cancel', t.ops.cancelGroup))
            : '') +
          '</div>'
        );
      })
      .join('');
    if (html !== this.last) {
      // Keep the same buttons between pointerdown and click during a countdown.
      const root = $('reports');
      const buttons = root.querySelectorAll('button[data-op="text"]');
      const layout = html.replace(/(data-op="text"[^>]*>)[^<]*/g, '$1');
      if (this.layout === layout && buttons.length === rows.length) {
        buttons.forEach((button, i) => {
          const r = rows[i];
          const text = r.text ?? t.ops[r.kind] + ' ' + r.detail;
          if (button.textContent !== text) button.textContent = text;
        });
      } else {
        root.innerHTML = html;
        this.layout = layout;
      }
      this.last = html;
    }
  }
}
