// Run after the extended build. Each original frame appears exactly once.
const fs=require('node:fs'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(f,'utf8');
const unpack=new Function(read('js/catalog.js')+';return unpackSprite')();
const match=new Function(read(process.argv[2]||'js/recognition.js')+';return stashMatch')();
const data=fs.readFileSync(process.argv[3]||'data/stash-v2.bin');
const start=performance.now();
const lib=JSON.parse(zlib.gunzipSync(data)).entries.map(unpack);
const decode=performance.now()-start;
const rss=process.memoryUsage().rss;
const stats={n:0,top1:0,top3:0,top5:0,tied:0,uniqueCorrect:0};
const misses=[],times=[];
for(let i=0;i<Math.min(lib.length,Number(process.env.LIMIT||Infinity));i++){
 const e=lib[(i*7919)%lib.length],mask=new Uint8Array(1296);
 const px=new Uint8Array(3888).fill([55,68,85][i%3]);
 for(let j=0;j<e.idx.length;j++){
  const v=e.idx[j],p=(2+(v>>5))*36+2+(v&31);
  px.set(e.rgb.subarray(j*3,j*3+3),p*3);
 }
 const t=performance.now(),r=match(px,mask,lib);
 times.push(performance.now()-t);
 const rank=r.candidates.findIndex(c=>c.n===e.n)+1;
 const tied=r.candidates[1]?.score===r.score;
 stats.n++;
 for(const n of [1,3,5])if(rank&&rank<=n)stats['top'+n]++;
 if(tied)stats.tied++;
 if(rank===1&&!tied)stats.uniqueCorrect++;
 if(rank!==1)misses.push([e.n,e.f,r.n,rank,tied]);
}
console.log(JSON.stringify({stats,decode,rss,peak:process.resourceUsage().maxRSS*1024,
 first:times[0],hundred:times.slice(0,100).reduce((a,b)=>a+b,0),
 total:times.reduce((a,b)=>a+b,0),median:times.sort((a,b)=>a-b)[times.length>>1],
 misses:misses.slice(0,6)}));
assert.ok(stats.top5/stats.n>.96);
