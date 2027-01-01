import './style.css';
import {
  authorize,
  finishAuthorization,
  isConnected,
  loadPlaylist,
  findSuggestions,
  addTrackToPlaylist,
  createPlaylist,
  logout,
  getClientId,
  saveClientId,
  getRedirectUri,
} from './spotify.js';

const I = {
  home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z"/>',
  spark:'<path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z"/>',
  heart:'<path d="M20.8 8.8c0 5.2-8.8 10.7-8.8 10.7S3.2 14 3.2 8.8a4.8 4.8 0 0 1 8.8-2.6 4.8 4.8 0 0 1 8.8 2.6Z"/>',
  chart:'<path d="M4 19V5m0 14h17M8 15l3-4 3 2 5-7"/>',
  play:'<path d="m8 5 12 7-12 7z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
  refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.6 9a7 7 0 0 1 11.7-2L20 12M4 12l2.7 5a7 7 0 0 0 11.7-2"/>',
  sliders:'<path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  music:'<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  list:'<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  external:'<path d="M14 4h6v6m0-6-9 9"/><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
};
const icon = (name, size = 20) => `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[name]}</svg>`;
const DB = 'spoti-swipe-local-v3';
const PENDING_PLAYLIST = 'spoti-swipe-pending-playlist';
const fallback = { playlist:null, tracks:[], suggestions:[], maybe:[], added:[], skipped:[], view:'home', notice:'', busy:false };
let state = { ...fallback };
try { const saved = localStorage.getItem(DB); if (saved) state = { ...fallback, ...JSON.parse(saved) }; } catch {}

const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
const connected = () => isConnected();
function save() { try { localStorage.setItem(DB, JSON.stringify(state)); } catch { state.notice = 'שמירה במכשיר הזה אינה זמינה כרגע.'; } }
function spotifyLink(id, type = 'track') { return `https://open.spotify.com/${type}/${encodeURIComponent(id)}`; }
function embed(id, type = 'track', height = 152) {
  if (!id) return '';
  return `<iframe class="spotify-frame" title="נגן Spotify" src="https://open.spotify.com/embed/${type}/${encodeURIComponent(id)}?utm_source=generator&theme=0" width="100%" height="${height}" frameborder="0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy" allowfullscreen></iframe>`;
}
function norm(value) {
  return String(value || '').toLocaleLowerCase().normalize('NFKD')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(remaster(ed)?|remix|cover|live|acoustic|karaoke|version|edit|feat\.?|ft\.?)\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
function duplicateGroups(tracks) {
  const groups = new Map();
  for (const track of tracks) {
    const key = `${norm(track.title)}|${norm(track.artist)}`;
    if (!key || key === '|') continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(track);
  }
  return [...groups.values()].filter(group => group.length > 1).map(group => ({ title:group[0].title, artist:group[0].artist, tracks:group }));
}
function artistCounts(tracks) {
  const counts = new Map();
  tracks.forEach(track => counts.set(track.artist, (counts.get(track.artist) || 0) + 1));
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8);
}
function go(view) { state.view = view; save(); render(); }
function nav() {
  return `<nav class="bottom-nav">${[['home','בית','home'],['suggestions','הצעות','spark'],['maybe','אולי','heart'],['insights','סקירה','chart']].map(([view,label,ico]) => `<button data-view="${view}" class="nav-item ${state.view === view ? 'active' : ''}">${icon(ico)}<span>${label}</span>${view === 'maybe' && state.maybe.length ? `<i class="nav-badge">${state.maybe.length}</i>` : ''}</button>`).join('')}</nav>`;
}
function cover(track) {
  if (track.image) return `<div class="cover real-cover"><img src="${safe(track.image)}" alt="עטיפת ${safe(track.title)}"/></div>`;
  return `<div class="cover" style="--cover:${track.color || '#394334'}"><span>${safe((track.title || '♫').slice(0, 1))}</span><b>${icon('music', 24)}</b></div>`;
}
function connectButton(label = 'התחבר ל־Spotify') {
  return `<button class="primary-btn" data-action="connect">${label} ${icon('arrow', 17)}</button>`;
}
function home() {
  const playlist = state.playlist;
  return `<section class="hero"><div class="hero-content"><div class="eyebrow"><span class="live-dot"></span>${connected() ? 'Spotify מחובר' : 'חיבור מאובטח ל־Spotify'}</div><h1>הפלייליסט שלך,<br/><em>בדרך שלך.</em></h1><p>${connected() ? 'ייבא פלייליסט קיים או צור חדש, קבל הצעות והוסף שירים בלחיצה.' : 'התחבר לחשבון Spotify כדי לייבא או ליצור פלייליסט ולעבוד עליו.'}</p>${playlist ? `<div class="hero-buttons"><button class="primary-btn" data-action="change">החלף פלייליסט ${icon('arrow', 17)}</button><button class="subtle-btn" data-action="create-new">פלייליסט חדש ${icon('plus',16)}</button></div>` : `<form id="playlist-form" class="connect-form"><label for="playlist-url">קישור לפלייליסט Spotify</label><div class="input-wrap">${icon('list', 18)}<input id="playlist-url" type="url" placeholder="https://open.spotify.com/playlist/..." required/><button class="primary-btn connect-btn" ${state.busy ? 'disabled' : ''}>${state.busy ? 'טוען…' : 'ייבא'} ${icon('arrow', 16)}</button></div><p class="form-foot">נשתמש בהרשאות קריאה לפלייליסט והוספת שירים בלבד.</p></form><button class="subtle-btn create-entry" data-action="create-new">${icon('plus',16)} צור פלייליסט חדש</button>`}</div><div class="hero-art" aria-hidden="true"><div class="vinyl"><div class="vinyl-center">♫</div></div><div class="art-label">SPOTI<br/><span>SWIPE.</span></div></div></section>${state.notice ? `<p class="app-notice">${icon('info', 15)} ${safe(state.notice)}</p>` : ''}${playlist ? playlistSection() : `<section class="features"><div class="feature-card"><span class="feature-icon green">${icon('music',19)}</span><div><b>ניתוח אוטומטי</b><p>זיהוי כפילויות, אמנים וסגנונות מתוך רשימת Spotify.</p></div></div><div class="feature-card"><span class="feature-icon purple">${icon('spark',19)}</span><div><b>הצעות מתאימות</b><p>חיפוש שירים בקטלוג לפי האמנים והז׳אנרים שלך.</p></div></div><div class="feature-card"><span class="feature-icon orange">${icon('heart',19)}</span><div><b>בחירה והוספה</b><p>שמור ל״אולי״ או הוסף ישירות לפלייליסט שלך.</p></div></div></section>`}<footer class="footer"><span>הנתונים נשמרים מקומית במכשיר</span>${connected() ? `<button class="text-link" data-action="disconnect">התנתק מ־Spotify</button>` : ''}</footer>`;
}
function createPage() {
  return `<section class="page-head"><div><span class="eyebrow">חשבון Spotify שלך</span><h1>פלייליסט חדש</h1><p>ניצור אותו ישירות בחשבון שלך, ואז נוכל לחפש ולהוסיף אליו שירים.</p></div><button class="subtle-btn" data-view="home">חזרה</button></section>${connected() ? `<form id="create-playlist-form" class="settings-panel create-playlist-form"><label for="new-playlist-name">שם הפלייליסט</label><input id="new-playlist-name" class="text-input" maxlength="100" required placeholder="למשל: נסיעות לילה"/><label for="new-playlist-description">תיאור (רשות)</label><textarea id="new-playlist-description" class="text-input" maxlength="300" rows="3" placeholder="מה מתאים לפלייליסט הזה?"></textarea><label class="privacy-choice"><input id="new-playlist-public" type="checkbox"/><span><b>פלייליסט ציבורי</b><small>כבוי = פרטי, גלוי רק לך</small></span></label><div class="seed-inputs"><label for="new-playlist-artist">אמן לחיפוש הצעות ראשונות (רשות)</label><input id="new-playlist-artist" class="text-input" placeholder="שם אמן"/><label for="new-playlist-genre">סגנון לחיפוש הצעות ראשונות (רשות)</label><input id="new-playlist-genre" class="text-input" placeholder="למשל: פופ ישראלי"/></div><button class="primary-btn" type="submit" ${state.busy ? 'disabled' : ''}>${state.busy ? 'יוצר…' : 'צור פלייליסט'} ${icon('plus',17)}</button></form>` : `<section class="empty-state">${icon('info',27)}<h2>צריך להתחבר ל־Spotify</h2><p>הפלייליסט ייווצר בחשבון Spotify שאליו תתחבר.</p>${connectButton()}</section>`}`;
}
function playlistSection() {
  const playlist = state.playlist;
  const duplicates = duplicateGroups(state.tracks);
  const artists = artistCounts(state.tracks);
  return `<section class="connected-playlist"><div class="section-heading"><div><span class="eyebrow">הפלייליסט נטען</span><h2>${safe(playlist.name)}</h2></div><a class="subtle-btn" href="${safe(playlist.url)}" target="_blank" rel="noreferrer">Spotify ${icon('external', 14)}</a></div><div class="playlist-summary"><div class="playlist-cover">${playlist.cover && playlist.cover.startsWith('http') ? `<img src="${safe(playlist.cover)}" alt=""/>` : icon('music',26)}</div><div class="playlist-info"><h3>${safe(playlist.owner)}</h3><p>${playlist.total} שירים · ${safe(playlist.duration)}</p></div></div><div class="playlist-embed">${embed(playlist.id, 'playlist', 352)}</div><div class="quick-stats"><div><b>${playlist.total}</b><span>שירים</span></div><div><b>${duplicates.length}</b><span>כפילויות אפשריות</span></div><div><b>${artists.length}</b><span>אמנים</span></div></div><section class="insight-panel"><div class="panel-heading"><h3>האמנים המובילים</h3><span>לפי מספר שירים</span></div>${artists.length ? artists.map(([name,count]) => `<div class="bar-row"><span class="bar-name">${safe(name)}</span><div class="bar-track"><i style="width:${Math.max(12, count / Math.max(artists[0][1], 1) * 100)}%"></i></div><b>${count}</b></div>`).join('') : '<p class="data-note">אין כרגע נתוני אמנים להצגה.</p>'}</section><section class="insight-panel"><div class="panel-heading"><h3>סגנונות בולטים</h3><span>מנתוני Spotify</span></div>${playlist.genres?.length ? playlist.genres.map(([name,count]) => `<div class="bar-row"><span class="bar-name">${safe(name)}</span><div class="bar-track"><i style="width:${Math.max(12,count)}%"></i></div><b>${count}%</b></div>`).join('') : '<p class="data-note">Spotify לא החזיר תיוגי ז׳אנר לאמנים בפלייליסט הזה.</p>'}</section><section class="duplicates-panel"><div><span class="eyebrow">בדיקת התאמות</span><h3>${duplicates.length ? `נמצאו ${duplicates.length} כפילויות אפשריות` : 'לא נמצאו כפילויות'}</h3><p>הבדיקה מתעלמת מתוויות כמו Remix ו־Live בשם השיר.</p></div>${duplicates.length ? `<button class="subtle-btn" data-action="show-duplicates">פירוט ${icon('arrow',15)}</button>` : ''}</section></section>`;
}
function suggestions() {
  const list = state.suggestions.filter(track => !state.added.includes(track.id) && !state.skipped.includes(track.id) && !state.maybe.some(item => item.id === track.id));
  return `<section class="page-head"><div><span class="eyebrow">בהתאמה לפלייליסט</span><h1>הצעות</h1><p>חיפוש בקטלוג Spotify לפי האמנים והסגנונות בפלייליסט.</p></div><button class="subtle-btn" data-action="refresh-suggestions" ${state.busy || !state.playlist ? 'disabled' : ''}>${icon('refresh',16)} חפש</button></section>${state.playlist && connected() ? `<section class="suggestion-import"><label for="artist-seed">אפשר לדייק את החיפוש</label><div class="seed-search"><input id="artist-seed" class="text-input" value="${safe(state.artistSeed || '')}" placeholder="אמן (רשות)"/><input id="genre-seed" class="text-input" value="${safe(state.genreSeed || '')}" placeholder="סגנון (רשות)"/><button class="primary-btn" data-action="refresh-suggestions" ${state.busy ? 'disabled' : ''}>${icon('search',16)} חפש שירים</button></div></section>` : ''}${!connected() ? `<section class="empty-state">${icon('info',27)}<h2>צריך להתחבר ל־Spotify</h2><p>התחבר כדי לטעון פלייליסט ולחפש הצעות.</p>${connectButton()}</section>` : !state.playlist ? `<section class="empty-state">${icon('list',27)}<h2>בחר או צור פלייליסט</h2><p>אחר כך נוכל לחפש עבורו שירים.</p><button class="primary-btn" data-view="home">לעמוד הבית</button></section>` : state.busy ? `<section class="empty-state"><div class="loading-pulse"></div><h2>מחפש שירים מתאימים…</h2><p>מחפש בקטלוג Spotify לפי האמנים והסגנונות שלך.</p></section>` : list.length ? list.map(suggestionCard).join('') : `<section class="empty-state">${icon('spark',27)}<h2>תור ההצעות ריק</h2><p>${state.playlist.tracks?.length ? 'לחץ על ״חפש שירים״ כדי לקבל הצעות חדשות.' : 'בפלייליסט חדש הקלד אמן או סגנון בשדות למעלה כדי להתחיל.'}</p><button class="primary-btn" data-action="refresh-suggestions">חפש הצעות ${icon('arrow',16)}</button></section>`}`;
}
function suggestionCard(track) {
  const duplicate = state.tracks.some(item => norm(item.title) === norm(track.title) && norm(item.artist) === norm(track.artist));
  return `<article class="suggestion-card"><div class="track-details">${cover(track)}<div><h2>${safe(track.title)}</h2><p>${safe(track.artist)}</p><small>${safe(track.reason || 'מתאים לאמנים בפלייליסט')}${duplicate ? ' · קיימת גרסה דומה בפלייליסט' : ''}</small></div><a class="spotify-link" href="${safe(track.url)}" target="_blank" rel="noreferrer" aria-label="פתיחה ב־Spotify">${icon('external',18)}</a></div><div class="spotify-embed visible">${embed(track.id, 'track', 152)}</div><div class="decision-actions"><button class="decision skip" data-decision="skip" data-id="${safe(track.id)}"><span>${icon('close',17)}</span>דלג</button><button class="decision maybe" data-decision="maybe" data-id="${safe(track.id)}"><span>${icon('heart',17)}</span>אולי</button><button class="decision add" data-decision="add" data-id="${safe(track.id)}"><span>${icon('plus',17)}</span>הוסף לפלייליסט</button></div></article>`;
}
function maybePage() {
  return `<section class="page-head"><div><span class="eyebrow">נשמר במכשיר</span><h1>אולי <span class="count-pill">${state.maybe.length}</span></h1><p>השירים שרצית לשמוע שוב לפני החלטה.</p></div></section>${state.maybe.length ? state.maybe.map(track => `<article class="maybe-card">${cover(track)}<div class="maybe-meta"><b>${safe(track.title)}</b><span>${safe(track.artist)}</span></div><a class="row-play" href="${safe(track.url)}" target="_blank" rel="noreferrer">${icon('play',17)}</a><button class="maybe-add" data-decision="add" data-id="${safe(track.id)}">${icon('plus',16)} הוסף לפלייליסט</button><button class="maybe-remove" data-decision="skip" data-id="${safe(track.id)}">${icon('close',16)}</button></article>`).join('') : `<div class="empty-state">${icon('heart',27)}<h2>אין שירים ב״אולי״ עדיין</h2><p>סמן שירים בעמוד ההצעות כדי לחזור אליהם כאן.</p></div>`}`;
}
function insights() {
  const groups = duplicateGroups(state.tracks);
  const artists = artistCounts(state.tracks);
  return `<section class="page-head"><div><span class="eyebrow">הפלייליסט שלך</span><h1>סקירה</h1><p>${safe(state.playlist?.name || 'בחר פלייליסט')}</p></div></section><div class="stat-grid"><div class="stat-card"><span>${icon('music',16)} שירים</span><b>${state.tracks.length}</b><small>בפלייליסט</small></div><div class="stat-card"><span>${icon('chart',16)} כפילויות</span><b>${groups.length}</b><small>אפשריות</small></div><div class="stat-card"><span>${icon('heart',16)} אולי</span><b>${state.maybe.length}</b><small>ממתינים להחלטה</small></div><div class="stat-card"><span>${icon('check',16)} נוספו</span><b>${state.added.length}</b><small>בסשן הזה</small></div></div><section class="insight-panel"><div class="panel-heading"><h3>אמנים מובילים</h3></div>${artists.length ? artists.map(([name,count]) => `<div class="bar-row"><span class="bar-name">${safe(name)}</span><div class="bar-track"><i style="width:${Math.max(12,count/Math.max(artists[0][1],1)*100)}%"></i></div><b>${count}</b></div>`).join('') : '<p class="data-note">טען פלייליסט כדי להציג אמנים.</p>'}</section><section class="duplicates-panel"><div><span class="eyebrow">בדיקת התאמות</span><h3>${groups.length ? 'כפילויות וגרסאות' : 'אין כפילויות ברשימה'}</h3><p>בדיקה מקומית לפי שם השיר והאמן.</p></div>${groups.length ? `<button class="subtle-btn" data-action="show-duplicates">פירוט ${icon('arrow',15)}</button>` : ''}</section>`;
}
function duplicatesPage() {
  const groups = duplicateGroups(state.tracks);
  return `<section class="page-head"><div><span class="eyebrow">ניתוח מקומי</span><h1>כפילויות וגרסאות</h1><p>בדוק התאמות לפני שינוי הפלייליסט.</p></div><button class="subtle-btn" data-view="insights">חזרה</button></section>${groups.length ? groups.map(group => `<article class="duplicate-item"><div><b>${safe(group.title)}</b><span>${safe(group.artist)} · ${group.tracks.length} מופעים</span></div>${group.tracks.map(track => `<a href="${safe(track.url)}" target="_blank" rel="noreferrer">פתיחה ב־Spotify ${icon('external',14)}</a>`).join('')}</article>`).join('') : `<div class="empty-state">${icon('check',27)}<h2>אין כפילויות ברשימה</h2></div>`}`;
}
function settings() {
  return `<section class="page-head"><div><span class="eyebrow">פרטיות והרשאות</span><h1>הגדרות</h1><p>החיבור נעשה ישירות מול Spotify.</p></div></section><section class="settings-panel"><h3>${icon('info',18)} מה האפליקציה מבקשת</h3><p>קריאת פלייליסטים והוספת שירים לפלייליסטים ציבוריים או פרטיים. האפליקציה לא מקבלת את סיסמת Spotify.</p><p class="data-note">כתובת החזרה ל־Spotify: <b dir="ltr">${safe(getRedirectUri())}</b></p>${!import.meta.env.VITE_SPOTIFY_CLIENT_ID ? `<form id="client-id-form" class="client-id-form"><label for="client-id">Client ID של אפליקציית Spotify</label><input id="client-id" class="text-input" value="${safe(getClientId())}" autocomplete="off" spellcheck="false" placeholder="הדבק כאן Client ID" required/><small>זה מזהה ציבורי, לא סיסמה ולא Client Secret. שומרים אותו פעם אחת במכשיר.</small><button class="subtle-btn" type="submit">שמור מזהה</button></form>` : ''}${connected() ? `<button class="subtle-btn" data-action="disconnect">התנתק מ־Spotify</button>` : connectButton()} <button class="subtle-btn" data-action="clear-local">איפוס נתונים מקומיים</button></section>`;
}
function render() {
  const root = document.querySelector('#app');
  const pages = { home, create:createPage, suggestions, maybe:maybePage, insights, duplicates:duplicatesPage, settings };
  root.innerHTML = `<div class="app-shell"><header class="topbar"><button class="brand" data-view="home"><span class="brand-mark">${icon('chart',22)}</span><span class="brand-name">spoti<span>-</span>swipe</span></button><div class="top-actions"><button class="icon-button" data-view="settings" aria-label="הגדרות">${icon('sliders',19)}</button><div class="avatar">${connected() ? '✓' : 'S'}</div></div></header><main id="screen">${(pages[state.view] || home)()}</main>${nav()}</div>`;
  root.querySelectorAll('[data-view]').forEach(button => button.onclick = () => go(button.dataset.view));
  root.querySelectorAll('[data-action]').forEach(button => button.onclick = () => action(button.dataset.action));
  root.querySelectorAll('[data-decision]').forEach(button => button.onclick = () => decide(button.dataset.decision, button.dataset.id));
  const form = document.querySelector('#playlist-form');
  if (form) form.onsubmit = connectPlaylist;
  const createForm = document.querySelector('#create-playlist-form');
  if (createForm) createForm.onsubmit = submitCreatePlaylist;
  const clientForm = document.querySelector('#client-id-form');
  if (clientForm) clientForm.onsubmit = saveClientIdForm;
}
async function connectPlaylist(event) {
  event.preventDefault();
  const url = document.querySelector('#playlist-url').value.trim();
  if (!connected()) {
    try { sessionStorage.setItem(PENDING_PLAYLIST, url); await authorize(); }
    catch (error) { state.notice = error.message; render(); }
    return;
  }
  await importPlaylist(url);
}
async function importPlaylist(url) {
  state.busy = true; state.notice = 'טוען את כל השירים והנתונים מהפלייליסט…'; render();
  try {
    const playlist = await loadPlaylist(url);
    state.playlist = playlist;
    state.tracks = playlist.tracks;
    state.suggestions = []; state.maybe = []; state.added = []; state.skipped = [];
    state.notice = `נטענו ${playlist.total} שירים מ־${playlist.name}.`;
    state.view = 'home';
    save();
  } catch (error) { state.notice = error.message; }
  finally { state.busy = false; render(); }
}
async function submitCreatePlaylist(event) {
  event.preventDefault();
  if (!connected()) { state.notice = 'התחבר ל־Spotify לפני יצירת פלייליסט.'; render(); return; }
  const name = document.querySelector('#new-playlist-name').value.trim();
  const description = document.querySelector('#new-playlist-description').value;
  const isPublic = document.querySelector('#new-playlist-public').checked;
  state.artistSeed = document.querySelector('#new-playlist-artist').value.trim();
  state.genreSeed = document.querySelector('#new-playlist-genre').value.trim();
  state.busy = true; state.notice = 'יוצר פלייליסט בחשבון Spotify…'; render();
  try {
    const playlist = await createPlaylist(name, description, isPublic);
    playlist.artists = state.artistSeed ? [[state.artistSeed, 1]] : [];
    playlist.genres = state.genreSeed ? [[state.genreSeed, 100]] : [];
    state.playlist = playlist;
    state.tracks = [];
    state.suggestions = []; state.maybe = []; state.added = []; state.skipped = [];
    state.view = 'home';
    state.notice = `הפלייליסט ״${playlist.name}״ נוצר${isPublic ? ' כציבורי' : ' כפרטי'}. אפשר לעבור להצעות ולהתחיל להוסיף שירים.`;
    save();
  } catch (error) { state.notice = error.message; }
  finally { state.busy = false; render(); }
}
function saveClientIdForm(event) {
  event.preventDefault();
  saveClientId(document.querySelector('#client-id').value);
  state.notice = 'מזהה אפליקציית Spotify נשמר במכשיר. אפשר להתחבר עכשיו.';
  render();
}
async function loadMoreSuggestions() {
  if (!state.playlist) { state.notice = 'טען פלייליסט לפני חיפוש הצעות.'; render(); return; }
  state.artistSeed = document.querySelector('#artist-seed')?.value.trim() || state.artistSeed || '';
  state.genreSeed = document.querySelector('#genre-seed')?.value.trim() || state.genreSeed || '';
  state.busy = true; state.notice = ''; render();
  try {
    state.suggestions = await findSuggestions(state.playlist, { excludeIds:[...state.added, ...state.skipped, ...state.maybe.map(track => track.id)], artistSeed:state.artistSeed, genreSeed:state.genreSeed });
    state.notice = state.suggestions.length ? `נמצאו ${state.suggestions.length} הצעות.` : 'לא נמצאו הצעות נוספות. נסה שוב.';
  } catch (error) { state.notice = error.message; }
  finally { state.busy = false; save(); render(); }
}
async function decide(kind, id) {
  const track = state.suggestions.find(item => item.id === id) || state.maybe.find(item => item.id === id);
  if (!track) return;
  if (kind === 'maybe') {
    if (!state.maybe.some(item => item.id === id)) state.maybe.push(track);
    state.notice = 'נשמר בעמוד ״אולי״.';
  } else if (kind === 'skip') {
    if (!state.skipped.includes(id)) state.skipped.push(id);
    state.maybe = state.maybe.filter(item => item.id !== id);
    state.notice = 'השיר דולג.';
  } else if (kind === 'add') {
    if (!state.playlist || !connected()) { state.notice = 'התחבר וטען פלייליסט כדי להוסיף אליו שירים.'; render(); return; }
    try {
      await addTrackToPlaylist(state.playlist.id, track.uri);
      if (!state.added.includes(id)) state.added.push(id);
      state.maybe = state.maybe.filter(item => item.id !== id);
      state.tracks.push(track);
      state.playlist.total = state.tracks.length;
      state.playlist.duration = formatDuration(state.tracks.reduce((sum, item) => sum + (item.durationMs || 0), 0));
      state.notice = `נוסף לפלייליסט: ${track.title}.`;
    } catch (error) { state.notice = error.message; }
  }
  save(); render();
}
function formatDuration(ms) {
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor(ms % 3600000 / 60000);
  return hours ? `${hours} שעות ו־${minutes} דקות` : `${minutes} דקות`;
}
async function action(name) {
  if (name === 'connect') {
    try { await authorize(); } catch (error) { state.notice = error.message; render(); }
  }
  if (name === 'refresh-suggestions') { state.view = 'suggestions'; await loadMoreSuggestions(); }
  if (name === 'change') { state.playlist = null; state.tracks = []; state.view = 'home'; state.notice = ''; save(); render(); }
  if (name === 'create-new') { state.view = 'create'; state.notice = ''; save(); render(); }
  if (name === 'show-duplicates') go('duplicates');
  if (name === 'disconnect') { logout(); state.playlist = null; state.tracks = []; state.suggestions = []; state.view = 'home'; state.notice = 'התנתקת מחשבון Spotify.'; save(); render(); }
  if (name === 'clear-local') { try { localStorage.removeItem(DB); } catch {} state = { ...fallback }; render(); }
}

async function initialize() {
  try {
    const authorized = await finishAuthorization();
    if (authorized) {
      const pending = sessionStorage.getItem(PENDING_PLAYLIST);
      sessionStorage.removeItem(PENDING_PLAYLIST);
      state.notice = 'התחברת ל־Spotify בהצלחה.';
      if (pending) { render(); await importPlaylist(pending); return; }
    }
  } catch (error) { state.notice = error.message; }
  render();
}
initialize();
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
