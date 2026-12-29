import { t } from './i18n.js';

let touch = false,
  tablet = false,
  pending = false;

export function touchUI() {
  return touch;
}

function supported() {
  return document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function';
}

export function fullscreenButtons() {
  const active = !!document.fullscreenElement;
  for (const button of document.querySelectorAll('.fullscreen')) {
    button.hidden = !touch || !supported();
    if (button.hidden) continue;
    button.title = active ? t.touch.exitFull : t.touch.enterFull;
    button.setAttribute('aria-label', button.title);
    button.toggleAttribute('data-active', active);
    button.querySelector('path').setAttribute(
      'd',
      active
        ? 'M3 9H9V3 M21 9H15V3 M3 15H9V21 M21 15H15V21'
        : 'M3 9V3H9 M21 9V3H15 M3 15V21H9 M21 15V21H15',
    );
  }
}

async function toggleFullscreen() {
  if (pending || !supported()) return;
  pending = true;
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    // Fullscreen is optional. A policy denial must not interrupt a match.
  } finally {
    pending = false;
    fullscreenButtons();
  }
}

export function battleFullscreen(event) {
  // Only the user's deployment click has a usable activation, never a replay.
  if (event?.isTrusted && tablet && !document.fullscreenElement) return toggleFullscreen();
}

export function initTablet(localize) {
  // Android Chrome can identify as desktop Linux, even with a touchscreen.
  tablet =
    matchMedia('(pointer: coarse)').matches ||
    (navigator.maxTouchPoints > 0 && navigator.userAgentData?.platform === 'Android');
  touch = tablet;
  document.documentElement.toggleAttribute('data-touch', touch);
  if (!touch) {
    // On a touch laptop, keep the mouse layout until the first real touch.
    // Avoid replacing a pressed button before the browser dispatches its click.
    function firstTouch(event) {
      if (event.pointerType !== 'touch') return;
      if (event.type === 'pointerdown' && event.target.id !== 'field') return;
      document.removeEventListener('pointerdown', firstTouch, true);
      document.removeEventListener('click', firstTouch);
      touch = true;
      document.documentElement.toggleAttribute('data-touch', true);
      localize();
    }
    document.addEventListener('pointerdown', firstTouch, true);
    document.addEventListener('click', firstTouch);
  }
  for (const button of document.querySelectorAll('.fullscreen')) button.onclick = toggleFullscreen;
  document.addEventListener('fullscreenchange', fullscreenButtons);
}
