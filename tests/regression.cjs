const fs=require('node:fs'),assert=require('node:assert/strict'),zlib=require('node:zlib');
const read=f=>fs.readFileSync(f,'utf8');
const lib=JSON.parse(read(process.env.EXTENDED?'data/stash-full.json':'data/stash-index.json')).entries;
const packed=JSON.parse(zlib.gunzipSync(fs.readFileSync('data/stash-v2.bin')));
const {unpackSprite,approvedTemplates}=new Function(read('js/catalog.js')+';return {unpackSprite,approvedTemplates}')();
assert.equal(packed.entries.length,lib.length);
packed.entries.forEach((v,i)=>{
  const e=unpackSprite(v);
  for(const key of ['n','img','f'])assert.equal(e[key],lib[i][key]);
  for(const key of ['idx','rgb','quick'])assert.deepEqual([...e[key]],lib[i][key]);
  lib[i]=e;
});
const grid=new Function(read('js/grid.js')+';return detectSlots')();
for(const scale of [.75,1,1.25,1.5,1.75,2]){
  const W=320,H=200,data=new Uint8Array(W*H*4).fill(120);
  for(let col=0;col<4;col++)for(let row=0;row<2;row++){
    const p=(7+Math.round(row*37*scale))*W+4+Math.round(col*37*scale);
    for(let i=0;i<Math.round(35*scale);i++)for(const q of [p+i,p+i*W])data.fill(20,q*4,q*4+3);
  }
  const r=grid(data,W,H);
  assert.equal(r.scale,scale);assert.equal(r.slots.length,8);
  assert.equal(grid(data.fill(120),W,H).slots.length,0);
}
const row={item_name:'Acorn',feature_data:'a'},decode=()=>({size:32,valid:[1],mode:1});
assert.equal(approvedTemplates([row,row],decode).length,1);
assert.equal(approvedTemplates([row,{...row,item_name:'Other'}],decode).length,0);
const {records,aliases}=JSON.parse(read('data/combat.json'));
assert.equal(records.rat.hitpoints,20);
assert.equal(records.dragon.resistances.find(r=>r.element==='fire').damageTaken,0);
assert.equal(records.dragon.fields.charm,25);
assert.equal(records.dragon.fields.kills,1000);
const match=new Function(read('js/recognition.js')+';return stashMatch')();
let before;
if(process.argv[2]){
  const s=read(process.argv[2]);
  before=new Function(s.match(/const stashNameKey=.*$/m)[0]+'\n'+s.slice(s.indexOf('let STASH_QUICK_INDEX'),s.indexOf('function stashApplyDigitMask'))+';return stashMatch')();
}
const samples=[];
for(let i=0;i<lib.length;i+=Math.ceil(lib.length/40)){
  const e=lib[i],px=new Uint8Array(3888).fill(68),mask=new Uint8Array(1296);
  e.idx.forEach((v,j)=>{
    const p=(2+(v>>5))*36+2+(v&31);
    px.set(e.rgb.subarray(j*3,j*3+3),p*3);
    if(i%2&&v>=704)mask[p]=1;
  });
  samples.push({px,mask,name:e.n});
}
function run(fn){
  const t=performance.now(),results=samples.map(({px,mask})=>fn(px,mask,lib));
  return {results,ms:performance.now()-t};
}
const current=run(match);
const hits=current.results.filter((r,i)=>r.n===samples[i].name).length;
console.log({sprites:lib.length,records:Object.keys(records).length,hits,total:samples.length});
current.results.forEach((r,i)=>{
  const expected=samples[i].name;
  assert.ok(r.candidates.some(c=>c.n===expected && c.score===r.score),expected);
});
const baseline=JSON.parse(read('data/items.json')).items;
const names=new Set(lib.map(e=>e.n));
for(const [name,item] of Object.entries(baseline))if(item.i&&!['Nothing','Dark Mushrooms'].includes(name))assert.ok(names.has(name),name);
for(const {n} of JSON.parse(read('data/creatures.json')).list){
  const k=n.toLowerCase();
  assert.ok(records[k]||records[aliases[k]],n);
}
if(before){
  assert.deepEqual(current.results,run(before).results);
  for(const fn of [before,match]){
    const times=Array.from({length:5},()=>run(fn).ms).sort((a,b)=>a-b);
    console.log(fn===before?'main':'PR',times);
  }
}

assert.equal(records.bakragore.attacks.find(a=>a.ability.includes('Darkfield')).damage,'500');
assert.ok(records.dragon.drops.some(([name,qty])=>name==='Gold Coin'&&qty==='1-105'));
assert.ok(records.dragon.resistances.some(r=>r.element==='ice'&&r.damageTaken===110));
assert.ok(records['darklight matter'].apiExp);
const pearls=name=>lib.filter(e=>e.n===name).map(e=>[e.f,e.idx,e.rgb]);
assert.deepEqual(pearls('Orichalcum Pearl'),pearls('White Pearl'));
if(process.env.EXTENDED){
 const indexed=new Set(lib.map(e=>e.n));
 for(const n of Object.keys(JSON.parse(read('archive/sources.json'))))assert.ok(indexed.has(n),n);
}
