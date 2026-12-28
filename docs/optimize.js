'use strict';
// Color input is validated by IO.image before encoding. Retain the original if it is smaller.
async function shrinkColor(bytes,type,w,h,edge,stats){
  if(!Number.isInteger(edge)||edge<1)throw Error('Invalid texture budget.');
  const img=await IO.image(new Blob([bytes],{type}));
  try{
    if(type==='image/png'&&Math.max(w,h)<=edge)return;
    const out=await IO.resize(img.url,edge,type,.84);
    if(out.size>=bytes.length)return;
    stats.changed++;
    stats.saved+=bytes.length-out.size;
    return new Uint8Array(await out.arrayBuffer());
  }finally{IO.release(img.url)}
}

// Accept only files rebuilt by packScene. The renderer consumes the same indices as Geo.parse.
async function colorSurface(packed,mesh){
  if(mesh.removed||mesh.f.length>100000)throw Error('Use a clean model under 100,001 triangles.');
  const streams=[],uv=new Float32Array(mesh.f.length*6),groups=[],byFace=[],maps=[],images=new Map();
  let pixels=0;
  function collect(g,buffers,p,start,count){
    if(streams.length>=512)throw Error('Color preview supports up to 512 primitive instances.');
    const mat=g.materials?.[p.material],pbr=mat?.pbrMetallicRoughness;
    const slot=pbr?.baseColorTexture,raw=pbr?.baseColorFactor??[1,1,1,1];
    if(!Array.isArray(raw)||raw.length!==4||raw.some(v=>!Number.isFinite(v)||v<0||v>1))throw Error('Invalid base color.');
    const group={startVertex:start,count,tint:raw.slice(0,3).map(v=>v**(1/2.2)),map:-1,length:0};
    streams.push(group);
    if(!slot)return;
    const id=g.textures[slot.index].source;
    if(!images.has(id)){
      const v=g.bufferViews[g.images[id].bufferView];
      if(images.size>=16)throw Error('Color preview supports 16 maps.');
      images.set(id,{index:images.size,bytes:new Uint8Array(buffers[0].buffer,v.byteOffset,v.byteLength)});
    }
    group.map=images.get(id).index;
    const a=g.accessors[p.attributes['TEXCOORD_'+(slot.texCoord??0)]],v=g.bufferViews[a.bufferView];
    const view=new DataView(buffers[0].buffer,v.byteOffset,v.byteLength);
    const size=a.componentType===5126?4:a.componentType===5123?2:1;
    group.coord=(i,d)=>{
      const off=i*(v.byteStride??2*size)+size*d;
      const x=size===4?view.getFloat32(off,true):size===2?view.getUint16(off,true)/65535:view.getUint8(off)/255;
      if(!Number.isFinite(x)||Math.abs(x)>1e6)throw Error('Invalid UV coordinates.');
      return x;
    };
  }
  await readGLTF(new File([packed],'colors.glb'),[],null,collect);
  let n=0,j=0;
  for(const face of mesh.f){
    while(j<streams.length && face[0]>=streams[j].startVertex+streams[j].count)j++;
    const group=streams[j];
    if(!group)throw Error('Material order mismatch.');
    if(!group.length){group.start=n/2;groups.push(group)}
    byFace.push(group);
    for(const vertex of face){
      const i=vertex-group.startVertex;
      if(i<0||i>=group.count)throw Error('UV index outside primitive.');
      uv[n++]=group.coord?.(i,0)??0;uv[n++]=group.coord?.(i,1)??0;
      group.length++;
    }
  }
  for(const g of groups)delete g.coord;
  for(const {bytes} of images.values()){
    const img=await IO.image(new Blob([bytes]));
    try{
      const scale=Math.min(1,1024/Math.max(img.width,img.height));
      const cv=document.createElement('canvas');
      cv.width=Math.max(1,Math.round(img.width*scale));cv.height=Math.max(1,Math.round(img.height*scale));
      if((pixels+=cv.width*cv.height)>4*1024*1024)throw Error('Color preview exceeds 4 megapixels.');
      const ctx=cv.getContext('2d'),picture=new Image();
      picture.src=img.url;await picture.decode();
      ctx.drawImage(picture,0,0,cv.width,cv.height);
      const frame=ctx.getImageData(0,0,cv.width,cv.height);
      maps.push({width:cv.width,height:cv.height,data:new Uint8Array(frame.data.buffer)});
      cv.width=cv.height=1;
    }finally{IO.release(img.url)}
  }
  return {uv,byFace,maps,groups};
}

function budgetScore(count,limit){
  return Math.min(100,Math.floor(100*limit/Math.max(1,count)));
}
function autoTarget(count,limit){
  return count<20?100:Math.max(5,Math.min(75,5*Math.floor(20*limit/count)));
}

// Strict, bounded ASCII or binary STL. Never trust the facet count or a "solid" prefix.
function stlText(buffer){
  const d=new DataView(buffer),n=buffer.byteLength,ids=new Map(),rows=[];
  let corners=[],size=0;
  function point(x,y,z){
    if(![x,y,z].every(v=>Number.isFinite(v)&&Math.abs(v)<=1e20))throw Error('Invalid STL vertex.');
    const key=[x,y,z].join(' ');
    if(!ids.has(key)){ids.set(key,ids.size+1);rows.push('v '+key)}
    corners.push(ids.get(key));
    if(corners.length===3){
      if(++size>100000)throw Error('STL limit is 100,000 facets.');
      rows.push('f '+corners.join(' '));corners=[];
    }
  }
  if(n>=84&&84+50*d.getUint32(80,true)===n){
    if(d.getUint32(80,true)>100000)throw Error('STL limit is 100,000 facets.');
    for(let pos=84;pos<n;pos+=50)for(let k=pos+12;k<pos+48;k+=12)
      point(d.getFloat32(k,true),d.getFloat32(k+4,true),d.getFloat32(k+8,true));
  }else{
    const text=new TextDecoder('utf-8',{fatal:true}).decode(buffer);
    let state=0;
    for(const match of text.matchAll(/[^\r\n]+/g)){
      const line=match[0].trim();
      if(!line)continue;
      if(line.length>1024)throw Error('STL line too long.');
      const words=line.toLowerCase().split(/\s+/);
      if(state===1&&words[0]==='endsolid'){state=9;continue}
      const word=['solid','facet','outer','vertex','vertex','vertex','endloop','endfacet'][state];
      if(words[0]!==word||state===1&&words[1]!=='normal'||state===2&&words[1]!=='loop')throw Error('Malformed ASCII STL.');
      if(word==='vertex'){
        if(words.length!==4)throw Error('Malformed STL vertex.');
        point(...words.slice(1).map(Number));
      }
      state=state===7?1:state+1;
    }
    if(state!==9)throw Error('Incomplete STL.');
  }
  if(!size)throw Error('Empty STL.');
  return rows.join('\n');
}
function binarySTL(mesh){
  const out=new ArrayBuffer(84+50*mesh.f.length),d=new DataView(out);
  d.setUint32(80,mesh.f.length,true);
  mesh.f.forEach((face,i)=>{
    const [a,b,c]=face.map(id=>mesh.v[id]);
    const u=b.map((v,j)=>v-a[j]),v=c.map((x,j)=>x-a[j]);
    const norm=u.map((_,j)=>u[(j+1)%3]*v[(j+2)%3]-u[(j+2)%3]*v[(j+1)%3]);
    const len=Math.hypot(...norm);
    if(!len)throw Error('Degenerate STL face.');
    [...norm.map(x=>x/len),...a,...b,...c].forEach((x,j)=>d.setFloat32(84+i*50+j*4,x,true));
  });
  return new Blob([out],{type:'model/stl'});
}
