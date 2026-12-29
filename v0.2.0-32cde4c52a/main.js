import { hasViewport, renderer, requestAdapter } from './render.js';
import { touchUI, initTablet, fullscreenButtons, battleFullscreen } from './tablet.js';
import { Hud } from './hud.js';
import { audio } from './audio.js';
import { available, briefing, campaignLabel, complete, finale, frameDeployment, objective, outcome, togglePlan } from './campaign.js';
import { skirmish } from './skirmish.js';
import { matchStats } from './match-stats.js';
import { PerformancePanel } from './perf.js';
import { GameError, language, languages, message, setLanguage, t } from './i18n.js';

const $ = (id) => document.getElementById(id);
const canvas = $('field'),
  menu = $('menu'),
  modal = $('modal'),
  start = $('start'),
  status = $('status');
const query = new URLSearchParams(location.search);
const testing = query.has('test');
const analytics = matchStats();
const matchSeed = testing && query.has('seed') ? Number(query.get('seed')) >>> 0 : 55;
const replay = testing && query.has('replay');
if (replay) setLanguage('ru', false);
const perf = new PerformancePanel(query.has('perf'));
const languagePickers = document.querySelectorAll('.languages select');
let phase = 'menu',
  mission = 0,
  retryMission = 0,
  hd = false,
  session = 0,
  game,
  scene,
  hud,
  Game,
  map,
  rules,
  state,
  prev,
  lag = 0,
  fx = true;
let auto = testing && query.has('win'),
  samples,
  mode = testing && query.has('simple') ? 'simple' : '',
  timeRate = 1;
let raf,
  firstReady = 0,
  stats = [],
  pending = [],
  selectionTime = 0;

const defaultMap = { id: 'copper' };
const preferenceKey = 'sector-seven.skirmish';
let currentMap = defaultMap,
  catalogue,
  lastSkirmish,
  settings,
  currentStatus = [];

function preferences() {
  const defaults = { map: defaultMap.id, difficulty: 'normal' };
  // The embedded replay follows an exact sequence of orders on Copper Rift.
  if (replay) return defaults;
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey));
    if (catalogue.some((entry) => entry.id === saved?.map)) defaults.map = saved.map;
    if (typeof saved?.difficulty === 'string' && Object.hasOwn(t.skirmish.levels, saved.difficulty))
      defaults.difficulty = saved.difficulty;
  } catch {
    // Invalid or unavailable storage should never prevent a match.
  }
  return defaults;
}
function rememberSkirmish() {
  lastSkirmish = settings;
  try {
    localStorage.setItem(preferenceKey, JSON.stringify(settings));
  } catch {
    // Retain the selection within this tab.
  }
}
function chooseSettings(next) {
  settings = next;
  currentMap = catalogue.find((entry) => entry.id === settings.map);
  if (!currentMap?.preview) throw new GameError('missingMap');
  updateTitle();
}
function matchLabel() {
  const name = t.maps[currentMap.id] ?? currentMap.name;
  return mission ? name : name + ' · ' + t.skirmish.levels[hud.cfg.difficulty][0];
}
function updateTitle() {
  const name = t.maps[currentMap.id] ?? currentMap.name;
  document.title = t.game + ' 7 · ' + name;
  $('operation').textContent = t.operation + '\u00a0 / \u00a0' + name;
}
function showStatus(key, ...args) {
  currentStatus = [key, ...args];
  status.textContent = key === 'noGpu' && touchUI() ? t.touch.noGpu : key ? message(t.status, key, ...args) : '';
  start.disabled = $('campaign').disabled = $('guide').disabled = $('watch').disabled = phase === 'loading';
  start.textContent = start.disabled ? t.loading : key && !retryMission ? t.retry : t.start;
  start.title = t.briefing;
}
function tooltip(id, text) {
  $(id).title = text;
  $(id).setAttribute('aria-label', text);
}
function musicButtons() {
  for (const id of ['menuMusic', 'music']) {
    tooltip(id, t.story.music);
    $(id).setAttribute('aria-pressed', String(audio.music));
  }
}
function graphicsButtons() {
  $('quality').classList.toggle('off', !fx);
  $('quality').setAttribute('aria-pressed', String(fx));
  tooltip('quality', fx ? t.fxOff : t.fxOn);
  $('detail').disabled = !scene?.detailAvailable || !fx;
  $('detail').setAttribute('aria-pressed', String(!!scene?.detailed));
  tooltip('detail', !scene?.detailAvailable ? t.story.unsupported : fx ? t.story.hd : t.story.needFx);
}
function reduceDetail() {
  hd = false;
  graphicsButtons();
  hud?.say('hdFallback');
}
function localize() {
  document.documentElement.lang = language;
  for (const el of document.querySelectorAll('[data-text]')) el.textContent = t[el.dataset.text];
  for (const picker of languagePickers) {
    picker.setAttribute('aria-label', t.language);
    picker.title = t.language + ' · ' + t.nativeName;
    picker.value = language;
    picker.previousElementSibling.textContent = language.toUpperCase();
  }
  updateTitle();
  showStatus(...currentStatus);
  fullscreenButtons();
  tooltip('menuMotion', t.menuMotion);
  tooltip('help', touchUI() ? t.guide : t.help);
  campaignLabel();
  musicButtons();
  graphicsButtons();
  tooltip('pause', touchUI() ? t.paused : t.pause);
  tooltip('radar', t.pan);
  if (modal.open) dialog(modal.dataset.view);
  if (hud?.state) {
    hud.localize();
    objective(hud.cfg.campaign, state);
    perf.draw(state.units.length);
  }
}
function dialog(view) {
  modal.dataset.view = view;
  $('caption').textContent = '';
  const deployment = view === 'intro' || view === 'skirmish';
  if (view === 'skirmish') {
    skirmish(catalogue, settings, chooseSettings);
  } else if (view === 'intro') {
    briefing(currentMap);
  } else if (view === 'guide') {
    $('dialogTitle').textContent = t.guide;
    $('content').innerHTML =
      '<p>' +
      (mission ? t.story.chapters[mission - 1].goal : t.manual) +
      '</p><dl>' +
      (touchUI() ? t.touch.controls : t.controls)
        .map(([key, hint]) => `<dt>${key}</dt><dd>${hint}</dd>`).join('') +
      '</dl>';
  } else if (view === 'result') {
    outcome(mission, state, matchLabel());
  } else {
    $('dialogTitle').textContent = t.paused;
    $('caption').textContent = matchLabel() + ' · ' + hud.cfg.map.size.join(' × ');
    $('content').innerHTML = '<p>' + (mission ? t.story.chapters[mission - 1].goal : t.waiting) + '</p>';
  }
  $('deploy').hidden = !deployment;
  $('deploy').textContent = t.story.deploy;
  $('next').hidden = !(view === 'result' && state.winner === 1 && mission && mission < finale);
  $('next').textContent = t.story.next;
  $('resume').hidden = view === 'result' || deployment;
  $('resume').textContent = phase === 'menu' ? t.ok : t.resume;
  $('restart').hidden = phase === 'menu' || deployment;
  $('restart').classList.toggle('primary', view === 'result' && $('next').hidden);
  $('exit').hidden = phase === 'menu';
  if (!modal.open) {
    modal.showModal();
    syncMenuScene();
    modal.querySelector('.actions button:not([hidden])').focus({ preventScroll: true });
    modal.scrollTop = 0;
  }
}
async function prepareBattle(number) {
  if (number && (number < 1 || number > available())) return;
  if (number && phase === 'result') exit();
  if (phase !== 'menu' && !(number && phase === 'intro')) return;
  try {
    mission = number;
    if (!replay) audio.intro();
    if (!catalogue) {
      phase = 'loading';
      showStatus('assets');
      catalogue = await resource('assets/maps/catalog.json', 'json');
    }
    if (mission) {
      const entry = catalogue.find((x) => x.mission === mission);
      if (!entry?.briefing) throw new GameError('missingMap');
      currentMap = entry;
      updateTitle();
      phase = 'intro';
    } else {
      if (!lastSkirmish) {
        lastSkirmish = preferences();
        // Use a shared link once. An invalid link leaves Retry usable.
        if (!replay && query.has('map')) {
          const id = query.get('map');
          if (!catalogue.some((entry) => entry.id === id)) return exit('missingMap');
          lastSkirmish.map = id;
        }
      }
      chooseSettings(lastSkirmish);
      phase = 'skirmish';
      if (replay) return launch();
    }
    showStatus();
    dialog(phase);
  } catch (err) {
    failure(err);
  }
}
function pause(help = false) {
  if (phase !== 'playing') return;
  phase = 'paused';
  audio.pause();
  cancelAnimationFrame(raf);
  hud.resetInput();
  dialog(help ? 'guide' : 'pause');
}
function resume() {
  if (phase === 'result') return;
  if (phase === 'intro' || phase === 'skirmish') return exit();
  modal.close();
  if (phase === 'paused') {
    perf.reset(state.units.length);
    lag = 0;
    prev = performance.now();
    phase = 'playing';
    if (!replay) audio.resume();
    raf = requestAnimationFrame(frame);
  }
}
function exit(key, ...args) {
  if (key) analytics?.error(key);
  else analytics?.end('quit');
  phase = 'menu';
  retryMission = key ? mission : 0;
  mission = 0;
  audio.stop();
  cancelAnimationFrame(raf);
  modal.close();
  hud?.close();
  hud = null;
  scene?.close();
  scene = null;
  game?.free();
  game = null;
  $('hud').hidden = true;
  menu.hidden = false;
  syncMenuScene();
  currentMap = catalogue?.find((entry) => entry.id === lastSkirmish?.map) ?? defaultMap;
  updateTitle();
  campaignLabel();
  showStatus(key, ...args);
}
function failure(err) {
  console.error(err);
  if (err instanceof GameError) exit(err.key, ...err.args);
  else exit('failure');
}
async function resource(file, type = 'text') {
  const r = await fetch(file, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new GameError('loadFailed', file, r.status);
  return r[type]();
}
function newGame() {
  return mission
    ? Game.campaign(map, rules, ++session, matchSeed, mission)
    : Game.skirmish(map, rules, ++session, matchSeed, settings.difficulty);
}
async function launch(event) {
  if (phase !== 'skirmish' && phase !== 'intro') return;
  if (!replay) audio.unlock();
  modal.close();
  battleFullscreen(event);
  phase = 'loading';
  showStatus('checking');
  try {
    const adapter = await Promise.race([
      requestAdapter(),
      new Promise((resolve) => setTimeout(() => resolve(null), 8500)),
    ]);
    if (!adapter) return exit('noGpu');
    showStatus('assets');
    const [module, mapData, balance, glb, shader] = await Promise.all([
      import('./game.js'),
      resource('assets/maps/' + currentMap.file),
      resource('assets/balance/standard.ron'),
      resource('assets/models/army.glb', 'arrayBuffer'),
      resource('scene.wgsl'),
      document.fonts.ready,
    ]);
    map = mapData;
    rules = balance;
    await module.default();
    Game = module.Game;
    try {
      game = newGame();
    } catch (err) {
      console.error(err);
      return exit('invalidConfig');
    }
    const cfg = JSON.parse(game.config());
    if (cfg.map.id !== currentMap.id) throw new GameError('wrongMap');
    showStatus('preparing');
    scene = await renderer(canvas, adapter, cfg, glb, shader, exit, reduceDetail);
    hd = scene.setDetail(hd && fx);
    graphicsButtons();
    hud = new Hud(
      scene.camera,
      cfg,
      issue,
      () => phase === 'playing',
      () => {
        audio.select();
        selectionTime = performance.now();
      },
    );
    if (testing) {
      window.probe = {
        get auto() {
          return auto;
        },
        set auto(v) {
          auto = v;
        },
        get game() {
          return game;
        },
        get state() {
          return state;
        },
        get phase() {
          return phase;
        },
        get selected() {
          return [...hud.selection];
        },
        get stats() {
          return stats;
        },
        get ready() {
          return firstReady;
        },
        get camera() {
          return scene.camera;
        },
        get fx() {
          return fx;
        },
        get samples() {
          return samples;
        },
        set speed(n) {
          timeRate = n;
        },
        restart,
        reset() {
          stats = [];
          pending = [];
          samples = [];
          selectionTime = 0;
        },
        adapter: [adapter.info.vendor, adapter.info.architecture, adapter.info.description],
        order: issue,
        tick(n) {
          step(n);
          paint(1, 0, state.events);
        },
        pause,
        resume,
      };
    }
    await begin();
    if (!mission && !replay) rememberSkirmish();
  } catch (e) {
    failure(e);
  }
}
async function restart() {
  if (!['result', 'paused'].includes(phase)) return;
  analytics?.end('restart');
  modal.close();
  phase = 'loading';
  audio.stop();
  game.free();
  game = null;
  game = newGame();
  await begin();
}
async function begin() {
  if (testing && query.has('stress')) query.has('full') ? game.stress_full() : game.stress();
  if (auto) game.control(1, true, query.has('flank'));
  if (testing && query.has('blueFlank')) game.control(2, true, true);
  timeRate = testing && query.has('frozen') ? 0 : 1;
  stats = [];
  pending = [];
  selectionTime = 0;
  samples = [];
  hud.reset();
  while (!hasViewport()) await new Promise(requestAnimationFrame);
  scene.clear();
  if (mission || (touchUI() && innerWidth < innerHeight)) frameDeployment(scene.camera, hud.cfg);
  state = JSON.parse(game.advance(0));
  paint(1, 0, []);
  perf.reset(state.units.length);
  await scene.ready();
  await new Promise(requestAnimationFrame);
  $('hud').hidden = false;
  menu.hidden = true;
  phase = 'playing';
  analytics?.start(hud.cfg);
  if (!replay) audio.start();
  showStatus();
  firstReady = prev = performance.now();
  lag = 0;
  if (document.hidden) pause();
  else raf = requestAnimationFrame(frame);
}
function issue(ids, action) {
  if (phase !== 'playing') return;
  const issuedAt = performance.now();
  game.command(new Uint32Array(ids), JSON.stringify(action));
  audio.order();
  if (testing) {
    const u = state.units.find((u) => ids.includes(u.id));
    pending.push({ start: issuedAt, id: u?.id, pos: u?.pos });
  }
}
function step(n) {
  const measure = testing || perf.expanded;
  const start = measure ? performance.now() : 0;
  state = JSON.parse(game.advance(n));
  const ms = measure ? performance.now() - start : 0;
  if (testing) samples.push({ ms, path: state.routeUs / 1000, n, open: state.walls.some((hp) => !hp) });
  return ms;
}
function paint(alpha, dt, events) {
  if (!hud.state || (hud.cfg.campaign && state.tick !== hud.state.tick)) {
    objective(hud.cfg.campaign, state, hud.state);
  }
  hud.pan(dt);
  scene.draw(state, alpha, dt, hud.selection, fx, events, mode === 'simple');
  audio.update(events, scene.camera, hud.selection);
  hud.draw(state, alpha, events, fx);
  if (testing) {
    const now = performance.now();
    if (selectionTime) {
      stats.push({ selection: now - selectionTime });
      selectionTime = 0;
    }
    pending = pending.filter((r) => {
      if (!r.ui) {
        r.ui = now - r.start;
        stats.push({ ui: r.ui });
      }
      const u = state.units.find((u) => u.id === r.id);
      if (!u || now - r.start > 2000) return false;
      if (
        alpha > 0 &&
        Math.hypot(...u.pos.map((n, i) => u.prev[i] + (n - u.prev[i]) * alpha - r.pos[i])) > 0.001 &&
        Math.hypot(r.pos[0] - u.pos[0], r.pos[1] - u.pos[1]) > 0.001
      ) {
        stats.push({ move: now - r.start });
        return false;
      }
      return true;
    });
  }
}
function frame(now) {
  if (phase !== 'playing') return;
  // A collapsed window may still be visible. Resume without simulating the gap.
  if (!hasViewport()) {
    if (prev != null) perf.reset(state.units.length);
    prev = null;
    raf = requestAnimationFrame(frame);
    return;
  }
  const ms = Math.max(0, now - (prev ?? now));
  prev = now;
  lag += Math.min(ms, 250) * timeRate;
  const steps = Math.floor(lag / 50);
  try {
    let simTime = 0;
    if (steps) {
      lag -= steps * 50;
      simTime = step(steps);
    }
    paint(lag / 50, Math.min(ms / 1000, 0.1), steps ? state.events : []);
    if (testing) stats.push({ frame: ms });
    perf.frame(ms, steps, simTime, state.units.length);
    if (state.winner != null) {
      phase = 'result';
      analytics?.end(['draw', 'win', 'loss'][state.winner]);
      if (mission && state.winner === 1) complete(mission);
      hud.resetInput();
      const round = session;
      // Only the destruction animation continues after a terminal simulation tick.
      const start = performance.now();
      const duration = state.finishReason === 'base' ? 1.35 : 0.35;
      const end = {
        ...state,
        units: state.units.map((u) => ({ ...u, prev: u.pos })),
      };
      function collapse(at) {
        if (phase !== 'result' || session !== round) return;
        const elapsed = Math.min(duration, Math.max(0, at - start) / 1000);
        end.tick = state.tick + elapsed * 20;
        scene.draw(end, lag / 50, 0, hud.selection, fx, []);
        hud.overlay.draw(end, lag / 50, [], fx, hud);
        if (elapsed < duration) raf = requestAnimationFrame(collapse);
        else dialog('result');
      }
      raf = requestAnimationFrame(collapse);
      return;
    }
    raf = requestAnimationFrame(frame);
  } catch (err) {
    failure(err);
  }
}
for (const picker of languagePickers) {
  for (const [code, locale] of Object.entries(languages)) {
    const option = new Option(locale.nativeName, code);
    option.lang = code;
    picker.add(option);
  }
  picker.onchange = () => {
    setLanguage(picker.value);
    localize();
    // The browser returns focus to the select as it closes. Keep Space bound to Resume.
    if (phase === 'paused')
      setTimeout(() => {
        if (phase === 'paused') $('resume').focus({ preventScroll: true });
      }, 0);
  };
}
initTablet(localize);
localize();
menu.hidden = false;
const trailer = $('trailer');
const video = trailer.querySelector('video');
const backdrop = $('menuScene');
const walk = backdrop.querySelector('video');
const motion = $('menuMotion');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const allowScene = !replay && !navigator.connection?.saveData;
let coverShown = false;

function showCover() {
  backdrop.classList.remove('visible');
  motion.hidden = true;
}

function syncMenuScene() {
  if (!allowScene) return;
  if (reducedMotion.matches) {
    walk.pause();
    motion.setAttribute('aria-pressed', 'true');
    return showCover();
  }
  if (phase !== 'menu' || document.hidden || modal.open || trailer.open || motion.getAttribute('aria-pressed') === 'false') {
    walk.pause();
    return;
  }
  if (!walk.src) walk.src = 'icewalk.mp4';
  if (coverShown && walk.paused) walk.play().catch(() => {});
}

// Load the silent loop during the first second of cover art. Keep the cover
// visible until playback actually starts, including on slow connections.
if (allowScene) {
  window.addEventListener('load', () => {
    syncMenuScene();
    setTimeout(() => {
      coverShown = true;
      syncMenuScene();
    }, 1000);
  });
  walk.onplaying = () => {
    if (walk.paused) return;
    backdrop.classList.add('visible');
    motion.hidden = false;
  };
  walk.onerror = showCover;
  motion.onclick = () => {
    motion.setAttribute('aria-pressed', String(motion.getAttribute('aria-pressed') !== 'true'));
    syncMenuScene();
  };
  reducedMotion.onchange = syncMenuScene;
  modal.onclose = syncMenuScene;
}
$('watch').onclick = () => {
  trailer.showModal();
  syncMenuScene();
  // Keep native playback controls available if the browser blocks playback.
  video.play().catch(() => {});
};
trailer.onclose = () => {
  video.pause();
  video.currentTime = 0;
  syncMenuScene();
};
$('campaign').onclick = () => prepareBattle(retryMission || available());
$('mapView').onclick = togglePlan;
$('content').onclick = (e) => {
  const button = e.target.closest('button[data-mission]');
  if (button && !button.disabled) prepareBattle(Number(button.dataset.mission));
};
$('deploy').onclick = launch;
$('next').onclick = () => prepareBattle(mission + 1);
$('objective').onclick = () => {
  if (phase !== 'playing') return;
  const targets = state.sectors.filter((s) => hud.overlay.targets.has(s.id));
  const target = targets.find((s) => s.owner !== 1) ?? targets[0];
  if (target) hud.focus(target.point);
};
$('guide').onclick = () => dialog('guide');
$('help').onclick = () => pause(true);
$('restart').onclick = () => restart().catch(failure);
$('resume').onclick = resume;
$('exit').onclick = () => exit();
$('pause').onclick = () => pause();
$('music').onclick = $('menuMusic').onclick = () => {
  audio.toggleMusic();
  musicButtons();
};
$('detail').onclick = () => {
  hd = scene.setDetail(!hd);
  graphicsButtons();
};
$('quality').onclick = () => {
  fx = !fx;
  if (!fx) hd = scene.setDetail(false);
  graphicsButtons();
};
modal.oncancel = (e) => {
  e.preventDefault();
  resume();
};
start.onclick = () => prepareBattle(0);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
  syncMenuScene();
});
document.addEventListener('fullscreenchange', () => hud?.resetInput());
window.addEventListener('resize', () => {
  if (phase === 'paused' && hasViewport()) {
    // The simulation is stopped, but the field behind the dialog still needs to fit.
    scene.draw(state, hud.alpha, 0, hud.selection, fx, [], mode === 'simple');
    hud.overlay.redraw(hud);
  }
});
window.addEventListener('keydown', (e) => {
  if (e.repeat || (e.code === 'Space' && e.target.closest?.('.languages'))) return;
  if (e.code === 'Space' && (phase === 'playing' || phase === 'paused')) {
    e.preventDefault();
    if (phase === 'playing') pause();
    else resume();
  } else if (e.code === 'F1') {
    e.preventDefault();
    pause(true);
  } else if (
    phase === 'playing' &&
    e.code === 'Digit7' &&
    e.ctrlKey &&
    e.shiftKey &&
    !e.altKey &&
    !e.metaKey
  ) {
    e.preventDefault();
    perf.expanded = !perf.expanded;
    perf.reset(state.units.length);
  } else if (e.code === 'F3') {
    e.preventDefault();
    perf.compact = perf.expanded || !perf.compact;
    perf.expanded = false;
    perf.reset(hud?.state?.units.length);
  }
});
