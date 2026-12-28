import { BattleMix, position } from './battle-mix.js';

// Build the little metallic transients, radio chirps and blasts once, then
// replay one buffer per sound even when dozens of robots fire together.
const tone = (ms, from, to, volume, delay = 0) => ({ ms, from, to, volume, delay });
const noise = (ms, cutoff, volume, delay = 0) => ({ ms, cutoff, volume, delay });
const cannon = [noise(140, 2900, 0.35), tone(330, 124, 39, 0.26), noise(440, 420, 0.65)];
const burst = [noise(70, 5200, 0.29), tone(90, 270, 98, 0.1)];
const blast = [noise(155, 4000, 0.34), noise(570, 610, 0.65), tone(370, 98, 37, 0.19)];

// Inharmonic resonances of a metal part and the crack, thump and rumble of a detonation.
const clang = (delay, hz, ms, volume) => [
  noise(80, 5400, volume * 1.8, delay),
  tone(ms, hz, hz * 0.98, volume, delay),
  tone(ms * 0.5, hz * 1.61, hz * 1.6, volume * 0.65, delay),
  tone(ms * 0.3, hz * 2.73, hz * 2.72, volume * 0.4, delay),
];
const detonation = (delay, hz, ms, volume) => [
  noise(105, 4500, volume * 0.45, delay),
  tone(ms * 0.7, hz, hz * 0.32, volume * 0.32, delay),
  noise(ms, 680, volume, delay + 8),
];
const background = (cue) => !cue.focus && cue.group !== 'loss';

// Minimum interval in milliseconds, followed by overlapping sound layers.
const sounds = {
  Rifle: [93, ...burst],
  Car: [125, ...burst, noise(80, 3400, 0.27, 46), tone(95, 210, 75, 0.13, 46)],
  Sniper: [210, noise(90, 6400, 0.42), tone(360, 1970, 370, 0.05), noise(490, 1150, 0.22, 66)],
  Rocket: [190, noise(470, 3200, 0.27), tone(370, 195, 920, 0.055), noise(320, 1260, 0.3, 90)],
  Grenadier: [155, noise(130, 1200, 0.27), tone(175, 96, 185, 0.16)],
  Gun: [175, noise(120, 3900, 0.39), tone(230, 193, 51, 0.22), noise(310, 880, 0.42)],
  Tank: [180, ...cannon],
  // A short, muffled cluster. Only actual gunfire can retrigger it.
  volley: [
    175, noise(390, 1050, 0.27), tone(220, 145, 53, 0.09),
    noise(76, 3100, 0.21), noise(90, 1700, 0.22, 31), noise(65, 2900, 0.17, 78),
    noise(155, 1300, 0.24, 119), noise(95, 2400, 0.14, 153),
  ],
  ping: [130, noise(60, 5000, 0.14), tone(105, 1510, 1250, 0.035)],
  blast: [170, ...blast],
  collapse: [380, ...cannon, noise(1080, 690, 0.82, 155), noise(610, 1700, 0.32, 345)],
  destroyRifle: [
    165,
    noise(210, 2450, 0.39), tone(290, 590, 74, 0.11),
    ...clang(78, 870, 200, 0.084), ...clang(175, 632, 170, 0.055),
  ],
  destroyCar: [
    255,
    noise(340, 1750, 0.49), tone(720, 236, 33, 0.16), tone(490, 478, 78, 0.07),
    noise(190, 3900, 0.2, 64), ...clang(164, 308, 340, 0.105), noise(320, 850, 0.39, 278),
  ],
  destroySniper: [
    210,
    noise(124, 7200, 0.29), ...clang(14, 1820, 390, 0.078),
    ...clang(72, 2410, 230, 0.04), tone(395, 1340, 93, 0.078, 123), noise(130, 4800, 0.14, 188),
  ],
  destroyRocket: [
    245,
    noise(385, 6100, 0.2), tone(310, 405, 1810, 0.09), noise(215, 3400, 0.22, 86),
    ...detonation(159, 142, 530, 0.69), noise(390, 1680, 0.27, 224),
  ],
  destroyGrenadier: [
    260,
    ...detonation(0, 183, 260, 0.56),
    ...detonation(113, 156, 220, 0.44),
    ...detonation(246, 120, 350, 0.52),
  ],
  destroyTank: [
    340,
    ...detonation(0, 98, 880, 0.74), noise(430, 1380, 0.32, 54),
    ...detonation(208, 76, 810, 0.54), ...clang(342, 194, 540, 0.077),
  ],
  destroyGun: [
    290,
    noise(360, 870, 0.58), tone(240, 158, 56, 0.14),
    ...clang(29, 431, 840, 0.145), ...clang(237, 271, 480, 0.09), ...clang(384, 266, 320, 0.05),
  ],
  select: [45, tone(72, 700, 1110, 0.075), noise(52, 4200, 0.078)],
  order: [80, noise(60, 3300, 0.092), tone(87, 910, 580, 0.079), tone(105, 790, 930, 0.063, 58)],
  denied: [410, tone(185, 156, 94, 0.093), tone(175, 164, 101, 0.08)],
  capture: [550, tone(220, 440, 810, 0.099), tone(300, 730, 1250, 0.086, 110)],
  lost: [550, tone(265, 810, 440, 0.09), tone(305, 460, 180, 0.12, 118)],
  ready: [330, noise(95, 2300, 0.18), tone(245, 300, 635, 0.085, 60), noise(90, 3200, 0.13, 140)],
  report: [290, tone(190, 620, 930, 0.082)],
  urgent: [530, tone(180, 950, 620, 0.09), tone(160, 950, 620, 0.064, 130)],
  intro: [0, noise(310, 3400, 0.16), tone(270, 245, 1200, 0.085), tone(180, 1100, 875, 0.07, 165)],
  win: [0, noise(590, 4200, 0.16), tone(495, 380, 1460, 0.14), tone(620, 690, 1730, 0.12, 170)],
  defeat: [0, tone(850, 462, 63, 0.15), tone(750, 470, 70, 0.085), noise(210, 1690, 0.27, 606)],
  draw: [0, noise(330, 1200, 0.23), tone(420, 430, 460, 0.1), tone(480, 455, 419, 0.08, 165)],
};

function synthesize(context, [, ...layers]) {
  const rate = 24000, framesPerMs = rate / 1000;
  const length = Math.max(...layers.map(({ ms, delay }) => ms + delay));
  const buffer = context.createBuffer(1, length * framesPerMs, rate);
  const samples = buffer.getChannelData(0);
  for (const { ms, delay, volume, from, to, cutoff } of layers) {
    const count = ms * framesPerMs;
    const decay = Math.exp(-5 / count);
    const filter = cutoff ? 1 - Math.exp((-2 * Math.PI * cutoff) / rate) : 0;
    const glide = cutoff ? 1 : (to / from) ** (1 / count);
    let phase = 0, frequency = from, sample = 0, gain = volume;
    for (let i = 0; i < count; i++) {
      if (cutoff) {
        // One-pole low-pass: lower cutoffs give a deep thump instead of a crack.
        sample += filter * (2 * Math.random() - 1 - sample);
      } else {
        phase += (2 * Math.PI * frequency) / rate;
        frequency *= glide;
        sample = Math.sin(phase);
      }
      samples[i + delay * framesPerMs] += sample * gain * Math.min(i / 38, 1, (count - 1 - i) / 55);
      gain *= decay;
    }
  }
  return buffer;
}

function preference(key, value) {
  try {
    if (value == null) return localStorage.getItem('sector-seven.' + key) !== 'off';
    localStorage.setItem('sector-seven.' + key, value ? 'on' : 'off');
  } catch {
    // Private browsing can disable storage.
  }
  return value ?? true;
}

class GameAudio {
  music = preference('music');
  effects = preference('effects');
  samples = new Map();
  voices = new Set();
  next = new Map();
  mix = new BattleMix();
  battle = new Map();

  // Call from the start button, before waiting for WebGPU, WASM or music.
  unlock() {
    if ((!this.music && !this.effects) || !globalThis.AudioContext) return;
    if (!this.context) {
      try {
        const ctx = new AudioContext();
        this.output = ctx.createDynamicsCompressor();
        this.output.threshold.value = -13;
        this.output.knee.value = 8;
        this.output.connect(ctx.destination);
        this.context = ctx;
      } catch {
        return;
      }
    }
    this.context.resume().catch(() => {});
  }
  intro() {
    this.unlock();
    this.play('intro');
  }
  start() {
    this.active = true;
    this.paused = false;
    this.unlock();
    this.syncMusic();
  }
  pause() {
    this.paused = true;
    this.context?.suspend().catch(() => {});
  }
  resume() {
    this.paused = false;
    this.unlock();
    this.syncMusic();
  }
  stop() {
    this.active = false;
    this.clearEffects();
    this.syncMusic();
    this.paused = false;
  }
  toggleMusic() {
    this.music = preference('music', !this.music);
    if (this.active && !this.paused) this.unlock();
    this.syncMusic();
    return this.music;
  }
  toggleEffects() {
    this.effects = preference('effects', !this.effects);
    if (this.effects && !this.paused) this.unlock();
    else this.clearEffects();
    return this.effects;
  }
  clearEffects() {
    for (const voice of this.voices) voice.stop();
    this.voices.clear();
    this.next.clear();
    this.battle.clear();
    this.mix = new BattleMix();
  }
  syncMusic() {
    const ctx = this.context;
    if (!ctx) return;
    if (!this.music || !this.active) {
      if (this.track) {
        this.track.volume.setTargetAtTime(0, ctx.currentTime, 0.025);
        this.track.source.stop(this.paused ? 0 : ctx.currentTime + 0.15);
        this.track = null;
      }
      return;
    }
    if (this.track || this.loading) return;
    if (!this.score) {
      this.loading = true;
      fetch('assets/music/shift.mp3')
        .then((r) => r.arrayBuffer())
        .then((data) => ctx.decodeAudioData(data))
        .then((score) => {
          this.score = score;
          this.loading = false;
          this.syncMusic(); // The player may already have muted or left.
        })
        .catch(() => {
          this.loading = false; // Keep all effects working without a soundtrack.
        });
      return;
    }
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    source.buffer = this.score;
    source.loop = true;
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(0.26, ctx.currentTime, 0.12);
    source.connect(gain).connect(this.output);
    source.start();
    this.track = { source, volume: gain.gain };
  }

  play(name, cue) {
    const ctx = this.context;
    if (!ctx || !this.effects || this.paused || this.voices.size >= (cue ? 9 : 13)) return;
    const now = ctx.currentTime;
    // A background shot cannot suppress a selected unit's next shot.
    const key = cue?.focus ? 'selected:' + name : name;
    if (now < (this.next.get(key) ?? 0)) return;
    // Reserve two of the nine battle voices across consecutive frames.
    if (cue && background(cue) && this.battle.size >= 7) {
      let count = 0;
      for (const voice of this.battle.values()) if (background(voice.cue)) count++;
      if (count >= 7) return;
    }
    const sound = sounds[name];
    this.next.set(name, now + sound[0] / 1000);
    if (cue?.focus) this.next.set(key, this.next.get(name));
    if (!this.samples.has(name)) this.samples.set(name, synthesize(ctx, sound));
    const source = ctx.createBufferSource();
    source.buffer = this.samples.get(name);
    if (cue) {
      const panner = ctx.createStereoPanner(), gain = ctx.createGain();
      panner.pan.value = cue.pan;
      const volume = this.mix.gain(cue);
      gain.gain.value = volume;
      this.battle.set(source, { cue, gain: gain.gain, pan: panner.pan, volume });
      if (cue.pos) source.playbackRate.value = 0.93 + Math.random() * 0.14;
      source.connect(panner).connect(gain).connect(this.output);
    } else source.connect(this.output);
    this.voices.add(source);
    source.onended = () => {
      this.voices.delete(source);
      this.battle.delete(source);
    };
    source.start();
  }
  select() {
    if (this.active) this.play('select');
  }
  order() {
    if (this.active) this.play('order');
  }
  signal(urgent) {
    if (this.active) this.play(urgent ? 'urgent' : 'report');
  }
  update(events, camera, selected) {
    if (!this.active) return;
    const finish = events.find((e) => e.Finish != null);
    if (finish) {
      this.stop();
      this.play(['draw', 'win', 'defeat'][finish.Finish]);
      return;
    }
    if (!this.context || !this.effects || this.paused || (!events.length && !this.battle.size)) return;
    const now = this.context.currentTime;
    const cues = this.mix.frame(events, camera, selected, now);
    // A camera move can happen while a long explosion is still ringing.
    for (const voice of this.battle.values()) {
      const { cue } = voice;
      const { pan, level } = position(cue.pos, camera);
      cue.level = level;
      const volume = this.mix.gain(cue);
      if (Math.abs(volume - voice.volume) > 0.001) {
        voice.gain.setTargetAtTime(volume, now, 0.04);
        voice.volume = volume;
      }
      if (Math.abs(pan - cue.pan) > 0.001) {
        voice.pan.setTargetAtTime(pan, now, 0.04);
        cue.pan = pan;
      }
    }
    for (const cue of cues) this.play(cue.name, cue);
    for (const e of events) {
      if (e.Taken) this.play(e.Taken[1] === 1 ? 'capture' : 'lost');
      if (e.Spawn?.[1] === 1 || e.Reserve === 1) this.play('ready');
      if (e.Notice?.[0] === 1) this.play('denied');
    }
  }
}

export const audio = new GameAudio();
