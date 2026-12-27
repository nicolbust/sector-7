// Replay an ordinary two-AI game using the shipped simulation. Only camera,
// playback speed and the explanatory labels are controlled by this page.
const $ = (id) => document.getElementById(id);
const first = 6060, last = 6860;
let probe, version = 0, previous = -1, speed = 1;
let playing = !new URLSearchParams(location.search).has('pause');

function playback() {
  if (probe) probe.speed = playing && !document.hidden ? speed : 0;
  $('toggle').textContent = previous >= last ? 'Повторить' : playing ? 'Пауза' : 'Смотреть';
  $('speed').textContent = String(speed).replace('.', ',') + '×';
}

function caption(s, task, chief) {
  const flag = s.sectors.find((v) => v.id === 3);
  const owner = flag.owner === 1 ? 'Красные' : 'Синие';
  $('speaker').textContent = 'Ф3  ·  ' + owner + '  /  Бой двух ИИ  ·  Старт 77';
  if (s.tick >= 6805 && flag.owner === 1)
    return 'Фабрика снова у красных. С момента потери флага прошло 7,95 секунды. Отряд завершил задачу.';
  if (task?.counter)
    return flag.claimant === 1
      ? 'Гренадеры заняли круг захвата. Чтобы вернуть Ф3, им нужно удерживать флаг три секунды.'
      : 'Ветеран сам начал контратаку. №76 и №77 идут к флагу под прикрытием танка.';
  if (flag.owner === 2) return 'Ф3 потеряна. Ветеран оценивает силы и сохраняет отряд.';
  if (flag.claimant === 2 && task) return 'Синие захватывают Ф3. Два гренадера остались в резерве западнее флага.';
  if (s.tick < 6339 && task && s.tick > 6240) return 'Танк удерживает центр. Следим за гренадерами №76 и №77 на левом фланге.';
  if (chief?.rank === 2) return 'Пилот №65 получил вторую звезду. Теперь он может контратаковать при равных силах.';
  if (task?.phase === 'Cover') return 'Враг отступил. Командир сохраняет группу ещё десять секунд на случай новой атаки.';
  if (task) return 'Три гренадера присоединились к пилоту №65. Один прикрывает флаг, двое занимают позиции в резерве.';
  return 'Синие приближаются к Ф3. Пилот №65 собирает свободных новобранцев. Оба ИИ продолжают управлять войсками.';
}

function update() {
  const s = probe.state;
  const chief = s.units.find((u) => u.team === 1 && (u.pilot ?? u.id) === 65);
  const task = s.tasks.find((m) => m.robot === 65 && m.sector === 3);
  previous = s.tick;
  $('progress').style.width = Math.min(100, (s.tick - first) * 100 / (last - first)) + '%';
  $('story').textContent = caption(s, task, chief);
  const placed = [], visible = new Set();
  for (const u of s.units) {
    if (u !== chief && (!task || u.task !== task.id)) continue;
    const id = 'unit' + u.id;
    visible.add(id);
    const label = $(id) ?? document.createElement('span');
    if (!label.id) {
      label.id = id;
      $('labels').appendChild(label);
    }
    label.className = u === chief ? 'chief' : '';
    label.textContent = (u === chief ? '★'.repeat(u.rank) + ' Пилот №' : '№') + (u.pilot ?? u.id);
    const [x, y] = probe.camera.screen(u.pos, u === chief ? 3.1 : 0);
    const below = s.units.some((v) => {
      if (v.id === u.id) return false;
      const [vx, vy] = probe.camera.screen(v.pos);
      return Math.abs(vx - x) < 40 && vy > y && vy - y < 3.5 * probe.camera.scale;
    });
    let top = y + (u === chief ? -7 : below ? -3 * probe.camera.scale : 0.65 * probe.camera.scale);
    while (placed.some(([a, b]) => Math.abs(a - x) < 53 && Math.abs(b - top) < 24)) top += 25;
    placed.push([x, top]);
    label.style.left = x + 'px';
    label.style.top = top + 'px';
  }
  for (const label of [...$('labels').children]) if (!visible.has(label.id)) label.remove();
  const segment = s.tick < 6550 ? first : s.tick < 6646 ? 6550 : 6646;
  for (const b of document.querySelectorAll('[data-tick]'))
    b.setAttribute('aria-pressed', String(+b.dataset.tick === segment));
  if (s.tick >= last) {
    playing = false;
    playback();
  }
}

async function jump(tick) {
  const token = ++version;
  const frame = $('game');
  probe = null;
  previous = -1;
  $('loading').hidden = false;
  $('loading').textContent = 'Загружаем бой за Ф3…';
  try {
    await new Promise((resolve) => {
      frame.addEventListener('load', resolve, { once: true });
      frame.src = './index.html?test&win&seed=77&replay=' + token;
    });
    if (version !== token) return;
    const doc = frame.contentDocument;
    doc.querySelector('#start').click();
    const limit = performance.now() + 30000;
    while (!['paused', 'playing'].includes(frame.contentWindow.probe?.phase)) {
      if (token !== version) return;
      if (performance.now() > limit || !doc.querySelector('#start').disabled)
        throw Error(doc.querySelector('#status').textContent || 'Не удалось запустить игру');
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    if (token !== version) return;
    const game = frame.contentWindow.probe;
    game.speed = 0;
    if (game.state.tick >= tick) throw Error('Не удалось перейти к началу эпизода');
    game.game.advance(tick - game.state.tick - 1);
    game.camera.center = [58, 20];
    game.camera.zoom = game.camera.target = 2.35;
    game.tick(1);
    game.reset();
    probe = game;
    update();
    playback();
    $('loading').hidden = true;
  } catch (e) {
    if (version === token) $('loading').textContent = e.message + ' · Нужен браузер с WebGPU.';
  }
}
function loop() {
  if (probe) {
    if (probe.phase === 'paused' && !document.hidden) probe.resume();
    if (previous !== probe.state.tick) update();
  }
  requestAnimationFrame(loop);
}
$('toggle').onclick = () => {
  playing = !playing;
  if (previous >= last) jump(first);
  else playback();
};
$('speed').onclick = () => {
  speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1;
  playback();
};
for (const b of document.querySelectorAll('[data-tick]')) b.onclick = () => jump(+b.dataset.tick);
addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.repeat) {
    e.preventDefault();
    $('toggle').click();
  }
});
addEventListener('resize', () => { previous = -1; });
document.addEventListener('visibilitychange', playback);
jump(first);
loop();
