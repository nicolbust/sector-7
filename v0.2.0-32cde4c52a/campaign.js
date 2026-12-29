import { t } from './i18n.js';
import { portrait, time } from './hud.js';
import { drawPlan, missionTargets } from './tactical.js';

const $ = (id) => document.getElementById(id);
const progressKey = 'sector-seven.campaign.oil';
const additions = [['Rifle', 'Grenadier'], ['Rocket', 'Car', 'Gun'], ['Tank', 'Sniper']];
export const finale = additions.length;
let cleared = 0;

function progress() {
  try {
    const saved = Number(localStorage.getItem(progressKey));
    if (Number.isInteger(saved) && saved >= 0 && saved <= finale) cleared = Math.max(cleared, saved);
  } catch {
    // In private browsing the player can still finish the whole campaign.
  }
  return cleared;
}

export const available = () => Math.min(progress() + 1, finale);

export function complete(mission) {
  if (mission !== progress() + 1 || mission > finale) return;
  cleared = mission;
  try {
    localStorage.setItem(progressKey, String(cleared));
  } catch {
    // Retain the in-memory checkpoint.
  }
}

export function campaignLabel() {
  const text = t.story;
  const next = available();
  $('pitch').textContent = text.pitch;
  $('campaign').title = text.title;
  $('campaign').querySelector('span').textContent = text.campaign;
  $('campaign').querySelector('small').textContent = cleared === finale ? '✓' : '0' + next + ' / 0' + finale;
}

export function togglePlan() {
  const button = $('mapView');
  button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
  updatePlanAction();
}

function updatePlanAction() {
  const button = $('mapView');
  const action = button.getAttribute('aria-expanded') === 'true' ? t.story.comic : t.story.plan;
  $('mapAction').textContent = button.title = action;
}

// Fit the initial squads and capture objectives. In the finale show the
// player's deployment first, leaving the enemy HQ marked on the radar.
export function frameDeployment(camera, { map, campaign }) {
  const points = map.squads.filter((s) => s.team === 1).map((s) => s.pos);
  for (const s of map.sectors)
    if (campaign?.targets.includes(s.id) || (s.owner === 1 && s.exit)) points.push(s.point);
  const xs = points.map(([x]) => x), ys = points.map(([, y]) => y);
  // Factory roofs and their production timers extend above the flag.
  const l = Math.min(...xs), r = Math.max(...xs), top = Math.min(...ys) - 8, bottom = Math.max(...ys);
  camera.center = [(l + r) / 2, (top + bottom) / 2];
  camera.zoom = camera.target = Math.max(1, Math.min(
    map.size[0] / 72,
    innerWidth / ((r - l + 29) * camera.scale),
    innerHeight / ((bottom - top + 36) * camera.scale * camera.sin),
  ));
}

export function briefing({ mission, briefing: preview }) {
  const text = t.story;
  const chapter = text.chapters[mission - 1];
  $('caption').textContent = text.title;
  $('dialogTitle').textContent = chapter.name;
  if ($('still').dataset.frame !== String(mission)) $('mapView').setAttribute('aria-expanded', 'false');
  $('still').dataset.frame = mission;
  const { map, targets } = preview;
  $('mapName').textContent = t.maps[map.id];
  $('mapStats').textContent = map.size.join(' × ') + ' · ' + t.factories + ' ' +
    map.sectors.filter((s) => s.exit).length + ' · ' + t.ops.postBonus + ' ' + map.workshops.length;
  $('mapLegend').innerHTML = [t.base, t.factory, t.ops.postBonus, t.objective]
    .map((label) => `<span>${label}</span>`).join('');
  updatePlanAction();
  const plan = $('plan');
  plan.width = 960;
  drawPlan(plan, map, missionTargets(map, targets));
  const next = available();
  const steps = text.chapters.map(({ name }, i) => {
    const locked = i + 1 > next;
    const title = text.mission + ' ' + (i + 1) + ' · ' + (locked ? text.locked : name);
    return `<button data-mission="${i + 1}" ${locked ? 'disabled' : ''}
      aria-current="${i + 1 === mission ? 'step' : 'false'}" title="${title}" aria-label="${title}">
      0${i + 1}${i < cleared ? ' ✓' : locked ? '<i></i>' : ''}</button>`;
  });
  const dialogue = chapter.lines.map((line, i) =>
    `<p><b>${text.speakers[i % 2]}</b> ${line}</p>`,
  );
  const kit = additions[mission - 1].map((kind) =>
    `<span title="${t.roles[kind]}">${portrait(kind)}${t.units[kind]}</span>`,
  );
  $('content').innerHTML =
    `<nav id="chapters">${text.mission} ${steps.join('')}</nav>` +
    `<div class="dialogue">${dialogue.join('')}</div>` +
    `<p class="goal">${chapter.goal}</p>` +
    `<div class="loadout"><b>${mission === 1 ? text.equipment : text.unlocked}</b>${kit.join('')}</div>`;
}

export function outcome(mission, state, mapName) {
  const { winner, finishReason } = state;
  const [title, info] = t.result[winner];
  const text = t.story;
  const chapter = text.chapters[mission - 1];
  const won = winner === 1;
  $('still').dataset.frame = [6, 4, 5][winner];
  $('caption').textContent = mission
    ? mission === finale && won ? text.complete : text.mission + ' 0' + mission + ' · ' + chapter.name
    : mapName;
  $('dialogTitle').textContent = title;
  let summary = info;
  if (finishReason === 'timeout') summary = text.timeout;
  if (finishReason === 'hold') {
    const targets = mission === 1 ? t.factoryLabel(3) : t.postLabel(5) + ' + ' + t.postLabel(6);
    summary = text.cleared + ' · ' + targets + ' · ' + t.seconds(state.heldTicks / 20);
  }
  const quip = won && (finishReason === 'hold' || mission === finale) ? chapter.won : text.quips[winner];
  $('content').innerHTML =
    `<p class="quip">${quip}</p><p>${summary}</p>` +
    `<div class="duration">${t.duration} &nbsp; ${time(state.tick / 20)}</div>`;
}

export function objective(campaign, state, previous) {
  if (!previous) $('objective').hidden = !campaign;
  if (!campaign) return;
  const { mission, holdTicks, limitTicks } = campaign;
  if (!previous) {
    const chapter = t.story.chapters[mission - 1];
    $('objective').title = chapter.goal;
    $('target').textContent = chapter.short;
  }
  if (state.heldTicks !== previous?.heldTicks) {
    $('hold').textContent = holdTicks ? Math.floor(state.heldTicks / 20) + ' / ' + t.seconds(holdTicks / 20) : '';
    $('objective').style.setProperty('--held', (holdTicks ? state.heldTicks * 100 / holdTicks : 0) + '%');
  }
  if (!previous || Math.floor(state.tick / 20) !== Math.floor(previous.tick / 20)) {
    const left = Math.ceil((limitTicks - state.tick) / 20);
    $('deadline').textContent = limitTicks ? time(Math.max(0, left)) : '';
    $('deadline').classList.toggle('urgent', left <= 30 && !!limitTicks);
  }
}
