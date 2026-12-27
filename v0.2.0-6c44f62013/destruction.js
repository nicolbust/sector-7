const { mat4 } = glMatrix;
const radius = {
  Rifle: 1.35,
  Sniper: 1.35,
  Gun: 2.65,
  Grenadier: 1.65,
  Rocket: 1.55,
  Car: 2.45,
  Tank: 3.2,
  Base: 5.4,
  Factory: 4.3,
  Workshop: 3.4,
};
const gravity = 26;
const saturate = (x) => Math.min(1, Math.max(0, x));
// Sprite materials in scene.wgsl.
const SCORCH = 0,
  WAVE = 1,
  PLUME = 2,
  SPARK = 3,
  FLASH = 4;

// Keep the sources anchored to the missing stack, radar mount or gantry.
// Time comes from the simulation so a pause also freezes the plume.
export function burning(kind, [x, z], stage, time, cam, sprites) {
  if (!stage || stage === 4) return;
  const pad = kind === 'Workshop';
  const base = kind === 'Base';
  const seed = x * 0.73 + z;
  const tilt = -Math.atan2(cam.sin, cam.cos);
  const plume = (px, y, pz, w, h, heat, opacity, phase) => {
    const m = mat4.fromXRotation(mat4.create(), tilt);
    mat4.scale(m, m, [w, h, 1]);
    m[12] = x + px;
    m[13] = y + cam.sin * w * 0.4;
    m[14] = z + pz + cam.cos * w * 0.4;
    sprites.push(m, [PLUME, heat, phase, opacity]);
  };
  const [dx, y, dz] = pad
    ? [2.47, 2.56, 0.58]
    : stage === 3
      ? [-1.46, 1.94, 0.49]
      : stage === 2
        ? base
          ? [0, 4.32, -0.37]
          : [-1.13, 3.49, -0.91]
        : base
          ? [1.27, 3.94, 0.47]
          : [-1.72, 3.39, 0.63];
  const density = stage === 1 ? 0.44 : stage === 2 ? 0.77 : 1;
  for (let i = 0; i < 7; i++) {
    const q = (time * 0.47 + seed + i / 7) % 1;
    const r = (0.69 + q * 1.42) * density;
    plume(
      dx + q * q * 2.8,
      y + q * (3 + 2 * density),
      dz,
      r,
      r * 1.18,
      0.46 + q * 0.41,
      density * Math.sin(Math.PI * q),
      seed + i + q * 0.7,
    );
  }
  if (stage < 2) return;
  for (let i = 0; i < (stage === 3 ? 5 : 3); i++) {
    const a = seed + i * 2.4;
    const r = density * (0.52 + 0.13 * Math.sin(time * 14 + a));
    const left = stage === 3 && i > 2;
    plume(
      (left ? (pad ? -2.46 : 1.08) : dx) + Math.cos(a) * 0.42,
      (left ? (pad ? 1.22 : 3.08) : y) + r * 0.95,
      dz + Math.sin(a) * 0.49,
      r,
      r * 1.93,
      0.17,
      0.97,
      a - time * 2,
    );
  }
}

// Evaluate from elapsed game time so pauses and different frame rates give the same trajectories.
function fragment(part, x, z, size, random) {
  const { origin, name, half } = part;
  const building = /^(Base|Factory|Workshop)(\.|$)/.test(name);
  if ((building && Math.max(...half) > 1.75) || name === 'Tank' || name.endsWith('.Hull')) {
    const tilt = origin[12] < x ? 0.31 : -0.31;
    return (m, age) => {
      const drop = saturate(age / (building ? 0.78 : 0.36)) ** 2;
      m[13] -= drop * (building ? origin[13] + half[1] + 0.45 : 0.46);
      mat4.rotateZ(m, m, drop * (building ? tilt : 0.11));
    };
  }
  const dx = origin[12] - x,
    dz = origin[14] - z;
  const angle = (Math.hypot(dx, dz) < 0.35 ? random() * 6.28 : Math.atan2(dz, dx)) + random() - 0.5;
  const speed = 2 + size * (0.6 + random() * 1.5);
  const vx = Math.cos(angle) * speed,
    vz = Math.sin(angle) * speed;
  const up = 3 + random() * 3 + size * 0.72;
  const axis = [Math.sin(angle), random() - 0.5, -Math.cos(angle)];
  const spin = 3 + random() * 6;
  const rest = mat4.rotate(mat4.create(), origin, spin, axis);
  // Estimate the final height from the longest vertical projection of the rotated half-axes.
  const floor = Math.max(...half.map((v, i) => v * Math.abs(rest[i * 4 + 1]))) * 0.85;
  const impact = Math.sqrt(up * up + 2 * gravity * (origin[13] - floor));
  const flight = (up + impact) / gravity;
  const bounce = (0.52 * impact) / gravity;
  return (m, age) => {
    const t = Math.min(age, flight);
    const b = Math.min(age - t, bounce);
    m[12] += vx * (t + b * 0.38);
    m[14] += vz * (t + b * 0.38);
    m[13] += up * t - 0.5 * gravity * (t * t - b * (bounce - b));
    mat4.rotate(m, m, spin * (t / flight), axis);
  };
}

export class Explosion {
  constructor(kind, team, pos, start, seed, parts) {
    this.team = team;
    this.pos = pos;
    this.start = start;
    this.size = radius[kind];
    this.building = ['Base', 'Factory', 'Workshop'].includes(kind);
    this.heavy = this.building || kind === 'Tank' || kind === 'Car' || kind === 'Gun';
    this.life = this.heavy ? 9 : 4;
    // A local seed keeps simultaneous explosions distinct without touching the battle RNG.
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    this.phase = (seed * 2.4) % (2 * Math.PI);
    this.parts = parts.map((p) => ({ ...p, move: fragment(p, ...pos, this.size, random) }));
    this.sparks = Array.from({ length: this.building ? 46 : this.heavy ? 28 : 13 }, (_, i) => {
      const a = this.phase + i * 2.4;
      const speed = (4 + random() * 9) * Math.sqrt(this.size);
      return {
        dx: Math.cos(a) * speed,
        dz: Math.sin(a) * speed,
        up: random() * 10,
        life: 0.24 + random() * 0.55,
        delay: random() * (this.building ? 0.48 : 0.06),
      };
    });
  }

  draw(now, fx, cam, sprites) {
    const { size, building, heavy, phase, pos } = this;
    const age = Math.max(0, now - this.start);
    const [x, z] = pos;
    const [sx, sy] = cam.screen(pos);
    const margin = cam.scale * (size * 3 + 6);
    if (sx < -margin || sy < -margin || sx > innerWidth + margin || sy > innerHeight + margin) return;

    const sink = saturate((age - (heavy ? 3.3 : 1.5)) / 0.75);
    if (sink < 1 && (fx || building)) {
      // Damage above 1 selects the charred material in the opaque shader.
      const params = [this.team, 0.66 * saturate(1 - age * 5) ** 2, 2, 0];
      for (const part of this.parts) {
        const m = mat4.clone(part.origin);
        part.move(m, age);
        if (sink) m[13] -= sink * (m[13] + Math.hypot(...part.half));
        mat4.translate(m, m, part.offset);
        part.batch.push(m, params);
      }
    }

    const tilt = -Math.atan2(cam.sin, cam.cos);
    function sprite(type, t, px, h, pz, w, opacity, seed = phase, height = w, angle = 0) {
      const m = mat4.fromXRotation(mat4.create(), type <= WAVE ? -Math.PI / 2 : tilt);
      if (angle) mat4.rotateZ(m, m, angle);
      mat4.scale(m, m, [w, height, 1]);
      // Shift towards the camera to test depth at the front of the fireball.
      const front = type === FLASH ? size : type === PLUME ? w * 0.56 : 0;
      m[12] = px;
      m[13] = h + cam.sin * front;
      m[14] = pz + cam.cos * front;
      sprites.push(m, [type, t, seed, opacity]);
    }

    if (fx) {
      sprite(SCORCH, age / this.life, x, 0.025, z, size * 1.47, 0.87);
      const wave = age / (heavy ? 0.52 : 0.31);
      if (wave < 1) sprite(WAVE, wave, x, 0.07, z, size * (0.4 + 1.9 * (1 - (1 - wave) ** 2)), 1 - wave);
    }
    const h = building ? size * 0.62 : heavy ? 1.65 : 1.53;
    const duration = fx ? (heavy ? 2.55 : 1.45) : 0.51;
    if (age > duration + 0.6) return;
    // Secondary ignitions move outwards from the hull and rise into smoke.
    const count = !fx ? 1 : building ? 10 : heavy ? 6 : 4;
    for (let i = 0; i < count; i++) {
      const t = (age - i * (building ? 0.06 : 0.032)) / duration;
      if (t < 0 || t >= 1) continue;
      const a = phase + i * 2.4;
      const spread = i ? size * (0.24 + 0.45 * Math.min(1, t * 5)) : 0;
      const r = size * (i ? 0.59 : 1) * (0.4 + 0.65 * Math.min(1, t * 8) + t * 0.44);
      sprite(
        PLUME,
        fx ? t : t * 0.19,
        x + Math.cos(a) * spread + t * t * size,
        h + t * (size + (i % 3) + 1),
        z + Math.sin(a) * spread,
        r,
        1 - t,
        a,
      );
    }
    // Small pockets of flame stay on the wreck as the main cloud lifts away.
    if (fx && heavy && age > 0.4) {
      const heat = saturate((age - 0.4) * 3) * saturate((2.5 - age) * 0.8);
      for (let i = 0; i < 3 && heat > 0; i++) {
        const a = phase + i * 2.4;
        const w = size * heat * (0.19 + 0.04 * Math.sin(a + age * 22));
        sprite(
          PLUME,
          0.19,
          x + Math.cos(a) * size * 0.28,
          (building ? 0.5 : 1.05) + w * 0.6,
          z + Math.sin(a) * size * 0.28,
          w,
          heat,
          a - age * 3,
          w * 1.65,
        );
      }
    }
    const flash = age / (heavy ? 0.32 : 0.22);
    if (flash < 1) sprite(FLASH, flash, x, h, z, size * (1.7 + flash), (1 - flash) ** 2);
    if (!fx) return;
    for (const spark of this.sparks) {
      const { dx, dz, up, life, delay } = spark;
      const t = age - delay;
      const y = h + t * (up - 0.5 * gravity * t);
      if (t < 0 || t >= life || y <= 0) continue;
      const dy = (up - gravity * t) * cam.cos - dz * cam.sin;
      const length = Math.hypot(dx, dy) * 0.038 * (1 - t / life);
      sprite(
        SPARK,
        t / life,
        x + dx * t,
        y,
        z + dz * t,
        length + 0.05,
        1 - t / life,
        phase,
        Math.max(0.055, 1.6 / cam.scale),
        Math.atan2(dy, dx),
      );
    }
  }
}
