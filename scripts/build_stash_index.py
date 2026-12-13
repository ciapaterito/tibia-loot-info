import json, pathlib, io, concurrent.futures, urllib.request, sys
from PIL import Image, ImageSequence
ROOT=pathlib.Path(__file__).resolve().parents[1]; DATA=ROOT/'data'; OUT=DATA/'stash-index.json'
items=json.loads((DATA/'items.json').read_text())['items']
old={}
if OUT.exists():
 for e in json.loads(OUT.read_text()).get('entries',[]): old.setdefault((e['n'],e['source']),[]).append(e)
def build(pair):
 n,v=pair; u=v.get('i')
 if not u:return [],n
 if (n,u) in old:return old[n,u],None
 try:
  if u.startswith(('https://','http://')):
   with urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'TibiaLootSpriteIndex/1.0'}),timeout=20) as r: raw=r.read(8_000_001)
   if len(raw)>8_000_000:raise ValueError('oversize')
   im=Image.open(io.BytesIO(raw))
  else: im=Image.open(DATA/u)
  if abs(im.width/im.height-1)>.15:raise ValueError('not square')
  out=[]; seen=set()
  for f,frame in enumerate(ImageSequence.Iterator(im)):
   px=list(frame.convert('RGBA').resize((32,32),Image.Resampling.NEAREST).getdata()); idx=[];rgb=[];q=[0]*24
   for i,(r,g,b,a) in enumerate(px):
    if a<128:continue
    idx.append(i);rgb.extend((r,g,b));q[(r>>7)*4+(g>>7)*2+(b>>7)]+=1;q[8+(i//32//8)*4+(i%32//8)]+=1
   if not idx:continue
   key=(tuple(idx),tuple(rgb))
   if key in seen:continue
   seen.add(key);L=len(idx);order=list(range(L));seed=(L*2654435761)&0xffffffff
   for i in range(L-1,0,-1):
    seed=(seed*1664525+1013904223)&0xffffffff;j=seed%(i+1);order[i],order[j]=order[j],order[i]
   out.append(dict(n=n,source=u,img=u if u.startswith(('http://','https://')) else 'data/'+u,f=f,idx=[idx[i] for i in order],rgb=[x for i in order for x in rgb[i*3:i*3+3]],quick=[int(x*255/L+.5) for x in q]))
  return out,None if out else n
 except Exception as e: print(n,str(e),file=sys.stderr);return [],n
entries=[];missing=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
 for es,err in pool.map(build,items.items()):
  entries.extend(es)
  if err:missing.append(err)
if not entries:raise SystemExit('No sprites; refusing to publish empty index')
if old and len(entries)<sum(map(len,old.values()))*.9:raise SystemExit('Index shrank >10%; refusing publication')
obj=dict(version='stash-index-1',catalogCount=len(items),missing=missing,entries=entries)
OUT.write_text(json.dumps(obj,separators=(',',':'),ensure_ascii=False));print(len(entries),'variants;',len(missing),'missing')
