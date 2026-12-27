import en from './locales/en.js';
import ru from './locales/ru.js';
import fr from './locales/fr.js';
import it from './locales/it.js';
import de from './locales/de.js';
import es from './locales/es.js';

export const languages = { en, ru, fr, it, de, es };
const storageKey = 'sector-seven.language';

function savedLanguage() {
  try {
    const code = localStorage.getItem(storageKey);
    if (Object.hasOwn(languages, code)) return code;
  } catch {
    // Storage can be disabled in a private or embedded browser.
  }
  return 'en';
}

export let language = savedLanguage();
export let t = languages[language];

export function setLanguage(code, persist = true) {
  if (!Object.hasOwn(languages, code)) return;
  language = code;
  t = languages[code];
  if (!persist) return;
  try {
    localStorage.setItem(storageKey, code);
  } catch {
    // The selection still applies for this session.
  }
}

// Keep message IDs and arguments until display so a language change can
// translate an existing notice or load error without replaying the event.
export function message(messages, key, ...args) {
  const value = messages[key];
  return typeof value === 'function' ? value(...args) : value;
}

export class GameError extends Error {
  constructor(key, ...args) {
    super(message(t.status, key, ...args));
    this.key = key;
    this.args = args;
  }
}
