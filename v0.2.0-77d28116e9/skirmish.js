import { t } from './i18n.js';
import { drawPlan } from './tactical.js';

const $ = (id) => document.getElementById(id);
const nameOf = ({ id, name }) => t.maps[id] ?? name;

// Small silhouettes of each biome. The large preview uses the actual map.
const landscapes = {
  copper: `
    <rect width="84" height="48" fill="#ef995d"/>
    <circle cx="58" cy="14" r="10" fill="#ffe099"/>
    <path fill="#c46639" d="M0 30l18-5 19 4 9-7 20 2 9-14h9v38H0Z"/>
    <path fill="#67372d" d="M0 19l9-2 3-10h21l4 13 6 3 2 7 11 7L0 41Z"/>
    <path fill="#a85234" d="M13 10h7l-3 10 5 2-6 14-16 3V25l9-2Z"/>
    <path fill="#f3b268" d="M0 37l43-6 41 5v12H0Z"/>
    <path fill="#462b2a" d="M0 39l28 2 35-6 4-8h9l8-4v25H0Z"/>`,
  grove: `
    <rect width="84" height="48" fill="#8dc3ad"/>
    <circle cx="29" cy="13" r="9" fill="#f8e59e"/>
    <path fill="#588f6b" d="M0 16l25 8L61 9l23 7v32H0Z"/>
    <path fill="#a4bd5e" d="M0 23l38 5 46-7v27H0Z"/>
    <path fill="#3c734f" d="M0 35l43-2 3-9h-3l6-12 6 12h-3l6 12 26-3v15H0Z"/>
    <path fill="#123e39" d="M0 34l7-11H4l9-17 9 17h-4l9 13 22 6 9-6 7-11h-4l9-20 10 20h-4l8 10v13H0Z"/>`,
  frost: `
    <rect width="84" height="48" fill="#79bad6"/>
    <path fill="#4981ab" d="M0 35L20 9l12 14L46 4l20 22L78 8l6 10v30H0Z"/>
    <path fill="#efffff" d="M2 32L20 9l7 8-6-1-5 5v-4Zm20 5L46 4l18 20-13-7 1 6-9-9-2 8-5-1Z"/>
    <path fill="#225175" d="M46 4l20 22 18 3v11H55L44 21l8 6-4-9 12 7Z"/>
    <path fill="#c4ecf0" d="M0 31l51 5 33-5v17H0Z"/>
    <path fill="#267ea1" d="M0 39l19 3 38-1 6-6-3-13 6 7 4-12 5 6-2 11 11 1v13H0Z"/>
    <path fill="#91f2ff" d="M66 29l4-12 1 13-4 8Z"/>`,
  caldera: `
    <rect width="84" height="48" fill="#925167"/>
    <path fill="#dc6a49" d="M0 28l17-7 34 5 21-12 12 5v29H0Z"/>
    <path fill="#583746" d="M0 33l26-8 9-13h17l9 13 23 8v15H0Z"/>
    <path fill="#2a2133" d="M0 37l18-3 16-15 11-6 7-1 9 13 23 8v15H0Z"/>
    <path fill="#ff7130" d="M35 12l6 4-3 9-12 9 14-7 5-7 4 8 9 2 11 9-8-12-9-3-2-7 2-5Z"/>
    <path fill="#ffe17b" d="M35 12h17l-8 4-4 8 1-8Zm-3-8h3v4h-3zm12 4 2-7h2l-2 7Zm11-1 5-4 1 2-5 4Z"/>`,
};

function mapButton(entry) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.map = entry.id;
  const art = landscapes[entry.id] ?? landscapes.copper;
  button.innerHTML = `<svg viewBox="0 0 84 48" aria-hidden="true">${art}</svg><strong></strong><small></small>`;
  button.querySelector('strong').textContent = nameOf(entry);
  button.querySelector('small').textContent = entry.preview.map.size.join(' × ');
  return button;
}

function levelButton(level, index) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.difficulty = level;
  const [name, hint] = t.skirmish.levels[level];
  button.title = hint;
  button.textContent = name;
  // One to three chevrons. Text and pressed state remain the accessible name and value.
  const rank = document.createElement('span');
  rank.setAttribute('aria-hidden', 'true');
  rank.innerHTML = '<i></i>'.repeat(index + 1);
  button.prepend(rank);
  return button;
}

function showMap(entry) {
  const { map } = entry.preview;
  const canvas = $('skirmishPlan');
  canvas.setAttribute('aria-label', t.story.plan + ' · ' + nameOf(entry));
  drawPlan(canvas, map, new Set());
  const stats = [
    [t.base],
    [t.factories, map.sectors.filter((s) => s.exit).length],
    [t.ops.postBonus, map.workshops.length],
    [t.sectors, map.sectors.length],
  ];
  $('battleKey').replaceChildren(
    ...stats.map(([name, value]) => {
      const item = document.createElement('span');
      item.textContent = name;
      if (value != null) {
        const count = document.createElement('b');
        count.textContent = value;
        item.append(count);
      }
      return item;
    }),
  );
}

export function skirmish(catalogue, settings, onChange) {
  const text = t.skirmish;
  $('caption').textContent = t.solo + ' / ' + t.opponent;
  $('dialogTitle').textContent = t.start;
  $('content').replaceChildren($('skirmishView').content.cloneNode(true));
  $('battleGoal').textContent = t.briefing;
  $('battleMapsLabel').textContent = text.map;
  $('battleLevelLabel').textContent = text.difficulty;

  // Keep the focused button in place when changing maps or difficulty. The
  // selection lives outside the dialog so switching languages can rebuild it.
  function choices(container, key, buttons, update) {
    function select() {
      for (const button of buttons)
        button.setAttribute('aria-pressed', String(button.dataset[key] === settings[key]));
      update(settings[key]);
    }
    for (const button of buttons) {
      button.onclick = () => {
        const value = button.dataset[key];
        if (value === settings[key]) return;
        settings = { ...settings, [key]: value };
        select();
        onChange(settings);
      };
    }
    container.append(...buttons);
    select();
  }

  choices($('battleMaps'), 'map', catalogue.map(mapButton), (id) => {
    showMap(catalogue.find((entry) => entry.id === id) ?? catalogue[0]);
  });
  choices($('battleLevels'), 'difficulty', ['easy', 'normal', 'hard'].map(levelButton), (level) => {
    $('levelHint').textContent = text.levels[level][1];
  });
}
