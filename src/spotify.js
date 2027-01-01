const AUTH_KEY = 'spotiswipe-auth';
const CLIENT_KEY = 'spotiswipe-client-id';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const API_ROOT = 'https://api.spotify.com/v1';
const SCOPES = ['playlist-read-private', 'playlist-read-collaborative', 'playlist-modify-private', 'playlist-modify-public'];
const memoryStorage = new Map();
const storage = {
  getItem(key) { try { return localStorage.getItem(key); } catch { return memoryStorage.get(key) ?? null; } },
  setItem(key, value) { try { localStorage.setItem(key, value); } catch { memoryStorage.set(key, String(value)); } },
  removeItem(key) { try { localStorage.removeItem(key); } catch { memoryStorage.delete(key); } },
};

export function getClientId() {
  return import.meta.env.VITE_SPOTIFY_CLIENT_ID || storage.getItem(CLIENT_KEY) || '';
}

export function saveClientId(value) {
  const id = value.trim();
  if (id !== getClientId()) logout();
  if (id) storage.setItem(CLIENT_KEY, id);
  else storage.removeItem(CLIENT_KEY);
}

export function getAuth() {
  try { return JSON.parse(storage.getItem(AUTH_KEY) || 'null'); }
  catch { return null; }
}

export function isConnected() {
  return Boolean(getAuth()?.access_token);
}

export function getRedirectUri() {
  return `${location.origin}${location.pathname}`;
}

function randomString(size = 64) {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function base64Url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function authorize() {
  const clientId = getClientId();
  if (!clientId) throw new Error('החיבור ל־Spotify עדיין לא הוגדר באפליקציה. נדרש מזהה אפליקציה חד־פעמי מצד המפתח.');
  const verifier = randomString();
  const challenge = base64Url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const state = randomString(24);
  sessionStorage.setItem('spotiswipe-pkce-verifier', verifier);
  sessionStorage.setItem('spotiswipe-oauth-state', state);
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: getRedirectUri(),
    scope: SCOPES.join(' '),
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
  });
  location.assign(`https://accounts.spotify.com/authorize?${params}`);
}

export async function finishAuthorization(url = location.href) {
  const callback = new URL(url);
  const code = callback.searchParams.get('code');
  const authError = callback.searchParams.get('error');
  if (authError) { history.replaceState({}, document.title, getRedirectUri()); throw new Error(authError === 'access_denied' ? 'החיבור בוטל. אפשר לנסות להתחבר שוב.' : `Spotify החזיר שגיאה: ${authError}`); }
  if (!code) return false;
  const returnedState = callback.searchParams.get('state');
  const savedState = sessionStorage.getItem('spotiswipe-oauth-state');
  const verifier = sessionStorage.getItem('spotiswipe-pkce-verifier');
  if (!returnedState || returnedState !== savedState || !verifier) {
    history.replaceState({}, document.title, getRedirectUri());
    throw new Error('האימות של Spotify לא תאם לבקשת ההתחברות. נסה להתחבר שוב.');
  }
  const body = new URLSearchParams({
    client_id: getClientId(),
    grant_type: 'authorization_code',
    code,
    redirect_uri: getRedirectUri(),
    code_verifier: verifier,
  });
  const response = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const payload = await response.json();
  if (!response.ok) {
    sessionStorage.removeItem('spotiswipe-pkce-verifier');
    sessionStorage.removeItem('spotiswipe-oauth-state');
    history.replaceState({}, document.title, getRedirectUri());
    throw new Error(payload.error_description || payload.error || 'Spotify לא אישר את ההתחברות. בדוק Client ID ו־Redirect URI.');
  }
  storeToken(payload, null);
  sessionStorage.removeItem('spotiswipe-pkce-verifier');
  sessionStorage.removeItem('spotiswipe-oauth-state');
  history.replaceState({}, document.title, getRedirectUri());
  return true;
}

function storeToken(payload, previous = getAuth()) {
  const auth = {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token || previous?.refresh_token,
    token_type: payload.token_type || 'Bearer',
    expires_at: Date.now() + Number(payload.expires_in || 3600) * 1000,
    scope: payload.scope || previous?.scope || '',
  };
  storage.setItem(AUTH_KEY, JSON.stringify(auth));
  return auth;
}

let refreshing;
async function refreshToken(auth) {
  if (!refreshing) refreshing = performRefresh(auth).finally(() => { refreshing = null; });
  return refreshing;
}
async function performRefresh(auth) {
  if (!auth?.refresh_token) throw new Error('פג תוקף החיבור. התחבר מחדש ל־Spotify.');
  const body = new URLSearchParams({ client_id: getClientId(), grant_type: 'refresh_token', refresh_token: auth.refresh_token });
  const response = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const payload = await response.json();
  if (!response.ok) {
    storage.removeItem(AUTH_KEY);
    throw new Error('פג תוקף החיבור ל־Spotify. התחבר מחדש.');
  }
  return storeToken(payload, auth);
}

async function accessToken() {
  let auth = getAuth();
  if (!auth?.access_token) throw new Error('צריך להתחבר לחשבון Spotify.');
  if (auth.expires_at < Date.now() + 60_000) auth = await refreshToken(auth);
  return auth.access_token;
}

export async function spotifyFetch(url, options = {}) {
  if (new URL(url).origin !== 'https://api.spotify.com') throw new Error('כתובת Spotify לא תקינה.');
  let token = await accessToken();
  const request = () => fetch(url, { ...options, headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) } });
  let response = await request();
  if (response.status === 401) {
    const auth = await refreshToken(getAuth());
    token = auth.access_token;
    response = await request();
  }
  if (!response.ok) {
    let details = '';
    try { details = (await response.json()).error?.message || ''; } catch { /* response body is optional */ }
    if (response.status === 403) throw new Error('Spotify לא אישר את הפעולה. ודא שהחשבון מורשה באפליקציה ושיש לך הרשאת עריכה לפלייליסט. ' + details);
    if (response.status === 429) throw new Error('Spotify מגביל כרגע בקשות. המתן רגע ונסה שוב.');
    throw new Error(details || `בקשת Spotify נכשלה (${response.status}).`);
  }
  if (response.status === 204) return null;
  const body = await response.text();
  return body.trim() ? JSON.parse(body) : null;
}

export function logout() {
  storage.removeItem(AUTH_KEY);
}

export function extractPlaylistId(input) {
  const value = input.trim();
  const uri = value.match(/^spotify:playlist:([A-Za-z0-9]+)$/);
  if (uri) return uri[1];
  try {
    const url = new URL(value);
    if (!['open.spotify.com', 'play.spotify.com'].includes(url.hostname)) return null;
    const match = url.pathname.match(/(?:\/intl-[a-z-]+)?\/playlist\/([A-Za-z0-9]+)/i);
    return match?.[1] || null;
  } catch { return null; }
}

function simplifyTrack(raw) {
  const track = raw?.item || raw?.track || raw;
  if (!track || track.is_local || !track.id || (track.type && track.type !== 'track')) return null;
  const artists = track.artists || [];
  return {
    id: track.id,
    uri: track.uri || `spotify:track:${track.id}`,
    url: track.external_urls?.spotify || `https://open.spotify.com/track/${track.id}`,
    title: track.name || 'שיר ללא שם',
    artist: artists.map(artist => artist.name).join(', ') || 'אמן לא ידוע',
    artistIds: artists.map(artist => artist.id).filter(Boolean),
    artistNames: artists.map(artist => artist.name).filter(Boolean),
    album: track.album?.name || '',
    year: Number.parseInt(track.album?.release_date || '', 10) || null,
    durationMs: track.duration_ms || 0,
    popularity: track.popularity || 0,
    isrc: track.external_ids?.isrc || '',
    explicit: Boolean(track.explicit),
    image: track.album?.images?.[0]?.url || '',
    color: '#55684a',
  };
}

export async function loadPlaylist(input, cached = null) {
  const id = extractPlaylistId(input);
  if (!id) throw new Error('הדבק קישור מלא לפלייליסט Spotify, לא קישור לשיר.');
  const playlist = await spotifyFetch(`${API_ROOT}/playlists/${id}?market=IL`);
  // An unchanged snapshot lets background sync avoid repeatedly downloading every song.
  if (cached?.id === id && playlist.snapshot_id && cached.snapshotId === playlist.snapshot_id && Array.isArray(cached.tracks)) {
    return {...cached, name:playlist.name || cached.name, ownerId:playlist.owner?.id || cached.ownerId,
      owner:playlist.owner?.display_name || playlist.owner?.id || cached.owner,
      collaborative:Boolean(playlist.collaborative), isPublic:playlist.public,
      cover:playlist.images?.[0]?.url || cached.cover, updated:'עכשיו'};
  }
  const tracks = [];
  let next = `${API_ROOT}/playlists/${id}/items?limit=50&market=IL`;
  while (next) {
    const page = await spotifyFetch(next);
    tracks.push(...(page.items || []).map(simplifyTrack).filter(Boolean));
    next = page.next;
  }

  const artists = await loadArtists(tracks);
  const counts = new Map();
  const genreCounts = new Map();
  for (const track of tracks) {
    for (const name of track.artistNames) counts.set(name, (counts.get(name) || 0) + 1);
    const tags = [...new Set(track.artistIds.flatMap(id => artists.get(id)?.genres || []))];
    track.genres = tags;
    for (const genre of tags) genreCounts.set(genre, (genreCounts.get(genre) || 0) + 1);
  }
  const durationMs = tracks.reduce((sum, track) => sum + track.durationMs, 0);
  return {
    id,
    snapshotId: playlist.snapshot_id || null,
    ownerId: playlist.owner?.id,
    collaborative: Boolean(playlist.collaborative),
    uri: playlist.uri,
    url: playlist.external_urls?.spotify || `https://open.spotify.com/playlist/${id}`,
    name: playlist.name || 'הפלייליסט שלך',
    owner: playlist.owner?.display_name || playlist.owner?.id || 'Spotify',
    total: tracks.length,
    duration: formatDuration(durationMs),
    updated: 'עכשיו',
    cover: playlist.images?.[0]?.url || '#26342c',
    tracks,
    artists: [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6),
    genres: [...genreCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([genre, count]) => [genre, Math.round(count / Math.max(tracks.length, 1) * 100)]),
    duplicateGroups: findDuplicateGroups(tracks),
    duplicateCount: findDuplicateGroups(tracks).length,
    isPublic: playlist.public,
  };
}

export async function createPlaylist(name, description = '', isPublic = false) {
  const cleanName = name.trim();
  if (!cleanName) throw new Error('צריך לבחור שם לפלייליסט החדש.');
  const playlist = await spotifyFetch(`${API_ROOT}/me/playlists`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: cleanName, description: description.trim(), public: Boolean(isPublic) }),
  });
  if (!playlist?.id) throw new Error('Spotify לא החזיר מזהה לפלייליסט החדש.');
  return {
    id: playlist.id,
    snapshotId: playlist.snapshot_id || null,
    ownerId: playlist.owner?.id,
    collaborative: false,
    uri: playlist.uri,
    url: playlist.external_urls?.spotify || `https://open.spotify.com/playlist/${playlist.id}`,
    name: playlist.name || cleanName,
    owner: playlist.owner?.display_name || playlist.owner?.id || 'החשבון שלך',
    total: 0,
    duration: '0 דקות',
    updated: 'עכשיו',
    cover: playlist.images?.[0]?.url || '',
    tracks: [],
    artists: [],
    genres: [],
    duplicateGroups: [],
    duplicateCount: 0,
    isPublic: playlist.public,
  };
}

export async function savePlaylistToLibrary(playlistId) {
  if (!/^[A-Za-z0-9]+$/.test(playlistId || '')) throw new Error('מזהה הפלייליסט לא תקין.');
  const params = new URLSearchParams({uris: 'spotify:playlist:' + playlistId});
  await spotifyFetch(API_ROOT + '/me/library?' + params, {method:'PUT'});
}

export async function getProfile() {
  return spotifyFetch(API_ROOT + '/me');
}
export async function listPlaylists() {
  const items = [];
  let next = API_ROOT + '/me/playlists?limit=50';
  while (next) {
    const page = await spotifyFetch(next);
    items.push(...(page.items || []).filter(x => x?.id));
    next = page.next;
  }
  return items.map(p => ({ id:p.id, name:p.name, ownerId:p.owner?.id, owner:p.owner?.display_name, collaborative:p.collaborative, total:p.items?.total ?? p.tracks?.total, url:p.external_urls?.spotify || 'https://open.spotify.com/playlist/'+p.id }));
}
async function loadArtists(tracks) {
  const ids = [...new Set(tracks.flatMap(track => track.artistIds))];
  const artists = new Map();
  for (let offset = 0; offset < ids.length; offset += 50) {
    try {
      const payload = await spotifyFetch(API_ROOT + '/artists?ids=' + ids.slice(offset, offset+50).join(','));
      for (const artist of payload.artists || []) if (artist?.id) artists.set(artist.id, artist);
    } catch { break; }
  }
  return artists;
}

function normalTitle(value) {
  return value.toLocaleLowerCase().normalize('NFKD')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(remaster(ed)?|remix|cover|live|acoustic|karaoke|version|edit|feat\.?|ft\.?)\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function findDuplicateGroups(tracks) {
  const groups = new Map();
  for (const track of tracks) {
    const key = `${normalTitle(track.title)}|${track.artistNames.map(normalTitle).sort().join(',')}`;
    if (!key || key === '|') continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(track);
  }
  return [...groups.values()].filter(group => group.length > 1).map(group => ({
    title: group[0].title,
    artist: group[0].artist,
    tracks: group.map(track => ({ id: track.id, title: track.title, uri: track.uri, url: track.url, album: track.album })),
    label: group.length > 1 ? 'נמצאו כמה גרסאות או הופעות' : 'כפילות',
  }));
}

function formatDuration(ms) {
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor(ms % 3_600_000 / 60_000);
  return hours ? `${hours} שעות ו־${minutes} דקות` : `${minutes} דקות`;
}

export async function findSuggestions(playlist, options = {}) {
  const excluded = new Set([...(playlist.tracks || []).map(t => t.id), ...(options.excludeIds || [])]);
  const candidates = new Map();
  const clean = value => String(value || '').trim().replaceAll('"', '');
  const queries = new Map();
  const add = (query, reason) => { if (query) queries.set(query, reason); };
  if (clean(options.query)) add(clean(options.query), 'מתוצאות החיפוש שלך');
  else {
    if (clean(options.artistSeed)) add('artist:"'+clean(options.artistSeed)+'"', 'לפי האמן שבחרת');
    if (clean(options.genreSeed)) add('genre:"'+clean(options.genreSeed)+'"', 'לפי הסגנון שבחרת');
    for (const [name] of (playlist.artists || []).slice(0,5)) add('artist:"'+clean(name)+'"', 'עוד שירים של '+name);
    for (const [name] of (playlist.genres || []).slice(0,3)) add('genre:"'+clean(name)+'"', 'לפי סגנון '+name);
  }
  if (!queries.size) throw new Error('בחר אמן, סגנון או חפש שיר כדי להתחיל בפלייליסט ריק.');
  const cursors = options.cursors || {};
  for (const [q, reason] of queries) {
    if (cursors[q] === null) continue;
    const offset = cursors[q] || 0;
    if (offset > 990) continue;
    const params = new URLSearchParams({q,type:'track',limit:'10',market:'IL',offset:String(offset)});
    const result = await spotifyFetch(API_ROOT + '/search?' + params);
    const page = result.tracks;
    cursors[q] = page?.next ? offset + 10 : null;
    for (const raw of page?.items || []) {
      const track = simplifyTrack(raw);
      if (!track || excluded.has(track.id) || candidates.has(track.id) || raw.is_playable === false) continue;
      track.reason = reason;
      candidates.set(track.id, track);
    }
  }
  return [...candidates.values()];
}

export async function addTrackToPlaylist(playlistId, trackUri) {
  return spotifyFetch(`${API_ROOT}/playlists/${playlistId}/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uris: [trackUri] }),
  });
}

