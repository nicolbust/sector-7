import { drawPlan, missionTargets } from './tactical.js';
import { interpolate, mix, clamp } from './render.js';
import { team, symbol, kinds, healthColor } from './hud.js';
import { t as labels } from './i18n.js';
const tau = Math.PI * 2;
function ring(c, x, y, r, color, w = 1, ratio = 1, fraction = 1) {
  c.beginPath();
  c.ellipse(x, y, r, r * ratio, 0, -Math.PI / 2, tau * fraction - Math.PI / 2);
  c.strokeStyle = color;
  c.lineWidth = w;
  c.stroke();
}
function disk(c, x, y, r, col) {
  c.fillStyle = col;
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fill();
}
function line(c, a, b, col, w = 1) {
  c.beginPath();
  c.moveTo(...a);
  c.lineTo(...b);
  c.strokeStyle = col;
  c.lineWidth = w;
  c.stroke();
}
const vehicle = (k) => k === 'Tank' || k === 'Car' || k === 'Gun';
export class Overlay {
  constructor(canvas, radar, cam, cfg) {
    this.canvas = canvas;
    this.c = canvas.getContext('2d');
    this.r = radar.getContext('2d');
    this.cam = cam;
    this.map = cfg.map;
    this.targets = missionTargets(this.map, cfg.campaign?.targets);
    this.plan = document.createElement('canvas');
    this.plan.width = radar.width;
    radar.height = Math.round(radar.width * this.map.size[1] / this.map.size[0]);
    radar.style.aspectRatio = this.map.size.join(' / ');
    this.wallHp = cfg.wallHp;
    this.b = cfg.balance;
    this.reset();
  }
  reset() {
    this.planDirty = true;
    this.effects = [];
    this.ping = null;
    this.last = -1;
  }
  label(s) {
    const f = this.map.sectors.find((a) => a.id === s.id).exit;
    if (s.locked) {
      const [x, y] = this.cam.screen(s.point, 4.3);
      return [
        clamp(
          x + (s.point[0] < this.map.size[0] / 2 ? -1 : 1) * this.cam.scale * 4.6,
          x < 0 ? x : 45,
          x > innerWidth ? x : innerWidth - 45,
        ),
        y - this.cam.scale * this.cam.sin * 2,
      ];
    }
    return this.cam.screen([s.point[0], s.point[1] - (f ? 9.7 : 3.35)], f ? 5.2 : 0);
  }
  radar(s, selected) {
    const c = this.r,
      w = c.canvas.width,
      h = c.canvas.height;
    const px = ([x, z]) => [(x / this.map.size[0]) * w, (z / this.map.size[1]) * h];
    if (this.planDirty) {
      drawPlan(this.plan, this.map, this.targets, s);
      this.planDirty = false;
    }
    c.drawImage(this.plan, 0, 0);
    for (const u of s.units) disk(c, ...px(u.pos), 4, selected.has(u.id) ? '#fff' : team[u.team]);
    c.lineWidth = 3;
    c.strokeStyle = '#f6f4dbda';
    const [x, y] = px(this.cam.ground(0, 0)),
      [a, b] = px(this.cam.ground(innerWidth, innerHeight));
    c.strokeRect(
      Math.max(x, 2),
      Math.max(y, 2),
      Math.min(w - 2, a) - Math.max(x, 2),
      Math.min(h - 2, b) - Math.max(y, 2),
    );
  }
  sectors(s, hud) {
    const { c, cam } = this;
    const badges = [];
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '700 13px Exo';
    for (const sec of s.sectors) {
      const col = team[sec.owner],
        f = s.factories.find((v) => v.sector === sec.id);
      if (!sec.locked) {
        const [x, y] = cam.screen(sec.point),
          r = cam.scale * 3.55;
        c.setLineDash([5, 4]);
        ring(c, x, y, r, '#33241896', 3, cam.sin);
        ring(c, x, y, r, col, 1.75, cam.sin);
        c.setLineDash([]);
        if (sec.progress)
          ring(c, x, y, r, team[sec.claimant], 5, cam.sin, sec.progress / this.b.capture_ticks);
        if (!f) {
          line(c, [x, y], [x, y - cam.scale * 2.6], '#302929', 3);
          disk(c, x, y - cam.scale * 2.6, 5, col);
        }
      }
      const [x, y] = this.label(sec);
      const duration = f && this.b.units[kinds.indexOf(f.kind)].seconds * 2000;
      const left = f?.hp && Math.ceil((duration - f.work) / (f.rate * 20));
      const text =
        symbol[sec.owner] +
        '  ' +
        (f ? labels.factoryLabel(sec.id) : sec.locked ? labels.baseLabel(sec.id) : labels.postLabel(sec.id)) +
        (f?.hp === 0
          ? ' · ' + labels.ops.ruins
          : f && sec.owner
            ? '   ' + (left ? labels.seconds(left) : labels.ready)
            : '');
      const w = c.measureText(text).width + 16;
      badges.push([x, y, w / 2, this.targets.has(sec.id) ? 24 : 12]);
      if (this.targets.has(sec.id)) {
        c.fillStyle = '#ffc336';
        c.beginPath();
        c.moveTo(x - 7, y - 24);
        c.lineTo(x + 7, y - 24);
        c.lineTo(x, y - 15);
        c.fill();
      }
      c.fillStyle = '#111e2aee';
      c.beginPath();
      c.roundRect(x - w / 2, y - 12, w, 24, 5);
      c.fill();
      c.strokeStyle = sec.id === hud.sector ? 'white' : col;
      c.lineWidth = 1.4;
      c.stroke();
      c.fillStyle = col;
      c.fillText(text, x, y);
      if (f?.hp && sec.owner) {
        c.fillStyle = col;
        c.fillRect(x - w / 2 + 4, y + 9, ((w - 8) * f.work) / duration, 3);
      }
    }
    return badges;
  }
  get compact() {
    return this.map.sectors.length > 8 && this.cam.scale < 10;
  }
  emit(s, events, fx) {
    const t = s.tick / 20;
    // Clear the old hit sprites where the 3D blast takes over, including lingering smoke.
    const clearImpact = ([x, z], radius) => {
      this.effects = this.effects.filter(
        (e) => (e.type !== 'impact' && e.type !== 'smoke') || Math.hypot(e.p[0] - x, e.p[1] - z) > radius,
      );
    };
    for (const e of events) {
      if (e.Shot) {
        const [, k, a, p] = e.Shot;
        this.effects.push({ t, k, a, p, type: 'shot', life: this.b.units[kinds.indexOf(k)].flight / 20 });
      }
      if (e.Hit) {
        const [k, p] = e.Hit;
        const heavy = !['Car', 'Rifle'].includes(k);
        this.effects.push({
          t,
          p,
          type: 'impact',
          life: heavy ? 0.44 : 0.13,
          r: heavy ? 1.2 : 0.4,
        });
        if (fx && heavy)
          for (let i = 0; i < 3; i++)
            this.effects.push({ t, p, type: 'smoke', life: 1.4 + i * 0.24, r: 0.55 + i * 0.22, d: i - 1 });
      }
      if (e.Lost) clearImpact(e.Lost[1], vehicle(e.Lost[2]) ? 2.2 : 0.85);
      if (e.Destroyed) {
        const [site] = e.Destroyed;
        const target =
          site.Factory != null
            ? s.factories.find((f) => f.sector === site.Factory)
            : s.workshops[site.Workshop];
        clearImpact(target.pos, 4);
      }
      if (e.Finish != null) {
        for (const b of s.bases) if (!b.hp) clearImpact(b.pos, 4);
      }
    }
    if (fx && s.winner == null && s.tick !== this.last) {
      for (const u of s.units)
        if (
          vehicle(u.kind) &&
          s.tick % 3 === 0 &&
          Math.hypot(u.pos[0] - u.prev[0], u.pos[1] - u.prev[1]) > 0.01
        ) {
          this.effects.push({ t, p: u.prev, type: 'dust', life: 0.92, r: 0.88, d: 1 });
          if (u.kind === 'Tank') this.effects.push({ t, p: u.prev, type: 'track', life: 4.5, dir: u.facing });
        }
      if (s.tick % 9 === 0)
        for (const f of s.factories)
          if (f.work && f.hp > this.b.factory_hp * 0.5) {
            const [x, z] = f.pos;
            this.effects.push({
              t,
              p: [x + (s.tick % 2 ? 1.13 : -1.13), z - 0.91],
              type: 'smoke',
              life: 1.7,
              r: 0.62,
              d: 1,
              h: 5.5,
            });
          }
    }
    this.last = s.tick;
    this.effects = this.effects.filter((e) => t - e.t < e.life).slice(-380);
  }
  particles(t, fx) {
    const { c, cam } = this,
      sc = cam.scale;
    for (const e of this.effects) {
      const f = clamp((t - e.t) / e.life, 0, 1);
      if (e.type === 'shot') {
        const Grenade = e.k === 'Grenadier';
        const at = (q) =>
          cam.screen(
            e.a.map((n, i) => mix(n, e.p[i], q)),
            1.45 + (Grenade ? 4 * Math.sin(q * Math.PI) : 0),
          );
        if (Grenade && f < 0.44) continue;
        const progress = Grenade ? (f - 0.44) / 0.56 : f;
        const [x, y] = at(progress);
        if (fx && f < 0.32) disk(c, ...at(0), sc * 0.5, '#ffec77ad');
        line(
          c,
          at(Math.max(0, progress - 0.28)),
          [x, y],
          Grenade ? '#ffffffd9' : '#ffb523b0',
          Grenade ? 1.4 : 3,
        );
        if (Grenade) {
          disk(c, x, y, Math.max(4, 0.32 * sc), '#301f15');
          disk(c, x, y, Math.max(3, 0.25 * sc), '#ffcb16');
        } else line(c, at(Math.max(0, f - 0.17)), [x, y], '#fffacd', 1.6);
      } else if (e.type === 'impact') {
        const [x, y] = cam.screen(e.p, 0.9),
          r = Math.max(2, sc * e.r * (0.2 + f));
        c.globalAlpha = 1 - f;
        const g = c.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, '#ffffda');
        g.addColorStop(0.28, '#ffcf44');
        g.addColorStop(0.65, '#ff5806d0');
        g.addColorStop(1, '#ec441000');
        disk(c, x, y, r, g);
        if (fx)
          for (let j = 0; j < 9; j++) {
            const a = j * 2.4 + e.p[0],
              dx = Math.sin(a) * r,
              dy = Math.cos(a) * r;
            line(c, [x + dx * 0.77, y + dy * 0.77], [x + dx * 1.55, y + dy * 1.55], '#ffe892', 1.6);
          }
      } else if (fx && e.type === 'track') {
        c.globalAlpha = (1 - f) * 0.42;
        for (const side of [-1, 1]) {
          const [a, b] = e.dir,
            p = [e.p[0] + side * b * 1.3, e.p[1] - side * a * 1.3];
          line(c, cam.screen(p), cam.screen([p[0] + a * 0.23, p[1] + b * 0.23]), '#563424', sc * 0.42);
        }
      } else if (fx) {
        const dust = e.type === 'dust';
        const [x, y] = cam.screen([e.p[0] + f * (e.d + 0.5), e.p[1]], (e.h || 0.2) + f * (dust ? 0.9 : 3.5));
        c.globalAlpha = (1 - f) * 0.64;
        const r = sc * e.r * (0.28 + f);
        const gradient = c.createRadialGradient(x, y, 0, x, y, r);
        gradient.addColorStop(0, dust ? '#ffe5a3' : e.h > 4 ? '#e0ddd6' : '#393643');
        gradient.addColorStop(1, 'transparent');
        disk(c, x, y, r, gradient);
      }
      c.globalAlpha = 1;
    }
  }
  draw(s, alpha, events, fx, hud) {
    if (events.some((e) => e.Taken || e.Destroyed || e.Breached)) this.planDirty = true;
    this.emit(s, events, fx);
    this.frame = { s, alpha, fx };
    this.redraw(hud);
  }
  redraw(hud) {
    const { s, alpha, fx } = this.frame;
    const { c, cam, canvas } = this,
      scale = Math.min(1.5, devicePixelRatio);
    const w = Math.round(innerWidth * scale),
      h = Math.round(innerHeight * scale);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      c.scale(scale, scale);
    }
    c.clearRect(0, 0, innerWidth, innerHeight);
    this.particles((s.tick + alpha) / 20, fx);
    const badges = this.sectors(s, hud);
    const bombard = hud.aiming === 'bombard';
    const hover = hud.hover && hud.pick(...hud.hover, bombard);
    c.save();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'bold 13px Exo';
    for (const [i, [l, z, r, b]] of this.map.walls.entries()) {
      const hp = s.walls[i];
      if (hp <= 0) continue;
      const [x, y] = cam.screen([(l + r) / 2, (z + b) / 2], 2.3);
      const highlight = hover?.wall === i;
      const small = this.compact && !highlight;
      const width = small ? 20 : 44;
      badges.push([x, y, width / 2, 10]);
      c.fillStyle = '#2b1e18eb';
      c.fillRect(x - width / 2, y - 10, width, 20);
      c.fillStyle = highlight ? '#fff' : '#ffd572';
      c.fillText(small ? '◆' : '◆  ' + hp, x, y);
      c.fillStyle = healthColor(hp / this.wallHp);
      c.fillRect(x - width / 2, y + 9, (width * hp) / this.wallHp, 2);
      if (hp < this.wallHp) {
        for (const sign of [-1, 1]) {
          let a = cam.screen([(l + r) / 2, z], 1.8);
          for (let j = 1; j < 9; j++) {
            const d = cam.screen([(l + r) / 2 + sign * (j % 3) * 0.53, z + ((b - z) * j) / 8], 1.8);
            line(c, a, d, '#342322b0', 1 + 2 * (1 - hp / this.wallHp));
            a = d;
          }
        }
      }
    }
    if (bombard && hover?.factory?.hp)
      ring(c, ...cam.screen(hover.factory.pos), cam.scale * 4, '#ffbd45', 3, cam.sin);
    for (const [i, [id, p]] of this.map.workshops.entries()) {
      const owner = s.sectors.find((v) => v.id === id).owner;
      const [x, y] = cam.screen(p, 3.9);
      const hp = s.workshops[i].hp;
      const small = this.compact && hover?.workshop !== i;
      const text = (hp ? '+' : '×') + (small ? '' : '  ' + (hp ? labels.ops.workshop : labels.ops.ruins));
      const width = c.measureText(text).width + 16;
      badges.push([x, y, width / 2, 10]);
      c.fillStyle = '#111c29ec';
      c.fillRect(x - width / 2, y - 10, width, 20);
      c.fillStyle = team[owner];
      c.fillText(text, x, y);
      if (hp && hover?.workshop === i)
        ring(c, ...cam.screen(p), cam.scale * 3.3, bombard ? '#ffbd45' : team[owner], 2, cam.sin);
    }
    for (const a of s.units)
      if (a.aim) {
        const target = s.units.find((v) => v.id === a.action.Snipe);
        if (!target) continue;
        const [x, y] = cam.screen(target.pos, 1.6),
          r = Math.max(17, cam.scale * 2);
        c.setLineDash([5, 4]);
        line(c, cam.screen(a.pos, 1.7), [x, y], team[a.team], 2);
        c.setLineDash([]);
        ring(c, x, y, r, '#0d1928', 5);
        ring(c, x, y, r, '#ffcb43', 3, 1, a.aim / 60);
        c.fillStyle = '#201516';
        c.fillRect(x - 17, y - r - 21, 34, 18);
        c.fillStyle = '#ffdb5f';
        c.fillText(((60 - a.aim) / 20).toFixed(1), x, y - r - 12);
      }
    c.restore();
    const paths = new Set();
    for (const u of s.units) {
      const p = interpolate(u, alpha),
        [x, y] = cam.screen(p);
      const selected = hud.selection.has(u.id),
        over = hover?.unit?.id === u.id;
      const hp = u.hp / this.b.units[kinds.indexOf(u.kind)].hp;
      if (!u.team || selected || over) {
        const r = cam.scale * (vehicle(u.kind) ? 2.44 : 1.04);
        ring(c, x, y, r, '#142531a0', 4, cam.sin);
        ring(c, x, y, r, selected ? '#ffb3a5' : over ? 'white' : team[0], 2.2, cam.sin);
        if (!u.team && (!this.compact || over)) {
          const label = u.kind === 'Gun' ? labels.units.Gun : labels.empty;
          const width = c.measureText(label).width + 10;
          // Keep the objective markers visible when a gun is near a post.
          const offset = cam.scale * 2.6;
          const lineY = [y + offset, y - offset - 10].find((top) =>
            !badges.some(([cx, cy, radius, height]) =>
              Math.abs(cx - x) < radius + width / 2 + 3 && top > cy - height - 12 && top < cy + 24));
          if (lineY !== undefined || over) {
            const ly = lineY ?? y + offset;
            badges.push([x, ly, width / 2, 10]);
            c.fillStyle = '#151f2bee';
            c.fillRect(x - width / 2, ly - 9, width, 19);
            c.fillStyle = team[0];
            c.fillText(label, x, ly);
          }
        }
      }
      const path = selected && u.goal && `${u.squad}:${u.order_id}`;
      if (path && !paths.has(path)) {
        paths.add(path);
        c.setLineDash([5, 6]);
        line(c, [x, y], cam.screen(u.goal), '#ffe4ddda', 1.6);
        c.setLineDash([]);
      }
      if (u.kind === 'Grenadier' && cam.scale < 21) {
        const [a, b] = cam.screen(p, 2.7);
        disk(c, a, b - 2, 3.8, '#32251a');
        disk(c, a, b - 2, 2.6, '#ffda20');
      }
      if (u.rank || u.task || u.workshop != null || (selected && u.kind === 'Sniper')) {
        c.save();
        const top = cam.screen(p, 3.4)[1] - 10;
        if (u.rank) {
          c.font = 'bold 14px Exo';
          c.textAlign = 'center';
          c.lineWidth = 3;
          c.strokeStyle = '#1b2029';
          c.fillStyle = '#ffce4b';
          c.strokeText('★'.repeat(u.rank), x, top);
          c.fillText('★'.repeat(u.rank), x, top);
        }
        if (u.task && u.team === 1) disk(c, x + 14, top, 3, '#ffe799');
        if (u.workshop != null)
          ring(c, x, y, cam.scale * 2.5, u.repair_at > s.tick ? '#ffbb42' : '#78ffc1', 3, cam.sin, hp);
        if (selected && u.kind === 'Sniper') {
          c.setLineDash([5, 6]);
          ring(c, x, y, cam.scale * this.b.units[kinds.indexOf(u.kind)].range, '#ffe2aaac', 1.5, cam.sin);
        }
        c.restore();
      }
      if (selected || over || (hp < 1 && u.team)) {
        const width = clamp(cam.scale * 1.55, 17, 44),
          top = cam.screen(p, 3.4)[1];
        c.fillStyle = '#0c1621';
        c.fillRect(x - width / 2 - 1, top - 1, width + 2, 5);
        c.fillStyle = healthColor(hp);
        c.fillRect(x - width / 2, top, width * hp, 3);
      }
    }
    if (this.ping) {
      const a = (performance.now() - this.ping.start) / 620;
      if (a >= 1) this.ping = null;
      else ring(c, ...cam.screen(this.ping.p), 7 + 18 * (1 - a), '#ffe4dd', 2.4, cam.sin);
    }
    const d = hud.drag;
    if (d?.button === 0) {
      c.fillStyle = team[1] + '3a';
      c.strokeStyle = '#ffb3a5';
      c.lineWidth = 1.6;
      c.fillRect(d.x, d.y, d.end[0] - d.x, d.end[1] - d.y);
      c.strokeRect(d.x, d.y, d.end[0] - d.x, d.end[1] - d.y);
    }
    this.radar(s, hud.selection);
  }
}
