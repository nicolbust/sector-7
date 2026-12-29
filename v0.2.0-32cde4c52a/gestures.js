import { clamp } from './render.js';

// Distances are CSS pixels, independent of the canvas resolution.
const boxThreshold = 10;
const maxTapMs = 600;

function pair(points) {
  const [a, b] = points.values();
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    distance: Math.max(12, Math.hypot(a.x - b.x, a.y - b.y)),
  };
}

// The first contact may become a tap or a box. A second irreversibly
// cancels both, even if one finger stays on the screen after the pinch.
export class FieldTouches {
  constructor(camera) {
    this.camera = camera;
    this.points = new Map();
  }
  reset() {
    this.points.clear();
    this.drag = this.pinch = null;
  }
  down({ pointerId, clientX: x, clientY: y, timeStamp }) {
    this.points.set(pointerId, { x, y });
    if (this.points.size === 1) {
      this.drag = { pointerId, button: 0, touch: true, x, y, end: [x, y], box: false, timeStamp };
    } else {
      this.drag = null;
      if (this.points.size === 2) {
        const mid = pair(this.points);
        this.pinch = {
          distance: mid.distance,
          zoom: this.camera.zoom,
          world: this.camera.ground(mid.x, mid.y),
        };
      } else this.pinch = null;
    }
    return this.drag;
  }
  move({ pointerId, clientX: x, clientY: y }) {
    if (!this.points.has(pointerId)) return;
    this.points.set(pointerId, { x, y });
    if (this.drag) {
      const d = this.drag;
      if (Math.hypot(x - d.x, y - d.y) >= boxThreshold) d.box = true;
      if (d.box) d.end = [x, y];
    } else if (this.pinch) {
      const mid = pair(this.points);
      const { camera, pinch } = this;
      // Keep the original world point under the moving midpoint. The tilt of
      // the view changes with zoom, so let Camera resolve both axes together.
      camera.anchor = [mid.x, mid.y, pinch.world];
      camera.zoom = camera.target = clamp(pinch.zoom * (mid.distance / pinch.distance), 1, 6);
      camera.update(0);
    }
  }
  up(e) {
    if (!this.points.has(e.pointerId)) return null;
    this.move(e);
    this.points.delete(e.pointerId);
    const drag = this.drag;
    this.drag = this.pinch = null;
    if (drag && !drag.box && e.timeStamp - drag.timeStamp > maxTapMs) return null;
    return drag;
  }
}
