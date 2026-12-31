const fs=require('fs'),assert=require('assert'),s=fs.readFileSync('js/app.js','utf8');
const body=fs.readFileSync('js/grid.js','utf8')+'\n'+fs.readFileSync('js/recognition.js','utf8')+'\n'+s.slice(s.indexOf('  const STASH={'),s.indexOf('  const STASH_CLOUD='))+ '\nconst STASH_CLOUD={templates:[]};\n'+s.slice(s.indexOf('  // Manual counts'),s.indexOf('  async function stashSubmitCorrection'))+'\nasync function stashSubmitCorrection(){}\n'+s.slice(s.indexOf('  function stashLearn('),s.indexOf('  function stashMergeCandidates'))+'\nreturn {detectSlots,stashLearn,tileKey,rememberTile,corrections,knownCores,spriteCore,stashFeatureEncode,stashFeatureDecode}';
const storage=new Map(),boot=()=>Function('localStorage',body)({getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)});
(async()=>{
const a0=boot();
const w=800,h=480,screen=new Uint8Array(w*h*4).fill(90);
for(let row=0;row<11;row++)for(let col=0;col<20;col++){
  const origin=(20+37*row)*w+20+37*col;
  for(let i=0;i<34;i++)for(const p of [origin+i,origin+i*w])screen.fill(12,p*4,p*4+3);
  if(row===3&&col===5)screen.fill(90,origin*4,origin*4+4);
}
assert.equal(a0.detectSlots(screen,w,h).slots.length,220);
assert.equal(a0.detectSlots(screen.fill(90),w,h).slots.length,0);
let a=boot();
const px=new Uint8Array(3888).fill(70),mask=new Uint8Array(1296);
for(let x=12;x<22;x++)for(let y=10;y<17;y++)px[(36*y+x)*3]=180;
const r={tile:await a.tileKey(px),item:'Stealth Ring',count:43,learnTemplate:a.stashFeatureEncode(px,mask,43,0),learnTemplateFull:a.stashFeatureEncode(px,mask,43,1)};
a.stashLearn(r);a.rememberTile(r,'count',43);
a=boot();assert.deepEqual(a.corrections.get(await a.tileKey(px)),{name:r.item,count:43});
px[3*(36*28+26)]^=127;
assert(!a.corrections.has(await a.tileKey(px)));
assert.equal(a.knownCores.get(a.spriteCore(a.stashFeatureDecode(a.stashFeatureEncode(px,mask,44,0)))),r.item);
console.log('PASS');
})();
