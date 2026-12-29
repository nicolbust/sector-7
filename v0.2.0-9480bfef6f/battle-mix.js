// Linear gains at 1x, 3x and 6x zoom. The last value is the maximum
// attenuation of background sounds in a sustained firefight.
const levels = {
  shot: [0.20, 0.55, 1, 0.5],
  hit: [0.15, 0.45, 1, 0.7],
  blast: [0.45, 0.75, 1, 0.25],
  loss: [0.60, 0.85, 1, 0],
};

export function position(pos, camera) {
  if (!pos) return { pan: 0, level: 1 }; // Structural collapses are map-wide.
  const [x, y] = camera.screen(pos);
  const dx = (x / innerWidth) * 2 - 1, dy = (y / innerHeight) * 2 - 1;
  const distance = Math.max(Math.abs(dx), Math.abs(dy));
  return {
    pan: Math.max(-0.88, Math.min(0.88, dx * 0.78)),
    level: distance > 1.7 ? 0 : 1 - 0.5 * distance,
  };
}

function priority(cue) {
  return (cue.group === 'loss' ? 8 : 0) + (cue.focus ? 4 : 0) +
    (cue.group === 'blast' ? 2 : 0) + cue.level;
}

// Count audible events over a short, decaying window, not per rendered frame.
export class BattleMix {
  last = 0;
  fire = 0;
  activity = 0;

  gain({ group, focus, level }) {
    const [far, mid, close, duck] = levels[group];
    const base = this.zoom <= 3
      ? far + (mid - far) * (this.zoom - 1) / 2
      : mid + (close - mid) * (this.zoom - 3) / 3;
    const busy = Math.max(0, Math.min(1, (this.activity - 4) / 12));
    return level * (focus ? base + (1 - base) * 0.4 : base * (1 - busy * duck));
  }

  frame(events, camera, selected, now) {
    this.zoom = Math.min(6, Math.max(1, camera.zoom ?? 1));
    const decay = Math.exp(-Math.max(0, now - this.last) / 0.35);
    this.last = now;
    this.fire *= decay;
    this.activity *= decay;
    if (!events.length) return [];

    const cues = [], shots = [];
    const add = (group, name, pos, id) => {
      const { pan, level } = position(pos, camera);
      if (!level) return;
      const focus = selected?.has(id);
      (group === 'shot' ? shots : cues).push({ group, name, pos, pan, level, focus });
    };
    for (const e of events) {
      if (e.Shot) {
        const [id, kind, pos] = e.Shot;
        add('shot', kind, pos, id);
      }
      if (e.Hit) {
        const [kind, pos, id] = e.Hit;
        if (['Tank', 'Grenadier', 'Rocket', 'Gun'].includes(kind)) add('blast', 'blast', pos, id);
        else add('hit', 'ping', pos, id);
      }
      if (e.Lost) {
        const [id, pos, kind] = e.Lost;
        add('loss', 'destroy' + kind, pos, id);
      }
      if (e.Breached || e.Destroyed) add('blast', 'collapse');
    }
    this.activity = Math.min(24, this.activity + shots.length + cues.length);
    this.fire = Math.min(16, this.fire + shots.length);

    // Zooming in resolves more individual shooters. Keep the most audible
    // selected weapon distinct even when the player selected the entire army.
    if (shots.length && this.fire >= 3 + (this.zoom - 1) * 1.4) {
      shots.sort((a, b) => priority(b) - priority(a));
      if (shots[0].focus) cues.push(shots.shift());
      if (shots.length) {
        let x = 0, y = 0;
        for (const { pos } of shots) {
          x += pos[0];
          y += pos[1];
        }
        const pos = [x / shots.length, y / shots.length];
        cues.push({ group: 'shot', name: 'volley', pos, ...position(pos, camera) });
      }
    } else cues.push(...shots);
    return cues.sort((a, b) => priority(b) - priority(a));
  }
}
