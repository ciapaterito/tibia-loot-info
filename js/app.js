
(()=>{
  'use strict';
  const F='https://tibia.fandom.com';
  const API_BASE='https://api.tibiadata.com';
  const API_VERSION='v5';
  const API_FALLBACK_VERSION='v4';
  const apiVersionsUsed=new Map();
  const CACHE='tibiaLootInfoV66';
  const TTL=172800000;
  const nf=new Intl.NumberFormat('pl-PL');
  // ---- Dane lokalne (generowane skryptem scripts/build_data.py): najpierw data/*.json, dopiero potem API.
  const DATA='data/';
  const LOCAL={ok:false,meta:null,boosted:'',races:new Map(),loot:null,lootP:null,items:null,itemsP:null};
  const lp=u=>u?(/^https?:\/\//i.test(u)?u:DATA+u):'';
  async function localJson(f){const r=await fetch(DATA+f,{cache:'no-cache'});if(!r.ok)throw new Error('HTTP '+r.status+' '+f);return r.json()}
  function localStamp(){const g=LOCAL.meta?.generated;return g?String(g).slice(0,10):''}
  async function loadLocalCatalog(){
    try{
      const [meta,cat]=await Promise.all([localJson('meta.json').catch(()=>null),localJson('creatures.json')]);
      const list=Array.isArray(cat?.list)?cat.list:[];
      if(list.length<20)throw new Error('za krótki katalog');
      creatureMeta.clear();LOCAL.races.clear();
      for(const x of list){if(!x||!x.n||!x.r)continue;creatureMeta.set(x.n,{race:x.r,imageUrl:lp(x.i),plural:x.p||''});LOCAL.races.set(x.n,x.r)}
      LOCAL.meta=meta||{};LOCAL.boosted=cat.boosted||'';LOCAL.ok=true;
      const catalog=await localJson('combat-catalog.json').catch(()=>[]);
      for(const [name,race] of catalog){
        if(!creatureMeta.has(name)){
          creatureMeta.set(name,{race,imageUrl:'',plural:''});
          LOCAL.races.set(name,race);
        }
      }
      rebuildCreatureCatalog();
      diag['dane lokalne (data/)']={ok:true,err:''};renderDiag();
      setStatus('Baza: '+creatureCatalog.length+' mobów'+(localStamp()?' • stan z '+localStamp():''),'ok');
      if(document.activeElement?.id==='mobSearch')showCreatureSuggestions(document.getElementById('mobSearch').value);
      setTimeout(()=>{loadLocalLoot().catch(()=>{});loadLocalItems()},250);
      return true;
    }catch(e){
      diag['dane lokalne (data/)']={ok:false,err:String(e?.message||e)};renderDiag();
      return false;
    }
  }
  function loadLocalLoot(){
    if(LOCAL.lootP)return LOCAL.lootP;
    return LOCAL.lootP=localJson('loot.json').then(j=>(LOCAL.loot=j||{})).catch(e=>{LOCAL.lootP=null;throw e});
  }
  function indexLocalItems(j){
    const npcs=Array.isArray(j?.npcs)?j.npcs:[],map=new Map();
    LOCAL.npcNames=new Set(npcs.map(n=>String(n[0]||'').toLowerCase()));
    for(const [name,e] of Object.entries(j?.items||{})){
      if(junkItem(name))continue;
      const o={};
      if(Array.isArray(e.s))o.sellers=e.s.map(([i,p])=>{const n=npcs[i]||[];return{name:n[0],city:n[1]||null,price:p,url:n[0]?npcUrl(n[0]):''}}).filter(x=>x.name);
      if(e.i){o.img=lp(e.i);imageCache[imageKey('item',name)]=o.img}
      map.set(name,o);
    }
    LOCAL.items=map;
    itemCatalog=[...new Set([...itemCatalog,...map.keys()])].sort((a,b)=>a.localeCompare(b));
  }
  function loadLocalItems(){
    if(LOCAL.itemsP)return LOCAL.itemsP;
    return LOCAL.itemsP=Promise.all([localJson('items.json'),localJson('wiki-items.json').catch(()=>({})),localJson('legacy-items.json').catch(()=>({})),localJson('historical/names.json').catch(()=>({}))]).then(([j,extra,legacy,local])=>{
      for(const [name,i] of Object.entries(extra))j.items[name]??={i:local[name]||i};
      indexLocalItems(j);
      for(const [alias,name] of Object.entries({'Bone Teethpick':'Bone Toothpick','Dark Mushrooms':'Dark Mushroom','Wolf Teeth Chain':'Wolf Tooth Chain','Wimp Teeth Chain':'Wimp Tooth Chain','Lavafungi Ring':'Lavafungus Ring','Sabreteeth Fur':'Sabretooth Fur'})){
        const original=LOCAL.items.get(name),prior=LOCAL.items.get(alias);
        if(original)LOCAL.items.set(alias,{...prior,...original});
      }
      for(const {name,canonical,sellers} of Object.values(legacy)){
        if(junkItem(name)||LOCAL.items.has(name)||name.includes(' and '))continue;
        const old=LOCAL.items.get(canonical);
        LOCAL.items.set(name,old|| (sellers.length?{sellers:sellers.map(([name,city,price])=>({name,city,price,url:npcUrl(name)}))}:{}));
      }
      itemCatalog=[...new Set([...itemCatalog,...LOCAL.items.keys()])].sort((a,b)=>a.localeCompare(b));
      return LOCAL.items}).catch(()=>{LOCAL.itemsP=null;LOCAL.items??=new Map();return LOCAL.items});
  }
  async function localCreature(name){
    const race=LOCAL.races.get(name);if(!race)return null;
    let loot;try{loot=(LOCAL.loot||await loadLocalLoot())[race]}catch{loot=null}
    const details=await combatRecord(name,localJson).catch(()=>null);
    if(details?.loot?.length)loot=[...new Set([...(loot||[]),...details.loot])];
    if(!Array.isArray(loot)&&details)loot=[];
    if(!Array.isArray(loot))return null;
    const meta=creatureMeta.get(name);
    return{name,race,source:'Dane lokalne'+(localStamp()?' ('+localStamp()+')':''),imageUrl:meta?.imageUrl||'',loot:loot.map(item=>({item,expected:null}))};
  }
  const aliases={gazer:['Gazer Spectre'],arachno:['Arachnophobica'],burster:['Burster Spectre'],draken:['Draken Abomination','Draken Elite','Draken Spellweaver','Draken Warmaster']};
  const state={mobs:[],sort:'priceDesc',filter:'',npcMode:'compact',city:'',creatures:new Map(),items:new Map(),creatureDetails:new Map(),creatureDetailJobs:new Map()};
  const creatureMeta=new Map();
  const slugKey=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  function singularize(plural,race){const n=String(plural).trim();if(!race||slugKey(n)===race)return n;const m=n.match(/^(.*?)(\S+)$/),head=m?m[1]:'',last=m?m[2]:n,c=[];if(/ies$/i.test(last))c.push(last.slice(0,-3)+'y');if(/ves$/i.test(last))c.push(last.slice(0,-3)+'f',last.slice(0,-3)+'fe');if(/men$/i.test(last))c.push(last.slice(0,-3)+'man');if(/es$/i.test(last))c.push(last.slice(0,-2));if(/s$/i.test(last))c.push(last.slice(0,-1));for(const w of c)if(slugKey(head+w)===race)return head+w;return n}
  let creatureCatalog=[],cacheFresh=false;
  function rebuildCreatureCatalog(){const by=new Map(),sc=(n,k)=>(slugKey(n)===k?0:1000)+n.length,add=(n,r)=>{const k=r||slugKey(n),cur=by.get(k);if(!cur||sc(n,k)<sc(cur,k))by.set(k,n)};for(const[n,m]of creatureMeta)add(n,m.race);creatureCatalog=[...by.values()].sort((a,b)=>a.localeCompare(b))}
  let itemCatalog=[];
  const junkItem=n=>{n=String(n||'').trim();return !n||(/^\d/.test(n)&&/\?$/.test(n))||/^[\d\s\-–?]+$/.test(n)||/&#?\w+;/.test(n)||/ Weapons$/i.test(n)};
  let _cs=null,_csN=-1;
  const creatureSet=()=>{if(_cs&&_csN===creatureMeta.size)return _cs;_cs=new Set();for(const[n,m]of creatureMeta){_cs.add(n.toLowerCase());if(m.plural)_cs.add(m.plural.toLowerCase())}_csN=creatureMeta.size;return _cs};
  const isCreatureName=n=>creatureSet().has(String(n).trim().toLowerCase())&&!LOCAL.items?.has(String(n).trim());
  const nonItem=n=>{const t=String(n||'').trim(),l=t.toLowerCase();if(junkItem(t))return true;if(/^(category|file|template|talk|user|help|special|forum|blog):/i.test(t)||/^(list of|loot statistics|hunting places)/i.test(t))return true;if(LOCAL.items?.has(t))return false;return creatureSet().has(l)||!!LOCAL.npcNames?.has(l)};
  // Odrzucaj tylko strony należące do kategorii typów encji. Nie używaj
  // dopasowania pojedynczego słowa: np. „Creature Products” i „Boss Loot”
  // to prawidłowe kategorie itemów, a nie strony potworów lub bossów.
  const NON_ITEM_CATEGORIES=new Set(['creature','creatures','boss','bosses','monster','monsters','npc','npcs','location','locations','city','cities','quest','quests','spell','spells','achievement','achievements','mount','mounts','outfit','outfits','hunting place','hunting places','house','houses']);
  function isNonItemCategory(title){const name=String(title||'').replace(/^category:/i,'').replace(/_/g,' ').trim().toLowerCase();return NON_ITEM_CATEGORIES.has(name)}
  async function dropNonItems(titles){try{const d=await apiJson(F+'/api.php?action=query&format=json&origin=*&prop=categories&cllimit=max&redirects=1&titles='+encodeURIComponent(titles.join('|')),8000,1),bad=new Set();for(const p of Object.values(d?.query?.pages||{}))if((p.categories||[]).some(c=>isNonItemCategory(c.title)))bad.add(p.title);return titles.filter(t=>!bad.has(t))}catch{return titles}}
  function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
  function num(v){if(v===null||v===undefined||v==='')return null;if(typeof v==='number')return Number.isFinite(v)?v:null;let s=String(v).trim().replace(/\s/g,'').replace(/[^\d,.-]/g,'');if(!s)return null;const neg=s.startsWith('-');s=s.replace(/-/g,'');const c=(s.match(/,/g)||[]).length,d=(s.match(/\./g)||[]).length;if(c&&d){const last=Math.max(s.lastIndexOf(','),s.lastIndexOf('.'));const frac=s.length-last-1;s=frac<=2?s.slice(0,last).replace(/[.,]/g,'')+'.'+s.slice(last+1):s.replace(/[.,]/g,'')}else if(c){const p=s.split(',');s=p.length>2||p[1].length===3?p.join(''):p.join('.')}else if(d){const p=s.split('.');s=p.length>2||p[1].length===3?p.join(''):s}const n=Number((neg?'-':'')+s);return Number.isFinite(n)?n:null}
  function slug(n){return encodeURIComponent(String(n).trim().replace(/\s+/g,'_'))}
  function wiki(n){return F+'/wiki/'+slug(n)}
  function cleanNpc(n){return String(n??'').replace(/\u200b/g,'').replace(/\[\[|\]\]/g,'').replace(/\s+/g,' ').trim().replace(/\s*\d+$/,'')}
  function npcUrl(n){return wiki(cleanNpc(n))}
  function setStatus(text,kind=''){const el=document.getElementById('appStatus');if(el){el.textContent=text;el.className='status '+kind}}
  function saveCache(){try{localStorage.setItem(CACHE,JSON.stringify({ts:Date.now(),creatureMeta:[...creatureMeta.entries()]}))}catch{}}
  function loadCache(){try{['tibiaLootInfoV52','tibiaLootInfoV65'].forEach(k=>localStorage.removeItem(k));const x=JSON.parse(localStorage.getItem(CACHE)||'null');if(!x||Date.now()-x.ts>TTL)return;if(Array.isArray(x.creatureMeta))x.creatureMeta.forEach(([n,d])=>{if(n&&d)creatureMeta.set(n,d)});cacheFresh=creatureMeta.size>300}catch{}}
  const diag={};let active=0;const waiting=[];
  const slot=()=>new Promise(r=>{if(active<4){active++;r()}else waiting.push(r)});
  const release=()=>{const n=waiting.shift();if(n)n();else active--};
  function note(url,ok,err){try{diag[new URL(url).host]={ok,err:ok?'':String(err?.message||err)};renderDiag()}catch{}}
  function renderDiag(){const el=document.getElementById('diag');if(!el)return;el.innerHTML='<summary>Status źródeł danych</summary>'+Object.entries(diag).map(([h,v])=>'<div class="mini">'+(v.ok?'🟢 ':'🔴 ')+esc(h)+(v.ok?'':' — '+esc(v.err))+'</div>').join('')}
  async function apiJson(url,timeout=12000,tries=2){await slot();try{let last;for(let i=0;i<tries;i++){const ctrl=new AbortController(),t=setTimeout(()=>ctrl.abort(),timeout);try{const r=await fetch(url,{headers:{Accept:'application/json'},signal:ctrl.signal});if(r.status===429||r.status>=500){last=new Error('HTTP '+r.status);await new Promise(s=>setTimeout(s,700*(i+1)));continue}if(!r.ok)throw new Error('HTTP '+r.status);const j=await r.json();note(url,true);return j}catch(e){last=e;if(/^HTTP 4/.test(e.message||''))break}finally{clearTimeout(t)}}note(url,false,last);throw last||new Error('network')}finally{release()}}
  // TibiaData v5 jest głównym źródłem. v4 pozostaje awaryjnym fallbackiem,
  // ponieważ oba warianty nadal są publikowane i mają zgodne schematy dla używanych endpointów.
  async function tibiaJson(path,timeout=12000,tries=2){
    try{
      const data=await apiJson(API_BASE+'/'+API_VERSION+path,timeout,tries);
      apiVersionsUsed.set(path,API_VERSION);
      diag['TibiaData v5']={ok:true,err:''};renderDiag();
      return data;
    }catch(primaryError){
      // 4xx (np. 404 dla nieistniejącej rasy) to odpowiedź merytoryczna,
      // więc nie ponawiaj tego samego zapytania przez v4. Fallback ma sens dla awarii/5xx.
      if(/^HTTP 4\d\d/.test(String(primaryError?.message||primaryError)))throw primaryError;
      try{
        const data=await apiJson(API_BASE+'/'+API_FALLBACK_VERSION+path,timeout,1);
        apiVersionsUsed.set(path,API_FALLBACK_VERSION);
        diag['TibiaData v5']={ok:false,err:'Niedostępne ('+String(primaryError?.message||primaryError)+')'};
        diag['TibiaData v4 (fallback)']={ok:true,err:''};renderDiag();
        return data;
      }catch(fallbackError){
        diag['TibiaData v5']={ok:false,err:String(primaryError?.message||primaryError)};
        diag['TibiaData v4 (fallback)']={ok:false,err:String(fallbackError?.message||fallbackError)};renderDiag();
        throw fallbackError||primaryError;
      }
    }
  }
  async function loadCreatureCatalog(){
    if(await loadLocalCatalog())return true;
    if(cacheFresh){setStatus('Katalog mobów • '+creatureMeta.size+' (cache)','ok');return true}
    try{
      const d=await tibiaJson('/creatures',15000);
      const rows=Array.isArray(d?.creatures?.creature_list)?d.creatures.creature_list:[];
      const boosted=d?.creatures?.boosted;
      for(const x of [...rows,...(boosted?[boosted]:[])]){
        const raw=String(x?.name||'').trim(),race=String(x?.race||'').trim();
        if(!raw||!race)continue;
        const name=singularize(raw,race);
        creatureMeta.set(name,{race,imageUrl:validImg(x?.image_url)?x.image_url:'',plural:name!==raw?raw:''});
      }
      if(creatureMeta.size){
        rebuildCreatureCatalog();saveCache();
        if(document.activeElement?.id==='mobSearch')showCreatureSuggestions(document.getElementById('mobSearch').value);
        setStatus('TibiaData '+(apiVersionsUsed.get('/creatures')||API_VERSION)+' online • '+creatureCatalog.length+' mobów','ok');
        return true;
      }
    }catch{}
    return false;
  }
  function validImg(u){return typeof u==='string'&&/^(https?:\/\/|data\/)/i.test(u)&&!/tibiawiki\.com\.br/i.test(u)}
  const PH='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="4" y="4" width="24" height="24" rx="6" fill="#7a8694" fill-opacity=".25"/></svg>');
  const IMAGE_CACHE='tibiaLootInfoImagesV5',imageCache={},badUrls=new Set(),wikiTried=new Set(),imgQueue=new Set();let imgTimer=null,imgSaveT=null,lastPrice='';
  ['V1','V2','V3','V4'].forEach(v=>{try{localStorage.removeItem('tibiaLootInfoImages'+v)}catch{}});
  try{const x=JSON.parse(localStorage.getItem(IMAGE_CACHE)||'null');if(x&&Date.now()-x.ts<7*864e5&&x.map)Object.assign(imageCache,x.map)}catch{}
  function saveImageCache(){clearTimeout(imgSaveT);imgSaveT=setTimeout(()=>{try{localStorage.setItem(IMAGE_CACHE,JSON.stringify({ts:Date.now(),map:Object.fromEntries(Object.entries(imageCache).filter(([k,v])=>!String(v).startsWith(DATA)))}))}catch{}},600)}
  const imageKey=(t,n)=>t+':'+String(n).trim().toLowerCase();
  const splitImg=s=>{const [t,...r]=String(s||'').split('|');return[t,r.join('|')]};
  function imgTag(type,name,cls){const px=/suggestionThumb/.test(cls)?38:/itemSprite/.test(cls)?32:28,k=imageKey(type,name),known=imageCache[k],pre=type==='mob'?(state.creatures.get(name)?.imageUrl||creatureMeta.get(name)?.imageUrl):'';const src=validImg(known)&&!badUrls.has(known)?known:(validImg(pre)&&!badUrls.has(pre)?pre:PH);return'<img class="sprite '+cls+'" data-img="'+esc(type+'|'+name)+'" src="'+esc(src)+'" width="'+px+'" height="'+px+'" alt="" decoding="async" referrerpolicy="no-referrer" loading="lazy" onerror="__tibiaImgError(this)">'}
  function queueImage(type,name){const k=imageKey(type,name);if(wikiTried.has(k))return;wikiTried.add(k);imgQueue.add(type+'|'+name);clearTimeout(imgTimer);imgTimer=setTimeout(flushImages,80)}
  async function flushImages(){const batch=[...imgQueue];imgQueue.clear();for(let i=0;i<batch.length;i+=25){const part=batch.slice(i,i+25);const titles=part.flatMap(p=>{const n=splitImg(p)[1].trim().replace(/\s+/g,' ');return['gif','png'].map(e=>'File:'+n+'.'+e)});try{const d=await apiJson(F+'/api.php?action=query&format=json&origin=*&redirects=1&prop=imageinfo&iiprop=url&titles='+encodeURIComponent(titles.join('|')),12000);const norm=new Map((d?.query?.normalized||[]).map(x=>[x.from,x.to])),red=new Map((d?.query?.redirects||[]).map(x=>[x.from,x.to])),found={};for(const pg of Object.values(d?.query?.pages||{}))if(pg.imageinfo?.[0]?.url)found[pg.title]=pg.imageinfo[0].url;for(const p of part){const[t,n0]=splitImg(p),n=n0.trim().replace(/\s+/g,' ');let url='';for(const e of['gif','png']){let tt='File:'+n+'.'+e;tt=norm.get(tt)||tt;tt=red.get(tt)||tt;if(found[tt]){url=found[tt];break}}imageCache[imageKey(t,n)]=url}}catch{part.forEach(p=>{const[t,n]=splitImg(p);wikiTried.delete(imageKey(t,n))})}}saveImageCache();applyImages()}
  function applyImages(){document.querySelectorAll('img[data-img]').forEach(el=>{const[t,n]=splitImg(el.dataset.img),u=imageCache[imageKey(t,n)];if(validImg(u)&&!badUrls.has(u)&&el.getAttribute('src')!==u)el.src=u})}
  function hydrateImages(){document.querySelectorAll('img[data-img]').forEach(el=>{const[t,n]=splitImg(el.dataset.img),src=el.getAttribute('src');if(imageCache[imageKey(t,n)]===undefined&&!(t==='mob'&&validImg(src)))queueImage(t,n)});applyImages()}
  function __tibiaImgError(el){const u=el.getAttribute('src');if(!u||u===PH)return;badUrls.add(u);const[t,n]=splitImg(el.dataset.img);el.src=PH;if(n){const k=imageKey(t,n);if(imageCache[k]===u)delete imageCache[k];queueImage(t,n)}}
  window.__tibiaImgError=__tibiaImgError;
  let hyT=null;new MutationObserver(()=>{clearTimeout(hyT);hyT=setTimeout(hydrateImages,60)}).observe(document.body,{childList:true,subtree:true});
  const ITEM_KEY='tibiaLootInfoItemsV66',itemStore={},itemJobs=new Map();let itemSaveT=null;
  try{
    const legacy=JSON.parse(localStorage.getItem('tibiaLootInfoItemsV65')||'{}');
    const current=JSON.parse(localStorage.getItem(ITEM_KEY)||'{}');
    // Zachowaj stare poprawne wpisy, ale odrzuć stare puste wyniki, które blokowały ponowne sprawdzenie NPC.
    for(const[k,v]of Object.entries(legacy))if(Date.now()-v.ts<7*864e5&&v.sellers?.length)itemStore[k]=v;
    for(const[k,v]of Object.entries(current))if(Date.now()-v.ts<7*864e5&&(v.sellers?.length||Date.now()-v.ts<60*60*1000))itemStore[k]=v;
  }catch{}
  function saveItems(){clearTimeout(itemSaveT);itemSaveT=setTimeout(()=>{try{localStorage.setItem(ITEM_KEY,JSON.stringify(itemStore))}catch{}},800)}
  function normalizeV4Loot(row){
    if(typeof row==='string'){
      const item=row.trim();
      return item&&!/^!?(Empty)$/i.test(item)?{item,expected:null}:null;
    }
    if(!row||typeof row!=='object')return null;
    const item=String(row.name??row.item??row.item_name??row.itemName??'').trim();
    return item&&!/^!?(Empty)$/i.test(item)?{item,expected:null}:null;
  }
  const raceCandidates=name=>{const n=String(name).trim(),low=n.toLowerCase();return[...new Set([creatureMeta.get(n)?.race,low.replace(/[^a-z0-9]/g,''),low.replace(/\s+/g,'_'),low.replace(/\s+/g,'-')].filter(Boolean))]};
  async function fetchCreature(name){let last;for(const race of raceCandidates(name)){try{const d=await tibiaJson('/creature/'+encodeURIComponent(race),12000,1);const c=d?.creature||d;const loot=(Array.isArray(c?.loot_list)?c.loot_list:[]).map(normalizeV4Loot).filter(Boolean);if(!loot.length){last=new Error('Brak loot_list');continue}const meta=creatureMeta.get(name);return{name:c?.name||name,race:c?.race||race,source:'TibiaData '+(apiVersionsUsed.get('/creature/'+encodeURIComponent(race))||API_VERSION),imageUrl:validImg(c?.image_url)?c.image_url:(validImg(meta?.imageUrl)?meta.imageUrl:''),loot}}catch(e){last=e}}throw last||new Error('Nie znaleziono moba')}
  async function wikiLoot(name){const d=await apiJson(F+'/api.php?action=parse&prop=wikitext&format=json&origin=*&redirects=1&page='+slug(name),12000,1);const wt=d?.parse?.wikitext?.['*']||'',out=[],RAR=/^(always|common|uncommon|semi-?rare|rare|very rare)$/i;for(const m of wt.matchAll(/\{\{\s*Loot Item\s*\|([^{}]*)\}\}/gi)){const parts=m[1].split('|').map(s=>s.trim()).filter(Boolean);const item=parts.find(p=>!/^[\d\s.,+\-–x*]+$/.test(p)&&!RAR.test(p)&&!/=/.test(p));if(item)out.push({item:item.replace(/\[\[|\]\]/g,''),expected:null})}return out}
  const CR_KEY='tibiaLootInfoCreaturesV66',creatureStore={};let crT=null;
  try{const x=JSON.parse(localStorage.getItem(CR_KEY)||'{}');for(const[k,v]of Object.entries(x))if(Date.now()-v.ts<3*864e5)creatureStore[k]=v}catch{}
  function saveCreatures(){clearTimeout(crT);crT=setTimeout(()=>{try{Object.keys(creatureStore).sort((a,b)=>creatureStore[b].ts-creatureStore[a].ts).slice(60).forEach(k=>delete creatureStore[k]);localStorage.setItem(CR_KEY,JSON.stringify(creatureStore))}catch{}},500)}
  async function getCreature(name){if(state.creatures.has(name))return state.creatures.get(name);const lc=await localCreature(name);if(lc){state.creatures.set(name,lc);return lc}const hit=creatureStore[name];if(hit){const d={...hit.d,loot:hit.d.loot.map(item=>({item,expected:null}))};state.creatures.set(name,d);return d}let d=null,err=null,wl=[];[d,wl]=await Promise.all([fetchCreature(name).catch(e=>{err=e;return null}),wikiLoot(name).catch(()=>[])]);if(!d&&!wl.length)throw err||new Error('Brak danych');d=d||{name,race:null,source:'TibiaWiki',imageUrl:'',loot:[]};const seen=new Set(d.loot.map(l=>l.item.toLowerCase()));let added=0;for(const l of wl)if(!seen.has(l.item.toLowerCase())){seen.add(l.item.toLowerCase());d.loot.push(l);added++}if(added&&/^TibiaData v[45]$/.test(d.source))d.source='TibiaData API + TibiaWiki';state.creatures.set(name,d);if(/^TibiaData/.test(d.source)){creatureStore[name]={ts:Date.now(),d:{name:d.name,race:d.race,source:d.source,imageUrl:d.imageUrl,loot:d.loot.map(l=>l.item)}};saveCreatures()}return d}
  function sellerRowsFromObject(d){const out=[];const seen=new WeakSet();const add=(x)=>{if(x==null)return;if(Array.isArray(x)){x.forEach(add);return}if(typeof x==='string'){x.split(',').map(s=>cleanNpc(s.replace(/:.*$/,''))).filter(Boolean).forEach(n=>out.push({name:n,city:null,price:null}));return}if(typeof x!=='object')return;const name=cleanNpc(x.name??x.npc??x.npcName??x.npc_title??x.npcTitle??'');if(name)out.push({name,city:String(x.city??x.location??x.town??x.npc_city??'')||null,price:num(x.price??x.sellPrice??x.value??x.npcValue??x.value_sell)});};const walk=(x,d=0)=>{if(!x||typeof x!=='object'||d>6||seen.has(x))return;seen.add(x);if(Array.isArray(x)){x.forEach(v=>walk(v,d+1));return}for(const [k,v] of Object.entries(x)){if(/sell|buyer|seller|offer/i.test(k))add(v);if(v&&typeof v==='object')walk(v,d+1)}};walk(d);return out}
async function fandomItemData(name){
    const d=await apiJson(F+'/api.php?action=parse&origin=*&format=json&prop=text&redirects=1&disableeditsection=1&disablelimitreport=1&disabletoc=1&page='+slug(name),15000);
    const html=d?.parse?.text?.['*']||d?.parse?.text||'';if(!html)return null;
    const doc=new DOMParser().parseFromString(html,'text/html'),T=x=>(x?.textContent||'').replace(/\s+/g,' ').trim(),found=[];let head='';
    for(const el of doc.querySelectorAll('h2,h3,h4,table')){
      if(el.tagName!=='TABLE'){head=T(el);continue}
      const hr=[...(el.querySelector('thead tr')||el.querySelector('tr'))?.children||[]].map(x=>T(x).toLowerCase());
      const ni=hr.findIndex(x=>/npc|seller|buyer|bought by|sold to/.test(x)),pi=hr.findIndex(x=>/price|value|gold|\bgp\b/.test(x)),ci=hr.findIndex(x=>/location|city|town/.test(x));
      if(ni<0||pi<0)continue;
      const ctx=(T(el.querySelector('caption'))+' '+head).replace(/\s+/g,' ');
      // TibiaWiki opisuje tę samą transakcję jako „Sell To” albo „Bought By”.
      // Z kolei „Buy From” / „Sold By” oznacza NPC sprzedającego item graczowi.
      const kind=/\b(?:sell\s+to|sold\s+to|bought\s+by|buys?\s+from\s+players)\b/i.test(ctx)?'sell':
        /\b(?:buy\s+from|sold\s+by|bought\s+from)\b/i.test(ctx)?'buy':
        /\bsell\b/i.test(ctx)?'sell':/\bbuy\b/i.test(ctx)?'buy':'?';
      for(const tr of el.querySelectorAll('tr')){
        const c=[...tr.children];if(!c.length||c.every(x=>x.tagName==='TH'))continue;
        const tc=c.map(T),link=c[ni]?.querySelector('a[href],a[title]');let n=cleanNpc(link?.getAttribute('title')||'');
        if(!n&&link){const m=(link.getAttribute('href')||'').match(/\/wiki\/([^?#]+)/i);if(m)n=cleanNpc(decodeURIComponent(m[1]).replace(/_/g,' '))}
        if(!n)n=cleanNpc(tc[ni]||'');
        if(n&&!/^(npc|seller|buyer|bought by|sold to)$/i.test(n))found.push({kind,name:n,city:ci>=0?tc[ci]||null:null,price:num(tc[pi])});
      }
    }
    const pick=found.some(x=>x.kind==='sell')?found.filter(x=>x.kind==='sell'):found.filter(x=>x.kind!=='buy');
    return{sellers:pick.map(({name,city,price})=>({name,city,price,url:npcUrl(name)})),imageUrl:''};
  }
function mergeSellers(a,b){const m=new Map();for(const s of[...a,...b]){if(!s?.name)continue;const n=cleanNpc(s.name),k=n.toLowerCase(),o=m.get(k);m.set(k,{name:n,city:s.city||o?.city||null,price:s.price??o?.price??null})}return[...m.values()]}
function finishItem(d){const ps=d.sellers.map(s=>s.price).filter(p=>p!=null);d.sellPrice=ps.length?Math.max(...ps):null;return d}
function getItem(name){
  const cur=state.items.get(name);
  if(cur?._full)return Promise.resolve(cur);
  if(itemJobs.has(name))return itemJobs.get(name);
  const job=(async()=>{
    await loadLocalItems();
    const loc=LOCAL.items?.get(name),localSellers=loc?.sellers||[];
    // Pusta lista z lokalnego pliku nie oznacza, że item nie ma kupca — sprawdź wiki.
    if(localSellers.some(s=>s.price!=null)){
      const d=finishItem({name,sellers:mergeSellers(localSellers,[]),imageUrl:loc?.img||''});
      d._full=true;state.items.set(name,d);itemJobs.delete(name);return d;
    }
    const cached=itemStore[name];
    const d=state.items.get(name)||finishItem({name,sellers:mergeSellers(localSellers,cached?.sellers||[]),imageUrl:loc?.img||''});
    state.items.set(name,d);
    // Dodatnie cache zachowujemy przez tydzień; puste wyniki tylko przez godzinę.
    if(cached&&(cached.sellers?.length||Date.now()-cached.ts<60*60*1000)){
      d._full=true;itemJobs.delete(name);return d;
    }
    try{const fd=await fandomItemData(name);if(fd){d.sellers=mergeSellers(d.sellers,fd.sellers);finishItem(d);itemStore[name]={ts:Date.now(),sellers:d.sellers};saveItems()}}catch{}
    d._full=true;itemJobs.delete(name);return d;
  })();
  itemJobs.set(name,job);return job}
let remoteItems=[],remoteT=null;
  function renderStashItemOptions(){
    const el=document.getElementById('stashItems');if(!el)return;
    const names=[...new Set([...(LOCAL.items?.keys()||[]),...itemCatalog,...remoteItems])].filter(n=>!junkItem(n)&&!nonItem(n)).sort((a,b)=>a.localeCompare(b));
    el.innerHTML=names.map(n=>'<option value="'+esc(n)+'">').join('');
  }
  async function searchRemoteItems(query){
    const s=String(query||'').trim();if(s.length<2)return[];
    try{
      // Srwhat=title przeszukuje tytuły niezależnie od tego, czy fraza
      // występuje na początku, w środku, czy na końcu nazwy itemu.
      const url=F+'/api.php?action=query&list=search&format=json&origin=*&srnamespace=0&srwhat=title&srlimit=100&srsearch='+encodeURIComponent(s);
      const d=await apiJson(url,8000,1);
      let titles=(d?.query?.search||[]).map(x=>String(x?.title||'').trim()).filter(Boolean);
      let found=await dropNonItems([...new Set(titles)].filter(x=>!nonItem(x)));
      if(!found.length){
        const od=await apiJson(F+'/api.php?action=opensearch&format=json&origin=*&namespace=0&limit=30&search='+encodeURIComponent(s),8000,1);
        found=await dropNonItems((od?.[1]||[]).filter(x=>x&&!nonItem(x)));
      }
      if(found.length){
        const before=remoteItems.length;
        remoteItems=[...new Set([...remoteItems,...found])].slice(-1200);
        if(remoteItems.length!==before){
          // Zdalnie znalezione itemy mają być dostępne również w ręcznym wyborze
          // Stasha i przy budowaniu biblioteki ikon dla kolejnych screenów.
          if(typeof STASH!=='undefined')resetEngine();
          renderStashItemOptions();
        }
      }
      return found;
    }catch{return[]}
  }
async function canonItem(name){const n=String(name).trim(),hit=[...itemCatalog,...remoteItems].find(x=>x.toLowerCase()===n.toLowerCase());if(hit)return hit;try{const d=await apiJson(F+'/api.php?action=opensearch&format=json&origin=*&namespace=0&limit=8&search='+encodeURIComponent(n),8000,1);const t=(d?.[1]||[]).find(x=>String(x).toLowerCase()===n.toLowerCase());if(t)return t}catch{}return n}
  function fuzzy(q,n){q=q.toLowerCase().trim();n=n.toLowerCase();if(n===q)return 1000;if(n.startsWith(q))return 900-q.length;const parts=q.split(/\s+/).filter(Boolean);let score=0;for(const p of parts){const i=n.indexOf(p);if(i<0)return-1;score+=200-p.length-i*.15}return score}
  function fuzzyAny(q,n,type){const q2=q.replace(/(\w{3,})s\b/gi,'$1'),alt=type==='mob'?creatureMeta.get(n)?.plural:'';return Math.max(fuzzy(q,n),q2!==q?fuzzy(q2,n):-1,alt?fuzzy(q,alt):-1)}
  function suggestions(q,catalog,type){const base=catalog.map(n=>({n,s:fuzzyAny(q,n,type)})).filter(x=>x.s>=0).sort((a,b)=>b.s-a.s).slice(0,14);const al=[];for(const [k,v] of Object.entries(aliases))if(q.toLowerCase().includes(k))v.forEach(n=>{if(!base.some(x=>x.n===n))al.push({n,s:850})});for(const x of al)base.push(x);if(!base.length&&q.length>=3)base.push({n:q,s:50,custom:true});return base.slice(0,16)}
  function showSuggestions(inputId,boxId,catalog,type){const q=document.getElementById(inputId)?.value.trim()||'',box=document.getElementById(boxId);if(!box)return;if(!q){box.style.display='none';return}const a=suggestions(q,catalog,type);box.innerHTML=a.map(x=>'<div class="suggestion" data-suggest="'+encodeURIComponent(x.n)+'" data-custom="'+(x.custom?'1':'0')+'">'+imgTag(type,x.n,'suggestionThumb')+'<div><b>'+esc(x.n)+'</b><div class="mini">'+(x.custom?'spróbuj jako pełną nazwę':type==='item'?'sprawdź cenę NPC':'dodaj do listy')+'</div></div></div>').join('');box.style.display=a.length?'block':'none';box.firstElementChild?.classList.add('active');box.querySelectorAll('[data-suggest]').forEach(b=>b.addEventListener('click',()=>{const n=decodeURIComponent(b.dataset.suggest);box.style.display='none';document.getElementById(inputId).value='';type==='mob'?addMob(n):showPrice(n)}))}
  function showCreatureSuggestions(q){showSuggestions('mobSearch','mobSuggestions',creatureCatalog,'mob')}
  function showItemSuggestions(q){
    const cat=()=>[...new Set([...itemCatalog,...remoteItems])].filter(x=>!nonItem(x));
    showSuggestions('itemSearch','itemSuggestions',cat(),'item');
    clearTimeout(remoteT);
    const s=String(q||'').trim();if(s.length<2)return;
    remoteT=setTimeout(async()=>{
      const found=await searchRemoteItems(s);
      if(found.length&&document.getElementById('itemSearch').value.trim()===s)
        showSuggestions('itemSearch','itemSuggestions',cat(),'item');
    },250);
  }
  function mobCard(m,i){return'<span class="modernMobChip">'+imgTag('mob',m.name,'')+'<span class="chipName">'+esc(m.name)+'</span>'+(m.loading?'<span class="mini">…</span>':m.error?'<span class="mini bad" title="'+esc(m.error)+'">!</span>':'')+'<button data-remove-mob="'+i+'" title="Usuń">×</button></span>'}
  function renderMobs(){const el=document.getElementById('selectedMobs');if(!el)return;el.innerHTML=state.mobs.length?state.mobs.map(mobCard).join(''):'<div class="modernEmpty">Dodaj potwora wyszukiwarką powyżej.</div>';el.querySelectorAll('[data-remove-mob]').forEach(b=>b.addEventListener('click',()=>{state.mobs.splice(+b.dataset.removeMob,1);renderAll()}))}
  function lootRows(){const map=new Map();for(const m of state.mobs){const d=state.creatures.get(m.name);if(!d||m.error)continue;for(const l of d.loot||[]){if(junkItem(l.item))continue;if(!map.has(l.item))map.set(l.item,{item:l.item,mobs:[],expected:0});const r=map.get(l.item);if(!r.mobs.includes(m.name))r.mobs.push(m.name);if(l.expected!==null&&l.expected!==undefined)r.expected+=l.expected}}return[...map.values()]}
  function renderLoot(){updateMeta();const out=document.getElementById('lootView');if(!out)return;const q=state.filter.toLowerCase();let rows=lootRows().filter(r=>(r.item+' '+r.mobs.join(' ')).toLowerCase().includes(q));rows.sort((a,b)=>state.sort==='nameAsc'?a.item.localeCompare(b.item):state.sort==='nameDesc'?b.item.localeCompare(a.item):0);if(state.sort==='priceAsc'||state.sort==='priceDesc')rows.sort((a,b)=>{const pa=state.items.get(a.item)?.sellPrice??-1,pb=state.items.get(b.item)?.sellPrice??-1;return state.sort==='priceAsc'?pa-pb:pb-pa});if(!rows.length){out.innerHTML='<div class="modernEmpty">'+(state.mobs.length?'Brak wyników.':'Dodaj potwora, aby zobaczyć loot.')+'</div>';return}out.innerHTML='<div class="tableWrap"><table class="modernTable"><thead><tr><th>Item</th><th>Moby</th><th>Sell To</th><th class="num">Cena</th></tr></thead><tbody>'+rows.map(r=>{const d=state.items.get(r.item),sellers=(d?.sellers||[]).filter(s=>!state.city||!s.city||s.city===state.city).sort((a,b)=>(b.price??-1)-(a.price??-1));let sell='—';if(sellers.length===1)sell='<a class="sourceLink" href="'+npcUrl(sellers[0].name)+'" target="_blank" rel="noopener noreferrer">'+esc(sellers[0].name)+'</a>'+(sellers[0].city?' <span class="mini">('+esc(sellers[0].city)+')</span>':'');else if(sellers.length){const shown=state.npcMode==='compact'?sellers.slice(0,3):sellers;sell='<details class="itemDetails"><summary>'+sellers.length+' NPC</summary><div class="itemDetailBox">'+shown.map(s=>'<div class="sellerLine"><a class="sourceLink" href="'+npcUrl(s.name)+'" target="_blank" rel="noopener noreferrer">'+esc(s.name)+'</a>'+(s.city?' <span class="city">'+esc(s.city)+'</span>':'')+(s.price!=null?' <b>'+nf.format(s.price)+' gp</b>':'')+'</div>').join('')+(state.npcMode==='compact'&&sellers.length>3?'<div class="mini">+ '+(sellers.length-3)+' kolejnych</div>':'')+'</div></details>'}const price=d?.sellPrice;return'<tr><td><a class="itemLink" href="'+wiki(r.item)+'" target="_blank" rel="noopener noreferrer">'+imgTag('item',r.item,'itemSprite')+'<span><span class="item">'+esc(r.item)+'</span></span></a></td><td>'+r.mobs.map(x=>'<span class="pill">'+esc(x)+'</span>').join(' ')+'</td><td>'+sell+'</td><td class="num price">'+(price==null?'—':nf.format(price)+' gp')+'</td></tr>'}).join('')+'</tbody></table></div>'}
  function renderNpc(){const out=document.getElementById('npcView');if(!out)return;const groups=new Map();for(const r of lootRows()){const d=state.items.get(r.item);for(const s of d?.sellers||[]){if(state.city&&s.city&&s.city!==state.city)continue;const k=s.name+'|'+(s.city||'');if(!groups.has(k))groups.set(k,{name:s.name,city:s.city,items:[]});groups.get(k).items.push({item:r.item,price:s.price})}}const a=[...groups.values()].sort((x,y)=>x.name.localeCompare(y.name));out.innerHTML=a.length?'<div class="npcGrid">'+a.map(g=>'<div class="npc"><div class="npcTop"><div><div class="npcName"><a class="sourceLink" href="'+npcUrl(g.name)+'" target="_blank" rel="noopener noreferrer">'+esc(g.name)+'</a></div><div class="npcMeta">'+esc(g.city||'miasto nieznane')+'</div></div></div><div class="pills" style="margin-top:9px">'+g.items.map(x=>'<span class="pill">'+esc(x.item)+(x.price!=null?' • '+nf.format(x.price)+' gp':'')+'</span>').join('')+'</div></div>').join('')+'</div>':'<div class="modernEmpty">Brak zmapowanych NPC dla wybranych itemów.</div>'}
  function renderMobsTab(){const out=document.getElementById('mobsView');if(!out)return;out.innerHTML=state.mobs.length?'<div class="stack">'+state.mobs.map(m=>'<div class="npc"><div class="npcTop"><div><div class="npcName"><a class="sourceLink" href="'+wiki(m.name)+'" target="_blank" rel="noopener noreferrer">'+esc(m.name)+'</a></div><div class="npcMeta">'+(m.loading?'ładowanie…':m.error?esc(m.error):esc(state.creatures.get(m.name)?.source||'dane'))+'</div></div><span class="sourceTag">'+(m.error?'Błąd':m.loading?'Ładowanie':'OK')+'</span></div></div>').join('')+'</div>':'<div class="modernEmpty">Brak wybranych mobów.</div>'}
  function creaturePills(values){return Array.isArray(values)&&values.length?'<div class="toolPills">'+values.map(v=>'<span class="toolPill">'+esc(v)+'</span>').join('')+'</div>':'<span class="mini">Brak danych</span>'}
  const CREATURE_ELEMENTS=['physical','earth','fire','death','energy','holy','ice','drown','life drain','healing'];
  const CREATURE_ELEMENT_LABELS={physical:'Fizyczne',earth:'Ziemia',fire:'Ogień',death:'Śmierć',energy:'Energia',holy:'Świętość',ice:'Lód',drown:'Utonięcie','life drain':'Wysysanie życia',healing:'Leczenie'};
  function wikiCellText(el){
    if(!el)return'';
    const text=String(el.textContent||'').replace(/\s+/g,' ').trim();
    const labels=[...el.querySelectorAll('img[alt],img[title]')].flatMap(x=>[x.getAttribute('alt'),x.getAttribute('title')]).filter(Boolean);
    const links=[...el.querySelectorAll('a[title]')].map(x=>x.getAttribute('title')).filter(Boolean);
    return [...new Set([text,...labels,...links].map(x=>String(x).replace(/\s+/g,' ').trim()).filter(Boolean))].join(' ').trim();
  }
  function creatureElementFromText(text){
    const t=String(text||'').toLowerCase().replace(/[_-]/g,' ');
    return CREATURE_ELEMENTS.find(k=>new RegExp('(^|[^a-z])'+k.replace(' ','\\s+')+'([^a-z]|$)','i').test(t))||null;
  }
  async function fandomCreatureCombatData(name){
    try{
      const url=F+'/api.php?action=parse&origin=*&format=json&prop=text&redirects=1&disableeditsection=1&disablelimitreport=1&disabletoc=1&page='+slug(name);
      const d=await apiJson(url,16000,1),html=d?.parse?.text?.['*']||d?.parse?.text||'';
      if(!html)return null;
      const doc=new DOMParser().parseFromString(html,'text/html'),resistances=new Map(),attacks=[],seenAttacks=new Set();
      let heading='';
      const tables=[...doc.querySelectorAll('h2,h3,h4,table')];
      for(const el of tables){
        if(el.tagName!=='TABLE'){heading=wikiCellText(el).toLowerCase();continue}
        const trs=[...el.querySelectorAll('tr')];if(!trs.length)continue;
        const first=[...trs[0].children],headers=first.map(x=>wikiCellText(x).toLowerCase());
        const abilityIndex=headers.findIndex(x=>/ability|attack/.test(x));
        const damageIndex=headers.findIndex(x=>/damage|range/.test(x));
        const elementIndex=headers.findIndex(x=>/element|type/.test(x));
        const areaIndex=headers.findIndex(x=>/area|range of effect/.test(x));
        const attackSection=/abilit|attack/.test(heading);
        if(abilityIndex>=0||(attackSection&&trs.length>1&&first.length>=2)){
          const ai=abilityIndex>=0?abilityIndex:0,di=damageIndex>=0?damageIndex:1,ei=elementIndex>=0?elementIndex:2,ri=areaIndex>=0?areaIndex:3;
          for(const tr of trs){
            const cells=[...tr.children];if(!cells.length||cells.every(c=>c.tagName==='TH'))continue;
            const value=i=>i>=0&&cells[i]?wikiCellText(cells[i]):'';
            const ability=value(ai);
            if(!ability||/^(ability|attack)$/i.test(ability))continue;
            const row={ability,damage:value(di),element:value(ei),area:value(ri)};
            const key=[row.ability,row.damage,row.element,row.area].join('|').toLowerCase();
            if(!seenAttacks.has(key)){seenAttacks.add(key);attacks.push(row)}
          }
        }
        if(/damage taken|resistan|weakness|element/.test(heading)){
          for(const tr of trs){
            const cells=[...tr.children];if(cells.length<2)continue;
            const all=cells.map(wikiCellText).join(' '),element=creatureElementFromText(all),percent=all.match(/(\d+(?:[.,]\d+)?)\s*%/);
            if(!element||!percent)continue;
            const value=Number(percent[1].replace(',','.'));
            if(Number.isFinite(value))resistances.set(element,value);
          }
        }
      }
      // Some wiki layouts place the element icons and percentages in a section list rather than a table.
      if(!resistances.size){
        const heads=[...doc.querySelectorAll('h2,h3,h4')];
        for(const h of heads){
          if(!/damage taken|resistan|weakness/i.test(wikiCellText(h)))continue;
          let node=h.nextElementSibling,section='';
          while(node&&!/^H[2-4]$/.test(node.tagName)){section+=' '+wikiCellText(node);node=node.nextElementSibling}
          for(const element of CREATURE_ELEMENTS){
            const re=new RegExp(element.replace(' ','\\s+')+'[\\s\\S]{0,50}?(\\d+(?:[.,]\\d+)?)\\s*%','i'),m=section.match(re);
            if(m){const value=Number(m[1].replace(',','.'));if(Number.isFinite(value))resistances.set(element,value)}
          }
        }
      }
      const fields={};
      try {
        const raw=await apiJson(F+'/api.php?action=parse&prop=wikitext&format=json&origin=*&redirects=1&page='+slug(name),12000,1);
        const wt=raw?.parse?.wikitext?.['*']||'';
        const params=new Map();
        for(const m of wt.matchAll(/^\s*\|\s*([\w ]+)\s*=\s*([^\n]*)/gm))params.set(m[1].trim().toLowerCase().replace(/\s/g,''),m[2].trim());
        for(const [key,aliases] of Object.entries({armor:['armor','armour'],mitigation:['mitigation'],speed:['speed'],maxdamage:['maxdmg','maxdamage'],kills:['bestiarykills','kills'],charm:['charm points','charmpoints','bestiarycharmpoints']})){
          for(const a of aliases){const v=params.get(a.replace(/\s/g,''));if(v&&/^[\d.,%+\s-]+$/.test(v)){fields[key]=v;break}}
        }
        for(const element of CREATURE_ELEMENTS){
          for(const key of [element,element+'dmg',element+'damage',element+'taken']){
            const v=params.get(key.replace(/\s/g,''));if(v&&/^\d+(?:[.,]\d+)?%?$/.test(v)){resistances.set(element,Number(v.replace('%','').replace(',','.')));break}
          }
        }
        if(!attacks.length){const v=params.get('abilities');if(v){const plain=v.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g,'$2').replace(/\[\[|\]\]/g,'').replace(/<br\s*\/?\s*>/gi,';');for(const part of plain.split(';'))if(part.trim()&&!part.includes('{{'))attacks.push({ability:part.trim(),damage:'',element:'',area:''})}}
      }catch(e){console.warn('Creature wikitext unavailable',e)}
      return {fields,resistances:[...resistances.entries()].map(([element,damageTaken])=>({element,damageTaken})),attacks,source:'TibiaWiki'};
    }catch{return null}
  }
  function elementIcon(element){
    const icons={physical:'⚔️',earth:'🌿',fire:'🔥',death:'💀',energy:'⚡',holy:'☀️',ice:'❄️',drown:'💧','life drain':'🩸',healing:'✚'};
    return '<span class="damageIcon" aria-hidden="true">'+(icons[String(element).toLowerCase()]||'•')+'</span>';
  }
  function renderCreatureResistances(rows){
    return '<div class="elementGrid">'+CREATURE_ELEMENTS.map(element=>{
      const row=(rows||[]).find(r=>r.element===element),v=row?.damageTaken==null?null:Number(row.damageTaken);
      const cls=v==null||!Number.isFinite(v)?'unknown':element==='healing'?'neutral':v<100?'resistant':v>100?'weak':'neutral';
      return '<div class="elementTile '+cls+'"><span>'+elementIcon(element)+esc(CREATURE_ELEMENT_LABELS[element]||element)+'</span><strong>'+(v==null||!Number.isFinite(v)?'—':esc(String(v))+'%')+'</strong></div>';
    }).join('')+'</div><div class="mini">Przyjmowane obrażenia: 100% = neutralnie, poniżej 100% = odporność, powyżej 100% = podatność.</div>';
  }
  function renderCreatureAttacks(rows){
    if(!Array.isArray(rows)||!rows.length)return '<div class="mini">TibiaWiki nie udostępniła tabeli ataków dla tego stworzenia.</div>';
    return '<div class="creatureCombatWrap"><table class="creatureCombatTable"><thead><tr><th>Atak / zdolność</th><th>Obrażenia</th><th>Typ</th><th>Obszar / efekt</th></tr></thead><tbody>'+rows.map(r=>'<tr><td><b>'+esc(r.ability)+'</b></td><td>'+esc(r.damage||'—')+'</td><td>'+elementIcon(r.element)+esc(r.element||'—')+'</td><td>'+esc([r.area,r.condition].filter(Boolean).join(' • ')||'—')+'</td></tr>').join('')+'</tbody></table></div>';
  }
  function renderCreatureDetails(){
    const out=document.getElementById('creatureDetailsMain');if(!out)return;
    if(!state.mobs.length){out.innerHTML='<div class="modernEmpty">Najpierw dodaj potwory w zakładce „Loot z mobów”. Tutaj pojawią się ich statystyki i odporności.</div>';return}
    out.innerHTML='<div class="creatureDetailGrid">'+state.mobs.map(m=>{
      const entry=state.creatureDetails.get(m.name);
      if(m.loading)return '<div class="creatureDetailCard"><b>'+esc(m.name)+'</b><div class="mini">Najpierw pobieram dane potwora…</div></div>';
      if(m.error)return '<div class="creatureDetailCard"><b>'+esc(m.name)+'</b><div class="status bad">'+esc(m.error)+'</div></div>';
      if(!entry)return '<div class="creatureDetailCard"><b>'+esc(m.name)+'</b><div class="mini">Dane szczegółowe nie zostały jeszcze pobrane.</div></div>';
      if(entry.status==='loading')return '<div class="creatureDetailCard"><b>'+esc(m.name)+'</b><div class="mini">Pobieram szczegóły z TibiaData…</div></div>';
      if(entry.status==='error')return '<div class="creatureDetailCard"><b>'+esc(m.name)+'</b><div class="status warn">Nie udało się pobrać szczegółów: '+esc(entry.error||'błąd API')+'</div></div>';
      const c=entry.data||{},combat=entry.wiki||{},stats=[['HP',c.hitpoints],['Experience',c.experience_points],...Object.entries({bestiaryclass:'Bestiary',level:'Trudność',occurrence:'Występowanie',bosstiaryclass:'Bosstiary',attacktype:'Styl ataku',runsat:'Ucieka przy HP',walksthrough:'Przechodzi przez',walksaround:'Omija',paraimmune:'Odporność na paraliż (Wiki)',pushable:'Można przesunąć',pushobjects:'Przesuwa obiekty',illusionable:'Illusion',armor:'Armor',mitigation:'Mitigation',speed:'Speed',maxdamage:'Max DMG (szac.)',kills:'Bestiary kills',charm:'Charm Points'}).map(([k,label])=>[label,combat.fields?.[k]])];
      if(typeof c.be_paralysed==='boolean'&&combat.fields?.paraimmune?.toLowerCase()===(c.be_paralysed?'yes':'no')){
        stats.push(['Paraliż','Rozbieżność Wiki / TibiaData']);
      }
      if(c.apiExp!=null)stats.push(['EXP wg TibiaData (różnica)',c.apiExp]);
      for(const row of stats)if(['HP','Experience','Armor','Mitigation','Charm Points','Bestiary kills','Odporność na paraliż (Wiki)'].includes(row[0]))row[1]??='Brak danych';
      if(c.be_summoned===true&&Number(c.summoned_mana)>0)stats.push(['Mana summon',c.summoned_mana]);
      if(c.be_convinced===true&&Number(c.convinced_mana)>0)stats.push(['Mana convince',c.convinced_mana]);
      const abilities=[['Summon',c.be_summoned],['Convince',c.be_convinced],['Można sparaliżować (TibiaData)',c.be_paralysed],['Widzenie niewidzialnych',c.see_invisible??({yes:true,no:false})[combat.fields?.senseinvis?.toLowerCase()]],['Lootable',c.is_lootable]];
      const abilityHtml=abilities.filter(x=>typeof x[1]==='boolean').map(x=>'<span class="toolPill">'+esc(x[0])+': '+(x[1]?'tak':'nie')+'</span>').join('');
      const fallbackCombat=[['Całkowita odporność',c.immune],['Odporność na',c.strong],['Podatność na',c.weakness],['Leczy się od',c.healed]].filter(x=>Array.isArray(x[1])&&x[1].length).map(x=>'<div class="creaturePillGroup"><b>'+esc(x[0])+'</b>'+creaturePills(x[1])+'</div>').join('');
      const resistanceHtml=renderCreatureResistances(combat.resistances);
      const attackHtml=renderCreatureAttacks(combat.attacks);
      const combatNote=(!resistanceHtml||!combat.attacks?.length)?'<div class="creatureDataNote">Brak potwierdzonych danych dla części pól.</div>':'';
      return '<div class="creatureDetailCard"><div class="creatureDetailHead">'+(validImg(c.image_url)?'<img src="'+esc(c.image_url)+'" alt="">':'')+'<div><div class="creatureDetailName">'+esc(c.name||m.name)+'</div><div class="creatureDetailMeta">'+esc(c.race||'')+' • '+esc(entry.version||API_VERSION)+'</div></div></div><div class="creatureStatGrid">'+stats.filter(x=>['HP','Experience','Armor','Mitigation','Speed','Bestiary kills','Charm Points','Max DMG (szac.)'].includes(x[0])).filter(x=>x[1]!==undefined&&x[1]!==null&&x[1]!=='' ).map(x=>'<div class="creatureStat"><b>'+esc(typeof x[1]==='number'?nf.format(x[1]):String(x[1]))+'</b><span>'+esc(x[0])+'</span></div>').join('')+'</div>'+(resistanceHtml?'<div class="creaturePillGroup"><b>Odporności i podatności na żywioły</b>'+resistanceHtml+'</div>':'')+'<details class="mobExtra"><summary>Ataki i zdolności</summary>'+attackHtml+'</details><details class="mobExtra"><summary>Pozostałe statystyki</summary><div class="toolPills">'+stats.filter(x=>!['HP','Experience','Armor','Mitigation','Speed','Bestiary kills','Charm Points','Max DMG (szac.)'].includes(x[0])&&x[1]!=null&&x[1]!=='').map(x=>'<span class="toolPill">'+esc(x[0])+': '+esc(String(x[1]))+'</span>').join('')+abilityHtml+'</div>'+fallbackCombat+'</details>'+(combat.loot?.length?'<details class="mobExtra"><summary>Loot</summary>'+creaturePills(combat.drops?.map(([item,amount,chance])=>[item,amount?'× '+amount:null,chance].filter(Boolean).join(' '))||combat.loot)+'</details>':'')+(combatNote?combatNote:'')+'<div class="creatureSource"><span class="mini">Dane bojowe: '+(combat.source?'TibiaWiki':'brak')+'</span><a class="sourceLink" href="'+wiki(combat.name||m.name)+'" target="_blank" rel="noopener noreferrer">Otwórz stronę stworzenia ↗</a></div></div>';
    }).join('')+'</div>';
  }
  async function loadCreatureDetail(name){
    const cached=state.creatureDetails.get(name);if(cached?.status==='ok')return cached.data;
    if(state.creatureDetailJobs.has(name))return state.creatureDetailJobs.get(name);
    state.creatureDetails.set(name,{status:'loading'});renderCreatureDetails();
    const job=(async()=>{
      let last=null;
      const local=await combatRecord(name,localJson).catch(()=>null);
      if(local){
        const c={...local,image_url:creatureMeta.get(name)?.imageUrl};
        state.creatureDetails.set(name,{status:'ok',data:c,wiki:local,version:'Wiki #'+local.source});
        return c;
      }
      for(const race of raceCandidates(name)){
        try{
          const path='/creature/'+encodeURIComponent(race),d=await tibiaJson(path,15000,1),c=d?.creature;
          if(!c||(!c.name&&!c.race))throw new Error('Brak szczegółów w odpowiedzi API');
          const wikiData=await fandomCreatureCombatData(c.name||name);
          const entry={status:'ok',data:c,wiki:wikiData||null,version:apiVersionsUsed.get(path)||API_VERSION};state.creatureDetails.set(name,entry);return c;
        }catch(e){last=e;if(/^HTTP 404/.test(String(e?.message||e)))continue;}
      }
      throw last||new Error('Nie znaleziono danych szczegółowych');
    })();
    state.creatureDetailJobs.set(name,job);
    try{return await job}catch(e){state.creatureDetails.set(name,{status:'error',error:e?.message||'Błąd API'});return null}finally{state.creatureDetailJobs.delete(name);renderCreatureDetails()}
  }
  async function loadSelectedCreatureDetails(){
    renderCreatureDetails();
    const names=state.mobs.filter(m=>!m.loading&&!m.error).map(m=>m.name);
    await Promise.all(names.map(loadCreatureDetail));
    renderCreatureDetails();
  }

  function renderAll(){renderMobs();renderLoot();renderNpc();renderMobsTab();renderCreatureDetails();updateMeta();saveState();if(document.getElementById('appCreatureDetails')?.style.display==='block')loadSelectedCreatureDetails()}
  async function enrichItems(names){const list=[...new Set(names)];let done=0,t=null;const tick=()=>{if(t)return;t=setTimeout(()=>{t=null;renderLoot();renderNpc()},500)};const jobs=list.map(n=>getItem(n).catch(()=>{}).then(()=>{done++;if(done<list.length)setStatus('Ceny NPC: '+done+'/'+list.length,'busy');tick()}));renderLoot();renderNpc();await Promise.all(jobs);clearTimeout(t);renderLoot();renderNpc()}
  async function addMob(name){if(!name||state.mobs.some(m=>m.name.toLowerCase()===name.toLowerCase()))return;const m={name,loading:true,error:null};state.mobs.push(m);renderAll();setStatus('Pobieram loot: '+name,'busy');try{const d=await getCreature(name);m.loading=false;itemCatalog=[...new Set([...itemCatalog,...d.loot.map(x=>x.item).filter(x=>!junkItem(x))])].sort((a,b)=>a.localeCompare(b));if(typeof STASH!=='undefined')resetEngine();renderAll();if(d.partial)setStatus('⚠ '+name+': API niedostępne — niepełna lista z bazy lokalnej','warn');else setStatus(name+': '+d.loot.length+' itemów • pobieram ceny NPC…','busy');await enrichItems(d.loot.map(x=>x.item));if(!d.partial)setStatus('Dane gotowe • '+d.loot.length+' itemów ('+name+')','ok')}catch(e){m.loading=false;m.error=e.message||'Nie udało się pobrać danych';setStatus('Nie udało się pobrać: '+name,'bad')}renderAll()}
  const IMBUES={
    Void:{sub:'Mana Leech',icon:'◈',main:true,levels:{Basic:[['Rope Belts',25]],Intricate:[['Rope Belts',25],['Silencer Claws',25]],Powerful:[['Rope Belts',25],['Silencer Claws',25],['Some Grimeleech Wings',5]]}},
    Vampirism:{sub:'Life Leech',icon:'♥',main:true,levels:{Basic:[['Vampire Teeth',25]],Intricate:[['Vampire Teeth',25],['Bloody Pincers',15]],Powerful:[['Vampire Teeth',25],['Bloody Pincers',15],['Piece of Dead Brain',5]]}},
    Strike:{sub:'Critical Hit',icon:'✦',main:true,levels:{Basic:[['Protective Charms',20]],Intricate:[['Protective Charms',20],['Sabretooth',25]],Powerful:[['Protective Charms',20],['Sabretooth',25],['Vexclaw Talons',5]]}},
    Featherweight:{sub:'Capacity',icon:'◇',levels:{Basic:[['Fairy Wings',20]],Intricate:[['Fairy Wings',20],['Little Bowl of Myrrh',10]],Powerful:[['Fairy Wings',20],['Little Bowl of Myrrh',10],['Goosebump Leather',5]]}},
    Swiftness:{sub:'Speed',icon:'➤',levels:{Basic:[['Damselfly Wings',15]],Intricate:[['Damselfly Wings',15],['Compass',25]],Powerful:[['Damselfly Wings',15],['Compass',25],['Waspoid Wings',20]]}},
    Vibrancy:{sub:'Anti-Paralyze',icon:'⚡',levels:{Basic:[['Wereboar Hooves',20]],Intricate:[['Wereboar Hooves',20],['Crystallized Anger',15]],Powerful:[['Wereboar Hooves',20],['Crystallized Anger',15],['Quills',5]]}},
    LichShroud:{sub:'Death Protection',icon:'☠',levels:{Basic:[['Flasks of Embalming Fluid',25]],Intricate:[['Flasks of Embalming Fluid',25],['Gloom Wolf Furs',20]],Powerful:[['Flasks of Embalming Fluid',25],['Gloom Wolf Furs',20],['Mystical Hourglasses',5]]}},
    SnakeSkin:{sub:'Earth Protection',icon:'⬡',levels:{Basic:[['Pieces of Swampling Wood',25]],Intricate:[['Pieces of Swampling Wood',25],['Snake Skins',20]],Powerful:[['Pieces of Swampling Wood',25],['Snake Skins',20],['Brimstone Fangs',10]]}},
    DragonHide:{sub:'Fire Protection',icon:'♢',levels:{Basic:[['Green Dragon Leathers',20]],Intricate:[['Green Dragon Leathers',20],['Blazing Bones',10]],Powerful:[['Green Dragon Leathers',20],['Blazing Bones',10],['Draken Sulphur',5]]}},
    Epiphany:{sub:'Magic Level',icon:'✧',levels:{Basic:[['Elven Astral Observer',25]],Intricate:[['Elven Astral Observer',25],['Broken Shamanic Staff',15]],Powerful:[['Elven Astral Observer',25],['Broken Shamanic Staff',15],['Mystical Hourglasses',5]]}}
  };
  function imbueCard(name,d){return'<details class="imbueCard"'+(d.main?' open':'')+'><summary><span class="imbueIcon">'+d.icon+'</span><span><b>'+esc(name)+'</b><small>'+esc(d.sub)+'</small></span><span class="imbueArrow">›</span></summary><div class="imbueLevels">'+Object.entries(d.levels).map(([l,items])=>'<details class="imbueLevel"><summary>'+l+'</summary><div class="imbueItems">'+items.map(x=>'<a class="imbueItem" href="'+wiki(x[0])+'" target="_blank" rel="noopener noreferrer"><span class="imbueQty">'+x[1]+'×</span><span>'+esc(x[0])+'</span></a>').join('')+'</div></details>').join('')+'</div></details>'}
  // ---- Kalkulator imbuementów: market vs gold tokeny (Yana: 2 tokeny = 1. część, 4 = 1.+2., 6 = wszystkie 3; tylko Void/Vampirism/Strike)
  const IMB_FEE={Basic:7500,Intricate:60000,Powerful:250000},IMB_TOK=['Void','Vampirism','Strike'];
  const imbLoad=()=>{try{return JSON.parse(localStorage.getItem('imbPrices')||'{}')}catch{return{}}};
  const imbSave=p=>{try{localStorage.setItem('imbPrices',JSON.stringify(p))}catch{}};
  const imbNum=v=>{const m=String(v||'').toLowerCase().replace(/[\s,]/g,'').match(/^([\d.]+)(k*)$/);return m?Math.round((parseFloat(m[1])||0)*Math.pow(1000,m[2].length)):0};
  function renderImbueCalc(){
    const box=document.getElementById('imbueCalc');if(!box)return;const P=imbLoad(),$=id=>document.getElementById(id);
    box.innerHTML='<div class="sectionTitle">Kalkulator kosztów: market czy gold tokeny</div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px"><select id="icName">'+Object.keys(IMBUES).map(n=>'<option value="'+n+'">'+n+' ('+esc(IMBUES[n].sub)+')</option>').join('')+'</select><select id="icTier"><option>Basic</option><option>Intricate</option><option selected>Powerful</option></select><input id="icQty" inputmode="numeric" value="1" title="Ile itemów imbuujesz" placeholder="Liczba itemów"></div><div id="icPrices" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-top:8px"></div><div id="icOut" style="margin-top:12px"></div>';
    const cur=()=>({n:$('icName').value,t:$('icTier').value,q:Math.max(1,parseInt($('icQty').value)||1)});
    function out(){
      const {n,t,q}=cur(),it=IMBUES[n].levels[t],fee=IMB_FEE[t],tok=IMB_TOK.includes(n),tp=imbNum(P.__token),cost=i=>it[i][1]*imbNum(P[it[i][0]]);
      const o=[];for(let k=0;k<=(tok?it.length:0);k++){let m=0;for(let i=k;i<it.length;i++)m+=cost(i);o.push({k,tk:k*2,total:(fee+m+k*2*tp)*q})}
      const best=o.reduce((a,b)=>b.total<a.total?b:a),miss=it.some(x=>!imbNum(P[x[0]]))||(tok&&!tp);
      const lab=x=>x.k===0?'Wszystko z marketu':x.k===it.length?'Wszystko za tokeny':x.tk+' tokeny za: '+it.slice(0,x.k).map(y=>y[0]).join(' + ')+' • reszta z marketu';
      $('icOut').innerHTML=(miss?'<div class="status warn">Uzupełnij wszystkie ceny — brakujące liczą się jako 0 gp, więc wynik jest zaniżony.</div>':'')+
        '<div class="partyTableWrap"><table class="partyTable"><thead><tr><th>Wariant</th><th>Tokeny</th><th>Razem (z opłatą w shrine)</th></tr></thead><tbody>'+o.map(x=>'<tr'+(x===best?' style="background:var(--surface2)"':'')+'><td>'+esc(lab(x))+(x===best?' <b>← najtaniej</b>':'')+'</td><td>'+(x.tk*q)+'</td><td>'+nf.format(x.total)+' gp</td></tr>').join('')+'</tbody></table></div>'+
        '<div class="subtleLine" style="margin-top:8px">'+(tok?(best.k===0?'Najtaniej kupić wszystko na markecie.':'Najtaniej: '+(best.tk*q)+' tokenów u Yany'+(best.k<it.length?' (część: '+esc(it.slice(0,best.k).map(y=>y[0]).join(' + '))+'), resztę dokup na markecie':'')+'.')+(o[0].total>best.total?' Oszczędzasz '+nf.format(o[0].total-best.total)+' gp względem samego marketu.':''):'Dla tego imbuementu Yana nie ma wymiany na tokeny — tylko market.')+' Opłata w shrine ('+nf.format(fee)+' gp za '+t+', 100% szansy) jest taka sama w każdym wariancie. Wyższe poziomy wymagają też itemów z niższych.</div>';
    }
    function prices(){
      const {n,t}=cur(),it=IMBUES[n].levels[t],tok=IMB_TOK.includes(n);
      $('icPrices').innerHTML=(tok?'<div><label>Cena gold tokena</label><input data-k="__token" inputmode="decimal" placeholder="np. 40k" value="'+esc(P.__token||'')+'"></div>':'')+it.map(x=>'<div><label>'+esc(x[0])+' ('+x[1]+'×) — cena sztuki</label><input data-k="'+esc(x[0])+'" inputmode="decimal" placeholder="np. 600 lub 1.5k" value="'+esc(P[x[0]]||'')+'"></div>').join('');
      $('icPrices').querySelectorAll('input').forEach(i=>i.addEventListener('input',()=>{P[i.dataset.k]=i.value;imbSave(P);out()}));
    }
    ['icName','icTier'].forEach(id=>$(id).addEventListener('change',()=>{prices();out()}));$('icQty').addEventListener('input',out);prices();out();
  }
  function renderImbues(){renderImbueCalc();const e=Object.entries(IMBUES);document.getElementById('imbueMain').innerHTML=e.filter(x=>x[1].main).map(x=>imbueCard(x[0],x[1])).join('');document.getElementById('imbueOther').innerHTML=e.filter(x=>!x[1].main).map(x=>imbueCard(x[0],x[1])).join('')}
  function partyNum(s){const n=Number(String(s||'').replace(/[^\d-]/g,''));return Number.isFinite(n)?n:null}
  function parseParty(text){const lines=String(text||'').replace(/\r/g,'').split('\n'),members=[],tot={loot:null,supplies:null,balance:null};let current=null;const finish=()=>{if(!current)return;const got=['loot','supplies','balance'].filter(k=>current[k]!==undefined).length;if(got>=2){current.loot=current.loot??0;current.supplies=current.supplies??0;current.balance=current.balance??current.loot-current.supplies;members.push(current)}current=null};for(const raw of lines){const t=raw.trim();if(!t)continue;const stat=t.match(/^(Loot|Supplies|Balance|Damage|Healing):\s*(-?[\d,.\s]+)$/i);if(stat){const k=stat[1].toLowerCase();if(current&&['loot','supplies','balance'].includes(k))current[k]=partyNum(stat[2]);else if(!current&&['loot','supplies','balance'].includes(k))tot[k]=partyNum(stat[2]);continue}if(/^(Session data:|Session:|Loot Type:)/i.test(t))continue;finish();current={name:t.replace(/\s*\(Leader\)\s*$/i,'')};}finish();if(!members.length)return null;tot.loot=tot.loot??members.reduce((a,m)=>a+m.loot,0);tot.supplies=tot.supplies??members.reduce((a,m)=>a+m.supplies,0);tot.balance=tot.balance??tot.loot-tot.supplies;const target=Math.floor(tot.balance/members.length);members.forEach(m=>{m.target=m.supplies+target;m.delta=m.target-m.loot});const pay=members.filter(m=>m.delta<0).map(m=>({n:m.name,r:-m.delta})),get=members.filter(m=>m.delta>0).map(m=>({n:m.name,r:m.delta})),tr=[];let p=0,g=0;while(p<pay.length&&g<get.length){const a=Math.min(pay[p].r,get[g].r);if(a)tr.push({from:pay[p].n,to:get[g].n,a});pay[p].r-=a;get[g].r-=a;if(pay[p].r===0)p++;if(get[g].r===0)g++}const sumL=members.reduce((a,m)=>a+m.loot,0),sumS=members.reduce((a,m)=>a+m.supplies,0),sumB=members.reduce((a,m)=>a+m.balance,0);return{members,tot,tr,consistent:Math.abs(sumL-tot.loot)<1&&Math.abs(sumS-tot.supplies)<1&&Math.abs(sumB-tot.balance)<1}}
  function drawParty(r){const e=document.getElementById('partyResult');if(!r){e.innerHTML='<div class="modernEmpty">Nie znaleziono pełnych danych Party Hunt.</div>';return}const groups={};r.tr.forEach(t=>(groups[t.from]??=[]).push(t));const html=r.tr.length?Object.keys(groups).map(from=>'<div class="transferGroup"><div class="transferFrom">'+esc(from)+' <span>płaci:</span></div>'+groups[from].map(t=>'<div class="transfer"><code>transfer '+t.a+' to '+esc(t.to)+'</code><button class="copyBtn" data-copy="'+esc('transfer '+t.a+' to '+t.to)+'">Kopiuj</button></div>').join('')+'</div>').join(''):'<div class="status ok">Brak przelewów — już wyrównane.</div>';e.innerHTML='<div class="partySummary"><div class="partyStat"><div class="n">'+r.members.length+'</div><div class="l">graczy</div></div><div class="partyStat"><div class="n">'+nf.format(r.tot.loot)+' gp</div><div class="l">łączny loot</div></div><div class="partyStat"><div class="n">'+nf.format(r.tot.balance)+' gp</div><div class="l">party balance</div></div></div>'+(r.consistent?'':'<div class="status warn">Uwaga: suma danych graczy nie zgadza się z podsumowaniem sesji.</div>')+'<div class="partyTableWrap"><table class="partyTable"><thead><tr><th>Gracz</th><th>Loot</th><th>Supplies</th><th>Balance</th><th>Powinien mieć</th><th>Wyrównanie</th></tr></thead><tbody>'+r.members.map(m=>'<tr><td>'+esc(m.name)+'</td><td>'+nf.format(m.loot)+'</td><td>'+nf.format(m.supplies)+'</td><td class="'+(m.balance<0?'neg':'pos')+'">'+nf.format(m.balance)+'</td><td>'+nf.format(m.target)+'</td><td class="'+(m.delta<0?'neg':'pos')+'">'+(m.delta<0?'płaci ':'otrzymuje ')+nf.format(Math.abs(m.delta))+'</td></tr>').join('')+'</tbody></table></div><div class="transferList">'+html+'</div>'+(r.tr.length?'<div class="partyActions"><button class="primary" id="copyAllParty">Kopiuj wszystkie komendy</button></div>':'');e.querySelectorAll('[data-copy]').forEach(b=>b.addEventListener('click',()=>navigator.clipboard?.writeText(b.dataset.copy)));const all=r.tr.map(t=>'transfer '+t.a+' to '+t.to).join('\n');document.getElementById('copyAllParty')?.addEventListener('click',()=>navigator.clipboard?.writeText(all))}
  loadCache();rebuildCreatureCatalog();
  const wrap=document.querySelector('.wrap');
  wrap.innerHTML=`<div class="header"><div><h1>Loot i ceny NPC do Tibii</h1><div class="sub">Dodaj potwory z hunta i zobacz, co z nich wypada, ile za to zapłacą NPC i u kogo sprzedasz najdrożej.</div></div><div class="badge" id="appStatus">Ładuję bazę…</div></div><div class="boostBar" id="boostBar"><button type="button" class="boostCard off" id="boostCreature" disabled><div><div class="bk">Boosted creature dziś</div><div class="bn">ładuję…</div></div></button><div class="boostCard off" id="boostBoss"><div><div class="bk">Boosted boss dziś</div><div class="bn">ładuję…</div></div></div><div class="boostCard" id="boostRashid"><div style="min-width:0"><div class="bk">Rashid dziś</div><div class="bn">…</div></div></div></div><div class="modeTabs"><button class="modeTab active" data-mode="loot">Loot z mobów</button><button class="modeTab" data-mode="price">Sprawdź cenę</button><button class="modeTab" data-mode="imbues">Imbuementy</button><button class="modeTab" data-mode="party">Podział lootu</button><button class="modeTab" data-mode="sell">Sprzedaż lootu</button><button class="modeTab" data-mode="stash">Stash ze screena</button><button class="modeTab" data-mode="creatureDetails">Szczegóły mobów</button><button class="modeTab" data-mode="character">Character Checker</button><button class="modeTab" data-mode="world">World Activity</button></div><div id="appLoot"><div class="grid"><aside class="card"><div class="cardHead"><h2>Potwory</h2><button class="ghost" id="clearMobs">Wyczyść</button></div><div class="cardBody"><label for="mobSearch">Dodaj potwora</label><div class="searchWrap"><input id="mobSearch" autocomplete="off" placeholder="Np. Gazer, Draken, Hydra"><div id="mobSuggestions" class="suggestions"></div></div><div class="subtleLine">Baza jest odświeżana co tydzień. Gdy czegoś w niej brakuje, strona dopyta API na żywo.</div><div id="selectedMobs" class="modernMobChips"></div></div></aside><main><div class="card"><div class="cardHead"><div><h2>Loot</h2><div id="resultMeta" class="subtleLine">0 mobów • 0 unikalnych itemów</div></div></div><div class="cardBody"><div class="lootToolbar"><div class="tabs"><button class="tab active" data-tab="loot">Loot</button><button class="tab" data-tab="npc">NPC</button><button class="tab" data-tab="mobs">Moby</button></div><div class="lootFilters"><select id="lootSort"><option value="priceDesc">Najdroższe najpierw</option><option value="priceAsc">Najtańsze najpierw</option><option value="nameAsc">Nazwa A–Z</option><option value="nameDesc">Nazwa Z–A</option></select><select id="npcMode"><option value="compact">NPC: skrócona lista</option><option value="all">NPC: pełna lista</option></select><select id="lootCity"><option value="">Wszystkie miasta</option><option>Ab'Dendriel</option><option>Ankrahmun</option><option>Bounac</option><option>Carlin</option><option>Darashia</option><option>Edron</option><option>Feyrist</option><option>Issavi</option><option>Kazordoon</option><option>Liberty Bay</option><option>Moonfall</option><option>Port Hope</option><option>Rathleton</option><option>Roshamuul</option><option>Svargrond</option><option>Thais</option><option>Venore</option><option>Yalahar</option></select><input id="lootFilter" placeholder="Szukaj itemu lub NPC…"></div></div><section id="lootView"></section><section id="npcView" style="display:none"></section><section id="mobsView" style="display:none"></section></div></div></main></div></div><section id="appPrice" class="partyWrap" style="display:none"><div class="card"><div class="cardHead"><div><h2>Price Check</h2><div class="subtleLine">Sprawdź, czy item lepiej sprzedać na marketcie, czy oddać NPC.</div></div></div><div class="cardBody"><div class="priceSearchRow"><div class="searchWrap"><input id="itemSearch" autocomplete="off" placeholder="Nazwa itemu, np. Prismatic Quartz"><div id="itemSuggestions" class="suggestions"></div></div><input id="marketPrice" inputmode="numeric" placeholder="Cena marketu (gp)"><button class="primary" id="checkPrice">Sprawdź</button></div><div id="recentPrices" class="recent"></div><div id="priceResult" class="priceResult"></div></div></div></section><section id="appImbues" class="partyWrap" style="display:none"><div class="card"><div class="cardHead"><div><h2>Imbuements</h2><div class="subtleLine">Najpopularniejsze są na górze. Rozwiń kartę, aby zobaczyć szczegóły.</div></div></div><div class="cardBody"><div id="imbueCalc" style="margin-bottom:20px"></div><div id="imbueMain" class="imbueMain"></div><div class="sectionTitle imbueOtherTitle">Pozostałe imbuementy</div><div id="imbueOther" class="imbueGrid"></div></div></div></section><section id="appParty" class="partyWrap" style="display:none"><div class="card"><div class="cardHead"><div><h2>Party Loot Split</h2><div class="subtleLine">Wklej log z Party Hunt Analyzera, a dostaniesz gotową listę przelewów.</div></div></div><div class="cardBody"><textarea id="partyInput" class="partyInput" spellcheck="false" placeholder="Wklej tutaj cały log z Party Hunt Analyzera…"></textarea><div class="partyActions"><button class="ghost" id="partyClear">Wyczyść</button><button class="primary" id="partyCalc">Podziel loot</button></div><div id="partyResult" class="partyResult"></div></div></div></section><section id="appStash" class="partyWrap" style="display:none"><div class="card"><div class="cardHead"><div><h2>Stash ze screena</h2><div class="subtleLine">Wrzuć albo wklej (Ctrl+V) screena okna Stash. Strona rozpozna itemy i ilości, a potem policzy sprzedaż u NPC.</div></div></div><div class="cardBody"><div id="stashDrop" class="stashDrop" tabindex="0"><b>Upuść screena tutaj</b>, kliknij, żeby wybrać plik, albo wklej go ze schowka<br><span class="mini">Najlepiej oryginalny PNG z klienta Tibii (bez kompresji i zmiany rozmiaru). Ustaw Colourise Loot Value: None, wybierz Corners (Frames może pogarszać rozpoznawanie), odsuń kursor od itemów i posortuj Stash po nazwie A–Z. Może to być cały ekran albo wycinek ze slotami.</span><input type="file" id="stashFile" accept="image/*" multiple hidden></div><div id="stashMsg" class="subtleLine" style="margin-top:10px"></div><div class="row" style="justify-content:space-between;align-items:center;gap:8px;margin:8px 0"><div id="stashCloudStatus" class="subtleLine">Wspólna baza rozpoznawania: konfiguracja opcjonalna.</div><button type="button" class="tinyBtn" id="stashCloudRefresh">Odśwież bazę online</button></div><div id="stashRows"></div><datalist id="stashItems"></datalist><div class="lootFilters" style="margin-top:12px"><select id="stashCity" style="width:auto" title="Sprzedaję tylko w tym mieście"></select><button class="primary" id="stashCalc">Policz sprzedaż u NPC</button><button class="ghost" id="stashClear">Wyczyść</button></div><div id="stashResult" style="margin-top:14px"></div></div></div></section><section id="appCreatureDetails" class="partyWrap" style="display:none"><div class="card"><div class="cardHead"><div><h2>Szczegóły mobów</h2><div class="subtleLine">Dodaj potwory w zakładce „Loot z mobów”, a tutaj zobaczysz ich statystyki, zachowanie, odporności i możliwości.</div></div><button class="ghost tinyBtn" id="refreshCreatureDetails">Odśwież dane</button></div><div class="cardBody"><div id="creatureDetailsMain"></div></div></div></section><section id="appCharacter" class="partyWrap" style="display:none"><div class="card"><div class="cardHead"><div><h2>Character Checker</h2><div class="subtleLine">Publiczne informacje o postaci z TibiaData API: poziom, profesja, gildia, osiągnięcia, zgony i pozostałe postacie konta.</div></div></div><div class="cardBody"><div class="toolSearchRow"><input id="characterSearch" autocomplete="off" placeholder="Nazwa postaci, np. Trollefar"><button class="primary" id="characterCheck">Sprawdź postać</button></div><div id="characterResult" class="toolResult"></div></div></div></section><section id="appWorld" class="partyWrap" style="display:none"><div class="card"><div class="cardHead"><div><h2>World Activity</h2><div class="subtleLine">Statystyki świata, aktualna liczba graczy online i potwory zabijane w ostatnim dniu oraz tygodniu.</div></div></div><div class="cardBody"><div class="toolSearchRow"><select id="activityWorld"><option value="">Ładowanie listy światów…</option></select><button class="primary" id="activityRefresh">Odśwież</button></div><div id="activityResult" class="toolResult"></div><div class="note">Statystyki zabitych stworzeń nie pokazują bezpośrednio zajętości konkretnych respawnów. To dane o całym świecie, a nie licznik wolnych expowisk.</div></div></div></section><section id="appSell" class="partyWrap" style="display:none"><div class="card"><div class="cardHead"><div><h2>Sprzedaż lootu</h2><div class="subtleLine">Wklej log z Hunt Analyzera (sekcja „Looted Items”) albo listę „3x item”. Dla każdego itemu pokażę NPC, który zapłaci najwięcej.</div></div></div><div class="cardBody"><textarea id="sellInput" class="partyInput" spellcheck="false" placeholder="Looted Items:&#10;  3x giant sword&#10;  12x small diamond"></textarea><div class="partyActions"><select id="sellCity" style="width:auto" title="Sprzedaję tylko w tym mieście"></select><button class="ghost" id="sellClear">Wyczyść</button><button class="primary" id="sellCalc">Policz</button></div><div id="sellResult" class="partyResult"></div></div></div></section><details id="diag" class="subtleLine"><summary>Status źródeł danych</summary></details><div class="footer">Źródła danych: TibiaData API v5 (automatyczny fallback v4; moby i loot) oraz TibiaWiki na Fandomie (dodatkowy loot, NPC, ceny, grafiki; treści wiki na licencji CC BY-SA). Baza jest odświeżana co tydzień, a boosted creature i boss pobierają się na żywo. Tibia i grafiki © CipSoft GmbH. To nieoficjalna strona fanowska, niezwiązana z CipSoft.</div>`;
  const mobSearch=document.getElementById('mobSearch'),mobSuggestions=document.getElementById('mobSuggestions');
  const itemSearch=document.getElementById('itemSearch'),itemSuggestions=document.getElementById('itemSuggestions');
  mobSearch.addEventListener('input',()=>showCreatureSuggestions(mobSearch.value));
  itemSearch.addEventListener('input',()=>showItemSuggestions(itemSearch.value));
  document.addEventListener('click',e=>{if(!e.target.closest('#mobSearch')&&!e.target.closest('#mobSuggestions'))mobSuggestions.style.display='none';if(!e.target.closest('#itemSearch')&&!e.target.closest('#itemSuggestions'))itemSuggestions.style.display='none'});
  document.getElementById('clearMobs').addEventListener('click',()=>{state.mobs=[];renderAll();setStatus('Wyczyszczono','ok')});
  document.getElementById('lootSort').addEventListener('change',e=>{state.sort=e.target.value;renderLoot()});
  document.getElementById('npcMode').addEventListener('change',e=>{state.npcMode=e.target.value;renderLoot()});
  document.getElementById('lootCity').addEventListener('change',e=>{state.city=e.target.value;renderLoot();renderNpc()});
  document.getElementById('lootFilter').addEventListener('input',e=>{state.filter=e.target.value;renderLoot()});
  document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('[data-tab]').forEach(x=>x.classList.remove('active'));b.classList.add('active');['loot','npc','mobs'].forEach(t=>document.getElementById(t+'View').style.display=b.dataset.tab===t?'block':'none')}));
  document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>{document.querySelectorAll('[data-mode]').forEach(x=>x.classList.remove('active'));b.classList.add('active');const m=b.dataset.mode;document.getElementById('appLoot').style.display=m==='loot'?'':'none';document.getElementById('appPrice').style.display=m==='price'?'block':'none';document.getElementById('appImbues').style.display=m==='imbues'?'block':'none';document.getElementById('appParty').style.display=m==='party'?'block':'none';document.getElementById('appSell').style.display=m==='sell'?'block':'none';document.getElementById('appStash').style.display=m==='stash'?'block':'none';document.getElementById('appCreatureDetails').style.display=m==='creatureDetails'?'block':'none';document.getElementById('appCharacter').style.display=m==='character'?'block':'none';document.getElementById('appWorld').style.display=m==='world'?'block':'none';if(m==='creatureDetails')loadSelectedCreatureDetails();if(m==='world')loadWorlds().then(()=>{if(document.getElementById('activityWorld').value)showWorldActivity()}).catch(()=>{});}));
  document.getElementById('checkPrice').addEventListener('click',()=>showPrice(itemSearch.value.trim()));
  document.getElementById('marketPrice').addEventListener('input',()=>{if(itemSearch.value.trim())showPrice(itemSearch.value.trim())});
  document.getElementById('partyCalc').addEventListener('click',()=>drawParty(parseParty(document.getElementById('partyInput').value)));
  document.getElementById('partyClear').addEventListener('click',()=>{document.getElementById('partyInput').value='';document.getElementById('partyResult').innerHTML=''});
  document.getElementById('imbueMain');renderImbues();renderAll();
  async function showPrice(name){const out=document.getElementById('priceResult');if(!name){out.innerHTML='<div class="modernEmpty">Wpisz nazwę itemu.</div>';return}out.innerHTML='<div class="modernEmpty">Sprawdzam NPC i ceny…</div>';name=await canonItem(name);lastPrice=name;
    if(isCreatureName(name)){out.innerHTML='<div class="modernEmpty"><b>'+esc(name)+'</b> to potwór, nie item.<br><button class="primary" id="addAsMob" style="margin-top:12px">Dodaj do listy mobów</button></div>';document.getElementById('addAsMob').onclick=()=>{document.querySelector('[data-mode=loot]').click();addMob(name)};return}
    rememberPrice(name);const was=state.items.get(name)?._full,job=getItem(name);let d;try{const cur=state.items.get(name);d=cur&&cur.sellers.length?cur:await job}catch{d={name,sellPrice:null,sellers:[]}}if(!was)job.then(()=>{if(lastPrice===name)showPrice(name)});const sellers=(d?.sellers||[]).filter(s=>s.name).sort((a,b)=>(a.price??Infinity)-(b.price??Infinity)),market=num(document.getElementById('marketPrice').value),npc=d?.sellPrice??(sellers[0]?.price??null),diff=market!==null&&npc!==null?market-npc:null,pct=market!==null&&npc?((market/npc)-1)*100:null;const compare=diff===null?'':('<div class="priceCompare '+(diff>0?'good':diff<0?'bad':'warn')+'"><b>'+(diff>0?'Market jest wyżej niż NPC o ':diff<0?'NPC płaci więcej niż Market o ':'Market = NPC')+(diff?' '+nf.format(Math.abs(diff))+' gp':'')+'</b>'+(pct!==null?' <span class="muted">('+((pct>=0?'+':'')+pct.toFixed(1))+'%)</span>':'')+'</div>');out.innerHTML='<div class="priceHero"><div class="priceBox"><div class="label">NPC kupi od Ciebie</div><div class="value">'+(npc==null?'Brak danych':nf.format(npc)+' gp')+'</div></div><div class="priceBox"><div class="label">Twój Market</div><div class="value">'+(market==null?'—':nf.format(market)+' gp')+'</div></div></div>'+compare+'<div class="itemPriceTitle">'+imgTag('item',d.name||name,'itemSprite')+'<b>'+esc(d.name||name)+'</b></div><div class="sectionTitle">NPC / ceny'+(sellers.length?' • '+sellers.length+' NPC':'')+'</div><div class="sellerList">'+(sellers.length?sellers.map(s=>'<div class="sellerRow"><span><a href="'+(s.url||npcUrl(s.name))+'" target="_blank" rel="noopener noreferrer">'+esc(s.name)+'</a><span class="sellerCity">'+esc(s.city||'miasto nieznane')+'</span></span><b>'+(s.price==null?'—':nf.format(s.price)+' gp')+'</b></div>').join(''):'<div class="modernEmpty">Brak danych o NPC kupujących.</div>')+'</div>'}
  // ---- Character Checker: dane publiczne postaci z TibiaData v5 (fallback v4).
  let characterRequestId=0;const characterCache=new Map();
  function renderCharacter(data,requestedName){
    const out=document.getElementById('characterResult'),root=data?.character,p=root?.character;if(!out)return;
    if(!root||!p?.name){out.innerHTML='<div class="modernEmpty">API nie zwróciło publicznych danych postaci.</div>';return}
    const guild=p.guild?.name?esc(p.guild.name)+(p.guild.rank?' • '+esc(p.guild.rank):''):'';
    const achievements=Array.isArray(root.achievements)?root.achievements.slice().sort((a,b)=>(b.grade||0)-(a.grade||0)||String(a.name||'').localeCompare(String(b.name||''))):[];
    const deaths=Array.isArray(root.deaths)?root.deaths.slice().sort((a,b)=>String(b.time||'').localeCompare(String(a.time||''))):[];
    const chars=Array.isArray(root.other_characters)?root.other_characters:[];
    const badges=Array.isArray(root.account_badges)?root.account_badges:[];
    const stats=[['Level',p.level],['Achievement points',p.achievement_points],['Titles',p.unlocked_titles],['Status konta',p.account_status],['Świat',p.world],['Miasto',p.residence],['Ostatnie logowanie',p.last_login]];
    const statHtml=stats.filter(x=>x[1]!==undefined&&x[1]!==null&&x[1]!=='').map(x=>'<div class="toolStat"><div class="n">'+esc(x[1])+'</div><div class="l">'+esc(x[0])+'</div></div>').join('');
    const deathRows=deaths.slice(0,15).map(d=>'<tr><td>'+esc(d.time||'—')+'</td><td>'+esc(d.level??'—')+'</td><td>'+esc(d.reason||'—')+'</td></tr>').join('');
    const achievementRows=achievements.slice(0,60).map(a=>'<span class="toolPill">'+esc(a.name||'Osiągnięcie')+' • '+esc(a.grade??0)+'★'+(a.secret?' • secret':'')+'</span>').join('');
    const charsHtml=chars.slice(0,40).map(c=>'<div class="sellerRow"><span><b>'+esc(c.name||'—')+'</b><span class="sellerCity">'+esc(c.world||'')+'</span></span><span class="mini">'+esc(c.status||'')+(c.main?' • main':'')+(c.deleted?' • deletion scheduled':'')+(c.traded?' • traded':'')+'</span></div>').join('');
    const badgeHtml=badges.map(b=>'<span class="characterBadge">'+(validImg(b.icon_url)?'<img src="'+esc(b.icon_url)+'" alt="">':'')+esc(b.name||'Badge')+'</span>').join('');
    const profile='https://www.tibia.com/community/?subtopic=characters&name='+encodeURIComponent(p.name||requestedName);
    out.innerHTML='<div class="npc"><div class="characterHero"><div><div class="npcName" style="font-size:20px">'+esc(p.name)+'</div><div class="npcMeta">'+esc(p.vocation||'')+(p.level?' • Level '+nf.format(p.level):'')+(p.world?' • '+esc(p.world):'')+'</div>'+(guild?'<div class="subtleLine">Guild: '+guild+'</div>':'')+(p.title?'<div class="subtleLine">Title: '+esc(p.title)+'</div>':'')+'</div><a class="sourceLink" href="'+esc(profile)+'" target="_blank" rel="noopener noreferrer">Profil na Tibia.com ↗</a></div>'+(badgeHtml?'<div class="characterBadges">'+badgeHtml+'</div>':'')+'</div><div class="toolStats">'+statHtml+'</div>'+(p.comment?'<div class="note">Komentarz: '+esc(p.comment)+'</div>':'')+(p.former_names?.length?'<div class="toolSection"><h3>Poprzednie imiona</h3><div class="toolPills">'+p.former_names.map(n=>'<span class="toolPill">'+esc(n)+'</span>').join('')+'</div></div>':'')+(root.account_information?.created||root.account_information?.loyalty_title?'<div class="toolSection"><h3>Informacje o koncie</h3><div class="toolPills">'+(root.account_information.created?'<span class="toolPill">Utworzone: '+esc(root.account_information.created)+'</span>':'')+(root.account_information.loyalty_title?'<span class="toolPill">Loyalty: '+esc(root.account_information.loyalty_title)+'</span>':'')+'</div></div>':'')+'<div class="toolSection"><h3>Osiągnięcia ('+achievements.length+')</h3>'+(achievementRows?'<div class="toolPills">'+achievementRows+'</div>':'<div class="mini">Brak danych o osiągnięciach.</div>')+(achievements.length>60?'<div class="mini">Wyświetlono 60 z '+achievements.length+'.</div>':'')+'</div><div class="toolSection"><h3>Zgony ('+deaths.length+')'+(root.deaths_truncated?' • lista skrócona':'')+'</h3>'+(deathRows?'<div class="toolTableWrap"><table class="toolTable"><thead><tr><th>Data</th><th>Level</th><th>Powód</th></tr></thead><tbody>'+deathRows+'</tbody></table></div>':'<div class="mini">Brak zarejestrowanych zgonów.</div>')+'</div><div class="toolSection"><h3>Pozostałe postacie konta ('+chars.length+')</h3>'+(charsHtml?'<div class="stack">'+charsHtml+'</div>':'<div class="mini">Brak pozostałych postaci w odpowiedzi API.</div>')+'</div>';
  }
  async function showCharacter(){
    const name=String(document.getElementById('characterSearch')?.value||'').trim(),out=document.getElementById('characterResult');if(!name){out.innerHTML='<div class="modernEmpty">Wpisz nazwę postaci.</div>';return}
    const req=++characterRequestId;out.innerHTML='<div class="modernEmpty">Pobieram dane postaci '+esc(name)+'…</div>';
    try{
      let data=characterCache.get(name.toLowerCase());
      if(!data||Date.now()-data.ts>5*60*1000){const response=await tibiaJson('/character/'+encodeURIComponent(name),16000,1);data={ts:Date.now(),response};characterCache.set(name.toLowerCase(),data)}
      if(req!==characterRequestId)return;renderCharacter(data.response,name);
    }catch(e){if(req!==characterRequestId)return;const msg=String(e?.message||e);out.innerHTML='<div class="modernEmpty">'+(/^HTTP 404/.test(msg)?'Nie znaleziono takiej postaci w publicznych danych Tibia.com.':'Nie udało się pobrać postaci: '+esc(msg))+'</div>'}
  }
  document.getElementById('refreshCreatureDetails').addEventListener('click',()=>{state.creatureDetails.clear();state.creatureDetailJobs.clear();loadSelectedCreatureDetails()});
  document.getElementById('characterCheck').addEventListener('click',showCharacter);
  document.getElementById('characterSearch').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();showCharacter()}});
  // ---- World Activity: overview świata + kill statistics (24h / 7 dni).
  let worldsPromise=null,worldList=[];const worldActivityCache=new Map();let worldRequestId=0;
  async function loadWorlds(){
    const select=document.getElementById('activityWorld');if(!select)return[];
    if(worldList.length){return worldList}
    if(worldsPromise)return worldsPromise;
    select.innerHTML='<option value="">Pobieram listę światów…</option>';
    worldsPromise=(async()=>{
      const d=await tibiaJson('/worlds',15000,1),w=d?.worlds||{};
      const regular=Array.isArray(w.regular_worlds)?w.regular_worlds:[],tournament=Array.isArray(w.tournament_worlds)?w.tournament_worlds:[];
      worldList=[...regular,...tournament].filter(x=>x?.name);
      const opts=list=>list.map(x=>'<option value="'+esc(x.name)+'">'+esc(x.name)+' • '+nf.format(x.players_online||0)+' online</option>').join('');
      select.innerHTML='<option value="">Wybierz świat…</option>'+(regular.length?'<optgroup label="Regularne">'+opts(regular)+'</optgroup>':'')+(tournament.length?'<optgroup label="Turniejowe">'+opts(tournament)+'</optgroup>':'');
      if(regular.length)select.value=regular[0].name;
      return worldList;
    })();
    try{return await worldsPromise}catch(e){worldsPromise=null;select.innerHTML='<option value="">Nie udało się pobrać światów</option>';document.getElementById('activityResult').innerHTML='<div class="modernEmpty">Błąd pobierania listy światów: '+esc(e?.message||'API error')+'</div>';throw e}
  }
  function worldCreatureName(race){
    const found=[...creatureMeta.entries()].find(([name,meta])=>String(meta.race||'').toLowerCase()===String(race||'').toLowerCase());
    if(found)return found[0];
    return String(race||'Nieznany potwór').replace(/[_-]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
  }
  function renderWorldActivity(worldData,killData){
    const out=document.getElementById('activityResult');if(!out)return;
    const w=worldData?.world||{},ks=killData?.killstatistics||{},t=ks.total||{},entries=Array.isArray(ks.entries)?ks.entries:[];
    const stats=[['Gracze online',w.players_online],['Potwory zabite • 24h',t.last_day_killed],['Potwory zabite • 7 dni',t.last_week_killed],['Zgony graczy przez potwory • 24h',t.last_day_players_killed],['Zgony graczy przez potwory • 7 dni',t.last_week_players_killed]];
    const tableRows=entries.slice().sort((a,b)=>(b.last_day_killed||0)-(a.last_day_killed||0)).slice(0,20).map(e=>'<tr><td>'+esc(worldCreatureName(e.race))+'</td><td>'+nf.format(e.last_day_killed||0)+'</td><td>'+nf.format(e.last_week_killed||0)+'</td><td>'+nf.format(e.last_day_players_killed||0)+'</td><td>'+nf.format(e.last_week_players_killed||0)+'</td></tr>').join('');
    out.innerHTML='<div class="npc"><div class="characterHero"><div><div class="npcName" style="font-size:19px">'+esc(w.name||ks.world||'Świat')+'</div><div class="npcMeta">'+esc(w.status||'Status nieznany')+' • '+esc(w.location||'lokalizacja nieznana')+' • '+esc(w.pvp_type||'PvP nieznane')+'</div></div><div class="toolPills"><span class="toolPill">Transfer: '+esc(w.transfer_type||'—')+'</span><span class="toolPill">BattlEye: '+(w.battleye_protected?'tak':'nie')+'</span><span class="toolPill">Typ: '+esc(w.game_world_type||'regular')+'</span></div></div></div><div class="toolStats">'+stats.filter(x=>x[1]!==undefined&&x[1]!==null).map(x=>'<div class="toolStat"><div class="n">'+nf.format(x[1])+'</div><div class="l">'+esc(x[0])+'</div></div>').join('')+'</div><div class="toolSection"><h3>Najczęściej zabijane stworzenia (ostatnie 24 godziny)</h3>'+(tableRows?'<div class="toolTableWrap"><table class="toolTable"><thead><tr><th>Stworzenie</th><th>Zabite 24h</th><th>Zabite 7 dni</th><th>Zgony graczy 24h</th><th>Zgony graczy 7 dni</th></tr></thead><tbody>'+tableRows+'</tbody></table></div>':'<div class="mini">Brak statystyk dla tego świata.</div>')+'</div>'+(killData?.information?.timestamp?'<div class="subtleLine">Dane API: '+esc(killData.information.timestamp)+'</div>':'');
  }
  async function showWorldActivity(force=false){
    const name=document.getElementById('activityWorld')?.value,out=document.getElementById('activityResult');if(!name||!out)return;
    const req=++worldRequestId;out.innerHTML='<div class="modernEmpty">Pobieram dane świata '+esc(name)+'…</div>';
    try{
      let cached=worldActivityCache.get(name);
      if(force||!cached||Date.now()-cached.ts>5*60*1000){
        const [worldData,killData]=await Promise.all([tibiaJson('/world/'+encodeURIComponent(name),15000,1),tibiaJson('/killstatistics/'+encodeURIComponent(name),15000,1)]);
        cached={ts:Date.now(),worldData,killData};worldActivityCache.set(name,cached);
      }
      if(req!==worldRequestId)return;renderWorldActivity(cached.worldData,cached.killData);
    }catch(e){if(req!==worldRequestId)return;out.innerHTML='<div class="modernEmpty">Nie udało się pobrać statystyk świata: '+esc(e?.message||'API error')+'</div>'}
  }
  document.getElementById('activityWorld').addEventListener('change',()=>showWorldActivity());
  document.getElementById('activityRefresh').addEventListener('click',()=>showWorldActivity(true));

  setStatus('TibiaData API • pobieram listę mobów…','busy');
  // ---- Daily boosted creature + boss (zmieniają się codziennie po server save, więc zawsze na żywo z API)
  async function loadBoosted(){
    const cEl=document.getElementById('boostCreature'),bEl=document.getElementById('boostBoss');
    if(!cEl||!bEl)return;
    const card=(el,kind,name,img)=>{el.classList.toggle('off',!name);el.innerHTML=(img?'<img alt="" src="'+esc(img)+'" onerror="this.remove()">':'')+'<div style="min-width:0"><div class="bk">'+kind+'</div><div class="bn">'+esc(name||'brak danych')+'</div></div>'};
    try{
      const d=await tibiaJson('/creatures',15000);const b=d?.creatures?.boosted;
      if(b?.name){const nm=singularize(String(b.name).trim(),String(b.race||'').trim())||String(b.name).trim();card(cEl,'Boosted creature dziś',nm,validImg(b.image_url)?b.image_url:'');cEl.disabled=false;cEl.title='Kliknij, aby dodać do listy mobów';cEl.onclick=()=>{addMob(nm)}}
      else throw new Error('brak pola boosted');
    }catch{
      const race=LOCAL.boosted;let nm='';if(race){for(const [n,r] of LOCAL.races){if(r===race){nm=n;break}}}
      card(cEl,'Boosted creature dziś',nm?nm+' (z danych lokalnych)':'',nm?(creatureMeta.get(nm)?.imageUrl||''):'');
      if(nm){cEl.disabled=false;cEl.onclick=()=>addMob(nm)}
    }
    try{
      const d=await tibiaJson('/boostablebosses',15000);const b=d?.boostable_bosses?.boosted||d?.boostable_bosses?.boosted_boss;
      if(b?.name)card(bEl,'Boosted boss dziś',String(b.name).trim(),validImg(b.image_url)?b.image_url:'');
      else throw new Error('brak pola boosted');
    }catch{card(bEl,'Boosted boss dziś','','')}
  }
  // ---- Sprzedaż lootu: log z Hunt Analyzera -> najlepszy NPC dla każdego itemu, pogrupowane po NPC
  const SELL={rows:[]};
  function parseLoot(txt){
    const L=txt.split(/\r?\n/),i=L.findIndex(l=>/looted items/i.test(l)),src=i>=0?L.slice(i+1):L,m=new Map();
    for(const l of src){const r=l.match(/^\s*(\d[\d,.]*)\s*x\s+(.+?)\s*$/i);if(r){const n=r[2].toLowerCase(),q=parseInt(r[1].replace(/[,.]/g,''))||0;m.set(n,(m.get(n)||0)+q)}else if(i>=0&&l.trim()&&!/^\s/.test(l))break}
    return m}
  async function sellCalc(){
    const out=document.getElementById('sellResult'),m=parseLoot(document.getElementById('sellInput').value);
    if(!m.size){out.innerHTML='<div class="modernEmpty">Nie znalazłem itemów. Wklej log z Hunt Analyzera (sekcja „Looted Items”) albo listę w formacie „3x item”.</div>';return}
    const names=[...m.keys()].filter(n=>!/(^|\s)coins?$/.test(n));
    out.innerHTML='<div class="modernEmpty">Sprawdzam NPC dla '+names.length+' itemów…</div>';
    const res=[];let k=0;
    await Promise.all(Array.from({length:6},async()=>{while(k<names.length){const raw=names[k++];let c=await canonItem(raw);if(c===raw){const t=raw.replace(/^(an?|the)\s+/,'');if(t!==raw)c=await canonItem(t)}let d;try{d=await getItem(c)}catch{d={sellers:[]}}res.push({name:c,q:m.get(raw),d})}}));
    SELL.rows=res;drawSell()}
  function drawSell(rows=SELL.rows,out=document.getElementById('sellResult'),city=document.getElementById('sellCity').value){
    if(!rows.length)return;const G=new Map(),none=[];let total=0,cnt=0;
    for(const r of rows){const f=(r.d.sellers||[]).filter(s=>s.price!=null&&(!city||s.city===city));if(!f.length){none.push(r);continue}
      const b=f.reduce((a,x)=>x.price>a.price?x:a),key=b.name+'|'+(b.city||'');if(!G.has(key))G.set(key,{name:b.name,city:b.city,sum:0,rows:[]});
      const g=G.get(key),v=b.price*r.q;g.sum+=v;g.rows.push({r,price:b.price,v});total+=v;cnt++}
    const groups=[...G.values()].sort((a,b)=>b.sum-a.sum),row='display:flex;justify-content:space-between;gap:10px;padding:3px 0';
    out.innerHTML='<div class="partySummary"><div class="partyStat"><div class="n">'+nf.format(total)+' gp</div><div class="l">łącznie u NPC</div></div><div class="partyStat"><div class="n">'+groups.length+'</div><div class="l">NPC do odwiedzenia</div></div><div class="partyStat"><div class="n">'+cnt+'</div><div class="l">itemów sprzedanych</div></div></div>'+
      groups.map(g=>'<div class="transferGroup"><div class="transferFrom">'+esc(g.name)+(g.city?' ('+esc(g.city)+')':'')+' <span>— razem '+nf.format(g.sum)+' gp</span></div>'+g.rows.sort((a,b)=>b.v-a.v).map(x=>'<div style="'+row+'"><span>'+x.r.q+'× <a href="'+wiki(x.r.name)+'" target="_blank" rel="noopener noreferrer">'+esc(x.r.name)+'</a></span><span>'+nf.format(x.price)+' gp/szt • '+nf.format(x.v)+' gp</span></div>').join('')+'</div>').join('')+
      (none.length?'<div class="status warn">Bez kupca'+(city?' w tym mieście':'')+' (market albo zostaw): '+none.map(r=>r.q+'× '+esc(r.name)).join(', ')+'</div>':'')+
      '<div class="subtleLine" style="margin-top:8px">Dla każdego itemu wybrany jest NPC z najwyższą ceną. Coiny pominięte. Ceny z marketu mogą być wyższe — sprawdź w zakładce „Sprawdź cenę”.</div>'}
  document.getElementById('sellCity').innerHTML=document.getElementById('lootCity').innerHTML;
  document.getElementById('sellCalc').addEventListener('click',sellCalc);
  document.getElementById('sellCity').addEventListener('change',()=>drawSell());
  document.getElementById('sellClear').addEventListener('click',()=>{document.getElementById('sellInput').value='';document.getElementById('sellResult').innerHTML='';SELL.rows=[]});
  // ---- Rashid: lokalizacja zależy od dnia tygodnia; dzień zmienia się o server save (10:00 czasu środkowoeuropejskiego)
  const RASHID=[
    {city:"Carlin",where:"depo, piętro wyżej"},                       // niedziela
    {city:"Svargrond",where:"tawerna Dankwarta, na południe od świątyni"}, // poniedziałek
    {city:"Liberty Bay",where:"tawerna Lyonela, na zachód od depo"},    // wtorek
    {city:"Port Hope",where:"tawerna Clyde'a, na zachód od depo"},      // środa
    {city:"Ankrahmun",where:"tawerna Arito, nad pocztą"},               // czwartek
    {city:"Darashia",where:"tawerna Miraii, na południe od gildii"},    // piątek
    {city:"Edron",where:"tawerna Mirabell, nad depo"}                   // sobota
  ];
  function tibiaDayIndex(){
    // czas ścienny w Europie Środkowej -> minus 10 h (server save) -> dzień tygodnia 0=niedziela
    const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
    return new Date(Date.UTC(+p.year,+p.month-1,+p.day,+p.hour-10,+p.minute)).getUTCDay();
  }
  function renderRashid(){
    const el=document.getElementById('boostRashid');if(!el)return;
    const i=tibiaDayIndex(),t=RASHID[i],n=RASHID[(i+1)%7];
    el.innerHTML='<div style="min-width:0"><div class="bk">Rashid dziś • jutro: '+esc(n.city)+'</div><div class="bn">'+esc(t.city)+'</div><div class="bk">'+esc(t.where)+'</div></div>';
  }
  renderRashid();setInterval(renderRashid,60000);
  setTimeout(loadBoosted,0);
  function updateMeta(){const m=document.getElementById('resultMeta');if(!m)return;let b=null;const rows=lootRows();for(const r of rows){const p=state.items.get(r.item)?.sellPrice;if(p!=null&&(!b||p>b.p))b={n:r.item,p}}m.textContent=state.mobs.length+' '+(state.mobs.length===1?'mob':'mobów')+' • '+rows.length+' unikalnych itemów'+(b?' • najdroższy: '+b.n+' ('+nf.format(b.p)+' gp)':'')}
  var SKEY='tibiaLootInfoStateV1',RKEY='tibiaLootInfoRecentV1',restored=false;
  function saveState(){if(!restored)return;try{localStorage.setItem(SKEY,JSON.stringify({mobs:state.mobs.map(m=>m.name),sort:state.sort,city:state.city,npcMode:state.npcMode}))}catch{}}
  function restoreState(){let x={};try{x=JSON.parse(localStorage.getItem(SKEY)||'{}')}catch{}restored=true;for(const[k,id]of[['sort','lootSort'],['city','lootCity'],['npcMode','npcMode']])if(x[k]){state[k]=x[k];const el=document.getElementById(id);if(el)el.value=x[k]}(x.mobs||[]).slice(0,30).forEach(n=>addMob(n));renderAll()}
  ['lootSort','npcMode','lootCity'].forEach(id=>document.getElementById(id).addEventListener('change',saveState));
  function recent(){try{return JSON.parse(localStorage.getItem(RKEY)||'[]')}catch{return[]}}
  function rememberPrice(n){const r=[n,...recent().filter(x=>x!==n)].slice(0,8);try{localStorage.setItem(RKEY,JSON.stringify(r))}catch{}drawRecent()}
  function drawRecent(){const el=document.getElementById('recentPrices');if(!el)return;const r=recent();el.innerHTML=r.length?'<span class="mini">Ostatnio:</span>'+r.map(n=>'<button type="button" class="chipBtn" data-recent="'+esc(n)+'">'+esc(n)+'</button>').join(''):'';el.querySelectorAll('[data-recent]').forEach(b=>b.onclick=()=>{itemSearch.value='';showPrice(b.dataset.recent)})}
  function bindNav(input,box,onEnter){input.addEventListener('keydown',e=>{const items=[...box.querySelectorAll('.suggestion')],open=box.style.display==='block'&&items.length;if(e.key==='ArrowDown'||e.key==='ArrowUp'){if(!open)return;e.preventDefault();let i=items.findIndex(x=>x.classList.contains('active'));items[i]?.classList.remove('active');i=(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;items[i].classList.add('active');items[i].scrollIntoView({block:'nearest'})}else if(e.key==='Enter'){e.preventDefault();const a=open&&items.find(x=>x.classList.contains('active'));if(a)a.click();else onEnter()}else if(e.key==='Escape'){box.style.display='none'}})}
  bindNav(mobSearch,mobSuggestions,()=>{});bindNav(itemSearch,itemSuggestions,()=>showPrice(itemSearch.value.trim()));
  document.addEventListener('click',e=>{if(!e.target.closest('.searchWrap'))document.querySelectorAll('.suggestions').forEach(b=>b.style.display='none')});
  document.addEventListener('keydown',e=>{if(e.key==='/'&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||'')){const pv=document.getElementById('appPrice').style.display==='block';e.preventDefault();(pv?itemSearch:mobSearch).focus()}});

  // ---- Stash ze screena: siatka slotów -> sprite'y itemów + odczyt liczb ----
  const STASH={rows:[],libP:null,wikiCatalogP:null,id:0},LKEY='tibiaLootInfoStashV6';
  // Dwa wzorce startowe pochodzą z oryginalnego screena i zostały potwierdzone
  // przez użytkownika: Red Crystal Fragment (70) oraz Small Diamond (348).
  const STASH_BOOTSTRAP=[
    {n:"Red Crystal Fragment",quantity:70,mode:"full",data:"VEIDAUYAIACVlZaKiop+fn57e3x1dXZxcXJxb3BycHJycHBycHB4c3J0cnBpbmpxdnJ5eXhoaGZ5e3h9gH5ucHCDg4Rua2xwbnB3dXZvbW50cXKDgIJ7eHqEgYKRjpKal5qgnaBnZGiPj5CAgIBzc3RxcXJra2xmZmZnZGZoZmZoZmRqZWRsZWZ1Z2o6ICguHR5rWFxpYGJiYmBgZWJhZGRwc3JoaGhoZmZraWpdW1xaWFhjYWJmY2RvbW58eXyFgoagnaBnZGiFhYZxcXJkZGRiYmJcXFxXV1hYVVZZVlhZV1ZZV1ZcXFovHR7/xuLUbYxUHShmTVJNRERNTUxXWFZcXFpjYWBOTExcWlxTUVJWVFZmY2RaWFhjYWJwbXJ5d3qgnaBnZGh+fn5oZmZdWFpcVVhTUVJNTU5MTExLTk5NTUxOTEwfHR7/9//jc5TAPWbLbopOHSRmT1JUTUxSSUpPPkJkRU5JIy4zHR4zHR5CKjJWSE5SSk5YVVZkYmZua26gnaBnZGh0dHRva2xiUlheS1JSSk5ISEhBSEY+SEZAR0RGREQdHR5+UVz/4/y/UXKvMlimQF46HR5kV1g0HSIyHR5MHR59HTSgL1SaN1aAP1RBHSZZSlBZVlhjYWJ4dnihnqJoZWh0dHRva2xiUlheS1JTSU5KR0hER0ZBRkZDRkRJQ0Q2HyKAU15XHSj/yea8NmC4PmJQHSYuHR5YKDaPRFyxPWLgWoatJ1KLHUBbHS49HSRXS1BZVlhjYWJ4dnihnqJoZWhzdXRsbGxcVVhYTlJVSU5QREhOQkZNQUZJQ0RNQUQzHSBgOEJrMkBnHSjYXIC0PV5XHSJhJTaTRFqUME7aY4Z+HSptHShxK0A0HSJHR0ZRTlBZVlhjYWJ4dnihnqJqZ2x0dHRsbGxZVlhSTVBPSEpNREhOQkZLQUZJQ0ROQERWNz5BHSBhKzZpHTBwHSTPZIJ5K0BaHSSXPVj/w+B7HTB3HTZtKD4/HSJGRERBTkhMT05YVVZiYGJ4dnignaBraWx1cnRtamxYVVZOTk5GS0pBSEZIT04+Q0I2OTZRQ0RDHSJEHR5FHR5VHSBkHSaZPlaKO1BgHSh0IzpqHTJdHSpnKzw9HR5ELzI9Ozg5PjpNTUxWVFRiYGJ4dnignaBtam52cnRuaWxYVVZLTk5ATEg7SUZARURUS040HR5IHSKTSly/cYSLR1hWHSZSHSBvKzyTTF5cHSJjHSJqHShUHSBBHR5oQEo2HSApHR4wIiJQSkpVU1JhX2B4dnifnKBua251cnRuaWxZVFZLTk49Tkg9SUZMO0I6HR7XaYy9OWKQHTrMY4CENEZaHSpEHR5KHSJ4P0ppHSyQHTLAM1zVZYRvHS5LHR5nKzyDRVY3HR5YR0xWVFRhX2B4dnifnKBycHR1cnRuaWxbVFZNTU5ATEhDRUY1HR7CdZC+OmTAK1r/uN5+HS5sHShgHSZbHSRZHSRHHR5tHSq1N1rgV4CfL05wHSh7IzxuHTSTRFpeJTRcR0xWVFRhX2B2dHSem551cnZxb3BlYGJoYGRTT1BWVlZNP0QwHR60bobUd5T/7P9zHSp9HTZvHSihN1LkXYKsJ0p1HSZZHR5ZHR7/4/ZkHSp6Ijp4HS6UME6IPlI4HR5aSk5YVlRhX2B1cnSem553dHiGhIZkYmReWVxgW15DPkBLPEIuHR7/3O7/9P9uJDhlHSh5JDpYHR6BHTTyZYyvHUS0NFbSaYRlHS5UHSRvKDpxHTB3HSTRYIJpJjg1HR5YTU5ZV1ZhX2B0cXKcmp55d3qAfoB1cnRJREZTUVJBQ0JLTk5JREYsHSB9T1yKSlxwJzpcHSZVHSZoKzhqHSr/ttLEPGLCO2DSZIJlHSBuHS5yHSjpZo63QmZIHR5TPkJYT1BaWFZiYGJ1cnSfnKB9en52dHQpHSAzHR45HSBXP0hVSU5LRkg+NTgwHR5FHSJWHSa/f473ytJQJixmLjhsHSr/3v/vZY7gcJBuHShhHSDKaIKzMlqlNFY/HR5QQEJWT1BaWFZiYGJ2dHSgnaB9en5vbW41HR7EYYKqOWBRHR49HR43HSBUQEg9NjYpHR5aKTZcITBLHSZEHR5qLzxvHjR5HSr/6v//0ehdHS5lIDSRPlafMVKjQV5LHShMPD5VTk5aWFZjYWJ3dXahn6B+fHx7eHpDHSqnO2DhYo7/wuTPfZiLO1ZNHSZONjwoHR5MHR5ZHSRUICxQHyg/HR5wIjajRF6ZPFZPHR5SHSBTHR5tHS7KaIRYHR5NJS5kU1RVTk5aWFZjYWJ4dnihn6CAfoB3dXYyHSJoJjx1I0BeHTD/7f/wbJi3NWJgHSxoJTiIHTx/HTZaHSxQHyhcHSZfHSJkHSZfHSKRO1ShP1yyOFyLHThfHR5FHR5CHiZXSkpTT05YWVZjY2R4eHihoaKBgYJ1cnRsXmRHIC5lMEJZIjRfHSj/3v/vXYymP2BnHSbMVXiyPWB5KDxVHSRjITKycoKMUV5EHR5yLUB3ITqvP2Dfc5SQRFqFVmJtVlosIyJSUE5YWVZjY2R4eHifn6CCgoJ1cnRtYWY9IChVKjZVIjJaHSp3HTL/ut7WbY5sHSZ3HS7/6f/gbpCjRmJTJDAzHSAhHR4jHR41ICIzHR5CHR5RHSiXanhzVl4tIyQgIR4dHR4dHR5tcGx1eHaeoKCDhYZ2dHRqY2ZjUFQtHR5cNEBPHSpUHSbAboiWO1hlHSRoHSprHSj/5v/Sbow/HSDPycbg2djh3dra2tbc2NTj0NItHR5HLTQnHR7QzMzV19TS1dLa3dodHR5zdnKdn56Eh4Z0dHRnZGZiW1xXS04gHR5QMTpcMT6NWGhNHSJYHShcHSphHSh9HTj/2PBMIiwnHR4hHR4iHR4iIB7Uz8zi1NQwHSAwHSLcztLX09IrKyonKijX2tbW19QmJySdnZ6Hh4h3d3hlZWZhZGJOTkxFPj4nHR42ISYxHR5dN0JFHSReKjhpLDxcHSixbH5OHShPMDZYRkglHR7Y1NLe2tgkHh4vJiYiHR7LxMTa1tYgHh4fHR7T09Lb2dgjISCem5yMiop7e3xmaGhRVlJMUU5GSUZCQ0BBOjpDODpFNzpKNDoxHR5DHSZjNkRPHSxpL0BRITA/JSwdHR7a09TY1NQdHR49QD4dHx7U1NLb2dglICAlHh7b1NTg3NwoJCSfm5qVkJCAgIBpbGxXWlZRVlJKT0xISkhISEZJSkhLSUhOR0hRQEROOT4tHR5BICp7PVBeIDI5HSLazM7d09QdHR5OU1BAR0QdIR7R1tLb2dgmICAlHh7d09Ti29wqIyShmpqZkpKFhYZwcHBgXlxbWVhVU1JRT05OTkxPT05PT05RT05MRUZoYWJISEY4JSqGRVr/7P9FIyzYyczp4OIwLCxKT0xlb2odIh7P19Lb2dgmICAlHh7b1NTi29wqIyShmpqZkpKIiIhzc3RkYmJhXVxcV1ZVU1JUUlJTU1JTU1JTU1JUUlJPT05cZ2JWT1A8HR5FHR7iyM7m29wsIiReWVpFSkZLVVAdIh7R1tLb2dgmICAlHh7Z1dTg3NwoJCSfm5qXk5KGhoZ/f4BqamhraWhta2ppZ2ZkYmJiYGBiYGBjY2JmZ2RkZmRma2hvb2x2aGoxISTRyMjX0dI0Li5oZGRRVFJXX1pbYl4lKCTY1tTe2trV0NDRz84oJiSGhIScmpqVk5KXl5h6enp6e3h6e3h9e3p7eXh5d3Z4dnZ4dnZ4dnZzdHJucW5wdXJ2e3hyeHRvcnAkJCIuLCp7d3Z5d3Z4eHZ2eXZoa2hra2ooJiQrKSgdHR4dHR6AgH6QkY6bm5qUlJKipaSSlZShoaChoaCloqKloqKloqKloqKmpKKmpKKhoaCbnpyfoqCipaKipaKgo6CpqaicnJqgnpyurKqen5yjo6KfoJ6cmpqhn56cmpqdnZyfoqCWmJaipaKZnJqSlZJgY2JXWVhjY2JjY2JmZGJnZWRpZ2ZraWhraWhsbWpucW5tcGxwc3B2eXZ2eXZ5e3h0dXKIiYZ/f35/f36Afn6Afn6Rj46QjoyDgYCSkI6NjYyMj4ydo6CYnZqYnZqRlpL//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////w==",seed:true},
    {n:"Small Diamond",quantity:348,mode:"full",data:"VEIDAVwBIACNjoyNjoyHioZ+gH5wcnBmaGZ1dHZ1dHZ1dHZ2dnZ3dnh3dnh2dnZ1dHZ2dHh2dHh3dnp1dHhzcnZycnRzcnZycnR2dHZ6dnh2dHZ5dnh1cnR+fH6MioyTlJKToJhXYliGiIZ5fHhramxnZmhiYmJfXmBfXmBiYmJoaGhramxYVlpjYmZpaGxkZGZgXmJfXmJpaGxpaGxkZGZkZGZiYmJdXF5kZGRkZGRkZGJkZGJtampzcHB6eHaEhISeoqRgZGaAgoBydHJkZGRgYGBbWlxYWFhWVlZZWFpbWlxcXFxYVlpSUFRUVFZdXGBTUlZUVFZFREhRUFRSUFRZWFxfXmBdXF5UVFRUVFRUVFJUVFJhXl5tampzcHB4eHiZmqBcXGJ+gH5rbmpdXF5ZWFpUVFRSUlJRUFJPTlBNTE5MTExTUlZKSExHRkpNTFBVVlhPUFRYWl5HSExAQEZGSEpKTExQUlJKSkhKSkhKSkhKSkZRTkxhYFxtamhxcnCbnKBdXmR3eHZiZGRUVFRPTlBLSkxISEhISEhHRkhDQkQ+PkBGRkhKSExFREg5ODw3ODogIiQgIiZERko6PEA6PEA6PD4/QEBGRkZGRkRGRkRGRkJIRkJRTkxhYFxrbGqbnKBdXmRzdHZlaGhUVFZPTlI9PD5NTE5HREhRTlJHRko6OjxIREpDQEZAPkRNTFIbGhz///////8kJipLTFJBQkg+QEI6PD5GRkZNTE5CQD5OSkpMSkpWVFJmZGJwcHCcnKJlZmxydHRkZmZOTlBTUlZISEhEREREQEZMSk46Oj5FREpIREhHQko/PkQiICb///+opqz///8iIihCREhJSlBDREggIiQcHBxNTE5JRkZFQkJHRERQTkxgXl5qamqWmJxfYGZzdHZlaGhRUFRNTFBOTlBBQERCPkBFQkY+PEQ6Oj5FQkZAPEAiICYbGiAbGh7///+0trwfICgbGh4eICQeICL///////8sLCxDQEBHRERMSkpWVFJmZGJwcHCcnKJlZmxxcnJjZGRaWFxDQkZLSk5HRkpBPkBAPEBNSlYkIiobGhxFQkQeHiT///////8jIirMzNQcHCT///////8rLDKcnqD///8vLjA0MDJDQEBLSEhWVFJlYmJxcHKcnKJmaGxxcHRjYmZUVFZHRkpFREhDQkY+Pj5GREobGiL///////8kJCL///+qqLD///8oJjAbGhz///+gnqb///8nJiz///+7ur4kJCZHRkhOTk5KSkpUVFRiYmJ1dHicnKJsbnJycnRkZGZUVFZHRkpFREhDQkZFREgdHCL///+wrrggICD////MytD///+7uMYbGiAbGh7NzNT///+4tr4pKC4qKC4bGh4bGhwyMjJKSkpKSkpVVFZiYmJ3dnqdnqRucHRzcnZmZGhUVFZHRkpFREhDQkYkJCb////d2uj///8iIiL////////m5O4nJDL///////8nJDDU0tzNzNQpKC7///////82NDhAQEA8PDxLSkxVVFZhYGJ2dHidnqRucHRzcnZmZGhUVFZHRkpDQkZDQkgjIij///////8kIir///8lJCghICYbGiD///+ysLr///8cGiQcGiQbGhz///+2tLr///8iIiQbGhxMTExMTExVVFZgYGBzcnacnKJucHRzcnhmZGpVVFpWVlpBQEZDQkg3NjwjIigjIib///+npq7///8pKDD////W1N7///+5uMIbGiIhHir////Z2OD////AwMQiICb///8sLC5NTFBUVFZfXmJycnSbnKB4eH5ycnZkZGhYVlxRUFZFREpBQEhFREwoJiz////W1tb////AvsooJiz////////W1ODU0twpJjIbGhz////////o5u7a2N4bGh7///8kJCZOTlBUVFZdXGBwbnSZmqJ4eH5ycnRkZGZaWFxKSExMTE4+PEI/PkgoJi7////////f3OrW1OQeHiQbGhwjIiobGiYpJjQkIi6koq4oJjAbGiAdHCQcGiAbGhyopqokJCZPTlJUVFZcXF5vbnSZmqJ4eH5ycnRkZGZbWl5GRkhRUFQ8OkBAPkogHigeHh4bGhwbGiQbGiYcGiL///8iICoiICz///////8oJjL///+mpK7///8lJCopKC4eHiIbGhxPTlJUVFZcXF5ranCXmKB4eH5ycnJkZGRYWFhKSkpGRkZAPkQjIC7///+tqrj///8kIDT///+uqrr///8oJDT///+9usj///8nJDLHxNL///+9vMQnJiz///////8qKixTUlZaWFxoZmpoZmyUlJx6fIBycnJkZGRPTlBRUFJAQEAgHiT////Nytr///8nJDb////LyNr///+9usoqKDbMytj///+9usgqKDQeHCjY1t7LytIjIiicmqD///8vLjJYVlppaGxiYmRqaG6XmKCAgoZzdHJmZmRPTlBRUFJAQEIgHiL////////g3ugyMDz////////Z1uTPztodGij////c2ubLyNYgHij///8dHCQlJCoeHiT+/P+urLAkJCY/PkJPTlJnZmptbHKZmqKChIhzdHJmZmRWVlZNTE5GRkZAQEIbGhwcGiAbGh4bGiIcGiIbGiAgHiYeHCgeHCgdGigbGiAbGiAbGiQbGiIrKjL////////a2N4uLDAbGhwbGhwbGh51dHhrbHKXmqCBhIhzdHJmZmRZWFhNTExISEZDQkQ5ODobGhzT1Nbe4OTf4ObT1NglJiz///+pqrAbGiT////MzNYhHirU0topKDAlJCobGh4eHiLV1NjW1tjh4OTNzNAdHCBzdHqXmqCBhIhzdHJmZmRZWFhOTkxISEZDQkIkJCLR0NDd3uAjJCQbHBzMztDk5ugtLjT///8nKDD///8iIirNzNTY1t4nJC7///8oJirU1Nbd3OAqKiwbGh7Ewsba2twqKjCUmJ6Dhop1dHRnZmZZWFhOTkxISEZDQkJFRkIdHhwbGhwbHhwbGhzT1NTY2todHiLMztDR0tgdHiTMzNLV1Nrc2uAiICaTkpgrKi7OztDk5OYcHB4dHCDPztLi4uQkJiqUmJ6FiIx1dHRnZmZZWFhOTkxISEZDQkI/QDxEREAcHhzP0s7V2NTe4N4lJigcHh4gIiQbGhzHyMwiIijU0tjS0NYrKjD///+0srYnJirMzM7U1NbT0tba2twbGhxtbnKTlpqGio50cnJmZGRiYGJYVlZRUFBLSkpHSkZNTkxKTEobGhwdHh7V1tbR1NQmKCgbGhzQ0tIjJCQbGhzV1trNztIjJCjR0tgjIibV1NjT0tQvLjAbGhzT0NLT0NIkJCaQlpqIjpB5dnhsaGpgXmBWUlROTkxISEZPUFIiJCQbHBxERkYgIiLQ0tLX2toeICAcHh7HyMjh4uLe4ODX2NzU1NrY2t4uMDQbGhzS0NTV1NYoKCghHiDS0NLl4uQgHiKPlpiJkJCAfH52dHZraGpgXmBZWFpTUlQbGhzNzs7V1tYgIiIbHBzT1NTh4uIlJihUVlYbGhwbHBwbHBzMztDf4OQiJCZCREYgHiLW1tjd3N4kJCQbGhzOysze2twpKCyPlpiMkpSDgIJ8enp5dnhubG5nZmhhYGJlaGggIiLKzMzb3NzW2NjU1tYlJihbXFxfYmJiZGReYGAgIiLR0tbW2NomKCpcXmBgXmIhICTR0NLb2tzd2tzW0tQlIiR+foCOlJiOlJaVkpSRjpB8enp3dHZ4eHh4eHhxcnJqbGweIiIbGhwcICAbGhxxdnZqbm5tcnBtcnBtcnBtcnAbGhwbGhxtbnJwcnR3dnh1dHYgICAeHh4gHh4bGhyAfH6MjI6VnJ6UmpykoKKhnqCfnJ6amJqbmpybmpyeoKCipKSZnpydoKCboKCeoqKboKCdoKCanp6ZnpyZnpyZnpyZnJ6WmJqeoKKbnJ6fnqCioqKampqdnJ6urK6dmpyempybmp6iqKyboqJZVlhYVlZkYGJfXF5gYGBgYGBkZmZgYmJmampkaGhhZmRmampvdHJ0eHh7gH57gH57gH57gH5/gICChIR6fHx+gICDgoR/foCHhoiEhISJhoiSkJKQjI6WlpiXmp6Tmpr//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////w==",seed:true},
    {n:"Small Ruby",quantity:139,mode:"full",data:"VEIDAYsAIACOjo6EhoZ+fn54enhwcmxucG5ucG5ucHBucHBubm5ubm5ubm5wcHBydHRydHRsbm5ucHBycnJydHR0dnZwcHBycnBwcm5qbGpucG5ucG50dnR8fnp6eniMkIqWnpZYXl6EhoaAgoJ2dnZsbGpgYl5eYF5eYF5eYGBeYGBeXl5eXl5eXl5eXl5eYGBeXl5YWFhaWlpcXl5eXl5gYGBcXFxgYmBgYl5aXFheYF5eYF5mZmRydHJ0dHKEiISYnphYYGCAgoJubm5maGhgYmBYWlhYWFZYWFZYWFhYWFhWWFhWWFhWWFhWWFhUVlZSVFROTk5OUFBQUlJSUlJUVlZQUFBYWFZWWFZQUlBWVlRMTkpWWFZmZmRqamh2enaUmpRWXl50dnZwcHBeYGBWVlRSVFBISkpISkpISkpISkpISEhISEhKSkpKTExMTExOTk5QUFBQUFA8PDpAQD5ERkRISkhOTkxKSkhERkRCQkBERkRQUE5UVlRmaGZydnCUmpReZmZ0dHRkZmZSVFRKSkhGSEhGSEhGSEhGSEhGSEhERkZERkZERkZERkY6Ojo6Ojo6Ojo6OjhISkhERkRAQD48PDpISEZERkRERkJCQkBCREJMTkpSVFBkZGJscGqSmJJeZmZ2dnZkZGRSUlJISEhEREREREZEREZEREZEREZCREZCREZCREZCRERCQkBCQkBCQkBERkBGSERERkJAQDw8Pjg+QDxAQD5EQkJCREJAQD5ITEZOUE5gYmBmamSUmpReZmZ0dHRmZmZUVlZITEpGSkg+QEI+QEI+QEI+QEI+QEI8QEA8PkA8Pj5CPjpEPDpCPjo8Pjo8QDo+QjxESEJISkY4ODg+OjxCQEJGRERAQD5ISkRQUExgYFpiZl6UmpRgaGh0dHRkZGZQVFRESkpASEg2QEA2QEA4QEA6QEA6QEI2PkA2QEA4OjokGBguGBhIPjo6OjQ8Rjw+Sj40PjQ4PDY+Nj5GOkRIQkY+PD5AQkBISEJUUEZiXlRucmiUmpRocHB0dnZkZGZSUlRGSEpCSEg6QEA6QEA6QEA6QEA6PkA4QEBATkoiJCD/9viKZmoyGBgkGBg8PDQ2OC4kHhgkGBhIOkI+Mjw2MDQ4NjZEQkBKRkJWUkhgXlRucmiUmpRocHB2dHZkZGRUUlJISEhGRkZAPj5APj5CPj5APjw8PDo+REA0QDgcGhh8XmI6GBj/8PaYbnIoGBgyGhr/9PyQYGwsHCJGRkZMSkpGRkZEQkBKRkRQUkxaYFZscmqUmpZocHB0cnRmZGZUUlJISEhIRERCPDxCPjpCPjpCPjpCQDxMRkIgGBgwHhq4lJhQHiQ+GBi6how6IB42GhiQUl7Kjpw6IiY8Ojg+Pjw+PjxGQEBKRkROVE5YYFpsdGyUmpZqcHBycnBkZGJSVFBMTkpAPDpEPDpOSEQ8QDgYGBgYGBggGBj/9v+cYGpEGBj/7PCWXmREGBokGBgaGBg2GBjirLY8GBoqGBhGQD5CQEA8NjZMSEpSWlhYZmJsdHCWnJpscnJwcm5gYmBcXFpERkBCQj5GQDxIQj4kIhr///+MdnQ4GBiQTljKhI5MGByIXF7ElJZEHBweGBj///6QYmZMGBj/8vyQYGgmGBg0NDBQSkxKRkpETk5UYGBqcnCUmphqbnBwcm5maGJOUExQUkw+PDY+PDZEPDYkGBh4Ula4iI5QGB66gojmsrQ+GBimhoTmxsRCICIyGBiAVlbOkJpaGBiiOlLciJg2GhxUVFBWUFJKSExCSkxOWlpocHCSmJZqbG5wcm5iZGBWWFRGSkQ+RDw+RDxAOjYuGBiyio7ksrhOGiBCGBg8GBj/8vJEGhoqGBgmGBg2GBi4hI7wtMBQGBjUeo70qLY2GhpEQD5GREROTFBOVFZQWFpqcHCUmJhucHJwcHBeYF5UWFZITkpASkI+SEA8QDo6NjIyJCIoGBj/9Pagfn5CGBiKOkbUjJY2Ih5UTEg4GiA8GCA2GBhKKCw4GBoqGBg8MjBEQD5IRkZOUFBSUlZYWl5scHCYmpp0dHZycnJeXlxUVlRITEhCSkZCSERARkI6PDo4NDIkGBh4ZGSympxKHibGeI7qorQ8JCQmGBj/9v6wfIY8Gh4uGBgiGBhIQDw+ODREQD5GSERKUExOVFRWXFxqbnCYmpp4dnhycnJYWlpQUlJGRkZEQkRGQkRGQkRCPD4+NjYqIiSakJDQxsgyHCYmGBowGBywkJQ6GBiYSk7aiIxKGBj/9PaUdnowGhxGODgyLCpESERGUkxEWlJOYFxocHCYmpx4dnhwcHBWWFhOTk5EQkRAQEBAQkJAQEA+Ojw+NDgkGh4YGBgiGBgsGBz/9v+YZnw8GBw6GBjCfoT6tLpKGBp6TlS2kpgoGBhUQEQ+NjRCSkRCVExAXFJKYlpmcHCYmpx6dHhwcHBeXl5UVlZKSkpARkQ0RD44SkQ8REJCPkAwICZ0WmS2lqBOGCKePEjafIZEGBoeGBgaGBgeGBg4HCKoiIzcusI4GiBCMDJKQkAyOjJEVk5EYFhKYlpgaGiamJ6IgoZucHBeXl5UVlZKSkpARkQsPjo6TkguODYyMjImGh4qGBrUsLxGGBjggIb/rrJAGhwaGBgYHiIYGBgcGBgmGBgoGBhMNjpGNjgmIh4YHBgYHhgYIBhkdnBscnKYlpyKhIhucHBeXl5UVlZKSkpCRkQyODYyODY4PDoeHh7KwsTg0NYsGCJOMjpAGCAwGBgeGBjUzsrg4Njc3NLa1NA6LipSSEZYTk4iGhrIxMDO0MzU3NTa4NwqMC5scHCcmqCGfoRucHBcXl5SVFRISkpCREQ+PD4+PD4qKiq8uLrs5ujW0NIsIig+NDo8NjwcGBja0tDY0MokIhgYGBjOysLi3NgyLiwiHhzS0MzOzsokIh4YGBjQzs7U0tIqKCyOjI6UjpB2dnZcXl5SVFRISkpCREQ+Pj5AQEBEQkQYGBjQztDW1tYsLC4+PD46Ojo6OjocGhgcHBgYGBgYGBjOzsrMysY0NDAiIh7Ewr7a2NQcGhgiHhzMyMja2NYoJiaWlJaKiIZ2dnZeYGBWVlZKTExERkY+Pj5CQkJGRkYaGBrO0NDW1tYsLC48PD5ERkYuMDAwMi4aHBjExsLQ0M7c3NokJiI2NDAaGhjQ0szU0s4kIh4eGhjU0NDW0tIuLiycnJqQjo52dnZkZGRaWlpQUFBKSkpCQkJERkZISkocHh7O0NDW1tYsLCw8PDxGSEg8Pj5OUFBERkQeHhwaHBq6vLrk5uQkIiA6ODggIB62trTi4Nza2NTMysbQzMgoJiKWlpKIiIR2dnZmaGheXl5SVFROTk5ERERISEhKTEweICDO0NDW1tYsLCw8PDxMTExISEggICAaHBxGSEYeIB7IysjO0M4oKCZGREJMSkgeHBwaGBgiIh7IxsLc2NYqJiSUko6KioaAgIBubm5kZGRYWlhSVFBERERYWFhMTEwaGhrGyMjQ0tI0NDRSVFRQUFAYGhrQ0NDe3t4qLCoYGBjMzsrKzMokJCJSUlBUVFIeHhwYGBjIyMTY1tIqKCSCfHqQjoqMioaGiIh6enpycnJqamhkZmRsbGxkZGQYGBjExMTS0tLS1NTY2togICBWWFheYGAYGBjKzMzc3tzg4uDg4t4qLCpaWlheXlwYGBjKysjk5ODS0MwuLCh2cnCMhoSUkI6MjIiQkJCAgoJ6fHx2eHZ2eHRydHRubm52dnYYGBggICAeHh4YGBhoaGh8fn5kZmZubm4aHBwgIiAaHBoYGBhqamhwbmxoZmRwcG4aGhgYGBgaGBh0cm6AfHqclpSenJiQkIyalpiempqamJiWmJiYmJaGiIiampqampqSlJSQkpKcnJyampqSlJSSlJSQkpKcnp6YmJaMjoqeoJ6gop6eoJ6YmpicnJqampigoJ6MjIqenJycmpiUkpCkoKKmoqSQkpBURk5gVlxgXGBgYGBeYmBgZGRiZmZkZmhkZmhmaGhmamhobGhobGhwdHJwdHJwdHJwdHB4fnh4fnh4fnh4fniEiIaGiIaGiIiGiIiIiIiKioqOkJCSkJSUkJqUlJyMjo7//////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////w==",seed:true}
  ];
  let LEARN=[];
  try{const saved=JSON.parse(localStorage.getItem(LKEY)||'[]');if(Array.isArray(saved))LEARN=saved.filter(x=>x&&x.n&&typeof x.data==='string')}catch{}
  for(const seed of STASH_BOOTSTRAP)if(!LEARN.some(x=>x.n===seed.n&&x.data===seed.data))LEARN.push(seed);
  function stashBytesEncode(bytes){let raw='';for(let i=0;i<bytes.length;i++)raw+=String.fromCharCode(bytes[i]);return btoa(raw)}
  function stashBytesDecode(value){try{const raw=atob(value),out=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);return [2113,2119,3208].includes(out.length)?out:null}catch{return null}}
  // Feature v3: 32x32 full item area + foreground mask. Unlike the old 26x26
  // crop, it retains the entire stack pile. Different pile shapes become
  // separate learned visual variants; we do NOT assume fixed quantity bands.
  // Header: TB, v3, mode (0=OCR pixels masked, 1=whole tile), quantity, width=32.
  function stashFeatureWrap(payload,quantity,mode){
    if(!payload||payload.length!==3200)return'';
    const q=Math.max(0,Math.min(65535,Math.round(Number(quantity)||0))),out=new Uint8Array(3208);
    out[0]=84;out[1]=66;out[2]=3;out[3]=mode?1:0;out[4]=q&255;out[5]=(q>>8)&255;out[6]=32;out[7]=0;out.set(payload,8);
    return stashBytesEncode(out);
  }
  function stashFeatureSetMetadata(data,quantity,mode){
    const b=stashBytesDecode(data);if(!b)return data;
    const f=stashFeatureDecode(data);if(!f)return data;
    if(f.size!==32)return data; // legacy templates stay readable, but are never rewritten as if they were 32x32
    const payload=b.subarray(8);
    return stashFeatureWrap(payload,quantity,mode===undefined?f.mode:mode);
  }
  function stashFeatureEncode(px,mask,quantity,mode=0){
    const size=32,origin=2,corners=[];
    for(const [y0,x0] of [[0,0],[0,28],[28,0],[28,28]])for(let y=y0;y<y0+4;y++)for(let x=x0;x<x0+4;x++){const q=((origin+y)*36+origin+x)*3;corners.push([px[q],px[q+1],px[q+2]])}
    const med=k=>{const a=corners.map(v=>v[k]).sort((x,y)=>x-y),m=a.length>>1;return a.length%2?a[m]:(a[m-1]+a[m])/2};
    const bg=[med(0),med(1),med(2)],rgb=new Uint8Array(size*size*3),valid=new Uint8Array(Math.ceil(size*size/8));
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const sx=origin+x,sy=origin+y,i=y*size+x,q=(sy*36+sx)*3,o=i*3;
      if(mask[sy*36+sx]){rgb[o]=rgb[o+1]=rgb[o+2]=128;continue}
      valid[i>>3]|=1<<(i&7);
      for(let c=0;c<3;c++)rgb[o+c]=Math.max(1,Math.min(255,Math.round(px[q+c]-bg[c]+128)));
    }
    const payload=new Uint8Array(rgb.length+valid.length);payload.set(rgb);payload.set(valid,rgb.length);
    return stashFeatureWrap(payload,quantity,mode);
  }
  function stashFeatureDecode(data){
    const b=stashBytesDecode(data);if(!b)return null;
    const v3=b.length===3208&&b[0]===84&&b[1]===66&&b[2]===3;
    if(v3){const payload=b.subarray(8);if(payload.length!==3200||b[6]!==32||b[3]>1||b[7]!==0)return null;return{rgb:payload.subarray(0,3072),valid:payload.subarray(3072),quantity:b[4]+b[5]*256,mode:b[3],version:3,size:32}}
    const v2=b.length===2119&&b[0]===84&&b[1]===66&&b[2]===2,off=v2?6:0,payload=b.subarray(off);
    if(payload.length!==2113)return null;
    return{rgb:payload.subarray(0,2028),valid:payload.subarray(2028),quantity:v2?(b[4]+b[5]*256):0,mode:v2?b[3]:0,version:v2?2:1,size:26};
  }
  function stashFeatureValid(f,i){return !!(f.valid[i>>3]&(1<<(i&7)))}
  function stashFeatureDistance(a,b){
    if(!a||!b||a.mode!==b.mode||a.size!==b.size)return 1e9;
    const size=a.size,total=size*size;let sum=0,weight=0;
    for(let i=0;i<total;i++){
      if(!stashFeatureValid(a,i)||!stashFeatureValid(b,i))continue;
      const q=i*3,ar=a.rgb[q]-128,ag=a.rgb[q+1]-128,ab=a.rgb[q+2]-128,br=b.rgb[q]-128,bg=b.rgb[q+1]-128,bb=b.rgb[q+2]-128;
      const fa=Math.abs(ar)+Math.abs(ag)+Math.abs(ab)>28,fb=Math.abs(br)+Math.abs(bg)+Math.abs(bb)>28;
      if(!fa&&!fb)continue;
      const x=i%size,y=(i/size)|0;
      // The bottom-right counter is informative, but should not outweigh the pile itself.
      const w=(x>=16&&y>=19)?0.45:1;
      sum+=(Math.abs(a.rgb[q]-b.rgb[q])+Math.abs(a.rgb[q+1]-b.rgb[q+1])+Math.abs(a.rgb[q+2]-b.rgb[q+2]))/3*w;
      weight+=w;
    }
    return weight>=24?sum/weight:1e9;
  }

  // ---- Wspólna baza wzorców Stash (Supabase) ----
  // Przeglądarka korzysta wyłącznie z publishable key. Zakładana konfiguracja RLS pozwala czytać
  // zatwierdzone wzorce i dodawać propozycje; zatwierdzaniem zajmuje się właściciel w panelu.
  const STASH_CLOUD={client:null,loadP:null,lastLoad:0,templates:[],error:''};
  function stashCloudStatus(message,kind=''){
    const el=document.getElementById('stashCloudStatus');
    if(el){el.textContent=message;el.className='subtleLine'+(kind?' '+kind:'')}
  }
  function initStashCloud(){
    const cfg=window.TIBIA_SUPABASE_CONFIG||{};
    if(!cfg.url||!cfg.publishableKey||/YOUR_PROJECT|YOUR_PUBLISHABLE|WSTAW_/i.test(cfg.url+' '+cfg.publishableKey)){
      stashCloudStatus('Wspólna baza: jeszcze nie skonfigurowano. Lokalna pamięć nadal działa.');return false;
    }
    if(!window.supabase||typeof window.supabase.createClient!=='function'){
      stashCloudStatus('Wspólna baza: nie załadowała się biblioteka Supabase. Lokalna pamięć nadal działa.','warn');return false;
    }
    try{
      STASH_CLOUD.client=window.supabase.createClient(cfg.url,cfg.publishableKey,{global:{fetch:(url,opts)=>fetch(url,{...opts,signal:opts?.signal||AbortSignal.timeout(12000)})},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
      stashCloudStatus('Wspólna baza: połączono. Pobieram zatwierdzone wzorce…','busy');
      loadRemoteStashTemplates(true).catch(e=>{STASH_CLOUD.error=String(e?.message||e);stashCloudStatus('Wspólna baza: błąd pobierania ('+STASH_CLOUD.error+'). Lokalna pamięć działa.','warn')});
      return true;
    }catch(e){stashCloudStatus('Wspólna baza: konfiguracja nieprawidłowa ('+(e?.message||e)+').','warn');return false}
  }
  async function loadRemoteStashTemplates(force=false){
    if(!STASH_CLOUD.client)return 0;
    if(STASH_CLOUD.loadP)return STASH_CLOUD.loadP;
    if(!force&&STASH_CLOUD.lastLoad&&Date.now()-STASH_CLOUD.lastLoad<120000)return STASH_CLOUD.templates.length;
    STASH_CLOUD.loadP=(async()=>{
      const data=[];
      for(let offset=0;;){
        const {data:page,error}=await STASH_CLOUD.client.from('stash_templates')
          .select('item_name,feature_version,feature_data,feature_hash')
          .eq('active',true).eq('feature_version',1).order('feature_hash').order('item_name').range(offset,offset+499);
        if(error)throw error;
        if(!page?.length)break;
        data.push(...page);offset+=page.length;
      }
      STASH_CLOUD.templates=approvedTemplates(Array.isArray(data)?data:[],stashFeatureDecode);
      STASH_CLOUD.lastLoad=Date.now();STASH_CLOUD.error='';refreshLearnCache();
      stashCloudStatus('Wspólna baza: połączono • '+STASH_CLOUD.templates.length+' zatwierdzonych wzorców online. Twoje poprawki działają od razu w tej przeglądarce. Moderacja dotyczy wspólnej bazy.','ok');
      return STASH_CLOUD.templates.length;
    })();
    try{return await STASH_CLOUD.loadP}catch(e){STASH_CLOUD.error=String(e?.message||e);throw e}
    finally{STASH_CLOUD.loadP=null}
  }

  // Each manual correction stores both a number-masked 32x32 image and the complete 32x32 tile.
  // Manual counts belong to the exact pixels, never to an item name.
  const correctionKey=LKEY+':manual1';
  let corrections=new Map();
  try{corrections=new Map(JSON.parse(localStorage.getItem(correctionKey)||'[]'))}catch{}
  async function tileKey(px){
    if(!globalThis.crypto?.subtle)return stashBytesEncode(px);
    return stashBytesEncode(new Uint8Array(await crypto.subtle.digest('SHA-256',px)));
  }
  function rememberTile(r,field,value){
    if(!r.tile)return;
    const entry={...corrections.get(r.tile),[field]:value};
    corrections.delete(r.tile);
    corrections.set(r.tile,entry);
    while(corrections.size>3000)corrections.delete(corrections.keys().next().value);
    try{localStorage.setItem(correctionKey,JSON.stringify([...corrections]))}
    catch{stashCloudStatus('Brak miejsca na zapis poprawki. Działa tylko w tej karcie.','warn')}
  }
  // Match the counter-free part of a sprite, ignoring the coloured frame.
  // Subtract a fixed background sample so changing digits cannot bias the median.
  function spriteCore(f){
    if(f?.size!==32)return '';
    const bytes=[],rgb=f.rgb;
    let detail=0;
    for(let y=3;y<18;y++)for(let x=3;x<29;x++){
      const i=32*y+x;
      if(!stashFeatureValid(f,i))return '';
      let delta=0;
      for(let c=0;c<3;c++){
        const d=rgb[i*3+c]-rgb[99*3+c];
        bytes.push(d+255);delta+=Math.abs(d);
      }
      if(delta>65)detail++;
    }
    return detail>=12?String.fromCharCode(...bytes):'';
  }
  const knownCores=new Map();
  function indexCores(){
    knownCores.clear();
    for(const e of LEARN_CACHE){
      const key=spriteCore(e.feature);
      if(!key)continue;
      if(!knownCores.has(key))knownCores.set(key,e.n);
      else if(stashNameKey(knownCores.get(key)||'')!==stashNameKey(e.n))knownCores.set(key,null);
    }
  }
  let LEARN_CACHE=[];
  function stashFeatureQuick(feature){
    if(!feature||feature.size!==32)return null;const out=new Int16Array(8*8*4),valid=new Uint8Array(64);
    for(let cy=0;cy<8;cy++)for(let cx=0;cx<8;cx++){let sr=0,sg=0,sb=0,n=0,fg=0;
      for(let y=cy*4;y<cy*4+4;y++)for(let x=cx*4;x<cx*4+4;x++){const i=y*32+x;if(!stashFeatureValid(feature,i))continue;const q=i*3,r=feature.rgb[q],g=feature.rgb[q+1],b=feature.rgb[q+2];n++;if(Math.abs(r-128)+Math.abs(g-128)+Math.abs(b-128)>28){sr+=r;sg+=g;sb+=b;fg++}}
      const i=cy*8+cx,o=i*4;if(fg){out[o]=Math.round(sr/fg);out[o+1]=Math.round(sg/fg);out[o+2]=Math.round(sb/fg)}else out[o]=out[o+1]=out[o+2]=128;out[o+3]=Math.round(fg/Math.max(1,n)*255);valid[i]=n?1:0;
    }return{data:out,valid,mode:feature.mode};
  }
  function stashFeatureQuickDistance(a,b){
    if(!a||!b||a.mode!==b.mode)return 1e9;let sum=0,w=0;
    for(let i=0;i<64;i++){if(!a.valid[i]||!b.valid[i])continue;const q=i*4,fa=a.data[q+3]/255,fb=b.data[q+3]/255,fg=Math.min(fa,fb),presence=Math.abs(fa-fb)*28,color=(Math.abs(a.data[q]-b.data[q])+Math.abs(a.data[q+1]-b.data[q+1])+Math.abs(a.data[q+2]-b.data[q+2]))/3;sum+=color*fg+presence;w++}
    return w>=12?sum/w:1e9;
  }
  function refreshLearnCache(){
    LEARN_CACHE=[...LEARN.map(e=>{const feature=stashFeatureDecode(e.data);if(!feature)return null;return{n:e.n,feature,quick:stashFeatureQuick(feature),at:e.at||0,shared:false}}),
      ...STASH_CLOUD.templates.map(e=>{const feature=stashFeatureDecode(e.feature_data);if(!feature)return null;return{n:e.item_name,feature,quick:stashFeatureQuick(feature),at:0,shared:true}})].filter(Boolean);
    indexCores();
  }
  refreshLearnCache();
  function stashFind(maskedText,fullText,quantity){
    const masked=stashFeatureDecode(maskedText),full=stashFeatureDecode(fullText),bestByName=new Map(),rough=[],quickMasked=masked?stashFeatureQuick(masked):null,quickFull=full?stashFeatureQuick(full):null;
    for(const e of LEARN_CACHE){const query=e.feature.mode===1?full:masked,quickQuery=e.feature.mode===1?quickFull:quickMasked;if(!query||query.size!==e.feature.size||!quickQuery)continue;const quick=stashFeatureQuickDistance(e.quick,quickQuery);if(quick<1e8)rough.push({e,query,quick})}
    rough.sort((a,b)=>a.quick-b.quick);
    for(const x of rough.slice(0,24)){
      const score=stashFeatureDistance(x.query,x.e.feature);if(!Number.isFinite(score)||score>=1e8)continue;
      const e=x.e,key=stashNameKey(e.n),old=bestByName.get(key);
      if(!old)bestByName.set(key,{n:e.n,score,learned:true,quantity:e.feature.quantity,mode:e.feature.mode,samples:1});
      else{old.samples++;if(score<old.score){old.score=score;old.quantity=e.feature.quantity;old.mode=e.feature.mode}}
    }
    return [...bestByName.values()].sort((a,b)=>a.score-b.score).slice(0,6);
  }
  async function stashSubmitCorrection(r,featureData,mode){
    if(!STASH_CLOUD.client||!featureData||!r?.item)return false;
    const decoded=stashFeatureDecode(featureData);
    if(decoded?.size!==32||decoded.mode!==mode||!decoded.valid.some(Boolean)||
       !r.item.trim()||r.item.trim().length>120||/[\x00-\x1f]/.test(r.item))return false;
    if(!window.crypto?.subtle){stashCloudStatus('Wspólna baza: przeglądarka nie udostępnia bezpiecznego haszowania.','warn');return false}
    try{
      const digest=await window.crypto.subtle.digest('SHA-256',new TextEncoder().encode(featureData));
      const hash=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
      const {error}=await STASH_CLOUD.client.from('stash_corrections').insert({
        item_name:String(r.item).trim().slice(0,120),feature_version:1,feature_data:featureData,
        feature_hash:hash,source:mode===1?'github-pages-stash-full32':'github-pages-stash-masked32'
      });
      if(error&&error.code!=='23505')throw error;
      stashCloudStatus(error?'Ten wariant ikonki już znajduje się we wspólnej kolejce.':'Wariant ikonki wysłany do wspólnej kolejki. Pojawi się u wszystkich po zatwierdzeniu.','ok');
      return true;
    }catch(e){stashCloudStatus('Poprawka zapisana lokalnie, ale nie udało się wysłać jej online: '+(e?.message||e),'warn');return false}
  }
  function stashLearn(r){
    if(!r?.item||!r.learnTemplate||!r.learnTemplateFull)return false;
    rememberTile(r,'name',r.item);
    const q=Math.max(1,Number(r.count)||1),samples=[{data:stashFeatureSetMetadata(r.learnTemplate,q,0),mode:0},{data:stashFeatureSetMetadata(r.learnTemplateFull,q,1),mode:1}],itemKey=stashNameKey(r.item);
    for(const sample of samples){
      const feature=stashFeatureDecode(sample.data);if(!feature||feature.size!==32)continue;
      let match=-1,bd=1e9;
      for(let i=0;i<LEARN.length;i++){
        if(stashNameKey(LEARN[i].n)!==itemKey)continue;
        const old=stashFeatureDecode(LEARN[i].data);if(!old||old.mode!==sample.mode||old.size!==32)continue;
        const d=stashFeatureDistance(feature,old);if(d<bd){bd=d;match=i}
      }
      const entry={n:r.item,data:sample.data,quantity:q,mode:sample.mode,at:Date.now()};
      // Replace near-identical samples; preserve genuinely different stack-pile appearances.
      const replaceThreshold=sample.mode===0?7:3.5;
      if(match!==-1&&bd<=replaceThreshold)LEARN[match]=entry;else LEARN.push(entry);
    }
    const grouped=new Map();for(const e of LEARN){const k=stashNameKey(e.n),a=grouped.get(k)||[];a.push(e);grouped.set(k,a)}
    LEARN=[...grouped.values()].flatMap(a=>{
      const masked=a.filter(e=>stashFeatureDecode(e.data)?.mode===0).sort((x,y)=>(y.at||0)-(x.at||0)).slice(0,8);
      const full=a.filter(e=>stashFeatureDecode(e.data)?.mode===1).sort((x,y)=>(y.at||0)-(x.at||0)).slice(0,10);
      return [...masked,...full];
    }).sort((a,b)=>(b.at||0)-(a.at||0)).slice(0,1600);
    refreshLearnCache();
    try{
      // Preserve recent corrections when the browser quota is reached.
      let keep=LEARN.length;
      for(;;){
        try{localStorage.setItem(LKEY,JSON.stringify(LEARN.slice(0,keep)));break}
        catch(error){if(error.name!=='QuotaExceededError'||keep<=8)throw error;keep=Math.floor(keep*.85)}
      }
      if(keep<LEARN.length)stashCloudStatus('Mało miejsca. Zachowano '+keep+' najnowszych wzorców lokalnych.','warn');
      stashSubmitCorrection(r,samples[0].data,0).catch(()=>{});
      stashSubmitCorrection(r,samples[1].data,1).catch(()=>{});
      return true;
    }catch{stashCloudStatus("Nie udało się zapisać wzorca lokalnie.","warn");return false}
  }
  function stashMergeCandidates(visual,learned){
    const out=[],seen=new Set();
    for(const c of (visual?.candidates||[])){
      if(!c?.n)continue;const key=stashNameKey(c.n);if(seen.has(key))continue;seen.add(key);out.push({...c,matchSource:'pixel'});
    }
    for(const c of (learned||[])){
      if(!c?.n)continue;const key=stashNameKey(c.n),existing=out.find(x=>stashNameKey(x.n)===key);
      if(existing){existing.learnedScore=c.score;existing.learnedSamples=c.samples||1;continue}
      if(seen.has(key))continue;seen.add(key);out.push({...c,matchSource:'learned'});
    }
    const learnedNames=new Set((learned||[]).slice(0,2).map(c=>stashNameKey(c.n)));
    const candidates=[...out.filter(c=>learnedNames.has(stashNameKey(c.n))),...out.filter(c=>!learnedNames.has(stashNameKey(c.n)))].slice(0,6);
    return{...visual,n:visual?.n||candidates[0]?.n||null,score:visual?.score??1e9,candidates};
  }
  const GLK=Object.entries({'0':'.####.|##..##|##..##|##..##|##..##|##..##|##..##|.####.','1':'.##.|###.|.##.|.##.|.##.|.##.|.##.|####','2':'.####.|##..##|....##|...##.|..##..|.##...|##....|######','3':'.####.|##..##|....##|..###.|....##|....##|##..##|.####.','4':'....#.|...##.|..###.|.#.##.|#..##.|######|...##.|...##.','5':'.#####|.##...|.##...|.####.|....##|....##|##..##|.####.','6':'..###.|.##...|##....|#####.|##..##|##..##|##..##|.####.','7':'######|....##|...##.|...##.|..##..|..##..|.##...|.##...','8':'.####.|##..##|##..##|.####.|##..##|##..##|##..##|.####.','9':'.####.|##..##|##..##|##..##|.#####|....##|...##.|.###..',',':'##|##|##|#.'}).map(([c,t])=>({c,rows:t.split('|')}));
  const loadImg=src=>new Promise((res,rej)=>{const im=new Image();im.crossOrigin='anonymous';im.onload=()=>res(im);im.onerror=rej;im.src=src});

  // ---- Klatki ikon: TibiaWiki udostępnia grafiki w różnych formatach i rozmiarach ----
  const canFrames=typeof ImageDecoder!=='undefined';
  const imageMime=url=>{const x=String(url||'').toLowerCase();return /\.gif(?:[/?#]|$)/i.test(x)?'image/gif':/\.png(?:[/?#]|$)/i.test(x)?'image/png':/\.jpe?g(?:[/?#]|$)/i.test(x)?'image/jpeg':/\.avif(?:[/?#]|$)/i.test(x)?'image/avif':'image/webp'};
  // GIF-y mogą pokazywać różne formy stosu. Zachowujemy wszystkie klatki do 8;
  // dłuższe animacje próbkujemy równomiernie. Statyczne obrazy nie używają ImageDecoder.
  async function itemFrames(url,cx){
    if(!canFrames||! /\.gif(?:[/?#]|$)/i.test(String(url||'')))return null;
    let dec=null;
    try{
      const response=await fetch(url,{mode:'cors',credentials:'omit',cache:'force-cache'});if(!response.ok)return null;
      const type=(response.headers.get('content-type')||'').split(';')[0].trim()||imageMime(url);if(type!=='image/gif')return null;
      dec=new ImageDecoder({data:await response.arrayBuffer(),type});await dec.tracks.ready;
      const track=dec.tracks.selectedTrack,n=track?.frameCount||0,out=[],maxFrames=n;
      const indices=n<=maxFrames?Array.from({length:n},(_,i)=>i):Array.from({length:maxFrames},(_,i)=>Math.round(i*(n-1)/(maxFrames-1)));
      for(const i of indices){
        const{image}=await dec.decode({frameIndex:i});
        if(!image.displayWidth||!image.displayHeight||Math.abs(image.displayWidth/image.displayHeight-1)>.15){image.close();continue}
        cx.clearRect(0,0,32,32);cx.drawImage(image,0,0,32,32);out.push(cx.getImageData(0,0,32,32).data);image.close();
      }
      dec.close();return out.length?out:null;
    }catch{try{dec?.close()}catch{}return null}}
  function stashEntry(n,img,d,seen,fi){
    const idx=[],rgb=[],color=new Uint16Array(8),shape=new Uint16Array(16);let ws=0;
    for(let i=0;i<1024;i++)if(d[i*4+3]>=128){
      const r0=d[i*4],g0=d[i*4+1],b0=d[i*4+2],x=i%32,y=i>>5;idx.push(i);rgb.push(r0,g0,b0);ws+=(i+1)*(r0+2*g0+3*b0);
      color[(r0>>7)*4+(g0>>7)*2+(b0>>7)]++;shape[(y>>3)*4+(x>>3)]++;
    }
    if(idx.length<1)return null;const key=idx.join(',')+':'+rgb.join(',');if(seen.has(key))return null;seen.add(key);
    const L=idx.length,quick=new Uint8Array(24);for(let i=0;i<8;i++)quick[i]=Math.round(color[i]*255/L);for(let i=0;i<16;i++)quick[8+i]=Math.round(shape[i]*255/L);
    const ord=Array.from({length:L},(_,i)=>i);let r=L*2654435761>>>0;
    for(let i=L-1;i>0;i--){r=(Math.imul(r,1664525)+1013904223)>>>0;const j=r%(i+1);const t=ord[i];ord[i]=ord[j];ord[j]=t}
    return{n,img,f:fi,idx:Uint16Array.from(ord,i=>idx[i]),rgb:Uint8Array.from(ord.flatMap(i=>[rgb[i*3],rgb[i*3+1],rgb[i*3+2]])),quick,key}}
  const stashExtraImages=new Map();
  async function stashImageFallbacks(names){
    const noImage=n=>!validImg(LOCAL.items?.get(n)?.img)&&!validImg(imageCache[imageKey('item',n)])&&!validImg(stashExtraImages.get(n));
    const missing=names.filter(noImage),batches=[];
    for(let i=0;i<missing.length;i+=16)batches.push(missing.slice(i,i+16));
    // Szukaj wyłącznie właściwych plików sprite'ów, a nie ogólnych miniaturek strony przedmiotu.
    for(let i=0;i<batches.length;i+=3){
      await Promise.all(batches.slice(i,i+3).map(async part=>{
        const titles=part.flatMap(n=>['gif','png','webp'].map(ext=>'File:'+n+'.'+ext));
        try{
          const d=await apiJson(F+'/api.php?action=query&format=json&origin=*&redirects=1&prop=imageinfo&iiprop=url&titles='+encodeURIComponent(titles.join('|')),12000,2);
          const norm=new Map((d?.query?.normalized||[]).map(x=>[x.from,x.to])),red=new Map((d?.query?.redirects||[]).map(x=>[x.from,x.to])),found={};
          for(const pg of Object.values(d?.query?.pages||[]))if(pg.imageinfo?.[0]?.url)found[pg.title]=pg.imageinfo[0].url;
          for(const n of part){
            let url='';
            for(const ext of['gif','png','webp']){let t='File:'+n+'.'+ext;t=norm.get(t)||t;t=red.get(t)||t;if(found[t]){url=found[t];break}}
            if(url)imageCache[imageKey('item',n)]=url;
          }
        }catch{}
      }));
    }
    // Niektóre strony przedmiotów mają inną nazwę pliku niż nazwa przedmiotu.
    // Wtedy pobierz oryginalny obrazek strony; unikamy miniatur, które rozmywają piksele.
    const pageMissing=names.filter(n=>!validImg(LOCAL.items?.get(n)?.img)&&!validImg(imageCache[imageKey('item',n)])&&!validImg(stashExtraImages.get(n))),pageBatches=[];
    for(let i=0;i<pageMissing.length;i+=20)pageBatches.push(pageMissing.slice(i,i+20));
    for(let i=0;i<pageBatches.length;i+=3){
      await Promise.all(pageBatches.slice(i,i+3).map(async part=>{
        try{
          const url=F+'/api.php?action=query&format=json&origin=*&redirects=1&prop=pageimages&piprop=original&titles='+encodeURIComponent(part.join('|'));
          const d=await apiJson(url,12000,2),aliases=new Map(part.map(n=>[n.toLowerCase(),n]));
          for(const x of [...(d?.query?.normalized||[]),...(d?.query?.redirects||[])]){const original=aliases.get(String(x.from||'').toLowerCase());if(original)aliases.set(String(x.to||'').toLowerCase(),original)}
          for(const pg of Object.values(d?.query?.pages||{})){
            const n=aliases.get(String(pg.title||'').toLowerCase())||part.find(x=>x.toLowerCase()===String(pg.title||'').toLowerCase());
            const img=pg.original?.source;if(n&&img)stashExtraImages.set(n,img);
          }
        }catch{}
      }));
    }
    if(missing.length)saveImageCache();
  }
  const STASH_WIKI_KEY='tibiaLootInfoStashWikiCatalogV1';
  async function loadStashWikiCatalog(){
    if(STASH.wikiCatalogP)return STASH.wikiCatalogP;
    STASH.wikiCatalogP=(async()=>{
      try{
        const cached=JSON.parse(localStorage.getItem(STASH_WIKI_KEY)||'null');
        if(cached&&cached.ts&&Date.now()-cached.ts<7*864e5&&Array.isArray(cached.names)&&cached.names.length){
          remoteItems=[...new Set([...remoteItems,...cached.names])].slice(-5000);renderStashItemOptions();return cached.names.length;
        }
      }catch{}
      const categories=['Creature Products','Quest Items','Valuables','Food','Weapons','Body Equipment','Item Containers'];
      const names=new Set();
      for(const category of categories){
        let continuation=null;
        for(let page=0;page<2&&names.size<3500;page++){
          try{
            let url=F+'/api.php?action=query&format=json&origin=*&list=categorymembers&cmtype=page&cmlimit=500&cmtitle='+encodeURIComponent('Category:'+category.replace(/ /g,'_'));
            if(continuation?.cmcontinue)url+='&cmcontinue='+encodeURIComponent(continuation.cmcontinue);
            if(continuation?.continue)url+='&continue='+encodeURIComponent(continuation.continue);
            const d=await apiJson(url,12000,1),members=d?.query?.categorymembers||[];
            for(const item of members){const n=String(item.title||'').trim();if(n&&!junkItem(n)&&!nonItem(n))names.add(n)}
            continuation=d?.continue||null;if(!continuation||!members.length)break;
          }catch{break}
        }
        if(names.size>=3500)break;
      }
      const list=[...names];
      if(list.length){
        remoteItems=[...new Set([...remoteItems,...list])].slice(-5000);
        try{localStorage.setItem(STASH_WIKI_KEY,JSON.stringify({ts:Date.now(),names:list}))}catch{}
        renderStashItemOptions();
      }
      return list.length;
    })();
    try{return await STASH.wikiCatalogP}catch{STASH.wikiCatalogP=null;return 0}
  }
  // Zapisujemy gotowy indeks sprite'ów w IndexedDB. Po pierwszym zbudowaniu
  // kolejne wejścia nie pobierają i nie dekodują ponownie tysięcy grafik.
  const STASH_LIB_DB='TibiaLootStashSpriteIndex',STASH_LIB_STORE='cache',STASH_LIB_CACHE_VERSION='v11-all-frames';
  function stashOpenLibDb(){return new Promise(resolve=>{
    if(!window.indexedDB){resolve(null);return}let req;try{req=indexedDB.open(STASH_LIB_DB,1)}catch{resolve(null);return}
    req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(STASH_LIB_STORE))db.createObjectStore(STASH_LIB_STORE)};
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>resolve(null);req.onblocked=()=>resolve(null);
  })}
  async function stashReadLibCache(){
    const db=await stashOpenLibDb();if(!db)return null;
    return new Promise(resolve=>{try{const rq=db.transaction(STASH_LIB_STORE,'readonly').objectStore(STASH_LIB_STORE).get('main');rq.onsuccess=()=>{const v=rq.result;db.close();if(!v||v.version!==STASH_LIB_CACHE_VERSION||!Array.isArray(v.entries))return resolve(null);try{resolve({...v,entries:v.entries.map(e=>({...e,idx:e.idx instanceof Uint16Array?e.idx:new Uint16Array(e.idx),rgb:e.rgb instanceof Uint8Array?e.rgb:new Uint8Array(e.rgb),quick:e.quick instanceof Uint8Array?e.quick:new Uint8Array(e.quick||[])}))})}catch{resolve(null)}};rq.onerror=()=>{db.close();resolve(null)}}catch{try{db.close()}catch{}resolve(null)}});
  }
  async function stashWriteLibCache(catalogNames,entries){
    const db=await stashOpenLibDb();if(!db)return false;
    return new Promise(resolve=>{try{const tx=db.transaction(STASH_LIB_STORE,'readwrite');tx.objectStore(STASH_LIB_STORE).put({version:STASH_LIB_CACHE_VERSION,at:Date.now(),catalogNames,entries},'main');tx.oncomplete=()=>{db.close();resolve(true)};tx.onerror=tx.onabort=()=>{db.close();resolve(false)}}catch{try{db.close()}catch{}resolve(false)}});
  }
  function stashCatalogNames(){
    const activeLoot=state.mobs.flatMap(m=>(state.creatures.get(m.name)?.loot||[]).map(x=>x.item));
    return [...new Set([...activeLoot,...recent(),...LOCAL.items.keys(),...itemCatalog,...remoteItems])].filter(n=>!junkItem(n));
  }
  async function stashBuildEntries(names,lib){
    if(!names.length)return lib;await stashImageFallbacks(names);
    const urlsFor=n=>[LOCAL.items?.get(n)?.img,imageCache[imageKey('item',n)],stashExtraImages.get(n)].filter((u,i,a)=>validImg(u)&&a.indexOf(u)===i);
    const list=names.map(n=>[n,urlsFor(n)]).filter(([,urls])=>urls.length);let k=0,done=0;
    await Promise.all(Array.from({length:8},async()=>{
      const cv=document.createElement('canvas');cv.width=cv.height=32;const cx=cv.getContext('2d',{willReadFrequently:true});
      while(k<list.length){const[n,urls]=list[k++],seen=new Set();
        for(const url of urls){let added=0,fr=await itemFrames(url,cx);
          if(fr?.length)fr.forEach((d,fi)=>{const e=stashEntry(n,url,d,seen,fi);if(e){lib.push(e);added++}});
          if(!added){try{const im=await loadImg(url);if(im.naturalWidth>0&&im.naturalHeight>0&&Math.abs(im.naturalWidth/im.naturalHeight-1)<=.15){cx.clearRect(0,0,32,32);cx.drawImage(im,0,0,32,32);const e=stashEntry(n,url,cx.getImageData(0,0,32,32).data,seen,0);if(e)lib.push(e)}}catch{}}
        }
        if(++done%50===0){const el=document.getElementById('stashMsg');if(el)el.textContent='Indeksuję grafiki itemów… '+done+'/'+list.length+' nowych pozycji (8 procesów równolegle).'}
      }
    }));return lib;
  }
  function stashLib(){
    if(STASH.libP)return STASH.libP;
    return STASH.libP=(async()=>{
      await loadLocalItems();
      try {
        const packed=await spriteIndex(DATA,localJson),lib=packed.entries;
        if(!lib.length)throw Error('Empty index');
        if(lib.some(e=>!e.n||!e.idx.length||e.rgb.length!==e.idx.length*3||e.quick.length!==24))throw Error('invalid sprite');
        const el=document.getElementById('stashMsg');if(el)el.textContent='Gotowy indeks GitHub: '+lib.length+' wariantów • brakujące pozycje: '+(packed.missing?.length||0);
        return lib;
      } catch(e) { console.warn('Stash index fallback',e); }
      const wikiCount=await loadStashWikiCatalog();
      if(wikiCount){const el=document.getElementById('stashMsg');if(el)el.textContent='Katalog itemów gotowy ('+wikiCount+' pozycji z TibiaWiki). Sprawdzam zapisany indeks grafik…'}
      const names=stashCatalogNames();let cache=null;try{cache=await stashReadLibCache()}catch{}
      let lib=cache?.entries||[],known=new Set(cache?.catalogNames||[]);
      if(lib.length){const el=document.getElementById('stashMsg');if(el)el.textContent='Wczytano '+lib.length+' wariantów ikon z pamięci przeglądarki. Sprawdzam nowe itemy…'}
      if(!cache||!lib.length){lib=[];known=new Set()}
      const missing=names.filter(n=>!known.has(n));
      if(missing.length){const el=document.getElementById('stashMsg');if(el)el.textContent='Ładuję grafiki itemów… 0/'+missing.length+(lib.length?' nowych (reszta z lokalnego indeksu)':'');
        lib=await stashBuildEntries(missing,lib);for(const e of lib)known.add(e.n);stashWriteLibCache([...known],lib).catch(()=>false)
      }
      if(!lib.length){const el=document.getElementById('stashMsg');if(el)el.textContent='Nie udało się wczytać grafik itemów. Sprawdź dostęp do katalogu data/ oraz TibiaWiki.';return[]}
      return lib;
    })();
  }
  function stashDigitColor(d,W,slots){
    const h=new Float64Array(260);let n=0;const px=(cb)=>{for(const[x0,y0]of slots){const sx=x0+2,sy=y0+2;for(let y=21;y<=28;y++)for(let x=16;x<=28;x++){const p=((sy+y)*W+sx+x)*4,r=d[p],g=d[p+1],b=d[p+2];if(r===undefined)continue;const mx=Math.max(r,g,b);if(mx-Math.min(r,g,b)>16||mx<120||mx>240)continue;cb(r,g,b)}}};
    px((r,g,b)=>{h[Math.round((r+g+b)/3)]++;n++});
    if(n<30)return{G:191,tol:2};
    const near=v=>h[v-2]+h[v-1]+h[v]+h[v+1]+h[v+2];let G0=191,bm=-1;for(let v=122;v<=238;v++)if(h[v]>bm){bm=h[v];G0=v}
    let mass=0;for(let v=G0-26;v<=G0-5;v++)if(v>=100)mass+=h[v];
    const ext=G0>=185&&mass>=0.25*h[G0]?26:0;
    if(h[G0]>=0.6*near(G0))return{G:G0,tol:2,ext};
    let G=G0,bv=-1;for(let v=122;v<=238;v++){const t=near(v);if(t>bv){bv=t;G=v}}
    let s2=0,m=0;px((r,g,b)=>{if(Math.abs((r+g+b)/3-G)<=8){s2+=(r-G)**2+(g-G)**2+(b-G)**2;m++}});
    const sd=m?Math.sqrt(s2/(3*m)):0;return{G,tol:Math.max(4,Math.min(16,Math.round(3*sd+2))),ext:0}}
  function stashRead(d,W,sx,sy,dc){
    const G=dc?dc.G:191,tol=dc?dc.tol:2,ext=dc&&dc.ext?dc.ext:0,noisy=tol>3,gLo=G-ext-tol,gHi=G+tol+(ext?4:0);
    const m=[];for(let r=0;r<12;r++){const row=new Uint8Array(40);for(let c=0;c<40;c++){const x=sx-8+c,y=sy+19+r;if(x<0||x>=W)continue;const p=(y*W+x)*4;{const r=d[p],g=d[p+1],b=d[p+2];row[c]=noisy&&Math.max(r,g,b)-Math.min(r,g,b)<=40&&Math.abs((r+2*g+b)/4-G)<=Math.max(14,tol+3)?1:r>=gLo&&r<=gHi&&g>=gLo&&g<=gHi&&b>=gLo&&b<=gHi&&(!ext||Math.max(r,g,b)-Math.min(r,g,b)<=8)?1:0}}m.push(row)}
    const col=c=>{for(let r=0;r<12;r++)if(m[r][c])return true;return false};
    const fit=(e0,c0)=>{let bst=null,bs=99;for(const g of GLK){const gw=g.rows[0].length,gh=g.rows.length,top=gh===8?2:8;if(e0-gw+1<c0)continue;let miss=0,extra=0;for(let r=0;r<gh;r++)for(let k=0;k<gw;k++){const a=m[top+r]?m[top+r][e0-gw+1+k]:0,t=g.rows[r][k]==='#'?1:0;if(t&&!a)miss++;else if(!t&&a)extra++}const sc=miss*4+extra;if(miss<=(noisy?3:1)&&sc<bs){bs=sc;bst={g,gw,top,left:e0-gw+1}}}return bs<=(noisy?20:10)?bst:null};
    const out=[],digitPixels=[];let c=0,minC=99,bad=false;
    const markGlyph=(g,left,top)=>{for(let r=0;r<g.rows.length;r++)for(let k=0;k<g.rows[r].length;k++)if(g.rows[r][k]==='#'&&m[top+r]?.[left+k])digitPixels.push([top+r,left+k])};
    while(c<40){if(!col(c)){c++;continue}let e=c;while(e+1<40&&col(e+1))e++;
      let r0=12,r1=-1;for(let r=0;r<12;r++)for(let k=c;k<=e;k++)if(m[r][k]){if(r<r0)r0=r;if(r>r1)r1=r}
      const w=e-c+1,h=r1-r0+1;let best=null,bd=99;
      for(const g of GLK){const gw=g.rows[0].length,gh=g.rows.length;if(gh!==h||Math.abs(gw-w)>1)continue;let dist=0;for(let r=0;r<gh;r++)for(let k=0;k<Math.max(gw,w);k++){const a=k<w?m[r0+r][c+k]:0,b=k<gw&&g.rows[r][k]==='#'?1:0;if(a!==b)dist++}if(dist<bd){bd=dist;best=g}}
      const like=(h===8&&r0===2)||(h===4&&r0===8);
      if(best&&bd<=(noisy?4:2)){out.push(best.c);markGlyph(best,c,r0);if(bd>0)bad=true;minC=Math.min(minC,c)}
      else{const tmp=[],fits=[];let e0=e;while(e0>=c){while(e0>=c&&!col(e0))e0--;if(e0<c)break;const f=fit(e0,c);if(!f)break;tmp.unshift(f.g.c);fits.push(f);minC=Math.min(minC,f.left);e0-=f.gw}
        if(tmp.length){out.push(...tmp);fits.forEach(f=>markGlyph(f.g,f.left,f.top));bad=true}else if(like){out.push('?');bad=true;minC=Math.min(minC,c)}}
      c=e+1}
    return{s:out.join(''),minC,bad,digitPixels}}
  // Match sampled glyphs directly when downscaling or JPEG noise breaks column segmentation.
  function readSoft(d,W,x,y,dc,warp){
    const hits=[],digits=[];
    const sx=warp?.x||Array.from({length:36},(_,i)=>i);
    const sy=warp?.y||sx;
    let end=34,quality=0;
    while(end>=5){
      let best;
      for(const {c,rows} of GLK){
        if(c===',')continue;
        const width=rows[0].length;
        for(let right=end+(warp?1:0);right>=Math.max(width,end-(digits.length?3:5));right--){
          const left=right-width;
          let missed=0,extra=0,count=0;
          const marks=[];
          for(let j=20;j<32;j++)for(let i=Math.max(0,left-1);i<Math.min(36,right+1);i++){
            const p=((y+j)*W+x+i)*4;
            const on=rows[sy[j]-23]?.[sx[i]-left]==='#';
            const delta=Math.abs((d[p]+2*d[p+1]+d[p+2])/4-dc.G);
            const neutral=Math.max(d[p],d[p+1],d[p+2])-Math.min(d[p],d[p+1],d[p+2]);
            const seen=delta<=(dc.tol>3?22:4)&&neutral<=(dc.tol>3?48:14);
            if(on){count++;if(seen)marks.push([j-21,i+6]);else missed++}
            else if(seen)extra++;
          }
          if(count<8||missed>count*.28)continue;
          const score=(missed*1.5+extra)/count;
          if(score<.45&&(!best||score<best.score))best={score,left,marks,c};
        }
      }
      if(!best)break;
      quality+=1-best.score;hits.push(...best.marks);digits.unshift(best.c);end=best.left-1;
    }
    return {quality,s:digits.join(''),digitPixels:hits,bad:true,minC:end+7};
  }
  function readCount(d,W,x,y,dc,warp){
    const base=stashRead(d,W,x+2,y+2,dc);
    if((!warp&&dc.tol<=3)||base.s.includes(','))return base;
    let soft=readSoft(d,W,x,y,dc,warp);
    if(warp){
      for(const wx of warp.xs)for(const wy of warp.ys){
        const r=readSoft(d,W,x,y,dc,{x:wx,y:wy});
        if(r.quality>soft.quality)soft=r;
      }
    }
    if(soft.s&&(warp||base.bad||soft.s.length>base.s.length))return soft;
    return base;
  }

  function stashApplyDigitMask(rd,mask){
    // stashRead analizuje ten sam obszar co licznik i zwraca piksele znaków,
    // które faktycznie weszły do rozpoznanej sekwencji. Nie wycinamy całej
    // prawej dolnej ćwiartki ikony — to wcześniej niszczyło dane do matchingu.
    for(const [r,c] of (rd.digitPixels||[])){
      const x=c-6,y=21+r;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const xx=x+dx,yy=y+dy;if(xx>=0&&xx<36&&yy>=0&&yy<36)mask[yy*36+xx]=1;
      }
    }
  }
  let engine;
  function resetEngine(){
    STASH.libP=null;
    engine?.then(instance=>instance.close()).catch(()=>{});
    engine=null;
  }
  async function localEngine(){
    const lib=await stashLib();
    return {length:lib.length,names:new Set(lib.map(x=>x.n)).size,
      match:(px,mask)=>stashMatch(px,mask,lib),close(){}};
  }
  async function createEngine(){
    let worker,sequence=0;
    const pending=new Map();
    function close(){
      worker?.terminate();
      for(const finish of pending.values())finish({error:'Worker stopped'});
      pending.clear();
    }
    function request(data){
      return new Promise((resolve,reject)=>{
        const id=++sequence;
        const timer=setTimeout(()=>{pending.delete(id);reject(Error('Stash timeout'))},30000);
        pending.set(id,({result,error})=>{
          clearTimeout(timer);
          pending.delete(id);
          if(error)reject(Error(error));else resolve(result);
        });
        worker.postMessage({id,...data});
      });
    }
    try{
      worker=new Worker('js/worker.js');
      worker.onmessage=({data})=>pending.get(data.id)?.(data);
      worker.onerror=close;
      const stats=await request({base:new URL(DATA,document.baseURI).href});
      let fallback;
      return {...stats,close,async match(px,mask){
        if(!fallback)try{return await request({px,mask})}catch{close();fallback=localEngine()}
        return (await fallback).match(px,mask);
      }};
    }catch{close();return localEngine()}
  }


  async function stashAnalyze(file){
    const msg=document.getElementById('stashMsg');msg.textContent='Wczytuję wspólną bazę i grafiki itemów…';
    try{await loadRemoteStashTemplates()}catch(e){stashCloudStatus('Wspólna baza: '+(e?.message||e)+'; używam pamięci lokalnej.','warn')}
    const lib=await (engine??=createEngine());if(!lib.length){resetEngine();msg.textContent='Nie udało się wczytać grafik itemów. Sprawdź dostęp do katalogu data/ oraz TibiaWiki.';return}
    const iconNames=lib.names;
    msg.textContent='Analizuję '+(file.name||'screen')+'… ('+lib.length+' wariantów ikon w indeksie)';await new Promise(r=>setTimeout(r,10));
    const bmp=await createImageBitmap(file),cv=document.createElement('canvas');
    cv.width=bmp.width;cv.height=bmp.height;
    const cx=cv.getContext('2d',{willReadFrequently:true});
    cx.drawImage(bmp,0,0);bmp.close();
    const {d,W,slots,scale,warps}=detectSlots(cx.getImageData(0,0,cv.width,cv.height).data,cv.width,cv.height);
    if(!slots.length){msg.textContent='Nie wykryłem siatki. Użyj PNG z co najmniej dwoma sąsiednimi slotami.';return}
    const id=++STASH.id;const startRow=STASH.rows.length;let ok=0,low=0,skipped=0,expandedMatches=0,fullMatches=0;const tc=document.createElement('canvas');tc.width=tc.height=32;const tx=tc.getContext('2d');
    const dc=stashDigitColor(d,W,slots);let si=0;
    for(const[x0,y0]of slots){
      if(++si%10===0){msg.textContent='Analizuję '+(file.name||'screen')+'… '+si+'/'+slots.length;await new Promise(r=>setTimeout(r,0))}
      const sx=x0+2,sy=y0+2;const rd=readCount(d,W,x0,y0,dc,warps[si-1]),mask=new Uint8Array(36*36);
      const px=new Uint8Array(36*36*3),im=tx.createImageData(32,32);
      for(let y=0;y<36;y++)for(let x=0;x<36;x++){const p=((y0+y)*W+x0+x)*4,q=(y*36+x)*3;px[q]=d[p];px[q+1]=d[p+1];px[q+2]=d[p+2]}
      for(let y=0;y<32;y++)for(let x=0;x<32;x++){const p=((sy+y)*W+sx+x)*4,o=(y*32+x)*4;im.data[o]=d[p];im.data[o+1]=d[p+1];im.data[o+2]=d[p+2];im.data[o+3]=255}
      stashApplyDigitMask(rd,mask);
      const tile=await tileKey(px),manual=corrections.get(tile);
      const digits=rd.s.replace(/,/g,''),num=/^\d+$/.test(digits)?parseInt(digits,10):null,qty=manual?.count??num??1;
      const learnTemplate=stashFeatureEncode(px,mask,qty,0),fullMask=new Uint8Array(36*36),learnTemplateFull=stashFeatureEncode(px,fullMask,qty,1);
      const learned=stashFind(learnTemplate,learnTemplateFull,qty),visual=await lib.match(px,mask),mt=stashMergeCandidates(visual,learned),hasNum=rd.s.length>0;
      if(visual.searchMode==='expanded')expandedMatches++;else if(visual.searchMode==='full')fullMatches++;
      const learnBest=learned[0]||null,learnSecond=learned.find(x=>stashNameKey(x.n)!==stashNameKey(learnBest?.n)),visualBest=visual.candidates?.[0]||null,visualSecond=visual.candidates?.find(x=>stashNameKey(x.n)!==stashNameKey(visualBest?.n));
      const learnedGap=learnSecond?learnSecond.score-learnBest.score:999;
      const learnedStrong=!!(learnBest&&learnedGap>=5&&((learnBest.score<=2)||(learnBest.score<=8&&(learnBest.samples||1)>=2)));
      const visualGap=visualSecond?visualSecond.score-visualBest.score:999;
      const visualStrong=!!(visualBest&&visualBest.score<=24&&visualGap>=12);
      const known=manual?.name||knownCores.get(spriteCore(stashFeatureDecode(learnTemplate)));
      const chosen=known?{n:known,score:0}:learnedStrong&&learnBest.score<=2?learnBest:visualStrong?visualBest:learnedStrong?learnBest:null,good=!!chosen,best=chosen||mt.candidates?.[0]||null;
      if(!hasNum&&!(best&&best.score<=55)){skipped++;continue}
      tx.putImageData(im,0,0);
      const flags=[];if(manual?.count==null&&num!=null&&(rd.bad||scale<1))flags.push('potwierdź ilość');if(!good)flags.push((mt.candidates||[]).some(x=>x.score<=85)?'potwierdź item':'nierozpoznany item');if(manual?.count==null&&num==null)flags.push(hasNum?'nieczytelna liczba (odczyt: '+rd.s+')':'brak liczby');
      if(good)ok++;else low++;
      STASH.rows.push({id,tile,learnTemplate,learnTemplateFull,thumb:tc.toDataURL(),item:good?chosen.n:'',count:qty,flags,score:chosen?.score??best?.score??mt.score,candidates:(mt.candidates||[]).filter(x=>x.score<=85).slice(0,6)});
    }
    msg.textContent=(file.name||'screen')+': wykryto '+slots.length+' slotów, baza ikon: '+iconNames+' itemów, pewnie rozpoznano '+ok+(low?', '+low+' itemów do potwierdzenia':'')+(skipped?', puste: '+skipped:'')+'. Dodatkowe przeszukanie: '+expandedMatches+' rozszerzonych, '+fullMatches+' pełnych. Liczby bez ostrzeżeń, jeśli odczytano pełną wartość.';
    stashDraw();stashCalc()}

  let stashOnlyPending=false;
  function stashDraw(){
    const el=document.getElementById('stashRows');
    if(!STASH.rows.length){el.innerHTML='';return}
    const pending=STASH.rows.filter(r=>r.flags.length||!r.item).length;
    const ord=STASH.rows.map((r,i)=>i).filter(i=>!stashOnlyPending||STASH.rows[i].flags.length||!STASH.rows[i].item).sort((a,b)=>(STASH.rows[b].flags.length>0)-(STASH.rows[a].flags.length>0)||a-b);
    el.innerHTML='<div class="stashSummary"><span>Sloty <b>'+STASH.rows.length+'</b></span><span>Gotowe <b>'+(STASH.rows.length-pending)+'</b></span><span>Do sprawdzenia <b>'+pending+'</b></span><label><input type="checkbox" id="stashPending" '+(stashOnlyPending?'checked':'')+'> Tylko do sprawdzenia</label></div><div class="stashLearningNote">Wzorce lokalne: <b>'+LEARN.length+'</b>. Zatwierdzone wzorce wspólne: <b>'+STASH_CLOUD.templates.length+'</b>. Indeks grafik jest zapisywany w pamięci przeglądarki, a rozpoznawanie używa szybkiego filtra przed dokładnym porównaniem pikseli.</div><div class="stashWrapT"><table class="stashTbl"><thead><tr><th></th><th>Item</th><th>Ilość</th><th></th><th></th></tr></thead><tbody>'+ord.map(i=>{const r=STASH.rows[i],alts=(r.candidates||[]).filter(c=>c.n&&c.n!==r.item).slice(0,5);return'<tr'+(r.flags.length?' class="warn"':'')+'><td><img src="'+r.thumb+'" alt=""></td><td><input class="nm" list="stashItems" data-i="'+i+'" value="'+esc(r.item)+'" placeholder="wybierz item…">'+(alts.length?'<div class="stashAlternatives">'+alts.map(c=>'<button type="button" class="stashAlternative" data-alt-row="'+i+'" data-alt-name="'+esc(c.n)+'" title="Dopasowanie: '+Number(c.score||0).toFixed(1)+'">'+esc(c.n)+'</button>').join('')+'</div>':'')+'</td><td><input class="ct" type="number" min="0" data-c="'+i+'" value="'+r.count+'"></td><td class="mini">'+esc(r.flags.join(', '))+(r.flags.some(f=>/liczb|ilość/i.test(f))?'<button type="button" class="stashAlternative" data-confirm-count="'+i+'">Ilość OK</button>':'')+'</td><td><button class="ghost x" data-x="'+i+'" title="Usuń">✕</button></td></tr>'}).join('')+'</tbody></table></div>';
    el.querySelector('#stashPending').addEventListener('change',e=>{stashOnlyPending=e.target.checked;stashDraw()});
    el.querySelectorAll('[data-i]').forEach(i=>{
      i.addEventListener('input',()=>{const v=i.value.trim();if(v.length<2)return;clearTimeout(stashSearchT);stashSearchT=setTimeout(()=>searchRemoteItems(v),300)});
      i.addEventListener('change',()=>{const r=STASH.rows[i.dataset.i],v=i.value.trim(),all=[...LOCAL.items.keys(),...itemCatalog,...remoteItems],hit=all.find(n=>n.toLowerCase()===v.toLowerCase());r.item=hit||v;r.flags=r.flags.filter(f=>!/item/.test(f));if(hit||!v){stashLearn(r);setTimeout(()=>{stashDraw();stashCalc()},0)}else canonItem(v).then(c=>{r.item=c;stashLearn(r);stashDraw();stashCalc()})});
    });
    el.querySelectorAll('[data-alt-row]').forEach(b=>b.addEventListener('click',()=>{const r=STASH.rows[+b.dataset.altRow];r.item=b.dataset.altName;r.flags=r.flags.filter(f=>!/item/i.test(f));stashLearn(r);stashDraw();stashCalc()}));
    el.querySelectorAll('[data-confirm-count]').forEach(b=>b.addEventListener('click',()=>{
      b.closest('tr').querySelector('[data-c]').dispatchEvent(new Event('change'));
    }));
    el.querySelectorAll('[data-c]').forEach(i=>i.addEventListener('change',()=>{const r=STASH.rows[i.dataset.c];r.count=Math.max(0,parseInt(i.value,10)||0);r.learnTemplate=stashFeatureSetMetadata(r.learnTemplate,r.count,0);r.learnTemplateFull=stashFeatureSetMetadata(r.learnTemplateFull,r.count,1);if(r.count>0)rememberTile(r,'count',r.count);r.flags=r.flags.filter(f=>!/liczb|ilość/i.test(f));setTimeout(()=>{stashDraw();stashCalc()},0)}));
    el.querySelectorAll('[data-x]').forEach(b=>b.addEventListener('click',()=>{STASH.rows.splice(+b.dataset.x,1);stashDraw();stashCalc()}))}
  let stashSeq=0,stashSearchT=null;
  async function stashCalc(){
    const out=document.getElementById('stashResult'),my=++stashSeq,m=new Map();
    for(const r of STASH.rows)if(r.item&&r.count>0&&!/(^|\s)coins?$/i.test(r.item))m.set(r.item,Math.max(m.get(r.item)||0,r.count));
    if(!m.size){out.innerHTML='';return}
    out.innerHTML='<div class="modernEmpty">Sprawdzam NPC dla '+m.size+' itemów…</div>';
    const names=[...m.keys()],res=[];let k=0;
    await Promise.all(Array.from({length:6},async()=>{while(k<names.length){const n=names[k++];let d;try{d=await getItem(n)}catch{d={sellers:[]}}res.push({name:n,q:m.get(n),d})}}));
    if(my!==stashSeq)return;
    drawSell(res,out,document.getElementById('stashCity').value);
    const un=STASH.rows.filter(r=>!r.item).length;if(un)out.insertAdjacentHTML('afterbegin','<div class="status warn" style="margin-bottom:10px">Pominięto '+un+' slotów bez przypisanego itemu — wybierz je w tabeli powyżej.</div>')}
  async function stashFiles(files){for(const f of files)if(/^image\//.test(f.type)){try{await stashAnalyze(f)}catch(e){document.getElementById('stashMsg').textContent='Błąd analizy: '+(e?.message||e)}}}
  const sd=document.getElementById('stashDrop'),sf=document.getElementById('stashFile');
  sd.addEventListener('click',()=>sf.click());sf.addEventListener('change',()=>{stashFiles([...sf.files]);sf.value=''});
  sd.addEventListener('dragover',e=>{e.preventDefault();sd.classList.add('over')});sd.addEventListener('dragleave',()=>sd.classList.remove('over'));
  sd.addEventListener('drop',e=>{e.preventDefault();sd.classList.remove('over');stashFiles([...e.dataTransfer.files])});
  document.addEventListener('paste',e=>{if(document.getElementById('appStash').style.display!=='block')return;const f=[...(e.clipboardData?.files||[])];if(f.length){e.preventDefault();stashFiles(f)}});
  document.getElementById('stashCity').innerHTML=document.getElementById('lootCity').innerHTML;document.getElementById('stashCity').addEventListener('change',stashCalc);
  document.getElementById('stashCalc').addEventListener('click',stashCalc);
  document.getElementById('stashClear').addEventListener('click',()=>{STASH.rows=[];stashDraw();document.getElementById('stashResult').innerHTML='';document.getElementById('stashMsg').textContent=''});
  loadLocalItems().then(()=>renderStashItemOptions());
  document.getElementById('stashCloudRefresh')?.addEventListener('click',async()=>{const b=document.getElementById('stashCloudRefresh');b.disabled=true;try{await loadRemoteStashTemplates(true);stashDraw()}catch(e){stashCloudStatus('Wspólna baza: nie udało się odświeżyć ('+(e?.message||e)+').','warn')}finally{b.disabled=false}});

  // Stash moderation: existing Supabase RLS and stash_admins membership.
  const adminButton=document.createElement('button');
  adminButton.type='button';adminButton.className='tinyBtn';adminButton.textContent='Panel moderacji';
  document.getElementById('stashCloudRefresh').after(adminButton);
  const adminDialog=document.createElement('dialog');
  adminDialog.style.cssText='width:min(850px,90vw);max-height:85vh;overflow:auto;background:#20242c;color:#eee;border:1px solid #666;border-radius:12px;padding:20px';
  adminDialog.innerHTML='<h2>Panel moderacji Stasha</h2><button id="modClose" class="ghost">Zamknij</button><form id="modLogin"><p><input type="email" name="email" placeholder="E-mail" required autocomplete="username"></p><p><input type="password" name="password" placeholder="Hasło" required autocomplete="current-password"></p><button class="primary">Zaloguj</button></form><div id="modControls" hidden><button id="modLogout">Wyloguj</button> <button id="modRefresh">Odśwież</button> <select id="modFilter"><option value="pending">Oczekujące</option><option value="approved">Zatwierdzone</option><option value="rejected">Odrzucone</option></select></div><p id="modStatus" role="status"></p><div id="modRows"></div>';
  document.body.append(adminDialog);
  const mod=id=>adminDialog.querySelector('#'+id);
  const modStatus=t=>mod('modStatus').textContent=t;
  function modReset(){mod('modLogin').hidden=false;mod('modControls').hidden=true;mod('modRows').replaceChildren()}
  async function modVerify(){
    const c=STASH_CLOUD.client;if(!c)throw Error('Brak połączenia z Supabase');
    const {data,error}=await c.auth.getUser();if(error||!data?.user)throw Error('Zaloguj się kontem administratora.');
    const m=await c.from('stash_admins').select('user_id').eq('user_id',data.user.id).maybeSingle();
    if(m.error||!m.data){await c.auth.signOut();throw Error('Brak uprawnień administratora.')}
    mod('modLogin').hidden=true;mod('modControls').hidden=false;
  }
  async function modLoad(){
    try{
      await modVerify();modStatus('Ładowanie…');mod('modRows').replaceChildren();
      const {data,error}=await STASH_CLOUD.client.from('stash_corrections').select('*').eq('status',mod('modFilter').value).limit(100);
      if(error)throw error;
      for(const row of (data||[]).sort((a,b)=>String(b.created_at||b.submitted_at||b.updated_at||'').localeCompare(String(a.created_at||a.submitted_at||a.updated_at||'')))){
        const line=document.createElement('div');line.style.cssText='display:flex;align-items:center;gap:12px;padding:10px;border-bottom:1px solid #555;flex-wrap:wrap';
        const f=stashFeatureDecode(row.feature_data);
        if(f?.size===32){const cv=document.createElement('canvas');cv.width=cv.height=32;cv.style.cssText='width:48px;height:48px;image-rendering:pixelated';const ctx=cv.getContext('2d'),im=ctx.createImageData(32,32);for(let i=0;i<1024;i++){const p=i*4,q=i*3;for(let k=0;k<3;k++)im.data[p+k]=stashFeatureValid(f,i)?f.rgb[q+k]:85;im.data[p+3]=255}ctx.putImageData(im,0,0);line.append(cv)}
        const label=document.createElement('span');label.style.flex='1';label.textContent=row.item_name+' · '+(row.source||'')+' · '+(row.created_at||row.submitted_at||row.updated_at||'');line.append(label);
        if(row.status==='pending')for(const [status,title] of [['approved','Zatwierdź'],['rejected','Odrzuć']]){
          const b=document.createElement('button');b.textContent=title;b.className=status==='approved'?'primary':'ghost';b.onclick=async()=>{b.disabled=true;try{await modVerify();const {data,error}=await STASH_CLOUD.client.from('stash_corrections').update({status}).eq('id',row.id).eq('status','pending').select('id');if(error)throw error;if(!data?.length)throw Error('Zgłoszenie już rozpatrzone lub brak uprawnień');await modLoad();if(status==='approved'){await loadRemoteStashTemplates(true);stashDraw()}}catch(e){modStatus(e.message);b.disabled=false}};line.append(b)
        }mod('modRows').append(line)
      }modStatus('Wyświetlono '+(data?.length||0)+' zgłoszeń (maks. 100).');
    }catch(e){modStatus(e.message)}
  }
  adminButton.onclick=()=>{modReset();adminDialog.showModal();modLoad()};
  mod('modClose').onclick=()=>adminDialog.close();
  mod('modRefresh').onclick=modLoad;mod('modFilter').onchange=modLoad;
  mod('modLogout').onclick=async()=>{await STASH_CLOUD.client.auth.signOut();modReset();modStatus('Wylogowano.')};
  mod('modLogin').onsubmit=async e=>{e.preventDefault();try{const c=STASH_CLOUD.client;if(!c)throw Error('Brak połączenia z Supabase');const form=e.currentTarget;const {error}=await c.auth.signInWithPassword({email:form.elements.email.value.trim(),password:form.elements.password.value});form.elements.password.value='';if(error)throw error;await modLoad()}catch(e){modStatus(e.message)}};

  initStashCloud();
  drawRecent();
  loadCreatureCatalog().then(ok=>{if(!ok)setStatus('TibiaData v5/v4 niedostępne • używam bazy lokalnej','warn');restoreState()});
})();
