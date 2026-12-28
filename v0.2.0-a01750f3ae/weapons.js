import { disk, line, ring } from './shapes.js';

// Muzzle offsets (forward, height, sideways) in the local coordinates of
// scripts/models.mjs. The grenade leaves the hand 60% into the Throw clip.
const weapons = {
  Rifle: { muzzle: [1.32, 1.29, -0.52], hit: 1.1, life: 0.15, smoke: 0 },
  Car: { muzzle: [1.21, 2.23], hit: 1.1, life: 0.2, smoke: 0 },
  Sniper: { muzzle: [2.25, 1.29, -0.52], hit: 1.5, life: 0.28, smoke: 0 },
  Grenadier: { muzzle: [0.56, 1.85, -0.57], hit: 0.3, life: 0.48, smoke: 2 },
  Rocket: { muzzle: [1.55, 1.7, -0.78], hit: 1.1, life: 0.42, smoke: 3 },
  Tank: { muzzle: [3.04, 2.06], hit: 1.0, life: 0.54, smoke: 3 },
  Gun: { muzzle: [2.88, 1.2], hit: 1.1, life: 0.33, smoke: 1 },
};

export function shot(k, from, p, t, flight) {
  const [forward, , side = 0] = weapons[k].muzzle;
  const dx = p[0] - from[0],
    dz = p[1] - from[1];
  // Shorten the offset at point-blank range so fire never travels backwards.
  const scale = Math.min(1 / Math.hypot(dx, dz), 0.55 / forward);
  const a = [from[0] + (dx * forward + dz * side) * scale, from[1] + (dz * forward - dx * side) * scale];
  const delay = k === 'Grenadier' ? Math.min(0.36, flight / 2) : 0;
  return { type: 'shot', k, a, p, t: t + delay, life: flight - delay };
}

export function addImpact(effects, k, p, t, fx) {
  const { hit, life, smoke } = weapons[k];
  if (fx) {
    for (let i = 0; i < smoke; i++) {
      effects.push({
        type: 'smoke',
        t,
        p,
        h: hit,
        life: 0.45 * smoke + i * 0.19,
        r: 0.55 + i * 0.22,
        d: i - (smoke - 1) / 2,
      });
    }
  }
  effects.push({ type: 'impact', k, t, p, life });
}

function glow(c, x, y, r, color, edge) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.25, color);
  g.addColorStop(0.64, edge);
  g.addColorStop(1, 'transparent');
  disk(c, x, y, r, g);
}

function polygon(c, color, ...xy) {
  c.beginPath();
  for (let i = 0; i < xy.length; i += 2) c.lineTo(xy[i], xy[i + 1]);
  c.closePath();
  c.fillStyle = color;
  c.fill();
}

function grenade(c, cam, start, end, f, size, fx) {
  // Project a parabolic arc. The trail follows the curve even near the apex.
  const at = (q) => [
    start[0] + q * (end[0] - start[0]),
    start[1] + q * (end[1] - start[1]) - 16 * q * (1 - q) * cam.scale * cam.cos,
  ];
  const [x, y] = at(f);
  for (let i = 0; i < (fx ? 6 : 3); i++) {
    const q = f - i * 0.057;
    if (q <= 0) break;
    line(c, at(Math.max(0, q - 0.036)), at(q), '#fff6c8', 2 - i * 0.24);
  }
  c.translate(x, y);
  c.rotate(f * 3 * Math.PI);
  const r = 0.29 * size;
  disk(c, 0, 0, r, '#392921');
  disk(c, 0, 0, r * 0.78, '#ffcb16');
  line(c, [-r * 0.8, 0], [r * 0.8, 0], '#6d4620', r * 0.38);
  disk(c, 0, -r, r * 0.35, '#ff5526');
  if (fx) disk(c, 0, -r, r * 0.18, '#fff');
}

function exhaust(c, length, f) {
  // Leave each puff at its emission point. Older smoke spreads and fades.
  if (length * f <= 0.85) return;
  const steps = Math.ceil(Math.min(length * 3, 32));
  for (let i = Math.floor(f * steps); i >= 0; i--) {
    const d = (f - i / steps) * length;
    if (d < 0.85) continue;
    if (d > 5.5) break;
    const y = Math.sin(2.4 * i) * d * 0.038,
      r = 0.21 + d * 0.12;
    const g = c.createRadialGradient(-d, y, 0, -d, y, r);
    g.addColorStop(0, '#fff7e5');
    g.addColorStop(0.46, '#ede8dbbe');
    g.addColorStop(1, '#817b7600');
    c.globalAlpha = 1 - d / 5.5;
    disk(c, -d, y, r, g);
  }
  c.globalAlpha = 1;
}

// Straight rounds use local screen coordinates pointing along the shot.
// Keep a minimum silhouette when the whole map fits in the viewport.
export function drawShot(c, cam, { k, a, p }, f, fx) {
  const { muzzle, hit } = weapons[k];
  const start = cam.screen(a, muzzle[1]),
    end = cam.screen(p, hit);
  const s = Math.max(14, cam.scale),
    w = 0.85 + 0.014 * s;
  c.save();
  if (k === 'Grenadier') {
    grenade(c, cam, start, end, f, s, fx);
    c.restore();
    return;
  }
  const dx = end[0] - start[0],
    dy = end[1] - start[1];
  const length = Math.hypot(dx, dy),
    distance = length * f;
  c.translate(start[0] + dx * f, start[1] + dy * f);
  c.rotate(Math.atan2(dy, dx));
  c.lineCap = 'round';
  const tail = (length, color, width, y = 0) =>
    line(c, [-Math.min(distance, length * s), y], [0, y], color, width * w);
  if (fx && f < 0.32) {
    const r = k === 'Tank' || k === 'Gun' ? 0.83 : 0.41;
    glow(c, -distance, 0, s * r * (1 - f * 2.8), '#fffbc9', '#ffae35a0');
  }
  switch (k) {
    case 'Rifle':
      tail(1.55, '#a65b00b0', 3.3);
      tail(1.4, '#ffca25', 2.4);
      tail(0.82, '#fffce4', 1.25);
      break;
    case 'Car':
      for (const sign of [-1, 1]) {
        const y = sign * 0.155 * s;
        tail(sign < 0 ? 1.7 : 1.12, '#ed4d1c', 2.8, y);
        tail(sign < 0 ? 1.3 : 0.82, '#fff1ac', 1.4, y);
      }
      break;
    case 'Sniper':
      tail(Infinity, '#006b92a8', 3.6);
      tail(Infinity, '#57faff', 2.1);
      tail(Infinity, '#ffffff', 0.88);
      if (fx) glow(c, 0, 0, s * 0.42, '#e3ffff', '#3adfff9c');
      break;
    case 'Rocket': {
      c.scale(s, s);
      if (fx) exhaust(c, length / s, f);
      const jet = 1.72 + 0.16 * Math.sin(f * 48);
      polygon(c, '#ff5017', -0.6, -0.19, -jet, 0, -0.6, 0.19);
      polygon(c, '#ffffbc', -0.6, -0.1, -jet * 0.8, 0, -0.6, 0.1);
      polygon(
        c,
        '#272d37',
        -0.8,
        -0.31,
        -0.53,
        -0.18,
        -0.3,
        -0.18,
        0.12,
        0,
        -0.3,
        0.18,
        -0.53,
        0.18,
        -0.8,
        0.31,
      );
      c.fillStyle = '#d3dbe5';
      c.fillRect(-0.69, -0.12, 0.38, 0.24);
      c.fillStyle = '#8391a4';
      c.fillRect(-0.69, 0.03, 0.38, 0.09);
      polygon(c, '#ff3924', -0.34, -0.14, 0.04, 0, -0.34, 0.14);
      break;
    }
    case 'Tank':
      c.scale(s, s);
      if (fx) glow(c, -0.4, 0, 0.83, '#ffee72', '#ff70149e');
      polygon(c, '#f96112', -0.3, -0.22, -2.1, 0, -0.3, 0.22);
      polygon(c, '#ffefa3', -0.3, -0.13, -1.65, 0, -0.3, 0.13);
      polygon(c, '#562b1a', -0.61, -0.21, -0.18, -0.21, 0.08, 0, -0.18, 0.21, -0.61, 0.21);
      polygon(c, '#ffb332', -0.55, -0.15, -0.2, -0.15, -0.01, 0, -0.2, 0.15, -0.55, 0.15);
      c.fillStyle = '#7d4325';
      c.fillRect(-0.48, -0.16, 0.075, 0.32);
      line(c, [-0.33, -0.075], [-0.18, -0.075], '#fffac7', 0.068);
      break;
    case 'Gun':
      tail(2.9, '#5c3989b0', 4.1);
      tail(2.7, '#e5c2ff', 2.1);
      c.scale(s, s);
      polygon(c, '#52365f', -0.95, 0, -0.39, -0.23, 0.12, 0, -0.39, 0.23);
      polygon(c, '#fff5ff', -0.82, 0, -0.39, -0.14, 0.02, 0, -0.39, 0.14);
      if (fx) {
        c.rotate(Math.PI / 2);
        ring(c, 0, 1.1, 0.36, '#eedbffdf', (1.5 * w) / s, 0.36);
        ring(c, 0, 1.72, 0.47, '#eedbff80', (1.2 * w) / s, 0.36);
      }
      break;
  }
  c.restore();
}

// Positions depend only on the event and simulation time, including on pause.
export function drawImpact(c, cam, { k, p }, f, fx) {
  const [x, y] = cam.screen(p, weapons[k].hit);
  const s = Math.max(10, cam.scale),
    w = 0.85 + 0.014 * s;
  const spread = 1 - (1 - f) ** 3,
    r = s * (0.28 + spread * 0.72);
  const phase = p[0] * 3.9 + p[1] * 2.7;
  c.save();
  c.translate(x, y);
  c.globalAlpha = 1 - f * f;
  c.lineCap = 'round';

  const sparks = (count, radius, color, arc = 2 * Math.PI) => {
    for (let i = 0; i < count; i++) {
      const a = arc * ((i + 0.5) / count - 0.5) + (arc < 2 * Math.PI ? -Math.PI / 2 : phase);
      const d = r * radius * (0.84 + Math.sin(phase + 4 * i) * 0.16);
      const dx = Math.cos(a) * d,
        dy = Math.sin(a) * d;
      const inner = 0.43 + 0.43 * f;
      line(c, [dx * inner, dy * inner], [dx, dy], color, w * 1.45);
    }
  };
  switch (k) {
    case 'Rifle':
      glow(c, 0, 0, r * 0.48, '#fffec2', '#ffa914b0');
      sparks(fx ? 5 : 3, 0.82, '#fff7ad');
      break;
    case 'Car':
      for (const sign of [-1, 1]) {
        const offset = 0.22 * r * sign;
        glow(c, offset, offset * 0.55, r * 0.45, '#ffec87', '#ff4618cf');
        line(c, [offset, offset * 0.55], [offset * 2.6, -r * 0.76], '#ffc366', w * 1.6);
      }
      if (fx) sparks(5, 1.05, '#ffbc51', 2.5);
      break;
    case 'Sniper': {
      ring(c, 0, 0, r * 0.86, '#63f6ff', w * 1.45);
      glow(c, 0, 0, r * 0.68, '#cbffff', '#0adffca6');
      const d = r * (1.3 - 0.6 * f);
      polygon(c, '#eeffff', d, 0, 0, -w * 1.7, -d, 0, 0, w * 1.7);
      polygon(c, '#eeffff', 0, d, -w * 1.7, 0, 0, -d, w * 1.7, 0);
      break;
    }
    case 'Grenadier':
      glow(c, 0, 0, r * 1.35, '#fff37c', '#ff9d21cb');
      // Individual fragments spread across the ground and fall back down.
      for (let i = 0; i < (fx ? 13 : 7); i++) {
        const a = phase + i * 2.4;
        const d = r * (1.8 + 0.5 * Math.sin(i * 7.3));
        const dx = Math.cos(a) * d;
        const dy = Math.sin(a) * d * cam.sin - 4 * f * (1 - f) * s * cam.cos * (0.55 + (i % 3) * 0.4);
        line(c, [dx * 0.58, dy * 0.58], [dx, dy], '#ffe966', 1.9 * w);
        disk(c, dx, dy, w * 1.55, '#49271d');
      }
      break;
    case 'Rocket':
      // A concentrated column of flame for a direct hit.
      if (fx) sparks(10, 2.25, '#ffb54a', 2.25);
      for (let i = 2; i >= 0; i--) {
        const dx = i ? Math.sin(phase + i * 3) * 0.32 * r : 0;
        glow(c, dx, -i * spread * s * 0.73, r * (1.2 - i * 0.22), '#ffbe41', '#ff3915dc');
      }
      break;
    case 'Tank': {
      const ground = cam.cos * cam.scale;
      ring(c, 0, ground, r * 2.22, '#ffe2a697', 4 * w, cam.sin);
      ring(c, 0, ground, r * 2.3, '#fff3ca', 1.55 * w, cam.sin);
      glow(c, 0, 0, r * 1.8, '#fff7c9', '#ff7311d4');
      if (fx) sparks(12, 2.16, '#ffde93');
      break;
    }
    case 'Gun':
      glow(c, 0, 0, r * 1.08, '#fffaff', '#ae79f6cc');
      if (fx) sparks(9, 1.32, '#dcbcff');
      c.rotate(phase);
      for (let i = 0; i < 6; i++) {
        polygon(c, '#fbf5ff', r * 0.32, 0, r, -w * 2, r * 1.87, 0, r, w * 2);
        c.rotate(Math.PI / 3);
      }
      break;
  }
  c.restore();
}
