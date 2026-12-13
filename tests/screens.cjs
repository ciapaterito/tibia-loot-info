const fs=require('node:fs'),zlib=require('node:zlib');
const read=f=>fs.readFileSync(f,'utf8');
const s=read('js/app.js');
const {grid,color,ocr,mask,match,unpack}=new Function([
 read('js/grid.js'),read('js/catalog.js'),read('js/recognition.js'),
 s.match(/const GLK=.*$/m)[0],
 s.slice(s.indexOf('function stashDigitColor'),s.indexOf('  let engine;')),
 'return {grid:detectSlots,color:stashDigitColor,ocr:readCount,mask:stashApplyDigitMask,match:stashMatch,unpack:unpackSprite}'
].join('\n'))();
const lib=JSON.parse(zlib.gunzipSync(fs.readFileSync('data/stash-v2.bin'))).entries.map(unpack);
let ocrHits=0,topHits=0,slotsFound=0;
for(const [file,path,w,h,labels] of JSON.parse(read(0))){
 const {slots,W,d,scale,warps}=grid(fs.readFileSync(path),w,h);
 const result={file,scale,slots:slots.length,expected:labels.length};
 if(!labels.length)result.predictions=[];
 if(slots.length){
  const dc=color(d,W,slots);
  if(slots.length===labels.length)Object.assign(result,{ocr:0,top1:0,top3:0,top5:0});
  slots.forEach(([x,y],i)=>{
    const rd=ocr(d,W,x,y,dc,warps[i]),m=new Uint8Array(1296),px=new Uint8Array(3888);
    mask(rd,m);
    for(let j=0;j<1296;j++){
      const p=((y+Math.floor(j/36))*W+x+j%36)*4;
      px.set(d.subarray(p,p+3),j*3);
    }
    const r=process.env.OCR_ONLY?{candidates:[]}:match(px,m,lib);
    if(!labels.length)result.predictions.push([r.n,rd.s,r.candidates[1]?.score===r.score?'tie':'']);
    if(slots.length!==labels.length)return;
    const [name,qty]=labels[i];
    if(process.env.DEBUG&&rd.s!==qty)console.log(file,qty,rd.s,rd.bad,dc);
    if(rd.s.replaceAll(',','')===String(qty))result.ocr++;
    for(const n of [1,3,5])if(r.candidates.slice(0,n).some(c=>c.n===name))result['top'+n]++;
  });
 }
 ocrHits+=result.ocr||0;topHits+=result.top5||0;slotsFound+=slots.length;
 console.log(JSON.stringify(result));
}

if(process.argv.includes('--synthetic')){
 if(slotsFound!==120||ocrHits<105||(!process.env.OCR_ONLY&&topHits<115))throw Error('Screenshot regression');
}
