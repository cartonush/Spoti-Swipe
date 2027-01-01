import './style.css';
import { version as APP_VERSION } from '../package.json';
import {
  authorize,
  finishAuthorization,
  isConnected,
  loadPlaylist,
  findSuggestions,
  addTrackToPlaylist,
  createPlaylist,
  savePlaylistToLibrary,
  logout,
  getClientId,
  saveClientId,
  getRedirectUri,
  getProfile,
  listPlaylists,
} from './spotify.js';

const I = {
  search:'<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/>',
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
const fallback = { playlist:null, tracks:[], suggestions:[], maybe:[], added:[], skipped:[], view:'home', notice:'', busy:false, artistSeed:'', genreSeed:'', query:'', cursors:{}, accountId:'', pendingLibrarySave:'', lastSyncAt:0 };
let state = { ...fallback };
try { const saved = localStorage.getItem(DB); if (saved) state = { ...fallback, ...JSON.parse(saved) }; } catch {}

state.busy = false;
let profile = null;
let library = [];
let syncRunning = false;
let syncEpoch = 0;
let syncAgain = false;
const SYNC_INTERVAL = 120_000;
let lastSyncAttempt = 0;
let syncStatus = '';


const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
const connected = () => isConnected() && !!profile;
const canEdit = () => !!state.playlist && !!profile && (state.playlist.ownerId === profile.id || state.playlist.collaborative);
function save() { try { localStorage.setItem(DB, JSON.stringify({...state,busy:false,notice:""})); } catch { state.notice = 'שמירה במכשיר הזה אינה זמינה כרגע.'; } }
function spotifyLink(id, type = 'track') { return `https://open.spotify.com/${type}/${encodeURIComponent(id)}`; }
function embed(id, type = 'track', height = 152) {
  if (!id) return '';
  return `<iframe class="spotify-frame" title="נגן Spotify" src="https://open.spotify.com/embed/${type}/${encodeURIComponent(id)}?utm_source=generator&theme=0" width="100%" height="${height}" frameborder="0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy" allowfullscreen></iframe>`;
}
function norm(value) {
  return String(value || '').toLocaleLowerCase().normalize('NFKD')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\s+[-–—]\s+(?:remaster(?:ed)?|remix|live|acoustic|cover|version|edit).*$/i, '')
    .replace(/\b(remaster(ed)?|remix|cover|live|acoustic|karaoke|version|edit|feat\.?|ft\.?)\b/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
function duplicateGroups(tracks) {
  const groups = new Map();
  for (const track of tracks) {
    const key = norm(track.title);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(track);
  }
  return [...groups.values()].filter(group => group.length > 1).map(group => ({
    title:group[0].title, artist:[...new Set(group.map(t=>t.artist))].join(' / '), tracks:group,
    label:new Set(group.map(t=>t.id)).size===1?'אותה הקלטה':new Set(group.map(t=>norm(t.artist))).size===1?'גרסאות אפשריות':'שם זהה · ייתכן קאבר או שיר אחר'
  }));
}
function artistCounts(tracks) {
  const counts = new Map();
  tracks.forEach(track => (track.artistNames?.length ? track.artistNames : [track.artist]).forEach(name => counts.set(name, (counts.get(name) || 0) + 1)));
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8);
}
function go(view) {
  if (state.busy) return;
  state.view = view; state.notice = ''; save(); render(); window.scrollTo(0, 0);
  if (view === 'suggestions' && connected() && state.playlist && !remaining().length && (state.tracks.length || state.artistSeed || state.genreSeed || state.query)) loadMoreSuggestions();
}
function nav() {
  return `<nav class="bottom-nav">${[['home','בית','home'],['suggestions','הצעות','spark'],['maybe','אולי','heart'],['insights','סקירה','chart']].map(([view,label,ico]) => `<button data-view="${view}" class="nav-item ${state.view === view ? 'active' : ''}">${icon(ico)}<span>${label}</span>${view === 'maybe' && state.maybe.length ? `<i class="nav-badge">${state.maybe.length}</i>` : ''}</button>`).join('')}<span class="app-version" dir="ltr" aria-label="גרסה ${APP_VERSION}">v${APP_VERSION}</span></nav>`;
}
function cover(track) {
  if (track.image) return `<div class="cover real-cover"><img src="${safe(track.image)}" alt="עטיפת ${safe(track.title)}"/></div>`;
  return `<div class="cover" style="--cover:${track.color || '#394334'}"><span>${safe((track.title || '♫').slice(0, 1))}</span><b>${icon('music', 24)}</b></div>`;
}
function connectButton(label = 'התחבר ל־Spotify') {
  return `<button class="primary-btn" data-action="connect">${label} ${icon('arrow', 17)}</button>`;
}
function playlistLinkForm() {
  return `<form id="playlist-form" class="connect-form"><label for="playlist-url">או הדבק קישור לפלייליסט</label><div class="input-wrap"><input id="playlist-url" type="url" inputmode="url" placeholder="https://open.spotify.com/playlist/…" required/><button class="primary-btn connect-btn">ייבא</button></div></form>`;
}
function home() {
  if (!connected()) return `<section class="welcome-card"><div class="welcome-icon">${icon('music',28)}</div><h1>מוצאים את השיר הבא.</h1><p>גלה מוזיקה חדשה, בחר שירים ושמור אותם ישירות בפלייליסט שלך.</p>${connectButton()}</section>`;
  return `<section class="page-head home-head"><div><h1>הפלייליסט שלי</h1><p class="account-status"><span class="live-dot"></span> מחובר · ${safe(profile.display_name || profile.id)}</p></div></section>${state.playlist ? playlistSection() : `<section class="surface start-card"><div class="welcome-icon">${icon('list',26)}</div><h2>בחר פלייליסט להתחלה</h2><p>עבוד על פלייליסט קיים או צור אחד חדש.</p><div class="home-actions"><button class="primary-btn" data-action="library">${icon('list',18)} הפלייליסטים שלי</button><button class="subtle-btn" data-action="create-new">${icon('plus',18)} צור פלייליסט</button></div>${playlistLinkForm()}</section>`}`;
}
function libraryPage() {
  return `<section class="page-head"><div><h1>הפלייליסטים שלי</h1><p>בחר רשימה מהחשבון שלך.</p></div><button class="subtle-btn" data-action="library">${icon('refresh',16)} רענן</button></section>${!connected() ? connectButton() : `<div class="library-list">${state.busy ? '<div class="empty-state">טוען פלייליסטים…</div>' : library.length ? library.map(p => `<article class="maybe-card"><div class="list-icon">${icon('music',20)}</div><div class="maybe-meta"><b>${safe(p.name)}</b><span>${safe(p.owner || '')} · ${p.total ?? '—'} שירים</span></div><button class="subtle-btn" data-pick="${safe(p.id)}">בחר</button></article>`).join('') : '<div class="empty-state">אין פלייליסטים להצגה.</div>'}</div><button class="primary-btn wide" data-action="create-new">${icon('plus',18)} צור פלייליסט חדש</button><section class="surface import-card">${playlistLinkForm()}</section>`}`;
}
function createPage() {
  return `<section class="page-head"><div><span class="eyebrow">חשבון Spotify שלך</span><h1>פלייליסט חדש</h1><p>ניצור אותו ישירות בחשבון שלך, ואז נוכל לחפש ולהוסיף אליו שירים.</p></div><button class="subtle-btn" data-view="home">חזרה</button></section>${connected() ? `<form id="create-playlist-form" class="settings-panel create-playlist-form"><label for="new-playlist-name">שם הפלייליסט</label><input id="new-playlist-name" class="text-input" maxlength="100" required placeholder="למשל: נסיעות לילה"/><label for="new-playlist-description">תיאור (רשות)</label><textarea id="new-playlist-description" class="text-input" maxlength="300" rows="3" placeholder="מה מתאים לפלייליסט הזה?"></textarea><label class="privacy-choice"><input id="new-playlist-public" type="checkbox"/><span><b>פלייליסט ציבורי</b><small>כבוי = פרטי, גלוי רק לך</small></span></label><div class="seed-inputs"><label for="new-playlist-artist">אמן לחיפוש הצעות ראשונות (רשות)</label><input id="new-playlist-artist" class="text-input" placeholder="שם אמן"/><label for="new-playlist-genre">סגנון לחיפוש הצעות ראשונות (רשות)</label><input id="new-playlist-genre" class="text-input" placeholder="למשל: פופ ישראלי"/></div><button class="primary-btn" type="submit" ${state.busy ? 'disabled' : ''}>${state.busy ? 'יוצר…' : 'צור פלייליסט'} ${icon('plus',17)}</button></form>` : `<section class="empty-state">${icon('info',27)}<h2>צריך להתחבר ל־Spotify</h2><p>הפלייליסט ייווצר בחשבון Spotify שאליו תתחבר.</p>${connectButton()}</section>`}`;
}
function barsPanel(title, subtitle, values, empty, percent = false) {
  return `<section class="insight-panel"><div class="panel-heading"><h3>${title}</h3><span>${subtitle}</span></div>${values.length ? values.map(([name,count]) => `<div class="bar-row"><span class="bar-name">${safe(name)}</span><div class="bar-track"><i style="width:${Math.min(100,Math.max(0,percent?count:count/Math.max(values[0][1],1)*100))}%"></i></div><b>${count}${percent?'%':''}</b></div>`).join('') : `<p class="data-note">${empty}</p>`}</section>`;
}
function playlistSection() {
  const playlist = state.playlist;
  const duplicates = duplicateGroups(state.tracks);
  const artistTotal = new Set(state.tracks.flatMap(t=>t.artistNames?.length?t.artistNames:[t.artist])).size;
  return `<section class="surface playlist-card"><div class="playlist-summary"><div class="playlist-cover">${playlist.cover && playlist.cover.startsWith('http') ? `<img src="${safe(playlist.cover)}" alt=""/>` : icon('music',26)}</div><div class="playlist-info"><h2>${safe(playlist.name)}</h2><p>${safe(playlist.owner)} · ${safe(playlist.duration)}</p><span class="permission-label">${canEdit() ? 'ניתן לעריכה' : 'לקריאה בלבד'}</span></div><a class="icon-button" href="${safe(playlist.url)}" target="_blank" rel="noreferrer" aria-label="פתיחת הפלייליסט ב־Spotify">${icon('external',18)}</a></div><div class="quick-stats"><div><b>${playlist.total}</b><span>שירים</span></div><div><b>${duplicates.length}</b><span>כפילויות</span></div><div><b>${artistTotal}</b><span>אמנים</span></div></div><div class="home-actions"><button class="primary-btn" data-view="suggestions">${icon('spark',18)} גלה שירים</button><button class="subtle-btn" data-action="change">${icon('list',17)} החלף פלייליסט</button><button class="subtle-btn" data-action="create-new">${icon('plus',17)} פלייליסט חדש</button></div><button class="sync-button" data-action="sync">${icon('refresh',16)} סנכרן עם Spotify</button><p class="sync-status" role="status">${safe(syncStatus || (state.lastSyncAt ? 'סנכרון אוטומטי מופעל · ' + new Date(state.lastSyncAt).toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'}) : 'סנכרון אוטומטי מופעל'))}</p></section>${state.tracks.length ? `<details class="surface playlist-listen"><summary>${icon('play',18)} האזנה לפלייליסט</summary><div class="playlist-embed">${embed(playlist.id,'playlist',352)}</div></details>${barsPanel('האמנים המובילים','לפי מספר שירים',artistCounts(state.tracks),'אין נתוני אמנים.')}${barsPanel('סגנונות בולטים','מנתוני Spotify',playlist.genres || [],'Spotify לא החזיר נתוני סגנונות.',true)}` : `<section class="empty-state compact"><div class="welcome-icon">${icon('music',25)}</div><h2>הפלייליסט עדיין ריק</h2><p>חפש אמן או שיר בעמוד ההצעות והתחל להוסיף מוזיקה.</p></section>`}${duplicates.length ? `<section class="duplicates-panel"><div><h3>נמצאו ${duplicates.length} כפילויות אפשריות</h3><p>ייתכן שאלו גרסאות שונות של אותו שיר.</p></div><button class="subtle-btn" data-action="show-duplicates">פירוט ${icon('arrow',15)}</button></section>` : ''}`;
}
function remaining() {
  const excluded = new Set([...state.added,...state.skipped,...state.maybe.map(t=>t.id),...state.tracks.map(t=>t.id)]);
  return state.suggestions.filter(t=>!excluded.has(t.id));
}
function suggestions() {
  const list = remaining();
  return `<section class="page-head"><div><h1>הצעות</h1><p>${safe(state.playlist?.name || 'בחר פלייליסט')}</p></div><button class="subtle-btn" data-action="refresh-suggestions" ${state.busy || !state.playlist ? 'disabled' : ''}>${icon('refresh',16)} עוד שירים</button></section>${!connected() ? connectButton() : !state.playlist ? '<section class="empty-state"><h2>בחר או צור פלייליסט קודם</h2><button class="primary-btn" data-view="home">לעמוד הבית</button></section>' : `<details class="search-panel" ${list.length ? '' : 'open'}><summary>${icon('search',17)} חיפוש וסינון ${icon('sliders',16)}</summary><form id="search-form" class="suggestion-import"><div class="seed-search"><input id="artist-seed" class="text-input" value="${safe(state.artistSeed)}" placeholder="אמן (רשות)" aria-label="אמן (רשות)"/><input id="genre-seed" class="text-input" value="${safe(state.genreSeed)}" placeholder="סגנון (רשות)" aria-label="סגנון (רשות)"/><input id="track-query" class="text-input" value="${safe(state.query)}" placeholder="שם שיר או חיפוש" aria-label="שם שיר או חיפוש חופשי"/><button class="primary-btn" type="submit">חפש ${icon('search',16)}</button></div></form></details>${state.busy ? '<section class="empty-state"><div class="loading-pulse"></div><p>טוען שירים…</p></section>' : list.length ? `<p class="queue-label">נותרו ${list.length} הצעות בתור</p>${suggestionCard(list[0])}` : '<section class="empty-state"><h2>אין שירים בתור</h2><p>חפש לפי אמן, סגנון או שם שיר, או קבל עוד הצעות מהפלייליסט.</p><button class="primary-btn" data-action="refresh-suggestions">חפש הצעות</button></section>'}`}`;
}
function suggestionCard(track, maybe = false) {
  const duplicate = state.tracks.some(item => norm(item.title) === norm(track.title));
  const editable = canEdit() && !state.busy;
  return `<article class="suggestion-card swipe-layout" data-track="${safe(track.id)}">
    <div class="swipe-directions" dir="ltr" aria-hidden="true">
      <span class="hint-skip">${icon('close',15)} <b dir="rtl">שמאלה</b></span>
      ${maybe ? '' : '<span class="hint-maybe">↑ <b dir="rtl">אולי</b></span>'}
      <span class="hint-add ${editable?'':'unavailable'}"><b dir="rtl">ימינה</b> ${icon('plus',15)}</span>
    </div>
    <div class="swipe-stage" data-allow-maybe="${!maybe}" data-can-add="${editable}">
      <div class="swipe-back" aria-hidden="true"></div>
      <div class="swipe-face" aria-label="כרטיס שיר: ${safe(track.title)}">
        <div class="swipe-grip" aria-hidden="true"></div>
        <div class="swipe-art">${cover(track)}</div>
        <div class="swipe-meta">
          <h2>${safe(track.title)}</h2>
          <p>${safe(track.artist)}</p>
          <small>${safe(track.reason || 'מתאים לאמנים בפלייליסט')}${duplicate ? ' · ייתכן שזו גרסה נוספת' : ''}</small>
        </div>
        <div class="swipe-feedback add-feedback" aria-hidden="true"><div>${icon('plus',34)}<strong>הוספה</strong><span>לפלייליסט</span></div></div>
        <div class="swipe-feedback skip-feedback" aria-hidden="true"><div>${icon('close',34)}<strong>לא הפעם</strong></div></div>
        ${maybe ? '' : `<div class="swipe-feedback maybe-feedback" aria-hidden="true"><div>${icon('heart',34)}<strong>אולי</strong><span>להאזנה בהמשך</span></div></div>`}
        <div class="swipe-feedback blocked-feedback" aria-hidden="true"><div>${icon('info',30)}<strong>לקריאה בלבד</strong></div></div>
      </div>
    </div>
    <div class="player-panel"><div class="player-caption"><span>${icon('music',15)} האזנה</span><a href="${safe(track.url)}" target="_blank" rel="noreferrer" aria-label="פתיחה ב־Spotify">Spotify ${icon('external',13)}</a></div><div class="spotify-embed visible">${embed(track.id, 'track', 80)}</div></div>
    <div class="decision-actions ${maybe ? 'two-actions' : ''}">
      <button class="decision skip" data-decision="skip" data-id="${safe(track.id)}"><span>${icon('close',21)}</span>לא הפעם</button>
      ${maybe ? '' : `<button class="decision maybe" data-decision="maybe" data-id="${safe(track.id)}"><span>${icon('heart',21)}</span>אולי</button>`}
      <button class="decision add" ${editable ? "" : "disabled"} data-decision="add" data-id="${safe(track.id)}" aria-label="הוסף לפלייליסט"><span>${icon('plus',21)}</span>הוסף</button>
    </div>
  </article>`;
}
function bindSwipe(root) {
  const stage = root.querySelector('.swipe-stage');
  if (!stage || state.busy) return;
  const face = stage.querySelector('.swipe-face');
  const article = stage.closest('[data-track]');
  const allowMaybe = stage.dataset.allowMaybe === 'true';
  const id = article.dataset.track;
  let pointer = null, startX=0, startY=0, lastY=0, dx=0, dy=0, axis='', committed=false, started=false;
  const threshold = () => Math.min(94, Math.max(64,stage.clientWidth*.25));
  const setFeedback = (kind, progress) => {
    stage.dataset.direction=kind || '';
    stage.style.setProperty('--swipe-progress',String(Math.max(0,Math.min(1,progress))));
  };
  function reset() {
    stage.classList.remove('dragging','dismissing','ready');
    stage.style.setProperty('--drag-x','0px');
    stage.style.setProperty('--drag-y','0px');
    stage.style.setProperty('--drag-rotation','0deg');
    setFeedback('',0);
    pointer=null;axis='';started=false;committed=false;dx=0;dy=0;
  }
  function release(e) {
    if (pointer !== e.pointerId) return;
    const oldPointer=pointer;
    pointer=null;
    try { if(face.hasPointerCapture(oldPointer)) face.releasePointerCapture(oldPointer); } catch {}
    const distance=axis==='x'?Math.abs(dx):axis==='up'?-dy:0;
    const kind=axis==='x'?(dx>0?'add':'skip'):axis==='up'?'maybe':'';
    if (!started || !kind || distance<threshold() || (kind==='add'&&!canEdit()) || state.busy) { reset(); return; }
    committed=true;
    stage.classList.remove('dragging');
    stage.classList.add('dismissing','ready');
    setFeedback(kind,1);
    const far=stage.clientWidth+85;
    stage.style.setProperty('--drag-x',kind==='add'?far+'px':kind==='skip'?-far+'px':'0px');
    stage.style.setProperty('--drag-y',kind==='maybe'?-(face.clientHeight+85)+'px':'0px');
    stage.style.setProperty('--drag-rotation',kind==='add'?'13deg':kind==='skip'?'-13deg':'0deg');
    setTimeout(()=>{
      // If the view changed during animation, do not act on the old card.
      if (!article.isConnected || state.busy) { reset(); return; }
      void decide(kind,id);
    },window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:170);
  }
  face.addEventListener('pointerdown',e=>{
    if (committed || pointer!==null || !e.isPrimary || e.button!==0 || state.busy) return;
    pointer=e.pointerId;startX=e.clientX;startY=e.clientY;lastY=e.clientY;dx=0;dy=0;axis='';started=false;
    try { face.setPointerCapture(pointer); } catch {}
  });
  face.addEventListener('pointermove',e=>{
    if(pointer!==e.pointerId||committed)return;
    dx=e.clientX-startX;dy=e.clientY-startY;
    if(!axis && Math.hypot(dx,dy)>=9) {
      axis=Math.abs(dx)>Math.abs(dy)*1.1?'x':dy<0&&allowMaybe?'up':'scroll';
      started=axis!=='scroll';
    }
    if(!axis)return;
    if(axis==='scroll'){
      // On the three-way card, downward movement still allows scrolling the page.
      if(allowMaybe&&e.pointerType==='touch')window.scrollBy(0,lastY-e.clientY);
      lastY=e.clientY;return;
    }
    e.preventDefault();
    stage.classList.add('dragging');
    const distance=axis==='x'?Math.abs(dx):Math.max(0,-dy);
    const kind=axis==='x'?(dx>0?(canEdit()?'add':'blocked'):'skip'):'maybe';
    const progress=distance/threshold();
    stage.classList.toggle('ready',progress>=1&&kind!=='blocked');
    stage.style.setProperty('--drag-x',axis==='x'?Math.max(-stage.clientWidth,Math.min(stage.clientWidth,dx))+'px':'0px');
    stage.style.setProperty('--drag-y',axis==='up'?Math.max(-face.clientHeight,Math.min(0,dy))+'px':Math.max(-12,Math.min(12,dy*.12))+'px');
    stage.style.setProperty('--drag-rotation',axis==='x'?Math.max(-12,Math.min(12,dx*.045))+'deg':'0deg');
    setFeedback(kind,progress);
  },{passive:false});
  face.addEventListener('pointerup',release);
  face.addEventListener('pointercancel',e=>{if(pointer===e.pointerId)reset();});
  face.addEventListener('lostpointercapture',e=>{if(pointer===e.pointerId)reset();});
  face.addEventListener('dragstart',e=>e.preventDefault());
}
function maybePage() {
  const track = state.maybe[0];
  return `<section class="page-head"><div><h1>אולי <span class="count-pill">${state.maybe.length}</span></h1><p>האזן שוב וקבל החלטה.</p></div></section>${track && connected() && state.playlist ? suggestionCard(track,true) : '<div class="empty-state"><h2>אין שירים להחלטה כרגע</h2><p>סמן שירים בעמוד ההצעות.</p></div>'}`;
}
function insights() {
  const groups = duplicateGroups(state.tracks);
  const artists = artistCounts(state.tracks);
  return `<section class="page-head"><div><span class="eyebrow">הפלייליסט שלך</span><h1>סקירה</h1><p>${safe(state.playlist?.name || 'בחר פלייליסט')}</p></div></section><div class="stat-grid"><div class="stat-card"><span>${icon('music',16)} שירים</span><b>${state.tracks.length}</b><small>בפלייליסט</small></div><div class="stat-card"><span>${icon('chart',16)} כפילויות</span><b>${groups.length}</b><small>אפשריות</small></div><div class="stat-card"><span>${icon('heart',16)} אולי</span><b>${state.maybe.length}</b><small>ממתינים להחלטה</small></div><div class="stat-card"><span>${icon('check',16)} נוספו</span><b>${state.added.length}</b><small>בסשן הזה</small></div></div><section class="insight-panel"><div class="panel-heading"><h3>אמנים מובילים</h3></div>${artists.length ? artists.map(([name,count]) => `<div class="bar-row"><span class="bar-name">${safe(name)}</span><div class="bar-track"><i style="width:${Math.max(12,count/Math.max(artists[0][1],1)*100)}%"></i></div><b>${count}</b></div>`).join('') : '<p class="data-note">טען פלייליסט כדי להציג אמנים.</p>'}</section>${barsPanel('סגנונות בולטים','מנתוני Spotify',state.playlist?.genres || [],'אין כרגע נתוני סגנונות.',true)}<section class="duplicates-panel"><div><h3>${groups.length ? 'כפילויות וגרסאות' : 'אין כפילויות ברשימה'}</h3><p>בדיקה מקומית לפי שם השיר והאמן.</p></div>${groups.length ? `<button class="subtle-btn" data-action="show-duplicates">פירוט ${icon('arrow',15)}</button>` : ''}</section>`;
}
function duplicatesPage() {
  const groups = duplicateGroups(state.tracks);
  return `<section class="page-head"><div><span class="eyebrow">ניתוח מקומי</span><h1>כפילויות וגרסאות</h1><p>בדוק התאמות לפני שינוי הפלייליסט.</p></div><button class="subtle-btn" data-view="insights">חזרה</button></section>${groups.length ? groups.map(group => `<article class="duplicate-item"><div><b>${safe(group.title)}</b><span>${safe(group.artist)} · ${group.tracks.length} מופעים · ${safe(group.label)}</span></div>${group.tracks.map(track => `<a href="${safe(track.url)}" target="_blank" rel="noreferrer">${safe(track.title)} · ${safe(track.album || track.artist)} ${icon('external',14)}</a>`).join('')}</article>`).join('') : `<div class="empty-state">${icon('check',27)}<h2>אין כפילויות ברשימה</h2></div>`}`;
}
function settings() {
  return `<section class="page-head"><div><span class="eyebrow">פרטיות והרשאות</span><h1>הגדרות</h1><p>החיבור נעשה ישירות מול Spotify.</p></div></section><section class="settings-panel"><h3>${icon('info',18)} מה האפליקציה מבקשת</h3><p>קריאת פלייליסטים והוספת שירים לפלייליסטים ציבוריים או פרטיים. האפליקציה לא מקבלת את סיסמת Spotify.</p><p class="data-note">כתובת החזרה ל־Spotify: <b dir="ltr">${safe(getRedirectUri())}</b></p>${!import.meta.env.VITE_SPOTIFY_CLIENT_ID ? `<form id="client-id-form" class="client-id-form"><p>הגדרה ראשונית למפתח: <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer">Spotify Developer Dashboard</a>. צור אפליקציה והוסף את כתובת החזרה שמופיעה למעלה.</p><label for="client-id">Client ID של אפליקציית Spotify</label><input id="client-id" class="text-input" value="${safe(getClientId())}" autocomplete="off" spellcheck="false" placeholder="הדבק כאן Client ID" required/><small>זה מזהה ציבורי, לא סיסמה ולא Client Secret. שומרים אותו פעם אחת במכשיר.</small><button class="subtle-btn" type="submit">שמור מזהה</button></form>` : ''}${connected() ? `<button class="subtle-btn" data-action="disconnect">התנתק מ־Spotify</button>` : connectButton()} <button class="subtle-btn" data-action="clear-local">איפוס נתונים מקומיים</button></section>`;
}
function render() {
  const root = document.querySelector('#app');
  const pages = { home, create:createPage, library:libraryPage, suggestions, maybe:maybePage, insights, duplicates:duplicatesPage, settings };
  root.innerHTML = `<div class="app-shell"><header class="topbar"><button class="brand" data-view="home"><span class="brand-mark">${icon('chart',22)}</span><span class="brand-name">spoti<span>-</span>swipe</span></button><div class="top-actions"><button class="icon-button" data-view="settings" aria-label="הגדרות">${icon('sliders',19)}</button><div class="avatar">${connected() ? '✓' : 'S'}</div></div></header><main id="screen">${state.notice ? `<p role="status" class="app-notice">${icon("info",15)} ${safe(state.notice)}</p>` : ""}${(pages[state.view] || home)()}</main>${nav()}</div>`;
  root.querySelectorAll('[data-view]').forEach(button => button.onclick = () => go(button.dataset.view));
  root.querySelectorAll('[data-action]').forEach(button => button.onclick = () => action(button.dataset.action));
  root.querySelectorAll('[data-decision]').forEach(button => button.onclick = () => { if (!root.querySelector('.swipe-stage.dismissing')) void decide(button.dataset.decision, button.dataset.id); });
  root.querySelectorAll('[data-pick]').forEach(button => button.onclick = () => importPlaylist(spotifyLink(button.dataset.pick,'playlist')));
  if (state.busy) root.querySelectorAll('button').forEach(button => button.disabled = true);
  bindSwipe(root);
  const searchForm = document.querySelector('#search-form');
  if (searchForm) searchForm.onsubmit = event => { event.preventDefault(); loadMoreSuggestions(true); };
  const form = document.querySelector('#playlist-form');
  if (form) form.onsubmit = connectPlaylist;
  const createForm = document.querySelector('#create-playlist-form');
  if (createForm) createForm.onsubmit = submitCreatePlaylist;
  const clientForm = document.querySelector('#client-id-form');
  if (clientForm) clientForm.onsubmit = saveClientIdForm;
}
async function connectPlaylist(event) {
  event.preventDefault();
  await importPlaylist(document.querySelector('#playlist-url').value.trim());
}
function selectPlaylist(playlist, preserve = false) {
  const same = preserve && state.playlist?.id === playlist.id;
  state.playlist = playlist; state.tracks = playlist.tracks || [];
  if (!same) {
    state.lastSyncAt = 0; syncStatus = '';
    state.suggestions = []; state.maybe = []; state.added = []; state.skipped = [];
    state.artistSeed = ''; state.genreSeed = ''; state.query = ''; state.cursors = {};
  } else {
    const ids = new Set(state.tracks.map(t=>t.id));
    state.maybe = state.maybe.filter(t=>!ids.has(t.id));
  }
}
async function perform(message, callback) {
  if (state.busy) return;
  syncEpoch++;
  state.busy = true; state.notice = message; render();
  try { await callback(); }
  catch (error) { state.notice = error.message || 'אירעה שגיאה. נסה שוב.'; if (!isConnected()) profile = null; }
  finally { state.busy = false; save(); render(); if (syncAgain && !syncRunning) { syncAgain=false; setTimeout(()=>void synchronize({force:true}),250); } }
}
async function importPlaylist(url, preserve = false) {
  await perform('טוען פלייליסט…', async () => {
    const playlist = await loadPlaylist(url);
    selectPlaylist(playlist,preserve);
    state.lastSyncAt=Date.now(); syncStatus='';
    state.view = 'home';
    state.notice = `נטענו ${playlist.total} שירים מ־${playlist.name}.`;
  });
}
async function submitCreatePlaylist(event) {
  event.preventDefault();
  const name = document.querySelector('#new-playlist-name').value.trim();
  const description = document.querySelector('#new-playlist-description').value;
  const isPublic = document.querySelector('#new-playlist-public').checked;
  const artist = document.querySelector('#new-playlist-artist').value.trim();
  const genre = document.querySelector('#new-playlist-genre').value.trim();
  let created = false;
  await perform('יוצר פלייליסט…', async () => {
    const playlist = await createPlaylist(name, description, isPublic);
    selectPlaylist(playlist);
    state.artistSeed = artist; state.genreSeed = genre;
    // Persist the created ID before attempting the separate library save. Never create twice on retry.
    state.pendingLibrarySave = playlist.id;
    state.view = 'home'; created = true; save();
    try {
      await savePlaylistToLibrary(playlist.id);
      state.pendingLibrarySave = '';
      state.notice = `נוצר ונשמר בספריית Spotify: ״${playlist.name}״.`;
      state.view = 'suggestions';
    } catch (error) {
      state.notice = 'הפלייליסט נוצר, אך השמירה בספרייה עדיין לא הושלמה. ננסה שוב אוטומטית. ' + error.message;
    }
  });
  if (created) {
    // Confirm the current contents with Spotify. This runs independently of the player.
    void synchronize({force:true});
    if (state.view === 'suggestions' && (artist || genre)) loadMoreSuggestions();
  }
}
function saveClientIdForm(event) {
  event.preventDefault();
  const id = document.querySelector('#client-id').value.trim();
  if (!/^[a-zA-Z0-9]{32}$/.test(id)) { state.notice = 'Client ID צריך להכיל 32 אותיות או ספרות.'; render(); return; }
  if (id !== getClientId()) profile = null;
  saveClientId(id);
  state.notice = 'המזהה נשמר. אפשר להתחבר ל־Spotify.'; render();
}
async function loadMoreSuggestions(reset = false) {
  if (!state.playlist || !connected() || state.busy) return;
  const artist = document.querySelector('#artist-seed')?.value.trim() ?? state.artistSeed;
  const genre = document.querySelector('#genre-seed')?.value.trim() ?? state.genreSeed;
  const query = document.querySelector('#track-query')?.value.trim() ?? state.query;
  if (reset || artist !== state.artistSeed || genre !== state.genreSeed || query !== state.query) {
    state.cursors = {}; state.suggestions = [];
  }
  state.artistSeed = artist; state.genreSeed = genre; state.query = query;
  await perform('מחפש שירים…', async () => {
    const excludeIds = [...state.added, ...state.skipped, ...state.maybe.map(t=>t.id), ...state.suggestions.map(t=>t.id)];
    const options = {excludeIds,artistSeed:artist,genreSeed:genre,query,cursors:state.cursors};
    let tracks = [];
    for (let i=0; i<3 && !tracks.length; i++) tracks = await findSuggestions(state.playlist,options);
    state.suggestions.push(...tracks);
    state.notice = tracks.length ? `נמצאו ${tracks.length} שירים נוספים.` : 'לא נמצאו שירים חדשים בחיפוש הזה. נסה אמן או סגנון אחר.';
  });
}
async function decide(kind, id) {
  if (state.busy || !connected() || !state.playlist) return;
  let addedNow = false;
  const track = state.suggestions.find(t=>t.id===id) || state.maybe.find(t=>t.id===id);
  if (!track) return;
  if (kind==='maybe') {
    if (!state.maybe.some(t=>t.id===id)) state.maybe.push(track);
    state.notice = 'נשמר ב״אולי״.';
  } else if (kind==='skip') {
    if (!state.skipped.includes(id)) state.skipped.push(id);
    state.maybe = state.maybe.filter(t=>t.id!==id); state.notice = 'השיר דולג.';
  } else if (kind==='add') {
    if (!canEdit()) { state.notice='אין הרשאת עריכה לפלייליסט הזה.'; render(); return; }
    await perform('מוסיף שיר ל־Spotify…', async()=>{
      if (!state.tracks.some(t=>t.id===id)) {
        await addTrackToPlaylist(state.playlist.id,track.uri);
        state.tracks.push(track);
        state.playlist.snapshotId = null;
        addedNow = true;
      }
      if (!state.added.includes(id)) state.added.push(id);
      state.maybe = state.maybe.filter(t=>t.id!==id);
      state.playlist.tracks = state.tracks;
      state.playlist.total = state.tracks.length;
      state.playlist.artists = artistCounts(state.tracks);
      const minutes = Math.floor(state.tracks.reduce((n,t)=>n+(t.durationMs||0),0)/60000);
      state.playlist.duration = minutes >= 60 ? Math.floor(minutes/60)+' שעות ו־'+minutes%60+' דקות' : minutes+' דקות';
      state.notice = `נוסף לפלייליסט: ${track.title}.`;
    });
  }
  save(); render();
  if (addedNow) void synchronize({force:true,expectedTrack:id});
  if (state.view==='suggestions' && !remaining().length && (state.tracks.length || state.artistSeed || state.genreSeed || state.query)) loadMoreSuggestions();
}
async function action(name) {
  if (state.busy) return;
  if (name==='connect') {
    if (!getClientId()) { state.view='settings'; state.notice='יש להגדיר Client ID פעם אחת לפני ההתחברות.'; render(); return; }
    try { await authorize(); } catch(error) { state.notice=error.message; render(); }
  }
  if (name==='refresh-suggestions') { state.view='suggestions'; await loadMoreSuggestions(); }
  if (name==='sync' && state.playlist) await synchronize({force:true,manual:true});
  if (name==='change' || name==='library') {
    state.view='library'; render(); window.scrollTo(0,0);
    if (!connected()) return;
    await perform('טוען את הפלייליסטים שלך…',async()=>{ library=await listPlaylists();  state.notice=''; });
  }
  if (name==='create-new') go('create');
  if (name==='show-duplicates') go('duplicates');
  if (name==='disconnect' || name==='clear-local') {
    if (name==='clear-local' && !window.confirm('למחוק את ההחלטות והנתונים המקומיים? הפלייליסט ב־Spotify לא יימחק.')) return;
    syncEpoch++; syncStatus='';
    logout(); profile=null; library=[]; 
    state={...fallback,tracks:[],suggestions:[],maybe:[],added:[],skipped:[],cursors:{},notice:'הנתונים המקומיים נוקו.'}; save(); render();
  }
}
function showSyncStatus(message) {
  syncStatus = message;
  const label = document.querySelector('.sync-status');
  if (label) label.textContent = message;
}
function updateMaybeBadge() {
  const button = document.querySelector('.nav-item[data-view="maybe"]');
  if (!button) return;
  let badge = button.querySelector('.nav-badge');
  if (!state.maybe.length) { badge?.remove(); return; }
  if (!badge) { badge = document.createElement('i'); badge.className='nav-badge'; button.append(badge); }
  badge.textContent = state.maybe.length;
}
async function synchronize({force=false, manual=false, expectedTrack=null} = {}) {
  if (!connected() || !navigator.onLine) {
    if (manual) showSyncStatus('אין חיבור זמין ל־Spotify. ננסה שוב כשיתאפשר.');
    return;
  }
  if (document.visibilityState === 'hidden' && !manual) return;
  if (state.busy || syncRunning) { if (force) syncAgain = true; return; }
  if (!force && Date.now()-lastSyncAttempt < SYNC_INTERVAL) return;
  if (!state.playlist && state.view !== 'library') return;
  const epoch = syncEpoch, account = profile.id, id = state.playlist?.id;
  const valid = () => epoch === syncEpoch && connected() && profile.id === account && state.playlist?.id === id && !state.busy;
  syncRunning = true; lastSyncAttempt = Date.now();
  const earlier = state.playlist;
  showSyncStatus('מסנכרן עם Spotify…');
  try {
    if (id && state.pendingLibrarySave === id) {
      await savePlaylistToLibrary(id);
      if (!valid()) { syncAgain = true; return; }
      state.pendingLibrarySave = ''; save();
    }
    let fresh = null;
    if (id) {
      fresh = await loadPlaylist(earlier.url, manual || expectedTrack ? null : earlier);
      if (!valid()) { syncAgain = true; return; }
      // Spotify can briefly return stale contents just after an add.
      if (expectedTrack && !fresh.tracks.some(t=>t.id===expectedTrack)) {
        showSyncStatus('Spotify עדיין מעדכן את הפלייליסט · ננסה שוב');
        return;
      }
    }
    let refreshedLibrary = null;
    if (state.view === 'library') {
      refreshedLibrary = await listPlaylists();
      if (!valid()) { syncAgain = true; return; }
    }
    const changed = fresh && JSON.stringify({...earlier,updated:null}) !== JSON.stringify({...fresh,updated:null});
    if (fresh) selectPlaylist(fresh,true);
    const libraryChanged = refreshedLibrary && JSON.stringify(library) !== JSON.stringify(refreshedLibrary);
    if (refreshedLibrary) library=refreshedLibrary;
    state.lastSyncAt=Date.now();
    save();
    const text='סונכרן אוטומטית · '+new Date(state.lastSyncAt).toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'});
    showSyncStatus(text);
    // Do not replace an active iframe or a form containing user input.
    const typing = document.activeElement?.matches('input,textarea,select');
    const listening = !!document.querySelector('.playlist-listen[open]');
    if (!typing && !listening && ((changed && ['home','insights','duplicates'].includes(state.view)) || (libraryChanged && state.view==='library'))) render();
    else updateMaybeBadge();
  } catch(error) {
    if (valid()) showSyncStatus('הסנכרון לא הושלם · ננסה שוב אוטומטית');
  } finally {
    syncRunning = false;
    if (syncAgain && !state.busy) { syncAgain = false; setTimeout(()=>void synchronize({force:true}),250); }
  }
}
async function initialize() {
  render();
  try {
    await finishAuthorization();
    if (isConnected()) {
      await perform('בודק את חיבור Spotify…',async()=>{
        profile=await getProfile();
        if (state.accountId!==profile.id) {
          state={...fallback,tracks:[],suggestions:[],maybe:[],added:[],skipped:[],cursors:{},accountId:profile.id,busy:true};
        }
        state.accountId=profile.id;
        state.notice='מחובר ל־Spotify.';
        if (state.playlist) {
          const playlist=await loadPlaylist(state.playlist.url);
          selectPlaylist(playlist,true);
          state.lastSyncAt=Date.now(); syncStatus='';
        }
        if (state.view === 'library') library = await listPlaylists();
      });
    }
  } catch(error) { state.notice=error.message; render(); }
}
initialize().then(()=>{if (state.pendingLibrarySave) void synchronize({force:true});});
setInterval(()=>void synchronize(), SYNC_INTERVAL);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible') void synchronize({force:true});});
window.addEventListener('online',()=>void synchronize({force:true}));
window.addEventListener('pageshow',event=>{if(event.persisted) void synchronize({force:true});});
if ('serviceWorker' in navigator) window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
