// Worldwide internet radio from the free Radio Browser directory (https://www.radio-browser.info/),
// the same directory the radio-active program uses (https://github.com/dpnkrpl/radio-active).
const API = 'https://all.api.radio-browser.info/json';
const HEADERS = { 'User-Agent': 'ESPMusicServer/0.0.3' };      // the directory asks apps to say who they are
const PAGE = 100;                                              // the most items the server shows per plugin search
// shortcut: each search reads up to 10000 matches per field so board stations can be listed first; cache or page upstream if a small server struggles.
const LIMIT = 10000;
const ALIASES = { uk: 'GB', usa: 'US' };

async function get(path, params = {}) {
  try {
    const r = await fetch(`${API}${path}?${new URLSearchParams(params)}`, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`it answered ${r.status}`);
    return await r.json();
  } catch (error) {
    throw new Error(`Could not reach Radio Browser (${error.message}). Check the internet connection and try again.`);
  }
}

// 0: the board can play it (MP3 over http). 1: MP3 over https, which needs more board memory. 2: browser only.
const LABELS = ['Board', 'Board (may not play)', 'Browser only'];
function tier(s, url) {
  if (s.codec !== 'MP3' || s.hls || /\.m3u8(\?|$)/i.test(url)) return 2;
  return url.startsWith('https:') ? 1 : 0;
}

export default {
  id: 'radio-browser',
  name: 'World radio (Radio Browser)',
  version: '0.0.3',
  description: 'Search by station name, genre or country; add "page 2" for more. "Board" stations are MP3 over http, "may not play" ones use https, "Browser only" ones are not for the board.',

  async search(query) {
    const page = Math.max(1, Number(/\bpage\s*(\d+)$/i.exec(query)?.[1]) || 1);
    const term = query.replace(/\s*\bpage\s*\d+$/i, '').trim();
    const code = ALIASES[term.toLowerCase()];
    // The directory matches country names and tags by exact case: "France", "jazz".
    const country = term.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, gap, letter) => gap + letter.toUpperCase());
    const searches = !term ? [{}] : code ? [{ countrycode: code }] : [{ name: term }, { tag: term.toLowerCase() }, { country }];
    const found = await Promise.all(searches.map(s => get('/stations/search', { ...s, hidebroken: true, order: 'clickcount', reverse: true, limit: LIMIT })));
    const unique = new Map(found.flat().map(s => [s.stationuuid, s]));
    return [...unique.values()]
      .map(s => ({ s, url: s.url_resolved || s.url || '', name: String(s.name || '').trim() }))
      .filter(x => x.name && /^https?:\/\//i.test(x.url))
      .map(x => ({ ...x, tier: tier(x.s, x.url) }))
      .sort((a, b) => a.tier - b.tier || b.s.clickcount - a.s.clickcount)
      .slice((page - 1) * PAGE, page * PAGE)
      .map(({ s, name, tier }) => ({
        id: s.stationuuid,
        title: name,
        artist: LABELS[tier],
        album: [[s.codec, s.bitrate ? `${s.bitrate} kbps` : ''].filter(Boolean).join(' '), s.country].filter(Boolean).join(' · '),
        board: tier < 2,
        station: true,
      }));
  },

  async resolve(itemId) {
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(itemId)) throw new Error('That is not a Radio Browser station');
    const r = await get(`/url/${itemId}`);                      // also counts the play, as the directory asks
    if (!r.ok) throw new Error('Radio Browser no longer lists that station');
    return { url: r.url, title: r.name, artist: 'World radio' };      // else the player would caption it with the board label
  },
};
