import { terrain } from './terrain.js';
import { damageStage, loadArmy } from './army.js';
import { burning, Explosion } from './destruction.js';
import { blastLights, DetailLevel, GroundDetails } from './detail.js';
const { mat4 } = glMatrix;
const identity = mat4.create();
export const hasViewport = () => innerWidth > 0 && innerHeight > 0;
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
export const mix = (a, b, t) => a + (b - a) * t;
export function interpolate(u, t) {
  return [mix(u.prev[0], u.pos[0], t), mix(u.prev[1], u.pos[1], t)];
}

export async function requestAdapter(gpu = navigator.gpu) {
  if (!gpu) return null;
  for (const options of [undefined, { featureLevel: 'compatibility' }]) {
    try {
      const adapter = await gpu.requestAdapter(options);
      if (adapter) return adapter;
    } catch {
      // A failed request for one feature level need not rule out the other.
    }
  }
  return null;
}

export class Camera {
  constructor(map, campaign) {
    this.size = map.size;
    this.campaign = !!campaign;
    this.reset();
  }
  reset() {
    this.center = this.size.map((n) => n / 2);
    this.target = this.zoom = 1;
    this.anchor = null;
    this.update(0);
  }
  screen([x, z], y = 0) {
    return [
      innerWidth / 2 + (x - this.center[0]) * this.scale,
      innerHeight / 2 + ((z - this.center[1]) * this.sin - y * this.cos) * this.scale,
    ];
  }
  ground(x, y) {
    return [
      this.center[0] + (x - innerWidth / 2) / this.scale,
      this.center[1] + (y - innerHeight / 2) / (this.scale * this.sin),
    ];
  }
  wheel(x, y, d) {
    this.target = clamp(this.target * Math.exp(-d * 0.0017), 1, 6);
    this.anchor = [x, y, this.ground(x, y)];
  }
  update(dt) {
    if (!hasViewport()) return;
    this.zoom = mix(this.zoom, this.target, 1 - Math.exp(-dt * 12));
    const a = 1.07 - (0.64 * Math.log(this.zoom)) / Math.log(6);
    this.sin = Math.sin(a);
    this.cos = Math.cos(a);
    const [w, h] = this.size;
    this.scale = Math.min(innerWidth / (w + 2), innerHeight / (h * 0.88 + 6)) * this.zoom;
    if (this.anchor) {
      const [x, y, p] = this.anchor,
        now = this.ground(x, y);
      this.center = this.center.map((n, i) => n + p[i] - now[i]);
      if (Math.abs(this.target - this.zoom) < 0.001) this.anchor = null;
    }
    this.center = this.center.map((v, i) => {
      const margin = Math.min(
        this.size[i] / 2,
        ((i ? innerHeight / this.sin : innerWidth) * 0.41) / this.scale,
      );
      // Allow the northern deployment to clear the fixed mission clock.
      const top = i && this.campaign ? Math.max(0, (innerHeight / 2 - 88) / (this.scale * this.sin)) : margin;
      return clamp(v, Math.min(top, margin), this.size[i] - margin);
    });
    const halfX = innerWidth / this.scale / 2,
      halfZ = innerHeight / this.scale / 2;
    const [x, z] = this.center;
    const view = mat4.lookAt([], [x, 180 * this.sin, z + 180 * this.cos], [x, 0, z], [0, 1, 0]);
    this.matrix = mat4.multiply([], mat4.orthoZO([], -halfX, halfX, -halfZ, halfZ, 1, 450), view);
  }
}

export async function renderer(canvas, gpu, config, glb, code, onFault, onDetailFallback) {
  const { map, balance } = config,
    camera = new Camera(map, config.campaign);
  const ground = new GroundDetails();
  const detail = new DetailLevel(gpu, () => {
    ground.clear();
    onDetailFallback?.();
  });
  const device = await gpu.requestDevice();
  device.lost.then((e) => {
    if (e.reason !== 'destroyed') onFault('gpuLost');
  });
  device.onuncapturederror = (e) => {
    console.error(e.error.message);
    onFault('gpuError');
  };
  const ctx = canvas.getContext('webgpu'),
    format = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: 'opaque' });
  const vsModule = device.createShaderModule({ code });
  const errors = (await vsModule.getCompilationInfo()).messages.filter((m) => m.type === 'error');
  if (errors.length) throw Error(errors.map((e) => e.lineNum + ' ' + e.message).join('\n'));
  const frameLayout = device.createBindGroupLayout({
    entries: [{ binding: 0, visibility: 3, buffer: {} }],
  });
  const textureLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: 2, texture: {} },
      { binding: 1, visibility: 2, sampler: {} },
      { binding: 2, visibility: 2, texture: { sampleType: 'depth' } },
      { binding: 3, visibility: 2, sampler: { type: 'comparison' } },
    ],
  });
  // Premultiplied smoke and additive light share a single transparent draw.
  const blend = {
    color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
  };
  const meshLayout = {
    arrayStride: 52,
    attributes: [0, 12, 24, 36].map((offset, shaderLocation) => ({
      shaderLocation,
      offset,
      format: shaderLocation === 3 ? 'float32x4' : 'float32x3',
    })),
  };
  // Compatibility devices may expose zero vertex-stage storage bindings.
  // Feed the same packed matrix columns and parameters to all three vertex shaders.
  const instanceLayout = {
    arrayStride: 80,
    stepMode: 'instance',
    attributes: [0, 16, 32, 48, 64].map((offset, i) => ({
      shaderLocation: i + 4,
      offset,
      format: 'float32x4',
    })),
  };
  const createPipeline = (shadow, count = 1, transparent = false) =>
    device.createRenderPipelineAsync({
      multisample: { count },
      layout: device.createPipelineLayout({
        bindGroupLayouts: shadow ? [frameLayout] : [frameLayout, textureLayout],
      }),
      vertex: {
        module: vsModule,
        entryPoint: transparent ? 'spriteVs' : shadow ? 'depth' : 'vs',
        buffers: transparent ? [instanceLayout] : [instanceLayout, meshLayout],
      },
      fragment: shadow
        ? undefined
        : {
            module: vsModule,
            entryPoint: transparent ? 'spriteFs' : 'fs',
            targets: [{ format, blend: transparent ? blend : undefined }],
          },
      depthStencil: {
        depthWriteEnabled: !transparent,
        depthCompare: 'less',
        format: 'depth24plus',
        depthBias: shadow ? 2 : 0,
        depthBiasSlopeScale: shadow ? 1.5 : 0,
      },
    });
  const pipelines = Promise.all([
    createPipeline(false),
    createPipeline(true),
    createPipeline(false, 4),
    createPipeline(false, 1, true),
    createPipeline(false, 4, true),
  ]);
  function buffer(data, usage) {
    const buf = device.createBuffer({
      size: data.byteLength || data,
      usage: usage | GPUBufferUsage.COPY_DST,
    });
    if (data.byteLength) device.queue.writeBuffer(buf, 0, data);
    return buf;
  }
  const draws = [];
  function createBatch() {
    const batch = {
      items: [],
      push(m, params) {
        this.items.push(m, params);
      },
    };
    draws.push(batch);
    return batch;
  }
  function mesh(vertices, indices) {
    const d = createBatch();
    d.vb = buffer(new Float32Array(vertices), GPUBufferUsage.VERTEX);
    d.ib = buffer(new Uint32Array(indices), GPUBufferUsage.INDEX);
    d.length = indices.length;
    return d;
  }
  const { army, fragments } = loadArmy(glb, mesh);
  // Identical positions and input, 12 triangles per unit for the baseline.
  const corners = [
    [-0.7, 0, -0.7],
    [0.7, 0, -0.7],
    [0.7, 0, 0.7],
    [-0.7, 0, 0.7],
    [-0.7, 2, -0.7],
    [0.7, 2, -0.7],
    [0.7, 2, 0.7],
    [-0.7, 2, 0.7],
  ];
  const box = mesh(
    corners.flatMap(([x, y, z]) => [x, y, z, x, y - 0.7, z, 0.01, 0.22, 0.91, 0.25, 0.6, 0, 1]),
    [
      0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4,
      7,
    ],
  );
  const land = terrain(map);
  const cliffs = mesh(land.verts, land.indices);
  const walls = land.walls.map(({ verts, indices }) => mesh(verts, indices));
  const plane = mesh(
    [
      [-1000, -1000],
      [-1000, 1000],
      [1000, 1000],
      [1000, -1000],
    ].flatMap(([x, z]) => [x, 0, z, 0, 1, 0, ...land.edge, 0, 1, 0, -1]),
    [0, 1, 2, 0, 2, 3],
  );
  const sprites = createBatch(); // Draw last so opaque geometry occludes the particles.
  const uniforms = new Float32Array(40 + 4 * 4);
  const lights = uniforms.subarray(40);
  const frame = buffer(uniforms.byteLength, GPUBufferUsage.UNIFORM);
  const binding = device.createBindGroup({
    layout: frameLayout,
    entries: [{ binding: 0, resource: { buffer: frame } }],
  });
  let capacity = 1024,
    objects,
    packed;
  function resizeBuffer(n) {
    capacity = n;
    packed = new Float32Array(n * 20);
    objects?.destroy();
    objects = buffer(packed.byteLength, GPUBufferUsage.VERTEX);
  }
  resizeBuffer(capacity);
  const color = device.createTexture({
    size: [land.tex.width, land.tex.height],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  device.queue.copyExternalImageToTexture({ source: land.tex }, { texture: color }, [
    land.tex.width,
    land.tex.height,
  ]);
  const depth = (w, h, sampleCount, usage = 0) =>
    device.createTexture({
      size: [w, h],
      sampleCount,
      format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | usage,
    });
  const shadow = depth(2048, 2048, 1, GPUTextureUsage.TEXTURE_BINDING);
  const textures = device.createBindGroup({
    layout: textureLayout,
    entries: [
      color.createView(),
      device.createSampler({ minFilter: 'linear', magFilter: 'linear' }),
      shadow.createView(),
      device.createSampler({ compare: 'less-equal', minFilter: 'linear', magFilter: 'linear' }),
    ].map((resource, binding) => ({ binding, resource })),
  });
  const [pipeline, shadePipeline, msaa, spritePipeline, spriteMsaa] = await pipelines;
  let depthTex, smooth;

  const poses = new Map(),
    stages = new Map(),
    flashes = new Map(),
    pilots = [],
    explosions = [];
  const clear = () => {
    poses.clear();
    stages.clear();
    flashes.clear();
    pilots.length = 0;
    explosions.length = 0;
    ground.clear();
    detail.set(detail.active);
    camera.reset();
  };
  const lightProj = mat4.create();
  const maxRange = Math.max(110, Math.hypot(...map.size) * 0.56);
  function draw(s, alpha, dt, selected, fx, events, cheap = false) {
    if (!hasViewport()) return;
    const hd = fx && !cheap && detail.frame(dt);
    const dpr = Math.min(
      1.5,
      devicePixelRatio,
      Math.sqrt(3500000 / (innerWidth * innerHeight)),
      device.limits.maxTextureDimension2D / Math.max(innerWidth, innerHeight),
    );
    const w = Math.max(1, Math.round(innerWidth * dpr)),
      h = Math.max(1, Math.round(innerHeight * dpr));
    const samples = fx ? 4 : 1;
    if (w !== canvas.width || h !== canvas.height || depthTex?.sampleCount !== samples) {
      canvas.width = w;
      canvas.height = h;
      depthTex?.destroy();
      depthTex = depth(w, h, samples);
      smooth?.destroy();
      smooth = fx
        ? device.createTexture({
            size: [w, h],
            format,
            sampleCount: 4,
            usage: GPUTextureUsage.RENDER_ATTACHMENT,
          })
        : null;
    }
    camera.update(dt);
    const t = (s.tick + alpha) / 20;
    const collapse = (kind, team, pos, start) => {
      const stage = stages.get(kind + pos) ?? 3;
      const parts = fragments(kind, pos, { angle: 0, clip: 'Idle', time: start, stage });
      explosions.push(new Explosion(kind, team, pos, start, pos[0] + team, parts));
    };
    for (const e of events) {
      if (e.Shot) flashes.set(e.Shot[0], t);
      if (e.Boarded) {
        pilots.push([t, e.Boarded[1]]);
        poses.delete(e.Boarded[0]);
        flashes.delete(e.Boarded[0]);
      }
      if (e.Lost) {
        const [id, pos, kind, team, tick] = e.Lost;
        const pose = poses.get(id) ?? {
          angle: team === 1 ? Math.PI / 2 : -Math.PI / 2,
          clip: 'Idle',
          time: t,
        };
        // The snapshot tick is incremented after combat.
        const start = (tick + 1) / 20;
        explosions.push(new Explosion(kind, team, pos, start, id, fragments(kind, pos, pose)));
        poses.delete(id);
        flashes.delete(id);
      }
      if (e.Destroyed) {
        const [site, team, tick] = e.Destroyed;
        const factory = site.Factory != null;
        const target = factory
          ? s.factories.find((f) => f.sector === site.Factory)
          : s.workshops[site.Workshop];
        collapse(factory ? 'Factory' : 'Workshop', team, target.pos, (tick + 1) / 20);
      }
      if (e.Finish != null) for (const b of s.bases) if (!b.hp) collapse('Base', b.team, b.pos, t);
    }
    // Bound the number of lingering scorch marks even during mass casualties.
    if (explosions.length > 40) explosions.splice(0, explosions.length - 40);
    for (let i = explosions.length - 1; i >= 0; i--)
      if (t - explosions[i].start >= explosions[i].life) explosions.splice(i, 1);
    if (hd) ground.draw(sprites, t);
    for (const e of explosions) e.draw(t, fx, camera, sprites);
    plane.push(identity, [0, 0, 0, 0]);
    cliffs.push(identity, [0, 0, 0, 0]);
    for (const [i, wall] of walls.entries())
      if (s.walls[i] > 0) wall.push(identity, [0, 0, 1 - s.walls[i] / config.wallHp, 0]);
    const structure = (kind, { pos, hp, hit }, max, owner) => {
      const damage = 1 - hp / max,
        stage = damageStage(damage);
      const flash = hit == null ? 0 : Math.max(0, 1 - (t - hit / 20) * 4);
      stages.set(kind + pos, stage);
      army(kind, ...pos, 0, 'Idle', t, [owner, flash, damage, 0]);
      if (fx) burning(kind, pos, stage, t, camera, sprites);
    };
    const owner = (id) => s.sectors.find((v) => v.id === id).owner;
    for (const b of s.bases) structure('Base', b, balance.base_hp, b.team);
    for (const f of s.factories) structure('Factory', f, balance.factory_hp, owner(f.sector));
    for (const [i, w] of s.workshops.entries())
      structure('Workshop', w, balance.workshop_hp, owner(map.workshops[i][0]));
    for (const u of s.units) {
      const [x, z] = interpolate(u, alpha);
      const [sx, sy] = camera.screen([x, z]);
      if (sx < -230 || sy < -180 || sx > innerWidth + 230 || sy > innerHeight + 280) continue;
      if (cheap) {
        box.push(mat4.fromTranslation(mat4.create(), [x, 0, z]), [u.team, 0, 0, +selected.has(u.id)]);
        continue;
      }
      const target = Math.atan2(...u.facing);
      let angle = poses.get(u.id)?.angle ?? target;
      angle += Math.atan2(Math.sin(target - angle), Math.cos(target - angle)) * Math.min(1, dt * 17);
      const moving = Math.hypot(u.prev[0] - u.pos[0], u.prev[1] - u.pos[1]) > 0.002;
      const fire = t - (flashes.get(u.id) ?? -100),
        throwing = u.kind === 'Grenadier';
      const board = !!u.action.Board && u.goal && Math.hypot(x - u.goal[0], z - u.goal[1]) < 3.3;
      const clip =
        fire < (throwing ? 0.6 : 0.32)
          ? throwing
            ? 'Throw'
            : 'Fire'
          : board
            ? 'Board'
            : moving
              ? 'Walk'
              : 'Idle';
      const time =
        clip === 'Throw' || clip === 'Fire'
          ? fire
          : board
            ? (3.3 - Math.hypot(x - u.goal[0], z - u.goal[1])) * 0.18
            : t + u.id * 0.19;
      poses.set(u.id, { angle, clip, time });
      if (hd) ground.unit(sprites, u, x, z, angle, t);
      army(u.kind, x, z, angle, clip, time, [
        u.team,
        fx ? Math.max(0, 0.55 - fire * 4) : 0,
        0,
        selected.has(u.id) ? 1 : 0,
      ]);
    }
    while (pilots.length && t - pilots[0][0] > 0.8) pilots.shift();
    for (const [start, id] of pilots) {
      const u = s.units.find((v) => v.id === id);
      if (u) army('Rifle', ...u.pos, 0, 'Board', t - start, [u.team, 0, 0, 0], 1 - (t - start) * 1.1, 1.5);
    }
    const count = draws.reduce((n, d) => n + d.items.length / 2, 0);
    if (count > capacity) resizeBuffer(count * 2);
    let at = 0;
    for (const d of draws) {
      d.first = at / 20;
      d.count = d.items.length / 2;
      for (const part of d.items) {
        packed.set(part, at);
        at += part.length;
      }
      d.items.length = 0;
    }
    device.queue.writeBuffer(objects, 0, packed, 0, at);
    const [cx, cz] = camera.center;
    const light = mat4.lookAt([], [cx - 84, 140, cz + 67.2], [cx, 0, cz], [0, 1, 0]);
    const range = Math.min(maxRange, Math.max(25, (Math.hypot(innerWidth, innerHeight) * 0.69) / camera.scale));
    mat4.multiply(lightProj, mat4.orthoZO([], -range, range, -range, range, 1, 390), light);
    const countLights = hd ? blastLights(explosions, t, camera, lights) : 0;
    uniforms.set(camera.matrix);
    uniforms.set(lightProj, 16);
    uniforms.set([0, camera.sin, camera.cos, countLights, ...map.size, +fx, hd ? camera.scale * dpr : 0], 32);
    device.queue.writeBuffer(frame, 0, uniforms);
    const encoder = device.createCommandEncoder();
    function pass(shadowPass) {
      const surface = shadowPass ? null : ctx.getCurrentTexture().createView();
      const p = encoder.beginRenderPass({
        colorAttachments: shadowPass
          ? []
          : [
              {
                view: smooth?.createView() ?? surface,
                resolveTarget: smooth ? surface : undefined,
                loadOp: 'clear',
                storeOp: smooth ? 'discard' : 'store',
                clearValue: [0.12, 0.09, 0.06, 1],
              },
            ],
        depthStencilAttachment: {
          view: (shadowPass ? shadow : depthTex).createView(),
          depthClearValue: 1,
          depthLoadOp: 'clear',
          depthStoreOp: shadowPass ? 'store' : 'discard',
        },
      });
      p.setPipeline(shadowPass ? shadePipeline : fx ? msaa : pipeline);
      p.setVertexBuffer(0, objects);
      p.setBindGroup(0, binding);
      if (!shadowPass) p.setBindGroup(1, textures);
      for (const d of draws) {
        if (!d.count || (shadowPass && (d === plane || d === sprites))) continue;
        if (d === sprites) {
          p.setPipeline(fx ? spriteMsaa : spritePipeline);
          p.draw(6, d.count, 0, d.first);
          continue;
        }
        p.setVertexBuffer(1, d.vb);
        p.setIndexBuffer(d.ib, 'uint32');
        p.drawIndexed(d.length, d.count, 0, 0, d.first);
      }
      p.end();
    }
    if (fx) pass(true);
    pass(false);
    device.queue.submit([encoder.finish()]);
  }
  return {
    draw,
    camera,
    clear,
    detailAvailable: detail.available,
    get detailed() {
      return detail.active;
    },
    setDetail(enabled) {
      if (!enabled) ground.clear();
      return detail.set(enabled);
    },
    ready: () => device.queue.onSubmittedWorkDone(),
    close: () => device.destroy(),
  };
}
