// Reader for the packed, rigid GLB subset exported by scripts/models.mjs.
import { GameError } from './i18n.js';

const { mat4, quat, vec3 } = glMatrix;
export function loadArmy(data, mesh) {
  const head = new DataView(data);
  if (head.getUint32(0, true) !== 0x46546c67 || head.getUint32(4, true) !== 2)
    throw new GameError('invalidModel');
  const size = head.getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, size)));
  function access(id) {
    const a = gltf.accessors[id],
      v = gltf.bufferViews[a.bufferView];
    const type = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType];
    return new type(
      data,
      28 + size + (v.byteOffset || 0) + (a.byteOffset || 0),
      a.count * { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type],
    );
  }
  const meshes = gltf.meshes.map((m) => {
    const verts = [],
      idx = [],
      min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity];
    for (const part of m.primitives) {
      const bounds = gltf.accessors[part.attributes.POSITION];
      vec3.min(min, min, bounds.min);
      vec3.max(max, max, bounds.max);
      const pos = access(part.attributes.POSITION),
        norm = access(part.attributes.NORMAL);
      const material = gltf.materials[part.material],
        pbr = material.pbrMetallicRoughness;
      const tag = material.name === 'Team' ? 1 : material.name === 'Eyes' ? 2 : 0;
      const offset = verts.length / 13;
      for (let i = 0; i < pos.length; i += 3) {
        verts.push(
          pos[i],
          pos[i + 1],
          pos[i + 2],
          norm[i],
          norm[i + 1],
          norm[i + 2],
          ...pbr.baseColorFactor.slice(0, 3),
          pbr.metallicFactor,
          pbr.roughnessFactor,
          Math.max(...material.emissiveFactor),
          tag,
        );
      }
      for (const i of access(part.indices)) idx.push(i + offset);
    }
    return {
      batch: mesh(verts, idx),
      center: vec3.lerp([], min, max, 0.5),
      half: vec3.scale([], vec3.subtract([], max, min), 0.5),
    };
  });
  const nodes = gltf.nodes.map((n) => ({ ...n, geometry: meshes[n.mesh], tracks: {} }));
  const roots = Object.fromEntries(gltf.scenes[gltf.scene].nodes.map((id) => [nodes[id].name, id]));
  for (const a of gltf.animations) {
    for (const ch of a.channels) {
      const sampler = a.samplers[ch.sampler],
        node = nodes[ch.target.node];
      (node.tracks[a.name] ??= []).push({
        path: ch.target.path,
        t: access(sampler.input),
        v: access(sampler.output),
      });
    }
  }
  function pose(id, parent, clip, time, emit, stage) {
    const n = nodes[id];
    let r = n.rotation,
      p = n.translation,
      s = n.scale;
    for (const track of n.tracks[clip] || []) {
      const { path, t, v } = track;
      const now = clip === 'Walk' || clip === 'Idle' ? time % t.at(-1) : Math.min(time, t.at(-1));
      let j = 1;
      while (j < t.length - 1 && t[j] < now) j++;
      const alpha = Math.max(0, (now - t[j - 1]) / (t[j] - t[j - 1]));
      const stride = path === 'rotation' ? 4 : 3;
      const a = v.subarray((j - 1) * stride, j * stride),
        b = v.subarray(j * stride, (j + 1) * stride);
      if (path === 'rotation') r = quat.slerp([], a, b, alpha);
      else if (path === 'scale') s = vec3.lerp([], a, b, alpha);
      else p = vec3.lerp([], a, b, alpha);
    }
    const m = mat4.fromRotationTranslationScale(mat4.create(), r, p, s);
    mat4.multiply(m, parent, m);
    if (n.geometry && (!n.extras || (stage >= n.extras.from && stage <= n.extras.through))) emit(n, m);
    for (const child of n.children || []) pose(child, m, clip, time, emit, stage);
  }
  function model(x, z, angle, sz, y) {
    const m = mat4.fromYRotation(mat4.create(), angle);
    mat4.scale(m, m, [sz, sz, sz]);
    m[12] = x;
    m[13] = y;
    m[14] = z;
    return m;
  }
  function army(kind, x, z, angle, clip, time, params, sz = 1, y = 0) {
    pose(
      roots[kind],
      model(x, z, angle, sz, y),
      clip,
      time,
      (n, m) => n.geometry.batch.push(m, params),
      damageStage(params[2]),
    );
  }
  // Detach rigid meshes in world space, with pivots at their centres instead of their joints.
  function fragments(kind, [x, z], { angle, clip, time, stage = 0 }) {
    const parts = [];
    pose(
      roots[kind],
      model(x, z, angle, 1, 0),
      clip,
      time,
      (n, m) => {
        if (n.name.endsWith('.Gaze')) return;
        const { batch, center, half } = n.geometry;
        const origin = mat4.translate(mat4.create(), m, center);
        parts.push({ name: n.name, batch, origin, offset: vec3.negate([], center), half });
      },
      stage,
    );
    return parts;
  }
  return { army, fragments };
}

export const damageStage = (damage) => Math.min(4, Math.floor(damage * 4));
