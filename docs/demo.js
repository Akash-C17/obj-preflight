// Synthetic trefoil. Only fixed, locally generated data enters this demo renderer.
async function trefoil(){
  const {sin,cos,PI}=Math,points=[],uv=[],ids=[],N=120,M=24;
  const center=t=>[sin(t)+2*sin(2*t),cos(t)-2*cos(2*t),-sin(3*t)];
  const unit=a=>a.map(x=>x/Math.hypot(...a));
  const cross=([x,y,z],[r,s,t])=>[y*t-z*s,z*r-x*t,x*s-y*r];
  for(let i=0;i<=N;i++){
    const t=i*2*PI/N,p=center(t);
    const tangent=unit([cos(t)+4*cos(2*t),-sin(t)+4*sin(2*t),-3*cos(3*t)]);
    const a=unit(cross(tangent,[0,0,1])),b=cross(tangent,a);
    for(let j=0;j<=M;j++){
      const k=i*(M+1)+j,h=j*2*PI/M;
      points.push(...p.map((x,d)=>x+.59*(a[d]*cos(h)+b[d]*sin(h))));
      uv.push(i/N,j/M);
      if(i&&j)ids.push(k-M-2,k-M-1,k,k-M-2,k,k-1);
    }
  }
  const map=document.createElement('canvas');
  map.width=512;map.height=128;
  const ctx=map.getContext('2d');
  for(let i=0;i<512;i+=64){
    for(const [x,w,color] of [[0,64,'#33ded0'],[32,32,'#245eb5'],[44,18,'#ff995c'],[42,2,'#ffffde'],[61,2,'#ffffde']]){
      ctx.fillStyle=color;ctx.fillRect(i+x,0,w,128);
    }
  }
  const png=await new Promise(resolve=>map.toBlob(resolve));
  if(!png)throw Error('Canvas encoding unavailable');
  const streams=[new Float32Array(points),new Float32Array(uv),new Uint16Array(ids)];
  const bin=new File(streams,'loop.bin');
  let offset=0;
  const g={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0,TEXCOORD_0:1},indices:2,material:0}]}],
    materials:[{pbrMetallicRoughness:{metallicFactor:0,baseColorTexture:{index:0}}}],
    textures:[{source:0}],images:[{uri:'loop.png'}],buffers:[{uri:bin.name,byteLength:bin.size}],
    bufferViews:streams.map(data=>{
      const byteOffset=offset;offset+=data.byteLength;
      return {buffer:0,byteOffset,byteLength:data.byteLength};
    }),
    accessors:[{bufferView:0,type:'VEC3',componentType:5126,count:points.length/3,min:[],max:[]},
      {bufferView:1,type:'VEC2',componentType:5126,count:uv.length/2},
      {bufferView:2,type:'SCALAR',componentType:5123,count:ids.length}]};
  for(let i=0;i<3;i++){
    const axis=streams[0].filter((_,j)=>j%3===i);
    g.accessors[0].min.push(Math.min(...axis));g.accessors[0].max.push(Math.max(...axis));
  }
  const files=[bin,new File([png],'loop.png')];
  const blob=await readGLTF(new File([JSON.stringify(g)],'loop.gltf'),files,
    (scene,data,seen)=>packScene(scene,data,seen,files,()=>[512,128]));
  return new File([blob],'Orbit.glb');
}

async function compareLoop(){
  const get=id=>document.getElementById(id);
  const source=await trefoil();
  const light=await readGLTF(source,[],(g,b,s)=>packScene(g,b,s,[],()=>[512,128],.25));
  const reduced=new File([light],'Orbit-small.glb');
  // Read back actual packed buffers. The fixed fixture always uses float UVs and 16-bit indices.
  async function render(file,canvas){
    return readGLTF(file,[],async(g,[buffer])=>{
      const p=g.meshes[0].primitives[0];
      const bytes=id=>{
        const v=g.bufferViews[id];
        return new Uint8Array(buffer.buffer,buffer.byteOffset+v.byteOffset,v.byteLength).slice();
      };
      const attr=(id,Type)=>new Type(bytes(g.accessors[id].bufferView).buffer);
      const pos=attr(p.attributes.POSITION,Float32Array),uv=attr(p.attributes.TEXCOORD_0,Float32Array);
      const ids=attr(p.indices,Uint16Array);
      const bitmap=await createImageBitmap(new Blob([bytes(g.images[0].bufferView)],{type:'image/png'}));
      const ctx=canvas.getContext('2d');
      ctx.drawImage(bitmap,0,0);bitmap.close();
      const map=ctx.getImageData(0,0,512,128).data;
      const W=canvas.width,H=canvas.height,image=ctx.createImageData(W,H);
      const depth=new Float32Array(W*H).fill(-Infinity);
      const points=[];
      for(let i=0;i<pos.length;i+=3)points.push([W/2+pos[i]*119,H/2-(pos[i+1]+.44)*119,pos[i+2]*119]);
      for(let i=0;i<ids.length;i+=3){
        const a=ids[i],b=ids[i+1],c=ids[i+2];
        const [x,y,z]=points[a],[X,Y,Z]=points[b],[r,s,t]=points[c];
        const det=(X-x)*(s-y)-(Y-y)*(r-x);
        if(det>=0)continue;
        const nx=(Z-z)*(s-y)-(Y-y)*(t-z),ny=(X-x)*(t-z)-(Z-z)*(r-x);
        const len=Math.hypot(nx,ny,det);
        const lit=Math.max(0,(-.42*nx-.58*ny-.69*det)/len);
        const gloss=85*Math.pow(Math.max(0,(-.23*nx-.31*ny-.92*det)/len),25);
        for(let j=Math.ceil(Math.min(y,Y,s));j<=Math.max(y,Y,s);j++)
          for(let k=Math.ceil(Math.min(x,X,r));k<=Math.max(x,X,r);k++){
            const u=((k-x)*(s-y)-(j-y)*(r-x))/det,v=((j-y)*(X-x)-(k-x)*(Y-y))/det,w=1-u-v;
            const edge=Math.min(u,v,w),index=j*W+k,d=w*z+u*Z+v*t;
            if(edge<0||d<=depth[index])continue;
            depth[index]=d;
            const tx=Math.min(511,Math.floor(512*(w*uv[a*2]+u*uv[b*2]+v*uv[c*2])));
            const shade=(.32+.76*lit)*(.88+.12*d/180);
            for(let n=0;n<3;n++)image.data[index*4+n]=(shade*map[tx*4+n]+gloss)*(edge<.024?.68:1);
            image.data[index*4+3]=255;
          }
      }
      ctx.putImageData(image,0,0);
      return ids.length/3;
    });
  }
  const before=await render(source,get('original')),after=await render(reduced,get('optimized'));
  const label=(n,file)=>n.toLocaleString('en-US')+' tris · '+(file.size/1024).toFixed(1)+' KiB';
  get('beforeInfo').textContent=label(before,source);
  get('afterInfo').textContent=label(after,reduced);
  get('saving').textContent=Math.round(100*(1-after/before))+'% fewer triangles';
  const split=get('wipe');
  split.disabled=false;
  function show(){
    get('visual').style.setProperty('--cut',split.value+'%');
    split.setAttribute('aria-valuetext',split.value+'% original');
  }
  split.oninput=show;show();
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
    let start;
    function animate(now){
      start??=now;
      const f=(now-start)/2600;
      if(document.activeElement===split||split.matches(':hover'))return;
      if(f>=1){split.value=50;show();return}
      split.value=50+43*Math.sin(2*Math.PI*f)*Math.sin(Math.PI*f);
      show();requestAnimationFrame(animate);
    }
    requestAnimationFrame(animate);
  }
}
if(document.getElementById('visual'))compareLoop().catch(()=>{
  document.getElementById('saving').textContent='Preview unavailable · Open the workbench to try the tools';
});
