// Public GoatCounter site code. An empty code disables all requests.
const siteCode = 'nicolbust';
const gamePath = '/sector-7/';

export function matchStats(page = window, code = siteCode) {
  const { location, document, navigator } = page;
  const query = new URLSearchParams(location.search);
  if (
    !code ||
    location.origin !== 'https://nicolbust.github.io' ||
    ![gamePath, gamePath + 'index.html'].includes(location.pathname) ||
    page.top !== page ||
    query.has('test') ||
    query.has('perf') ||
    navigator.globalPrivacyControl ||
    navigator.doNotTrack === '1'
  ) return;

  // GoatCounter's /count pixel accepts browser GETs. Only send the referring
  // origin, never the game's query string, a full referring URL or a player ID.
  async function count(path, fields) {
    try {
      const params = new URLSearchParams({ p: path, t: path, rnd: Math.random(), ...fields });
      if (!fields.e && /^https?:\/\//.test(document.referrer)) {
        const source = new URL(document.referrer);
        if (source.origin !== location.origin) params.set('r', source.origin);
      }
      if (navigator.webdriver) params.set('b', '153');
      await page.fetch(`https://${code}.goatcounter.com/count?${params}`, {
        mode: 'no-cors',
        credentials: 'omit',
        referrerPolicy: 'strict-origin',
        keepalive: true,
      });
    } catch {
      // A blocked counter or a network failure must never interrupt a battle.
    }
  }

  function visit() {
    if (document.hidden) return;
    document.removeEventListener('visibilitychange', visit);
    count(gamePath, { t: 'Sector 7' });
  }
  if (document.hidden) document.addEventListener('visibilitychange', visit);
  else visit();

  // Let GoatCounter deduplicate players by session. Count every round (ns),
  // including retries of the same mission in the same session.
  let played = false;
  let battle;
  return {
    start({ campaign, map, difficulty }) {
      if (!played) count('played', { e: true });
      played = true;
      battle = campaign ? 'campaign-' + campaign.mission : `skirmish-${map.id}-${difficulty}`;
      count('start-' + battle, { e: true, ns: true });
    },
    end(result) {
      if (!battle) return;
      count(result + '-' + battle, { e: true, ns: true });
      battle = null;
    },
    error(key) {
      battle = null;
      count('error-' + key, { e: true, ns: true });
    },
  };
}
