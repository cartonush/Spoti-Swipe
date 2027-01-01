// Browser regression checks using mock service responses; no real account or music is accessed.
import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const origin = 'https://spoti-layout.test';
const base = origin + '/Spoti-Swipe/';
const long = 'שם ארוך במיוחד של שיר עם גרסה נוספת ועם כמה אמנים משתתפים';
const artist = 'אמן עם שם ארוך במיוחד';
const image = origin + '/cover.svg';
const rawTrack = (id, name = long) => ({id, name, uri:'spotify:track:'+id, artists:[{id:'artist',name:artist}],album:{name:'אלבום לדוגמה',images:[{url:image}]},duration_ms:180000,type:'track'});
const mapped = (id) => ({id, title:long, artist, artistNames:[artist], image, url:'https://open.spotify.com/track/'+id, uri:'spotify:track:'+id, reason:'לפי האמן שבחרת'});
const mockPlaylist = {id:'test',name:'פלייליסט עם שם ארוך מאוד — '+long,owner:{id:'mock',display_name:'חשבון בדיקה'},images:[{url:image}],items:{total:2}};
const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'};
const engine = process.env.BROWSER_ENGINE === 'webkit' ? webkit : chromium;
const browser = await engine.launch({headless:true});
try {
  for (const width of [320,375,393,430,768]) {
    const context = await browser.newContext({viewport:{width,height:844},isMobile:width<600,hasTouch:width<600,deviceScaleFactor:1,serviceWorkers:'block'});
    let added=false, created=false;
    await context.addInitScript(({mapped,base})=>{
      if(location.origin !== new URL(base).origin)return;
      localStorage.setItem('spotiswipe-auth', JSON.stringify({access_token:'fixture',expires_at:Date.now()+3600000}));
      localStorage.setItem('spoti-swipe-local-v3', JSON.stringify({accountId:'mock',playlist:{id:'test',url:'https://open.spotify.com/playlist/test'},suggestions:[mapped[0],mapped[1]],maybe:[mapped[2]],view:'home'}));
    },{mapped:[mapped('s1'),mapped('s2'),mapped('m1')],base});
    await context.route('**/*',async route=>{
      const req=route.request(), u=new URL(req.url());
      if(u.hostname==='spoti-layout.test'){
        if(u.pathname==='/cover.svg')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#506b39"/></svg>'});
        const file=u.pathname.replace('/Spoti-Swipe/','') || 'index.html';
        const type=file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'application/octet-stream';
        try{return route.fulfill({contentType:type,body:await readFile(resolve('dist',file))});}catch{return route.abort();}
      }
      if(u.hostname==='api.spotify.com'){
        if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
        let json={};
        if(u.pathname==='/v1/me')json={id:'mock',display_name:'חשבון בדיקה'};
        else if(u.pathname==='/v1/playlists/test')json=mockPlaylist;
        else if(u.pathname==='/v1/playlists/test/items'&&req.method()==='POST'){added=true;json={snapshot_id:'test'};}
        else if(u.pathname==='/v1/playlists/test/items')json={items:[{item:rawTrack('p1')},{item:rawTrack('p2')}],next:null};
        else if(u.pathname==='/v1/artists')json={artists:[{id:'artist',genres:['pop','indie']} ]};
        else if(u.pathname==='/v1/me/playlists'&&req.method()==='POST'){created=true;json={...mockPlaylist,id:'created',name:'רשימה חדשה'};}
        else if(u.pathname==='/v1/me/playlists')json={items:[mockPlaylist],next:null};
        else if(u.pathname==='/v1/search')json={tracks:{items:[rawTrack('search1','להיט לדוגמה')],next:null}};
        return route.fulfill({json,headers});
      }
      if(u.hostname==='open.spotify.com')return route.fulfill({contentType:'text/html',body:'<html><body style="background:#242424;color:white">Mock player</body></html>'});
      return route.abort();
    });
    const page=await context.newPage();
    const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    await page.goto(base);
    await page.locator('.playlist-card').waitFor();
    await page.waitForFunction(()=>!document.querySelector('[data-view="suggestions"]').disabled);
    const visited=[];
    async function check(name){
      const report=await page.evaluate(()=>{
        const viewport=document.documentElement.clientWidth;
        const outside=[], clipped=[];
        for(const e of document.querySelectorAll('#screen *, .bottom-nav, .nav-item, .topbar *')){
          if(e.closest('svg')||!e.getClientRects().length||getComputedStyle(e).display==='none')continue;
          const box=e.getBoundingClientRect();
          if(box.width>0&&(box.left< -1||box.right>viewport+1))outside.push(e.tagName+'.'+e.className);
          if(e.matches('button:not(.brand):not(.nav-item), a.subtle-btn')&&(e.scrollHeight>e.clientHeight+2||e.scrollWidth>e.clientWidth+2))clipped.push(e.textContent.trim());
        }
        return {viewport,scroll:document.documentElement.scrollWidth,outside,clipped};
      });
      assert.ok(report.scroll<=report.viewport+1 && !report.outside.length && !report.clipped.length, width+' '+name+' '+JSON.stringify(report));
      visited.push(name);
    }
    await check('home');
    await page.locator('.nav-item[data-view="suggestions"]').click();
    await page.locator('.suggestion-card').waitFor(); await check('suggestions');
    assert.ok(await page.locator('.track-details > .cover').evaluate(el=>el.getBoundingClientRect().width)<=64);
    await page.locator('[data-decision="maybe"]').click();
    await page.locator('.nav-item[data-view="maybe"]').click(); await check('maybe');
    await page.locator('[data-decision="add"]').click();
    await page.waitForFunction(()=>document.querySelector('.app-notice')?.textContent.includes('נוסף לפלייליסט'));
    assert.ok(added,'Add should reach mock Spotify endpoint');
    await page.locator('.nav-item[data-view="insights"]').click(); await check('insights');
    await page.locator('[data-action="show-duplicates"]').click(); await check('duplicates');
    await page.locator('[data-view="settings"]').click(); await check('settings');
    await page.locator('.nav-item[data-view="home"]').click();
    await page.locator('[data-action="change"]').click();
    await page.locator('[data-pick]').waitFor();await check('library');
    await page.locator('[data-action="create-new"]').click();await check('create');
    await page.locator('#new-playlist-name').fill('רשימה חדשה');await page.locator('#create-playlist-form button[type="submit"]').click();
    await page.locator('#search-form').waitFor();assert.ok(created,'Create should reach mock Spotify endpoint');
    await page.locator('#track-query').fill('להיט');await page.locator('#search-form button[type="submit"]').click();
    await page.locator('.suggestion-card').waitFor();await check('search results');
    assert.deepEqual(errors,[]);
    console.log(width+'px: '+visited.join(', ')+' PASS');
    await context.close();
  }
} finally { await browser.close(); }
