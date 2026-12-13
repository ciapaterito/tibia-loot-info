// Locate L-shaped corners once, then vote for adjacent cells at common UI scales.
function detectSlots(data, width, height) {
  const dark = new Uint8Array(width * height);
  for (let i=0; i<dark.length; i++) {
    const p=i*4;
    dark[i]=Math.max(data[p],data[p+1],data[p+2])<=40;
  }
  const corners=[], lookup=new Set();
  for(let y=0;y+24<height;y++) for(let x=0;x+24<width;x++) {
    const i=y*width+x;
    if(!dark[i] || (x && dark[i-1]) || (y && dark[i-width])) continue;
    let length=1;
    while(length<74 && x+length<width && y+length<height &&
          dark[i+length] && dark[i+length*width]) length++;
    if(length>=24){corners.push({x,y,length});lookup.add(i)}
  }
  let best=[], scale=1;
  for(const factor of [1,1.25,1.5,1.75,2,.75]){
    const pitch=37*factor;
    const steps=[...new Set([Math.floor(pitch),Math.ceil(pitch)])];
    const linked=corners.filter(({x,y,length})=>{
      if(length<Math.floor(33*factor)||x+Math.round(36*factor)>width||y+Math.round(36*factor)>height)return false;
      const i=y*width+x;
      return steps.some(k=>(x>=k&&lookup.has(i-k))||(x+k<width&&lookup.has(i+k))) ||
             steps.some(k=>lookup.has(i-k*width)||lookup.has(i+k*width));
    });
    if(linked.length>best.length){best=linked;scale=factor}
  }
  if(best.length<2)return {slots:[]};
  // Isolate each crop so OCR never reads a neighbouring slot or wraps across rows.
  const W=48, d=new Uint8ClampedArray(W*36*4*best.length), slots=[];
  best.forEach(({x,y},i)=>{
    slots.push([8,36*i]);
    for(let v=0;v<36;v++)for(let u=0;u<36;u++){
      const src=((y+Math.floor((v+.5)*scale))*width+x+Math.floor((u+.5)*scale))*4;
      const dest=((36*i+v)*W+8+u)*4;
      for(let k=0;k<4;k++)d[dest+k]=data[src+k];
    }
  });
  return {slots,d,W,scale};
}
