  const stashNameKey=value=>String(value??'').normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g,'').replace(/\s+/g,' ').trim().toLocaleLowerCase('en-US');
  const keys=new WeakMap();
  function spriteKey(e){
    if(!keys.has(e))keys.set(e,stashNameKey(e.n));
    return keys.get(e);
  }
  let STASH_QUICK_INDEX=null;
  function stashBuildQuickIndex(lib){
    if(STASH_QUICK_INDEX?.lib===lib)return STASH_QUICK_INDEX;
    const ids=new Map(),names=[],nameOfEntry=new Uint32Array(lib.length),descriptors=new Uint8Array(lib.length*24);
    for(let i=0;i<lib.length;i++){
      const e=lib[i];const key=spriteKey(e);let id=ids.get(key);if(id===undefined){id=names.length;ids.set(key,id);names.push(e.n)}nameOfEntry[i]=id;
      if(e.quick?.length===24)descriptors.set(e.quick,i*24);
    }
    STASH_QUICK_INDEX={lib,names,nameOfEntry,descriptors};return STASH_QUICK_INDEX;
  }
  function stashQueryQuick(s,mask){
    // The screenshot grid detector finds 37px cells; the 32px item image sits
    // inside each cell with a 2px margin. Sample exactly that same 32x32 area
    // as the TibiaWiki sprite frames instead of a misaligned 34x34 crop.
    // Estimate slot background from the outer ring, not from four inner corners.
    const border=[];
    for(let i=3;i<33;i++){
      for(const pos of [2*36+i,33*36+i,i*36+2, i*36+33]){const q=pos*3;border.push([s[q],s[q+1],s[q+2]])}
    }
    const med=k=>{const a=border.map(v=>v[k]).sort((a,b)=>a-b);return a[a.length>>1]};
    const br=med(0),bg=med(1),bb=med(2),color=new Uint16Array(8),shape=new Uint16Array(16);let count=0;
    for(let y=0;y<32;y++)for(let x=0;x<32;x++){
      const pos=(y+2)*36+x+2;if(mask?.[pos])continue;
      const q=pos*3,r=s[q],g=s[q+1],b=s[q+2];
      if(Math.abs(r-br)+Math.abs(g-bg)+Math.abs(b-bb)<24)continue;
      color[(r>>7)*4+(g>>7)*2+(b>>7)]++;shape[(y>>3)*4+(x>>3)]++;count++;
    }
    const out=new Uint8Array(24);
    if(count){for(let i=0;i<8;i++)out[i]=Math.round(color[i]*255/count);for(let i=0;i<16;i++)out[8+i]=Math.round(shape[i]*255/count)}
    return{data:out,count};
  }
  function stashRank(s,mask,lib){
    const index=stashBuildQuickIndex(lib),q=stashQueryQuick(s,mask);
    if(q.count<20)return ()=>lib;
    const {descriptors:desc,nameOfEntry:nameIds}=index;
    const N=index.names.length,bestScores=new Float32Array(N).fill(Infinity);
    for(let i=0;i<lib.length;i++){
      const id=nameIds[i],o=i*24;let score=0;
      for(let k=0;k<8;k++)score+=Math.abs(q.data[k]-desc[o+k]);
      for(let k=8;k<24;k++)score+=0.75*Math.abs(q.data[k]-desc[o+k]);
      if(score<bestScores[id])bestScores[id]=score;
    }
    const winners=[];
    for(let id=0;id<N;id++){
      const score=bestScores[id];if(!Number.isFinite(score))continue;
      winners.push({id,score});
    }
    winners.sort((a,b)=>a.score-b.score);
    return maxNames=>{
    const selected=new Set(winners.slice(0,Math.max(1,maxNames)).map(w=>w.id));
    return lib.filter((e,i)=>selected.has(nameIds[i]));};
  }
  const stashOccupancyCache=new WeakMap();
  function stashOccupancy(e){let bits=stashOccupancyCache.get(e);if(!bits){bits=new Uint8Array(1024);for(const i of e.idx)bits[i]=1;stashOccupancyCache.set(e,bits)}return bits}
  function stashForeground(s,mask){
    const samples=[];for(let y=2;y<34;y++)for(let x=2;x<34;x++)if(x<=3||x>=32||y<=3||y>=32){const p=y*36+x;if(!mask[p])samples.push(p*3)}
    const med=k=>{const a=samples.map(p=>s[p+k]).sort((a,b)=>a-b);return a[a.length>>1]??0};
    const r=med(0),g=med(1),b=med(2),out=[];
    for(let y=4;y<32;y++)for(let x=4;x<32;x++){const p=y*36+x,q=p*3;if(!mask[p]&&Math.abs(s[q]-r)+Math.abs(s[q+1]-g)+Math.abs(s[q+2]-b)>85)out.push([x,y])}
    return out;
  }
  const pixelOffsets=new WeakMap();
  function offsetsFor(e){
    let offsets=pixelOffsets.get(e);
    if(!offsets){
      offsets=Uint16Array.from(e.idx,v=>(v>>5)*36+(v&31));
      pixelOffsets.set(e,offsets);
    }
    return offsets;
  }
  function stashMatchEntries(s,mask,entries,foreground,cache){
    const top=[],cutoff=()=>top.length>=6?top[top.length-1].score:1e9;
    for(const e of entries){
      let eb=cache.get(e)??1e9;const occupancy=stashOccupancy(e),nameKey=spriteKey(e);
      const offsets=offsetsFor(e),L=offsets.length,rgb=e.rgb;
      const required=Math.max(1,Math.ceil(L*.45));
      const limit=cutoff();
      if(!cache.has(e))for(let step=0;step<16;step++){
        const offset=step^10,ox=offset&3,oy=offset>>2,base=oy*36+ox;
        const maxSum=Math.min(eb,limit)*L;
        let sum=0,cnt=0;
        for(let j=0;j<L;j++){
          const bp=base+offsets[j];
          if(mask[bp])continue;
          const q=bp*3,o=j*3;
          sum+=Math.abs(s[q]-rgb[o])+Math.abs(s[q+1]-rgb[o+1])+Math.abs(s[q+2]-rgb[o+2]);cnt++;
          // Safe lower-bound pruning: the final denominator cannot exceed the template's opaque-pixel count.
          if(sum>maxSum)break;
        }
        if(cnt<required||sum>maxSum)continue;
        let mean=sum/cnt;if(mean>=eb||mean>cutoff())continue;
        let missing=0;for(const [x,y] of foreground){const xx=x-ox,yy=y-oy;if(xx<0||xx>=32||yy<0||yy>=32||!occupancy[yy*32+xx])missing++}
        mean+=foreground.length>=20?30*missing/foreground.length:0;
        mean+=8*(1-cnt/L);
        if(mean<eb)eb=mean;
        if(eb===0)break;
      }
      // Scores pruned by a shortlist cutoff are not exact; recompute on wider passes.
      if(eb===0)cache.set(e,eb);
      if(!Number.isFinite(eb)||eb>=1e9)continue;
      const existing=top.find(x=>spriteKey(x)===nameKey);
      if(existing){if(eb<existing.score){existing.score=eb;existing.img=e.img}}
      else if(top.length<6||eb<cutoff())top.push({n:e.n,score:eb,img:e.img});
      top.sort((a,b)=>a.score-b.score);if(top.length>6)top.length=6;
    }
    return{n:top[0]?.n||null,score:top[0]?.score??1e9,img:top[0]?.img||'',candidates:top.map(x=>({...x}))};
  }
  function stashPixelMatchConfident(match){
    const best=match?.candidates?.[0];if(!best)return false;
    const second=match.candidates.find(x=>stashNameKey(x.n)!==stashNameKey(best.n)),gap=second?second.score-best.score:999;
    return (best.score<=27&&gap>=10)||(best.score<=12&&gap>=5)||(best.score<=20&&gap>=8);
  }
  function stashMatch(s,mask,lib){
    const ranked=stashRank(s,mask,lib),foreground=stashForeground(s,mask),cache=new Map();
    const compare=entries=>stashMatchEntries(s,mask,entries,foreground,cache);
    // Pass 1: quick shortlist, but retain every GIF frame per name.
    let match=compare(ranked(256));
    const exactBest=match.candidates?.[0],exactSecond=match.candidates?.find(x=>stashNameKey(x.n)!==stashNameKey(exactBest?.n));
    if(exactBest&&exactBest.score<=2&&(!exactSecond||exactSecond.score-exactBest.score>=12))return{...match,searchMode:'fast'};
    // Pass 2: broaden the name pool, retaining every available GIF frame per item.
    match=compare(ranked(1600));
    if(match.score<=2&&stashPixelMatchConfident(match))return{...match,searchMode:'expanded'};
    // Pass 3: no candidate is discarded. This is the accuracy fallback for unusual items.
    return{...compare(lib),searchMode:'full'};
  }
