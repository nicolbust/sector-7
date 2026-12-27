// Road texture and static geometry share one seeded layout. Coordinates are map cells.
const TAU = 2 * Math.PI;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, f) => a + (b - a) * f;
const mix = (p, q, f) => [lerp(p[0], q[0], f), lerp(p[1], q[1], f)];
const distance = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

// Canvas colours are sRGB. Mesh colours are linear, with optional emission
// and roughness for hot rock and the polished faces of ice crystals.
const regions = {
  grove: {
    material: 3,
    base: '#749948',
    bright: '#dae87563',
    dark: '#104c3e78',
    shadow: '#152f26c2',
    edge: [0.036, 0.088, 0.041],
    gravel: ['#f5e7a4b3', '#5261309c'],
    road: ['#24371936', '#67593960', '#d4bd8177', '#937555', '#786247', '#a68b65', '#ad956e'],
    rubble: [
      [0.33, 0.35, 0.27],
      [0.52, 0.48, 0.36],
      [0.25, 0.3, 0.14],
    ],
  },
  frost: {
    material: 4,
    base: '#b1ccdd',
    bright: '#d3e2ed9c',
    dark: '#467fbf62',
    shadow: '#183866bb',
    edge: [0.087, 0.18, 0.32],
    gravel: ['#ffffffdd', '#5586a398'],
    road: ['#46718d40', '#f9feff92', '#eefeff', '#8499b3', '#637b97', '#8b9aa7', '#919fad'],
    rubble: [
      [0.17, 0.35, 0.48],
      [0.57, 0.73, 0.92],
      [0.22, 0.51, 0.68],
    ],
  },
  caldera: {
    material: 5,
    base: '#574e54',
    bright: '#cc896048',
    dark: '#10112380',
    shadow: '#130d1ada',
    edge: [0.062, 0.027, 0.039],
    gravel: ['#ecad6f98', '#151221bd'],
    road: ['#1c10184c', '#2b2430bc', '#bc8057', '#675753', '#3a3030', '#816f67', '#887870'],
    rubble: [
      [0.046, 0.035, 0.053],
      [0.085, 0.071, 0.077],
      [0.127, 0.071, 0.057],
    ],
  },
};

// Small features on passable ground are baked under the roads and platforms.
function surfacePatches(c, rand, id, w, h, area) {
  c.save();
  for (let i = 0; i < 230 * area; i++) {
    const x = rand() * w,
      z = rand() * h,
      r = 0.55 + 2.8 * rand();
    c.save();
    c.translate(x, z);
    c.rotate(rand() - 0.5);
    if (id === 'grove') {
      for (let j = 0; j < 27; j++) {
        const a = rand() * TAU,
          d = r * Math.sqrt(rand());
        const u = d * Math.cos(a),
          v = d * Math.sin(a);
        c.fillStyle = j % 3 ? '#304f3177' : '#f2f39a85';
        c.beginPath();
        c.moveTo(u, v);
        c.lineTo(u + 0.08, v + 0.11 + 0.26 * rand());
        c.lineTo(u - 0.12, v - 0.04);
        c.fill();
      }
    } else if (id === 'frost') {
      // Irregular exposed ice lens with narrow forks under the snow.
      c.scale(r * 1.8, r);
      c.beginPath();
      for (let j = 0; j < 10; j++) {
        const d = 0.63 + 0.4 * rand();
        c.lineTo(d * Math.cos((j * TAU) / 10), d * Math.sin((j * TAU) / 10));
      }
      c.closePath();
      c.fillStyle = '#309cce50';
      c.fill();
      c.lineWidth = 0.026;
      c.strokeStyle = '#ffffff95';
      c.stroke();
      c.clip();
      c.beginPath();
      c.moveTo(-1, -0.4);
      for (let j = -3; j <= 4; j++) {
        const v = j * 0.083 + rand() * 0.3;
        c.lineTo(j / 4, v);
        if (j % 3 === 0) {
          c.lineTo(j / 4 + 0.17, v - 0.38);
          c.lineTo(j / 4 + 0.13, v - 0.69);
          c.moveTo(j / 4, v);
        }
      }
      c.stroke();
    } else {
      // Ash settled in shallow impact craters.
      c.scale(r, r * (0.62 + rand() * 0.38));
      const dust = c.createRadialGradient(-0.13, 0.13, 0, 0, 0, 1);
      for (const [t, col] of [
        [0, '#20182945'],
        [0.53, '#150d1a92'],
        [0.6, '#c3a28d56'],
        [1, '#21172700'],
      ])
        dust.addColorStop(t, col);
      c.fillStyle = dust;
      c.fillRect(-1, -1, 2, 2);
    }
    c.restore();
  }
  c.restore();
}

// Resample roads, ease them around obstacles and add inside fillets at intersections.
function roadNetwork(map) {
  const points = new Map(map.sectors.map((s) => [s.id, s.point]));
  const arms = new Map();
  const routes = [];
  const all = new Path2D();
  function branch(id, p) {
    if (!arms.has(id)) arms.set(id, []);
    arms.get(id).push(p);
  }
  for (const road of map.roads) {
    if (road.length < 2) continue;
    const vertices = [points.get(road[0])],
      junctions = [0];
    for (const id of road.slice(1)) {
      const a = vertices.at(-1),
        b = points.get(id);
      const steps = Math.max(3, Math.ceil(distance(a, b) / 1.2));
      for (let i = 1; i <= steps; i++) vertices.push(mix(a, b, i / steps));
      junctions.push(vertices.length - 1);
    }
    // Relax the line as a whole, so a sharp bend doesn't leave a kink in the shoulder.
    for (let pass = 0; pass < 24; pass++) {
      const before = vertices.slice();
      for (let i = 1; i < vertices.length - 1; i++) {
        let [x, z] = mix(before[i], mix(before[i - 1], before[i + 1], 0.5), 0.74);
        for (const [l, t, r, b] of map.rocks) {
          const dx = x - clamp(x, l, r),
            dz = z - clamp(z, t, b),
            d = Math.hypot(dx, dz);
          if (d > 0 && d < 3.52) {
            x += dx * (3.52 / d - 1) * 0.53;
            z += dz * (3.52 / d - 1) * 0.53;
          }
        }
        vertices[i] = [x, z];
      }
    }
    all.moveTo(...vertices[0]);
    for (let i = 1; i < vertices.length; i++) {
      const p = vertices[i];
      if (i === vertices.length - 1) all.lineTo(...p);
      else all.quadraticCurveTo(...p, ...mix(p, vertices[i + 1], 0.5));
    }
    for (let i = 0; i < road.length; i++) {
      const j = junctions[i];
      if (j > 0) branch(road[i], vertices[Math.max(0, j - 5)]);
      if (j + 1 < vertices.length) branch(road[i], vertices[Math.min(vertices.length - 1, j + 5)]);
    }
    routes.push(vertices);
  }
  const bends = [];
  for (const [id, ends] of arms) {
    const p = points.get(id);
    if (ends.length < 3) continue;
    for (let i = 0; i < ends.length; i++)
      for (const a of ends.slice(i + 1)) {
        const b = ends[i];
        if (distance(a, b) > 0.88 * (distance(p, a) + distance(p, b))) continue;
        all.moveTo(...a);
        all.quadraticCurveTo(...p, ...b);
        bends.push([a, p, b]);
      }
  }
  return { all, routes, bends };
}

function paintRoads(ctx, network, random, region) {
  const { all, routes, bends } = network;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Dust blows over the shoulder; use several low-contrast widths without a hard rim.
  const bands = region
    ? region.road.map((color, i) => [[8.7, 7.7, 6.45, 6.12, 5.78, 5.53, 4.03][i], color])
    : [
        [8.7, '#95502e13'],
        [7.9, '#91542c26'],
        [7.2, '#ffd28a55'],
        [6.8, '#ebba8173'],
        [6.42, '#ca9d7399'],
        [6.1, '#aa7854bb'],
        [5.95, '#ad8766'],
        [5.72, '#997663'],
        [5.51, '#a88670'],
        [5.15, '#ae8e77'],
        [3.7, '#a68975'],
      ];
  for (const [w, color] of bands) {
    ctx.lineWidth = w;
    ctx.strokeStyle = color;
    ctx.stroke(all);
  }
  ctx.lineCap = 'butt';
  function ink(path, width, color, dash = []) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.stroke(path);
  }
  for (const v of routes) {
    // Paired tread marks are offset along the local normal, including through turns.
    function lane(d, skip = 0) {
      const p = new Path2D();
      for (let i = skip; i < v.length - skip; i++) {
        const a = v[Math.max(i - 1, 0)],
          b = v[Math.min(i + 1, v.length - 1)];
        const f = d / (distance(a, b) || 1);
        const x = v[i][0] - (b[1] - a[1]) * f,
          z = v[i][1] + (b[0] - a[0]) * f;
        if (i === skip) p.moveTo(x, z);
        else p.lineTo(x, z);
      }
      return p;
    }
    for (const s of [-1, 1]) {
      ink(lane(2.65 * s, 2), 0.068, '#f8dbac69', [1.8, 0.34, 1.26, 0.08]);
      ink(lane(2.48 * s, 2), 0.047, '#5f43364d');
      const tire = lane(s * (1.14 + random() * 0.09), 1);
      ink(tire, 0.345, '#5c443525');
      ink(tire, 0.319, '#593b2a42', [0.09, 0.088, 0.092, 0.1]);
      ink(lane(1.4 * s), 0.054, '#69523c40', [0.8, 0.107, 1.12, 0.04]);
      ink(lane(0.81 * s), 0.061, '#fcd6a037');
    }
    ink(lane(0, 3), 0.188, '#ffe2b693', [1.44, 1.21]);
  }
  for (const [a, p, b] of bends) {
    const arc = new Path2D();
    arc.moveTo(...a);
    arc.quadraticCurveTo(...p, ...b);
    ink(arc, 0.34, '#5136273d', [0.1, 0.1]);
  }
  ctx.restore();
}

// Split a collision rectangle along perpendicular bisectors. Adjacent formations
// share a fault line while having independent slopes, terraces and heights.
function faults(rect, rand, count) {
  const [l, t, r, b] = rect,
    sites = [];
  for (let i = 0; i < count; i++) {
    let chosen,
      best = -1;
    for (let j = 0; j < 7; j++) {
      const p = [lerp(l, r, 0.1 + 0.8 * rand()), lerp(t, b, 0.1 + 0.8 * rand())];
      let gap = Infinity;
      for (const v of sites) gap = Math.min(gap, distance(v, p));
      if (gap > best) {
        chosen = p;
        best = gap;
      }
    }
    sites.push(chosen);
  }
  return sites.map((a) => {
    let poly = [
      [l, t],
      [r, t],
      [r, b],
      [l, b],
    ];
    for (const u of sites) {
      if (u === a) continue;
      const mid = mix(a, u, 0.5),
        side = (p) => (p[0] - mid[0]) * (u[0] - a[0]) + (p[1] - mid[1]) * (u[1] - a[1]);
      const keep = [];
      poly.forEach((p, j) => {
        const q = poly[(j + 1) % poly.length],
          f = side(p),
          g = side(q);
        if (f <= 0) keep.push(p);
        if (f > 0 !== g > 0) keep.push(mix(p, q, f / (f - g)));
      });
      poly = keep;
    }
    return poly;
  });
}

export function terrain(map) {
  const region = regions[map.id];
  const grove = map.id === 'grove',
    frost = map.id === 'frost',
    caldera = map.id === 'caldera';
  let seed = 98231;
  const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const [w, h] = map.size,
    scale = Math.min(24, 4096 / Math.max(w, h));
  const tex = document.createElement('canvas');
  tex.width = Math.ceil(w * scale);
  tex.height = Math.ceil(h * scale);
  const c = tex.getContext('2d', { alpha: false, willReadFrequently: true });
  c.scale(tex.width / w, tex.height / h);
  c.fillStyle = region?.base ?? '#d78e52';
  c.fillRect(0, 0, w, h);
  function halo(x, z, rx, rz, rgb) {
    c.save();
    c.translate(x, z);
    c.scale(rx, rz);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, rgb);
    g.addColorStop(1, rgb.slice(0, 7) + '00');
    c.fillStyle = g;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }
  const area = Math.min(region ? 3 : 1.45, (w * h) / 8640);
  const bright = region?.bright ?? '#ffce833b',
    dark = region?.dark ?? '#a9461839';
  for (let i = 0; i < 670 * area; i++)
    halo(rand() * w, rand() * h, 2 + rand() * 15, rand() * 7 + 1, rand() > 0.38 ? bright : dark);
  // Shallow wind ripples, grouped in patches.
  if (region) surfacePatches(c, rand, map.id, w, h, area);
  else
    for (let i = 0; i < 250 * area; i++) {
      const x = rand() * w,
        z = rand() * h,
        r = 0.28 + rand() * 2.3;
      for (let j = 0; j < 8; j++) {
        const a = z + j * 0.104,
          b = x + j * 0.071,
          l = r * (0.4 + 0.6 * rand());
        c.lineWidth = 0.043;
        c.strokeStyle = j % 2 ? '#ffedad3a' : '#833f2326';
        c.beginPath();
        c.moveTo(b - l, a);
        c.bezierCurveTo(b - l * 0.4, a + 0.21, b + 0.25, a - 0.24, b + l, a - 0.17);
        c.stroke();
      }
    }
  const network = roadNetwork(map);
  paintRoads(c, network, rand, region);
  // Keep vegetation, gravel and debris clear of playable roads and spawn pads.
  const rw = Math.ceil(w * 2),
    rh = Math.ceil(h * 2),
    avoid = new Uint8Array(rw * rh);
  function mask(x, z, r) {
    for (let j = Math.max(0, Math.floor((z - r) * 2)); j < Math.min(rh, (z + r) * 2 + 1); j++) {
      for (let i = Math.max(0, Math.floor((x - r) * 2)); i < Math.min(rw, (x + r) * 2 + 1); i++) {
        if ((i * 0.5 - x) ** 2 + (j * 0.5 - z) ** 2 <= r * r) avoid[j * rw + i] = 1;
      }
    }
  }
  const clear = (x, z) =>
    x > 0.4 && z > 0.4 && x < w - 0.4 && z < h - 0.4 && !avoid[Math.round(z * 2) * rw + Math.round(x * 2)];
  for (const route of network.routes) for (const [x, z] of route) mask(x, z, 3.82);
  for (const s of map.sectors) {
    const [x, z] = s.point;
    mask(x, z, 4.35);
    if (s.exit || map.bases.some((b) => b.sector === s.id)) {
      const t = z - (s.exit ? 4.9 : 0);
      mask(x, t, 6.16);
      if (s.exit) mask(...s.exit, 3.2);
      c.fillStyle = '#745541';
      c.fillRect(x - 4.5, t - 3.8, 9, 7.6);
      for (let i = -2; i <= 2; i++)
        for (let j = -2; j <= 2; j++) {
          const a = x + 1.8 * i - 0.87,
            b = t + 1.52 * j - 0.74;
          c.fillStyle = rand() > 0.5 ? '#b0967c' : '#b8a089';
          c.fillRect(a, b, 1.73, 1.46);
          c.fillStyle = '#f8d2a983';
          c.fillRect(a, b + 1.408, 1.73, 0.047);
          c.fillStyle = '#64443180';
          c.fillRect(a + 0.117, b + 0.11, 0.063, 0.063);
          c.fillRect(a + 1.55, b + 1.29, 0.063, 0.063);
        }
      halo(x, t, 6, 5, '#351f20ea');
    }
  }
  for (const s of [...map.squads, ...map.empty]) mask(...s.pos, 2.7);
  // Reserve a single draw batch and cap the optional detail pass on larger maps.
  const limit = 70000,
    vertices = new Float32Array(limit * 3 * 13),
    ix = new Uint32Array(limit * 3);
  let n = 0;
  function vertex(p, x, y, z, r, g, b, material) {
    const j = n * 13;
    vertices[j] = p[0];
    vertices[j + 1] = p[1];
    vertices[j + 2] = p[2];
    vertices[j + 3] = x;
    vertices[j + 4] = y;
    vertices[j + 5] = z;
    vertices[j + 6] = r;
    vertices[j + 7] = g;
    vertices[j + 8] = b;
    vertices[j + 10] = material[4] ?? 0.94;
    vertices[j + 11] = material[3] ?? 0;
    vertices[j + 12] = region?.material ?? 0;
    ix[n] = n;
    n++;
  }
  function tri(a, b, d, col, shade = 1) {
    if (n >= ix.length) return;
    const ax = b[0] - a[0],
      ay = b[1] - a[1],
      az = b[2] - a[2];
    const bx = d[0] - a[0],
      by = d[1] - a[1],
      bz = d[2] - a[2];
    const x = ay * bz - az * by,
      y = az * bx - ax * bz,
      z = ax * by - ay * bx;
    const length = Math.sqrt(x * x + y * y + z * z);
    if (length < 1e-8) return;
    const f = 1 / length,
      r = col[0] * shade,
      g = col[1] * shade,
      blue = col[2] * shade;
    vertex(a, x * f, y * f, z * f, r, g, blue, col);
    vertex(b, x * f, y * f, z * f, r, g, blue, col);
    vertex(d, x * f, y * f, z * f, r, g, blue, col);
  }
  function skirt(bottom, top, color, tone) {
    for (let j = 0; j < bottom.length; j++) {
      const k = (j + 1) % bottom.length,
        l = tone * (0.87 + 0.21 * rand());
      tri(bottom[j], top[j], bottom[k], color, l);
      tri(top[j], top[k], bottom[k], color, l);
    }
  }
  const rubble = region?.rubble ?? [
    [0.57, 0.25, 0.114],
    [0.366, 0.138, 0.064],
    [0.617, 0.34, 0.185],
    [0.32, 0.18, 0.129],
    [0.578, 0.22, 0.085],
  ];
  function stone(x, z, r, base = 0) {
    const color = rubble[Math.floor(rand() * rubble.length)],
      a = rand() * TAU;
    const count = r > 0.4 ? 7 : 5,
      flat = 0.46 + 0.52 * rand(),
      height = r * (0.4 + 0.85 * rand());
    const bottom = [],
      top = [],
      slant = (rand() - 0.5) * 0.47;
    const ridge = 0.19 + rand() * 0.57,
      lean = (rand() - 0.5) * 0.46;
    for (let j = 0; j < count; j++) {
      const angle = (j * TAU) / count,
        dx = r * Math.cos(angle) * (0.75 + 0.44 * rand()),
        dz = r * Math.sin(angle) * flat * (0.74 + 0.45 * rand());
      const u = dx * Math.cos(a) - dz * Math.sin(a),
        v = dz * Math.cos(a) + dx * Math.sin(a);
      bottom.push([x + u, base - 0.06, z + v]);
      top.push([x + u * ridge + r * lean, base + height * (0.74 + rand() * 0.24) + u * slant, z + v * ridge]);
    }
    skirt(bottom, top, color, 0.86);
    const peak = [x + r * lean, base + height, z];
    for (let j = 0; j < count; j++) tri(top[j], peak, top[(j + 1) % count], color, 1.16);
    if (!base) halo(x, z, r * 1.62, r * 1.34, region?.shadow ?? '#482623a1');
  }

  // Sink the trunks into the caps so slanted surfaces never leave them floating.
  function crown(x, z, y, height, crystal) {
    const angle = rand() * TAU;
    const dx = crystal ? Math.sin(angle) * height * 0.33 : 0;
    const dz = crystal ? Math.cos(angle) * height * 0.33 : 0;
    const ring = (v, r) =>
      Array.from({ length: 7 }, (_, i) => {
        const a = angle + (i * TAU) / 7;
        return [x + dx * v + height * r * Math.cos(a), y + height * v, z + dz * v + height * r * Math.sin(a)];
      });
    function cone(foot, tip, color) {
      foot.forEach((p, i) => tri(p, tip, foot[(i + 1) % foot.length], color, 0.81 + rand() * 0.36));
    }
    if (crystal) {
      const top = ring(0.73, 0.15);
      skirt(ring(-0.36, 0.21), top, [0.061, 0.49, 0.79, 0.11, 0.17], 1);
      cone(top, [x + dx, y + height, z + dz], [0.58, 0.94, 1, 0, 0.15]);
    } else {
      skirt(ring(-0.27, 0.055), ring(0.45, 0.037), [0.18, 0.093, 0.035], 0.84);
      const leaf = rand() > 0.45 ? [0.028, 0.185, 0.116] : [0.073, 0.221, 0.052];
      for (let j = 0; j < 3; j++) {
        const base = ring(0.18 + j * 0.189, 0.335 - j * 0.067);
        for (const p of base) p[1] += height * rand() * 0.064;
        cone(
          base,
          [x, y + height * (0.62 + 0.19 * j), z],
          leaf.map((v) => v * (0.64 + 0.37 * j)),
        );
      }
    }
  }

  // Build the collision footprint first. Save the small decorations until
  // every rock and every independent, destructible wall has a complete mesh.
  const terraces = [];
  function formation(poly, wall) {
    const x = poly.reduce((s, p) => s + p[0], 0) / poly.length;
    const z = poly.reduce((s, p) => s + p[1], 0) / poly.length;
    const height = wall ? 1.3 + rand() * 1.1 : (grove ? 1.5 : 2.1) + rand() * (grove ? 1.9 : 2.8);
    const rim = [];
    let radius = 0;
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i],
        q = poly[(i + 1) % poly.length];
      const length = distance(p, q);
      const trim = Math.min(0.29, (0.4 + rand() * 0.72) / length);
      const steps = Math.min(4, Math.max(1, Math.ceil(length / 2.7)));
      for (let j = 0; j <= steps; j++) {
        const f = lerp(trim, 1 - trim, j / steps);
        const [u, v] = mix(p, q, f);
        const dx = u - x,
          dz = v - z;
        rim.push([dx, dz, rand() - 0.5, j > 0 && j < steps ? rand() * 0.17 : 0]);
        radius = Math.max(radius, Math.hypot(dx, dz));
      }
    }
    const tilt = (rand() - 0.5) * (frost ? 0.29 : 0.076);
    const lean = frost ? (rand() - 0.5) * 1.23 : 0;
    function ring(level, scale) {
      return rim.map(([u, v, t, chip]) => {
        const s = scale + t * 0.09 - chip * Math.min(1, Math.max(0, level * 3));
        return [x + u * s + lean * level, height * (level + t * 0.13) + tilt * u * level, z + v * s];
      });
    }
    const bottom = ring(-0.075, 0.99);
    let last = bottom;
    const layer = (level, scale, color, tone = 1) => {
      const next = ring(level, scale);
      skirt(last, next, color, tone);
      last = next;
    };
    const stone = region.rubble[Math.floor(rand() * region.rubble.length)];
    let cap;
    if (grove) {
      const moss = rand() > 0.5 ? [0.23, 0.35, 0.086] : [0.13, 0.25, 0.072];
      layer(0.32, 0.94, stone, 0.67);
      layer(0.43, 0.77, moss);
      layer(0.48, 0.81, stone, 0.47);
      layer(0.85, 0.76, stone, 1.15);
      layer(0.94, 0.73, moss, 0.58);
      layer(1, 0.67, moss, 1.4);
      cap = moss;
    } else if (frost) {
      layer(0.14, 0.89, [0.12, 0.24, 0.41]);
      layer(0.68, 0.77, [0.085, 0.44, 0.65, 0.04, 0.27]);
      layer(0.86, 0.76, [0.4, 0.77, 0.89, 0.06, 0.28]);
      layer(0.92, 0.8, [0.56, 0.7, 0.82]);
      layer(1, 0.64, [0.73, 0.87, 1]);
      cap = [0.7, 0.81, 0.94];
    } else {
      // The molten bed belongs to the same mesh as its basalt columns.
      // Opening a passage removes the lava along with the rocks.
      const ember = [0.98, 0.068, 0.002, 0.85];
      const lava = [1, 0.19, 0.005, 1.28];
      layer(0.12, 1, [0.26, 0.025, 0.016, 0.31]);
      layer(0.13, 0.94, lava);
      layer(0.24, 0.87, ember);
      layer(0.35, 0.8, [0.2, 0.046, 0.028]);
      layer(0.92, 0.78, [0.038, 0.033, 0.053]);
      layer(1, 0.71, stone, 1.42);
      cap = stone;
    }
    const center = [x + lean, height * 1.024, z];
    last.forEach((p, i) => {
      const q = last[(i + 1) % last.length];
      tri(p, center, q, cap, 0.92 + rand() * 0.18);
      if (caldera && rand() < 0.1) {
        // A hairline vent on the cap. All points lie on this triangle.
        const point = (f, g) =>
          p.map((v, k) => v + (center[k] - v) * f + (q[k] - v) * g + (k === 1 ? 0.015 : 0));
        tri(point(0, 0), point(0.53, 0.16), point(0, 0.09), [1, 0.13, 0.009, 1]);
      }
    });
    if (!wall) {
      if (!caldera) terraces.push([center, last]);
      halo(x, z, radius * 1.32, radius * 1.12, region.shadow);
    }
  }

  function mesa(poly, height, detail) {
    const x = poly.reduce((s, p) => s + p[0], 0) / poly.length;
    const z = poly.reduce((s, p) => s + p[1], 0) / poly.length;
    let radius = 0;
    const rim = [];
    for (let j = 0; j < poly.length; j++) {
      const p = poly[j],
        q = poly[(j + 1) % poly.length],
        length = distance(p, q);
      if (length < 0.09) continue;
      const cut = Math.min(0.28, (0.35 + 0.97 * rand()) / length);
      const steps = detail ? Math.ceil(length / 1.48) : 1;
      for (let i = 0; i <= steps; i++) {
        const [px, pz] = mix(p, q, lerp(cut, 1 - cut, i / steps));
        const a = px - x,
          b = pz - z;
        const chip = i !== 0 && i !== steps && rand() < 0.31;
        const f = chip ? 0.71 + rand() * 0.17 : 0.92 + 0.078 * rand();
        rim.push([a * f, b * f, rand() * 0.076 - 0.038, chip]);
        radius = Math.max(radius, Math.hypot(a, b));
      }
    }
    if (rim.length < 3) return;
    // Rims follow the same vertical fractures across several different beds.
    const color = [
      [0.47, 0.155, 0.061],
      [0.454, 0.17, 0.082],
      [0.395, 0.126, 0.054],
      [0.551, 0.196, 0.076],
    ][Math.floor(rand() * 4)];
    const split = 0.34 + rand() * 0.31,
      shrink = 0.61 + rand() * 0.22;
    const layers = detail
      ? [
          [-0.06, 1, 0.64],
          [0.1, 0.967, 0.81],
          [0.17, 0.844, 1.27],
          [split - 0.05, 0.82, 0.87],
          [split, 0.794, 1.11],
          [split + 0.04, 0.732, 0.68],
          [split + 0.085, 0.816, 0.94],
          [0.907, shrink + 0.056, 1.03],
          [1, shrink - 0.041, 1.23],
        ]
      : [
          [-0.07, 1, 1],
          [0.23, 0.88, 0.84],
          [0.88, 0.83, 0.91],
          [1, 0.634, 1.17],
        ];
    const tilt = (rand() - 0.5) * 0.17,
      lean = (rand() - 0.5) * 0.44;
    let previous;
    for (const [e, f, l] of layers) {
      const ring = rim.map(([dx, dz, jitter]) => {
        const s = f + rand() * 0.025;
        return [x + dx * s + lean * e, height * (e + jitter) + tilt * dx * e, z + dz * s];
      });
      if (previous) skirt(previous, ring, color, l);
      previous = ring;
    }
    const center = [x + lean, height * 1.031, z];
    const cap = [color[0] * 1.26, color[1] * 1.54, color[2] * 1.49];
    previous.forEach((p, j) => {
      const k = (j + 1) % previous.length;
      tri(p, center, previous[k], cap, 1 + rand() * 0.062);
      if (detail && rim[j][3]) {
        // A narrow cleft runs from a broken rim towards the plateau center.
        const t = 0.26 + rand() * 0.34,
          a = previous[k];
        tri(
          [p[0], p[1] + 0.013, p[2]],
          p.map((v, i) => lerp(v, center[i], t) + (i === 1 ? 0.013 : 0)),
          p.map((v, i) => lerp(v, a[i], 0.09) + (i === 1 ? 0.013 : 0)),
          color,
          0.57,
        );
      }
    });
    halo(x, z, radius * 1.22, radius * 1.1, '#4b201ba9');
  }
  // Use most of the geometry budget for the actual impassable footprint.
  const rockArea = map.rocks.reduce((s, [l, t, r, b]) => s + (r - l) * (b - t), 0);
  for (const rect of map.rocks) {
    const [l, t, r, b] = rect;
    if (region) {
      const count = Math.ceil(((r - l) * (b - t)) / Math.max(29, rockArea / 150));
      for (const poly of faults(rect, rand, Math.min(15, count))) formation(poly, false);
      continue;
    }
    const count = Math.max(
      1,
      Math.round(((r - l) * (b - t) * (1 + 0.21 * rand())) / Math.max(38, rockArea / 53)),
    );
    for (const poly of faults(rect, rand, Math.min(9, count))) {
      const height = 1.45 + rand() * 3.45;
      mesa(poly, height, rockArea < 3600 && map.rocks.length < 50);
    }
  }
  // Independent vertex ranges let the simulation remove one rock face at a time.
  const walls = map.walls.map((rect) => {
    const start = n;
    for (const poly of faults(rect, rand, 5)) {
      if (region) formation(poly, true);
      else mesa(poly, 1.2 + rand() * 1.2, true);
    }
    const verts = vertices.slice(start * 13, n * 13);
    const indices = ix.slice(start, n).map((i) => i - start);
    n = start;
    return { verts, indices };
  });
  for (const [center, rim] of terraces) {
    if (n / 3 > 38000 || rand() < 0.2) continue;
    const count = 1 + Math.floor(4 * rand());
    for (let i = 0; i < count; i++) {
      const p = rim[Math.floor((i * rim.length) / count)];
      const f = i ? 0.41 + rand() * 0.36 : 0;
      const [x, y, z] = center.map((v, j) => lerp(v, p[j], f));
      const height = (i ? 1.25 : 2.25) + rand() * (grove ? 1.63 : 1.19);
      crown(x, z, y, height, frost);
    }
  }
  for (const [, p] of map.workshops) mask(...p, 3.4);
  function gravel(x, z, r, n) {
    for (let i = 0; i < n; i++) {
      const a = TAU * rand(),
        d = r * Math.sqrt(rand()),
        u = x + Math.cos(a) * d,
        v = z + Math.sin(a) * d;
      const size = 0.021 + 0.112 * rand() ** 2;
      c.fillStyle = region?.shadow ?? '#5c2d1c57';
      c.fillRect(u + 0.031, v - 0.028, size * 1.51, size * 0.96);
      c.fillStyle = rand() > 0.5 ? (region?.gravel[0] ?? '#f9cd98cc') : (region?.gravel[1] ?? '#b06739ba');
      c.fillRect(u, v, size * 1.33, size * 0.85);
    }
  }
  function yucca(x, z, r, green) {
    const hue = grove
      ? green
        ? [0.048, 0.21, 0.061]
        : [0.195, 0.316, 0.06]
      : green
        ? [0.109, 0.248, 0.133]
        : [0.268, 0.286, 0.082];
    const count = Math.floor(9 + rand() * 6);
    halo(x, z, r * 1.6, r * 1.33, region?.shadow ?? '#3a291e88');
    for (let i = 0; i < count; i++) {
      const t = i / count,
        a = i * 2.39996 + rand() * 0.42,
        dx = Math.sin(a),
        dz = Math.cos(a);
      const l = r * (0.18 + 0.69 * t + rand() * 0.26),
        h = r * (1.46 - 0.99 * t + rand() * 0.36),
        w = r * (0.079 + rand() * 0.057);
      const tip = [x + dx * l, h, z + dz * l];
      const mid = [x + dx * l * 0.41, h * 0.67, z + dz * l * 0.41],
        root = [x + dx * 0.023, 0.01, z + dz * 0.023];
      const left = [mid[0] - dz * w, mid[1], mid[2] + dx * w],
        right = [mid[0] + dz * w, mid[1], mid[2] - dx * w];
      const light = (0.65 + rand() * 0.52) * (1 + 0.2 * t);
      tri(root, left, right, hue, 0.64 * light);
      tri(left, tip, right, hue, 1.46 * light);
      if (i % 4 === 0)
        tri(
          left,
          tip,
          [mid[0], mid[1] + w * 0.37, mid[2]],
          green ? [0.23, 0.49, 0.201] : [0.53, 0.433, 0.111],
          light,
        );
    }
  }
  // Scree tapers away from the cliffs. Small clumps break the regular collision outline.
  const perCliff = region ? Math.min(15, Math.floor((47000 - n / 3) / (95 * map.rocks.length))) : 19;
  for (const [l, t, r, b] of map.rocks) {
    for (let j = 0; j < perCliff && n / 3 < (region ? 47000 : 39400); j++) {
      const horizontal = rand() < 0.5;
      const edge = rand() > 0.5 ? 1 : -1,
        offset = 0.89 - rand() * 1.42;
      const x = horizontal ? lerp(l, r, rand()) : (edge < 0 ? l : r) + offset * edge;
      const z = horizontal ? (edge < 0 ? t : b) + offset * edge : lerp(t, b, rand());
      if (!clear(x, z)) continue;
      const radius = 0.33 + 0.93 * rand() ** 2;
      stone(x, z, radius);
      gravel(x, z, 2.3 * radius, 18);
      for (let k = 0; k < 4; k++) {
        const a = rand() * TAU,
          d = radius * (0.75 + rand() * 1.38),
          u = x + d * Math.cos(a),
          v = z + d * Math.sin(a);
        if (clear(u, v)) stone(u, v, radius * (0.12 + rand() * 0.42));
      }
    }
  }
  for (let i = 0; i < 540 * area && n / 3 < 68000; i++) {
    const x = rand() * w,
      z = rand() * h;
    if (!clear(x, z) || map.rocks.some(([l, t, r, b]) => x > l && x < r && z > t && z < b)) continue;
    const size = 0.42 + rand() * 0.57;
    halo(x, z, size * 2.1, size * 1.67, region?.dark ?? '#ab612d55');
    gravel(x, z, 2.2 * size, 20);
    if (frost && rand() < 0.43) {
      crown(x, z, 0, size * 1.16, true);
      crown(x + size * 0.27, z + size * 0.12, 0, size * 0.71, true);
    } else if (caldera && rand() < 0.56) {
      halo(x, z, size * 1.18, size * 0.86, '#ff510386');
      for (let j = 0; j < 4; j++) {
        const a = x + (rand() - 0.5) * size,
          b = z + (rand() - 0.5) * size;
        tri([a, 0.02, b], [a, 0.094, b - 0.11], [a + 0.31, 0.06, b], [1, 0.11, 0.004, 1]);
      }
    } else if (!frost && !caldera && rand() < 0.79) {
      const green = rand() > 0.36;
      for (let k = 0; k < 3; k++) {
        const a = rand() * TAU,
          d = k ? size * (0.61 + rand() * 0.97) : 0,
          u = x + d * Math.cos(a),
          v = z + d * Math.sin(a);
        if (clear(u, v)) yucca(u, v, size * (k ? 0.4 + rand() * 0.44 : 1), green);
      }
    }
    for (let k = 0; k < 3; k++) {
      const a = rand() * TAU,
        d = size * (0.6 + rand() * 1.44),
        u = x + d * Math.cos(a),
        v = z + d * Math.sin(a);
      if (clear(u, v)) stone(u, v, 0.079 + rand() ** 2 * size * 0.37);
    }
  }
  // Bake different scales of grain into asphalt and sand once, not on every frame.
  for (let i = 0; i < 820 * area; i++) gravel(rand() * w, rand() * h, 0.37 + rand() * 0.77, 6);
  const px = c.getImageData(0, 0, tex.width, tex.height);
  const data = px.data;
  const width = Math.ceil(tex.width / 8) + 1;
  const grit = Float32Array.from(
    { length: width * (Math.ceil(tex.height / 8) + 1) },
    () => rand() * 17 - 8.5,
  );
  for (let y = 0; y < tex.height; y++) {
    const row = (y >> 3) * width,
      f = (y & 7) / 8;
    for (let x = 0, i = 4 * y * tex.width; x < tex.width; x++, i += 4) {
      const k = row + (x >> 3),
        t = (x & 7) / 8;
      const coarse = lerp(lerp(grit[k], grit[k + 1], t), lerp(grit[k + width], grit[k + width + 1], t), f);
      const delta = coarse + (rand() - 0.5) * 27;
      data[i] += delta;
      data[i + 1] += delta;
      data[i + 2] += delta * 0.84;
    }
  }
  c.putImageData(px, 0, 0);
  return {
    tex,
    walls,
    edge: region?.edge ?? [0.2, 0.094, 0.051],
    verts: vertices.subarray(0, n * 13),
    indices: ix.subarray(0, n),
  };
}
