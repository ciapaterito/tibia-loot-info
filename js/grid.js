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

  // At 75% nearest-neighbour scaling can erase a one-pixel vertical border.
  // Extend an established row only where a full horizontal stroke remains.
  if(scale===.75){
    const found=new Set(best.map(({x,y})=>y*width+x));
    for(const {x,y} of [...best])for(const direction of [-1,1]){
      const xx=x+28*direction;
      if(xx<0||xx+27>width||y+27>height)continue;
      if([-1,0,1].some(k=>found.has(y*width+xx+k)))continue;
      let hits=0;
      for(let k=0;k<26;k++)hits+=dark[y*width+xx+k];
      if(hits>=24&&dark[(y+1)*width+xx+12]===0){
        found.add(y*width+xx);best.push({x:xx,y});
      }
    }
    best.sort((a,b)=>a.y-b.y||a.x-b.x);
  }
  // Keep the largest connected two-dimensional grid, not unrelated equipment
  // and container slots. Tolerate one pixel of rounding at fractional scales.
  const pitch=37*scale, steps=[...new Set([Math.floor(pitch),Math.ceil(pitch)])];
  const byPos=new Map(best.map(c=>[c.y*width+c.x,c]));
  const visited=new Set(), groups=[];
  for(const start of best){
    if(visited.has(start))continue;
    const group=[start];visited.add(start);
    for(let i=0;i<group.length;i++){
      const {x,y}=group[i];
      for(const k of steps)for(const [dx,dy] of [[k,0],[-k,0],[0,k],[0,-k]]){
        const xx=x+dx,yy=y+dy;
        if(xx<0||xx>=width||yy<0||yy>=height)continue;
        const c=byPos.get(yy*width+xx);
        if(c&&!visited.has(c)){visited.add(c);group.push(c);}
      }
    }
    const xs=new Set(group.map(c=>c.x)),ys=new Set(group.map(c=>c.y));
    if(xs.size>=3&&ys.size>=2)groups.push(group);
  }
  groups.sort((a,b)=>b.length-a.length);
  if(!groups.length){
    best=compressedGrid(data,width,height);
    if(!best.length)return {slots:[]};
    scale=.8;
  }else{
    best=groups[0].sort((a,b)=>a.y-b.y||a.x-b.x);
    if(scale===1&&best.length>=12){
      const rows=new Map(),cols=new Map();
      for(const {x,y} of best){
        rows.set(y,(rows.get(y)||0)+1);cols.set(x,(cols.get(x)||0)+1);
      }
      for(const [x,n] of cols)for(const [y,m] of rows){
        if(n<2||m<3||byPos.has(y*width+x))continue;
        let hits=0;
        for(let i=0;i<34;i++)hits+=dark[y*width+x+i]+dark[(y+i)*width+x];
        if(hits>=58)best.push({x,y});
      }
      best.sort((a,b)=>a.y-b.y||a.x-b.x);
    }
  }
  // Isolate each crop so OCR never reads a neighbouring slot or wraps across rows.
  const W=48, d=new Uint8ClampedArray(W*36*4*best.length), slots=[];
  // Recover the pixel phase when the entire screenshot was resized.
  const fx=width/Math.round(width/scale),fy=height/Math.round(height/scale);
  const sample=(origin,i,factor)=>{
    const start=Math.round(origin/factor);
    return Math.round(start*factor)===origin?
      Math.floor((start+i+.5)*factor):origin+Math.floor((i+.5)*scale);
  };
  const warps=[];
  const phase=(origin,factor)=>Array.from({length:36},(_,i)=>
    Math.floor((sample(origin,i,factor)+.5)/factor)-Math.round(origin/factor));
  function possible(origin,factor,extent){
    const choices=[];
    for(const size of [Math.floor(extent/scale),Math.ceil(extent/scale)]){
      const step=size/extent,base=Math.round(origin*step);
      let value=step/2;
      for(let j=0;j<origin;j++)value+=step;
      const coords=[];
      for(let j=0;j<=28;j++){coords.push(Math.floor(value)-base);value+=step}
      for(const delta of [0,-1,1])choices.push(Array.from({length:36},(_,i)=>
        (coords[sample(origin,i,factor)-origin]??i)+delta));
    }
    return choices;
  }
  best.forEach(({x,y},i)=>{
    if(scale<1)warps.push({x:phase(x,fx),y:phase(y,fy),xs:possible(x,fx,width),ys:possible(y,fy,height)});
    slots.push([8,36*i]);
    for(let v=0;v<36;v++)for(let u=0;u<36;u++){
      const src=(Math.min(height-1,sample(y,v,fy))*width+Math.min(width-1,sample(x,u,fx)))*4;
      const dest=((36*i+v)*W+8+u)*4;
      for(let k=0;k<4;k++)d[dest+k]=data[src+k];
    }
  });
  return {slots,d,W,scale,warps};
}

// Lossy 80% screenshots lose the single-pixel corners. Require a periodic
// lattice on both axes and validate each complete band independently.
function compressedGrid(data,w,h){
  const pitch=37*.8;
  function axis(horizontal,lo,hi){
    const length=horizontal?w:h;
    const profile=new Float32Array(length);
    for(let i=0;i<length;i++){
      for(let j=lo;j<hi;j++){
        const p=4*(horizontal?j*w+i:i*w+j);
        profile[i]+=(data[p]+data[p+1]+data[p+2])/3;
      }
      profile[i]/=hi-lo;
    }
    const edge=i=>Math.min(75-profile[i],(profile[i-1]+profile[i+1])/2-profile[i]);
    let best=[],max=0;
    for(let i=2;i<length-5*pitch;i++){
      if(edge(i)<15)continue;
      for(let phase=-2;phase<=2;phase++){
        let marks=[],sum=0;
        for(let k=0;;k++){
          const x=i+Math.round(k*pitch+phase/5);
          if(x+29>length)break;
          const score=edge(x);
          marks.push(x);
          if(marks.length>=3&&Math.max(...marks.slice(-3).map(edge))<12)break;
          sum+=Math.max(-18,Math.min(40,score));
          if(score>10&&marks.length>=6&&sum>max&&sum>marks.length*12){
            best=marks.slice();max=sum;
          }
        }
      }
    }
    return best;
  }
  let xs=axis(true,Math.floor(h*.42),Math.ceil(h*.58));
  if(!xs.length)return [];
  const ys=axis(false,xs[0],xs.at(-1)+29);
  if(!ys.length)return [];
  xs=axis(true,ys[0],ys.at(-1));
  if(!xs.length)return [];
  const full=ys.filter(y=>{
    const edges=axis(true,y+17,y+28);
    return edges.filter(x=>xs.some(v=>Math.abs(v-x)<=1)).length>=xs.length*.6;
  });
  if(full.length<5)return [];
  return full.flatMap(y=>xs.map(x=>({x,y})));
}
