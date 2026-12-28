const { mat4 } = glMatrix;

// HD keeps the usual render targets. Measure actual frame times rather than
// guessing the performance of an integrated or dedicated GPU by its vendor.
export class DetailLevel {
  constructor(adapter, onFallback) {
    const info = adapter.info ?? {};
    this.available =
      !adapter.isFallbackAdapter &&
      !info.isFallbackAdapter &&
      !/swiftshader|llvmpipe|software|warp\b/i.test([info.architecture, info.description].join(' '));
    this.onFallback = onFallback;
    this.set(false);
  }

  set(enabled) {
    this.frames = this.elapsed = this.slow = 0;
    this.active = this.available && !!enabled;
    return this.active;
  }

  frame(dt) {
    if (!this.active || dt <= 0) return this.active;
    this.frames++;
    this.elapsed += Math.min(dt, 0.1);
    if (this.elapsed >= 1) {
      this.slow = this.frames < 28 * this.elapsed ? this.slow + 1 : 0;
      this.frames = this.elapsed = 0;
      if (this.slow >= 3) {
        this.set(false);
        this.onFallback?.();
      }
    }
    return this.active;
  }
}

// Match the four light slots in Frame. Only recent visible blasts illuminate
// their surroundings. A larger explosion both shines longer and reaches farther.
export function blastLights(explosions, time, camera, lights) {
  let count = 0;
  for (let i = explosions.length - 1; i >= 0 && count < lights.length / 4; --i) {
    const { start, size, heavy, pos } = explosions[i];
    const age = (time - start) / (heavy ? 1.45 : 0.65);
    if (age < 0 || age >= 1) continue;
    const [x, y] = camera.screen(pos);
    const radius = size * 3;
    const margin = radius * camera.scale;
    if (x < -margin || y < -margin || x > innerWidth + margin || y > innerHeight + margin) continue;
    lights.set([pos[0], pos[1], radius, (1 - age) ** 2], 4 * count++);
  }
  return count;
}

// Soft ambient occlusion under the chassis, plus tread impressions in sand.
// Both are decals in the existing transparent draw, after the opaque models.
function decal(x, z, angle, width, length) {
  const m = mat4.fromYRotation(mat4.create(), angle);
  mat4.rotateX(m, m, -Math.PI / 2);
  mat4.scale(m, m, [width, length, 1]);
  m[12] = x;
  m[13] = 0.016;
  m[14] = z;
  return m;
}

export class GroundDetails {
  constructor() {
    this.last = new Map();
    this.tracks = [];
  }

  clear() {
    this.tracks.length = 0;
    this.last.clear();
  }

  unit(sprites, unit, x, z, angle, time) {
    const tank = unit.kind === 'Tank',
      car = unit.kind === 'Car';
    const radius = tank ? 2.55 : car ? 1.85 : unit.kind === 'Gun' ? 1.7 : 1.07;
    sprites.push(decal(x, z, angle, radius, radius * (tank || car ? 1.26 : 0.87)), [5, 0, 0, 0.56]);
    if (!tank && !car) return;
    const last = this.last.get(unit.id);
    if (last && time - last.time < 0.5) {
      const dx = x - last.x,
        dz = z - last.z,
        distance = Math.hypot(dx, dz);
      if (distance < 0.55) return;
      // Don't connect two unrelated positions after a camera cut or replay jump.
      if (distance < 2.5) {
        const m = decal(x - dx / 2, z - dz / 2, Math.atan2(dx, dz), tank ? 1.8 : 1.34, distance / 2);
        this.tracks.push({ m, time, tank });
      }
    }
    this.last.set(unit.id, { x, z, time });
  }

  draw(sprites, time) {
    while (this.tracks.length && (this.tracks.length > 256 || time - this.tracks[0].time >= 6))
      this.tracks.shift();
    for (const [id, pos] of this.last) if (time - pos.time >= 0.5) this.last.delete(id);
    for (const { m, time: start, tank } of this.tracks)
      sprites.push(m, [6, 0, +tank, 0.33 * (1 - (time - start) / 6)]);
  }
}
