import { t } from './i18n.js';

const $ = (id) => document.getElementById(id);
const historySize = 48;

export class PerformancePanel {
  constructor(compact) {
    this.compact = compact;
    this.expanded = false;
    this.reset();
  }

  reset(units) {
    this.history = [];
    this.reading = null;
    this.clearSample();
    if (units != null) this.draw(units);
  }

  clearSample() {
    this.frames = this.elapsed = this.peak = this.steps = this.simTime = 0;
  }

  frame(ms, steps, simTime, units) {
    if ((!this.compact && !this.expanded) || ms <= 0) return;
    this.frames++;
    this.elapsed += ms;
    if (this.expanded) {
      this.peak = Math.max(this.peak, ms);
      this.steps += steps;
      this.simTime += simTime;
      this.history.push(ms);
      if (this.history.length > historySize) this.history.shift();
    }
    if (this.elapsed < 500) return;
    this.reading = {
      mean: this.elapsed / this.frames,
      peak: this.peak,
      step: this.steps ? this.simTime / this.steps : null,
    };
    this.clearSample();
    this.draw(units);
  }

  draw(units) {
    const r = this.reading;
    const field = $('field');
    const resolution = field.width + '×' + field.height;
    $('perf').textContent =
      this.compact && !this.expanded && r
        ? [t.milliseconds(r.mean), t.unitCount(units), resolution].join('  ·  ')
        : '';
    $('stats').hidden = !this.expanded;
    if (!this.expanded) return;
    $('fps').textContent = r ? Math.round(1000 / r.mean) : '—';
    $('meanFrame').textContent = r ? t.milliseconds(r.mean) : '—';
    $('peakFrame').textContent = r ? t.milliseconds(r.peak) : '—';
    $('simStep').textContent = r?.step != null ? t.milliseconds(r.step) : '—';
    $('unitCount').textContent = t.unitCount(units);
    $('resolution').textContent = resolution;
    // Each bar is a frame interval. Keep the scale fixed at 50 ms so spikes stand out.
    const offset = historySize - this.history.length;
    const bars = this.history.map((ms, i) => {
      const height = Math.round((Math.min(ms, 50) / 50) * 28);
      return `M${2 * (offset + i) + 1} 28v-${height}`;
    });
    $('frameBars').setAttribute('d', bars.join(''));
  }
}
