function unpackSprite([n,img,f,bytes]) {
  const b=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0));
  const idx=[];
  for(let i=0;i<1024;i++)if(b[i>>3]&(1<<(i&7)))idx.push(i);
  if(!idx.length || b.length!==152+3*idx.length)throw Error('Invalid sprite');
  // Restore v1 sampling order for identical early termination and tie handling.
  let seed=Math.imul(idx.length,2654435761)>>>0;
  const rgb=b.slice(128,-24);
  for(let i=idx.length-1;i>0;i--){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const j=seed%(i+1);
    [idx[i],idx[j]]=[idx[j],idx[i]];
    for(let k=0;k<3;k++){
      const a=i*3+k,c=j*3+k;
      [rgb[a],rgb[c]]=[rgb[c],rgb[a]];
    }
  }
  return {n,img,f,idx:Uint16Array.from(idx),rgb,quick:b.slice(-24)};
}

async function spriteIndex(base,read) {
  try {
    const response=await fetch(base+'stash-v2.bin',{cache:'no-cache'});
    if(!response.ok)throw Error('Missing binary index');
    const stream=response.body.pipeThrough(new DecompressionStream('gzip'));
    const index=await new Response(stream).json();
    if(index.version!==2||!index.entries.length)throw Error('Invalid version');
    return {...index,entries:index.entries.map(unpackSprite)};
  } catch {
    const index=await read('stash-index.json');
    if(index.version!=='stash-index-1')throw Error('Invalid version');
    return {...index,entries:index.entries.map(e=>({...e,idx:Uint16Array.from(e.idx),
      rgb:Uint8Array.from(e.rgb),quick:Uint8Array.from(e.quick)}))};
  }
}

let combatPromise;
async function combatRecord(name,read) {
  combatPromise??=read('combat.json').catch(error=>{combatPromise=null;throw error});
  const {records,aliases}=await combatPromise;
  const key=name.trim().toLowerCase();
  return records[key]||records[aliases[key]];
}

function approvedTemplates(rows,decode){
  const valid=new Map(), conflicts=new Set();
  for(const row of rows){
    if(typeof row?.item_name!=='string'||!row.item_name.trim()||row.item_name.length>120||
       /[\x00-\x1f]/.test(row.item_name)||typeof row.feature_data!=='string'||row.feature_data.length>4400)continue;
    const key=row.feature_data.trim();
    const f=decode(key);
    if(f?.size!==32||f.mode>1||!f.valid.some(Boolean))continue;
    if(valid.has(key)&&valid.get(key).item_name.trim().toLowerCase()!==row.item_name.trim().toLowerCase())conflicts.add(key);
    valid.set(key,row);
  }
  for(const key of conflicts)valid.delete(key);
  return [...valid.values()];
}
