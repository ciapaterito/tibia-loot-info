'use strict';
importScripts('catalog.js','recognition.js');
let library;
self.onmessage=async({data:{id,base,px,mask}})=>{
  try{
    if(base){
      const index=await spriteIndex(base,async name=>{
        const r=await fetch(base+name,{cache:'no-cache'});
        if(!r.ok)throw Error('Missing '+name);
        return r.json();
      });
      library=index.entries;
      if(!library.length||library.some(e=>!e.n||e.rgb.length!==3*e.idx.length||e.quick.length!==24))
        throw Error('Invalid library');
      postMessage({id,result:{length:library.length,names:new Set(library.map(x=>x.n)).size}});
    }else{
      postMessage({id,result:stashMatch(px,mask,library)});
    }
  }catch(error){postMessage({id,error:String(error)})}
};
