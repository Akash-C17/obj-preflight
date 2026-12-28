// Static glTF 2 geometry. No URI fetches. Convert into the shared validation pipeline.
async function readGLTF(file, companions = [], pack) {
  const need = (ok, why='Invalid glTF layout') => { if (!ok) throw Error(why); };
  const uint = n => Number.isSafeInteger(n) && n >= 0 && n <= 16777216;
  const at = (list,i) => { need(Array.isArray(list) && uint(i) && i<list.length); return list[i]; };
  need(file.size<=12582912,'File exceeds 12 MiB.');
  const bytes = await file.arrayBuffer();
  const d = new DataView(bytes);
  const u = n => d.getUint32(n,true);
  let json = bytes, binary;
  if (/\.glb$/i.test(file.name)) {
    need(bytes.byteLength>=20 && u(0)===0x46546c67 && u(4)===2 && u(8)===bytes.byteLength,'Invalid GLB 2 header');
    const end=20+u(12);
    need(u(16)===0x4e4f534a && end<=bytes.byteLength && end%4===0);
    json=bytes.slice(20,end);
    if(end<bytes.byteLength){
      need(end+8<=bytes.byteLength && u(end+4)===0x004e4942 && end+8+u(end)===bytes.byteLength);
      binary=bytes.slice(end+8);
    }
  }
  const g=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(json));
  need(g.asset?.version==='2.0' && !g.extensionsRequired?.length,'Use uncompressed glTF 2 without required extensions.');
  need(!g.animations?.length && !g.skins?.length,'Export a static mesh without skins or animations.');
  need(Array.isArray(g.buffers) && g.buffers.length<=24);
  const buffers=[];
  let total=0;
  for(const b of g.buffers){
    let data;
    need(uint(b.byteLength) && (total+=b.byteLength)<=12582912,'Buffer limit is 12 MiB.');
    if(b.uri!==undefined) need(typeof b.uri==="string");
    if(b.uri===undefined && !buffers.length) data=binary;
    else if(/^data:application\/(octet-stream|gltf-buffer);base64,/i.test(b.uri)){
      data=Uint8Array.from(atob(b.uri.split(',')[1]),c=>c.charCodeAt(0)).buffer;
    }else{
      need(/^[^:/\\%?#\x00-\x1f]+\.bin$/i.test(b.uri)&&b.uri.length<=255,'Use a local .bin filename without a path.');
      const matches=companions.filter(f=>f.name===b.uri && /\.bin$/i.test(f.name));
      need(matches.length===1 && matches[0].size===b.byteLength,'Select the matching local .bin alongside the .gltf, or export GLB.');
      data=await matches[0].arrayBuffer();
    }
    need(data && data.byteLength>=b.byteLength && data.byteLength<=b.byteLength+3);
    buffers.push(new DataView(data,0,b.byteLength));
  }
  function accessor(id,position){
    const a=at(g.accessors,id), v=at(g.bufferViews,a.bufferView), data=at(buffers,v.buffer);
    need(!a.sparse && !a.normalized && !v.extensions?.EXT_meshopt_compression,'Unsupported compressed or sparse data.');
    need(position ? a.type==='VEC3' && a.componentType===5126 :
      a.type==='SCALAR' && [5121,5123,5125].includes(a.componentType));
    const size=position?12:a.componentType===5121?1:a.componentType===5123?2:4;
    const stride=v.byteStride??size, base=v.byteOffset??0, off=a.byteOffset??0;
    need([stride,base,off,a.count,v.byteLength].every(uint) && a.count>0 &&
      stride>=size && stride<=252 && base+v.byteLength<=data.byteLength &&
      off+(a.count-1)*stride+size<=v.byteLength,'Accessor exceeds its buffer.');
    return {count:a.count, read(i){
      const p=base+off+i*stride;
      return position?[0,4,8].map(k=>data.getFloat32(p+k,true)):
        size===1?data.getUint8(p):size===2?data.getUint16(p,true):data.getUint32(p,true);
    }};
  }
  const vector=(v,n)=>{need(Array.isArray(v)&&v.length===n&&v.every(Number.isFinite));return v;};
  function transform(node){
    if(node.matrix) return vector(node.matrix,16);
    const [x,y,z,w]=vector(node.rotation??[0,0,0,1],4);
    const [a,b,c]=vector(node.scale??[1,1,1],3);
    return [(1-2*(y*y+z*z))*a,2*(x*y+w*z)*a,2*(x*z-w*y)*a,0,
      2*(x*y-w*z)*b,(1-2*(x*x+z*z))*b,2*(y*z+w*x)*b,0,
      2*(x*z+w*y)*c,2*(y*z-w*x)*c,(1-2*(x*x+y*y))*c,0,
      ...vector(node.translation??[0,0,0],3),1];
  }
  const seen=new Set(), rows=[];
  let vertices=0, triangles=0, chars=0;
  let visits=0;
  function push(row){need((chars+=row.length+1)<=20000000,'Geometry too large.');rows.push(row);}
  function visit(id,parent,depth){
    need(depth<64 && !seen.has(id) && seen.size<10000,'Repeated or deeply nested node.');
    seen.add(id);
    const node=at(g.nodes,id), t=transform(node);
    const m=t.map((_,i)=>[0,1,2,3].reduce((s,k)=>s+parent[i%4+4*k]*t[i-i%4+k],0));
    const flipped=m[0]*(m[5]*m[10]-m[6]*m[9])-m[4]*(m[1]*m[10]-m[2]*m[9])+m[8]*(m[1]*m[6]-m[2]*m[5])<0;
    need(!node.extensions?.EXT_mesh_gpu_instancing,'Bake instancing before export.');
    need(node.children===undefined||Array.isArray(node.children));
    if(node.mesh!==undefined) for(const p of at(g.meshes,node.mesh).primitives){
      need(++visits<=10000,'Split this scene into fewer primitives.');
      need((p.mode??4)===4 && !p.targets && !p.extensions?.KHR_draco_mesh_compression,'Use uncompressed static triangles.');
      const pos=accessor(p.attributes.POSITION,true);
      const idx=p.indices===undefined?null:accessor(p.indices,false);
      const n=idx?idx.count:pos.count;
      need(n%3===0 && vertices+pos.count<=250000 && (triangles+=n/3)<=250000,'Check triangle layout or split this model.');
      for(let i=0;i<pos.count;i++){
        const [x,y,z]=pos.read(i);
        const xyz=[0,1,2].map(k=>m[k]*x+m[k+4]*y+m[k+8]*z+m[k+12]);
        need(xyz.every(v=>Number.isFinite(v)&&Math.abs(v)<=1e20));
        push('v '+xyz.join(' '));
      }
      for(let i=0;i<n;i+=3){
        const face=(flipped?[0,2,1]:[0,1,2]).map(k=>{
          const j=idx?idx.read(i+k):i+k;
          need(j<pos.count,'Triangle index outside position array.');
          return vertices+1+j;
        });
        push('f '+face.join(' '));
      }
      vertices+=pos.count;
    }
    for(const child of node.children??[])visit(child,m,depth+1);
  }
  for(const root of at(g.scenes,g.scene??0).nodes) visit(root,transform({}),0);
  need(triangles,'No triangle meshes in the selected scene.');
  if(pack) return pack(g,buffers,seen);
  return rows.join('\n');
}
// Rebuild a single static scene. Never infer UVs from the flattened OBJ preview.
async function packScene(g, buffers, seen, files, inspect) {
  const limit=12*1024*1024;
  function check(ok,why='Unsupported GLB data. Use a static core glTF 2 scene.'){
    if(!ok)throw Error(why);
  }
  const nat=x=>Number.isSafeInteger(x)&&x>=0&&x<=limit;
  function get(list,i){check(Array.isArray(list)&&nat(i)&&i<list.length);return list[i]}
  function validate(v,depth=0){
    check(depth<32);
    if(typeof v==='number')check(Number.isFinite(v));
    if(!v||typeof v!=='object')return;
    for(const key of Object.keys(v)){
      check(!['extensions','__proto__','constructor','prototype'].includes(key),
        'Extensions and custom objects are unsupported. Export core glTF 2.');
      if(key==='extras')delete v[key];
      else validate(v[key],depth+1);
    }
  }
  validate(g);
  check(g.scenes.length===1 && g.nodes.length===seen.size && !g.extensionsUsed?.length &&
    !g.cameras?.length && !g.animations?.length && !g.skins?.length);
  const out={asset:{version:'2.0',generator:'MeshPilot'},scene:0,scenes:g.scenes,nodes:g.nodes,
    meshes:[],bufferViews:[],accessors:[]};
  for(const key of ['materials','textures','samplers','images']){
    if(g[key]!==undefined){check(Array.isArray(g[key])&&g[key].length<=256);out[key]=g[key]}
  }
  let size=0,pixels=0,work=0;
  const parts=[];
  function put(data,target){
    const n=data.byteLength,pad=(4-n%4)%4;
    check(n>0&&size+n+pad<=limit,'Packed binary exceeds 12 MiB.');
    const id=out.bufferViews.push({buffer:0,byteOffset:size,byteLength:n,target})-1;
    parts.push(data,new Uint8Array(pad));size+=n+pad;
    return id;
  }
  function view(i){
    const v=get(g.bufferViews,i),b=get(buffers,v.buffer),off=v.byteOffset??0;
    check(nat(off)&&nat(v.byteLength)&&v.byteLength>0&&off+v.byteLength<=b.byteLength);
    return new Uint8Array(b.buffer,b.byteOffset+off,v.byteLength);
  }
  const uriError='Select exactly one matching local PNG or JPEG with the scene. No paths or remote URLs.';
  for(const image of out.images??[]){
    let bytes,type=image.mimeType;
    if(image.bufferView!==undefined){
      check(image.uri===undefined);bytes=view(image.bufferView);
    }else{
      const uri=image.uri;check(typeof uri==='string',uriError);
      const prefix=/^data:(image\/(?:png|jpeg));base64,/.exec(uri);
      if(prefix){
        type=prefix[1];bytes=Uint8Array.from(atob(uri.slice(prefix[0].length)),c=>c.charCodeAt(0));
      }else{
        check(/^[^:/\\%?#\x00-\x1f]+\.(png|jpe?g)$/i.test(uri)&&uri.length<=255,uriError);
        const matches=files.filter(f=>f.name===uri);
        check(matches.length===1 && matches[0].size<=limit-size,uriError);
        type=/\.png$/i.test(uri)?'image/png':'image/jpeg';
        bytes=new Uint8Array(await matches[0].arrayBuffer());
      }
    }
    check(size+bytes.length<=limit&&['image/png','image/jpeg'].includes(type));
    check(type==='image/png'?bytes[0]===137&&bytes[1]===80:bytes[0]===255&&bytes[1]===216);
    const [w,h]=await inspect(bytes,type);
    check((pixels+=w*h)<=64e6,'Texture pool exceeds 64 megapixels.');
    delete image.uri;image.mimeType=type;image.bufferView=put(bytes);
  }
  for(const t of out.textures??[]){
    get(out.images,t.source);
    if(t.sampler!==undefined)get(out.samplers,t.sampler);
  }
  const materialUV=(out.materials??[]).map(m=>{
    const p=m.pbrMetallicRoughness??{};
    return [p.baseColorTexture,p.metallicRoughnessTexture,m.normalTexture,m.occlusionTexture,m.emissiveTexture]
      .filter(t=>t!==undefined).map(t=>{get(out.textures,t.index);check(nat(t.texCoord??0));return 'TEXCOORD_'+(t.texCoord??0)});
  });
  // Repack only referenced accessor bytes, never opaque source buffers or padding.
  function read(id,semantic){
    const a=get(g.accessors,id),v=get(g.bufferViews,a.bufferView),bytes=view(a.bufferView);
    const count=a.count,offset=a.byteOffset??0,type=a.componentType;
    const dim={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type];
    const width={5121:1,5123:2,5125:4,5126:4}[type],step=dim*width,stride=v.byteStride??step;
    check(!a.sparse&&nat(count)&&count>0&&nat(offset)&&nat(stride)&&stride>=step&&stride<=252&&
      offset+(count-1)*stride+step<=bytes.length&&(work+=count*step)<=32*1024*1024);
    const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
    if(!semantic){
      check(dim===1&&[5121,5123,5125].includes(type)&&!a.normalized);
      return {count,index:i=>data['getUint'+width*8](offset+i*stride,true)};
    }
    check(/^(POSITION|NORMAL|TANGENT|TEXCOORD_[0-7]|COLOR_[0-7])$/.test(semantic));
    const color=semantic.startsWith('COLOR'),uv=semantic.startsWith('TEXCOORD');
    check(color?dim===3||dim===4:dim===(uv?2:semantic==='TANGENT'?4:3));
    check(type===5126?!a.normalized:(uv||color)&&[5121,5123].includes(type)&&a.normalized===true);
    const packed=Math.ceil(step/4)*4;
    return {count,copy(order){
      const dst=new Uint8Array(packed*order.length),lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
      order.forEach((j,i)=>{
        const start=offset+j*stride;
        dst.set(bytes.subarray(start,start+step),i*packed);
        if(type===5126)for(let k=0;k<dim;k++){
          const value=data.getFloat32(start+4*k,true);check(Number.isFinite(value));
          if(semantic==='POSITION'){lo[k]=Math.min(lo[k],value);hi[k]=Math.max(hi[k],value)}
        }
      });
      const bufferView=put(dst,34962);
      if(packed!==step)out.bufferViews[bufferView].byteStride=packed;
      const entry={bufferView,count:order.length,type:a.type,componentType:type,normalized:a.normalized};
      if(semantic==='POSITION')Object.assign(entry,{min:lo,max:hi});
      return out.accessors.push(entry)-1;
    }};
  }
  const used=new Set(g.nodes.map(n=>n.mesh).filter(id=>id!==undefined));
  check(used.size===g.meshes.length);
  for(const mesh of g.meshes){
    const primitives=[];
    for(const p of mesh.primitives){
      const attrs=Object.entries(p.attributes);check(attrs.length<=12);
      const counts=get(g.accessors,p.attributes.POSITION).count;
      if(p.material!==undefined)for(const key of get(materialUV,p.material))
        check(Object.hasOwn(p.attributes,key),'Missing texture coordinates for material.');
      const idx=p.indices===undefined?null:read(p.indices);
      const order=[],mapped=new Map(),ids=[];
      for(let i=0;i<(idx?idx.count:counts);i++){
        const j=idx?idx.index(i):i;check(j<counts);
        if(!mapped.has(j)){mapped.set(j,order.length);order.push(j)}
        ids.push(mapped.get(j));
      }
      const item={attributes:{},material:p.material};
      for(const [key,id] of attrs){
        const a=read(id,key);check(a.count===counts);item.attributes[key]=a.copy(order);
      }
      if(idx){
        const small=order.length<=65535;
        item.indices=out.accessors.push({bufferView:put(small?new Uint16Array(ids):new Uint32Array(ids),34963),
          count:ids.length,type:'SCALAR',componentType:small?5123:5125})-1;
      }
      primitives.push(item);
    }
    out.meshes.push({name:mesh.name,primitives});
  }
  out.buffers=[{byteLength:size}];
  const json=new TextEncoder().encode(JSON.stringify(out,(k,v)=>{check(k!=='uri');return v}));
  const length=Math.ceil(json.length/4)*4,total=28+length+size;
  check(total<=limit,'Export exceeds the 12 MiB import limit.');
  return new Blob([new Uint32Array([0x46546c67,2,total,length,0x4e4f534a]),json,
    new Uint8Array(length-json.length).fill(32),new Uint32Array([size,0x004e4942]),...parts],
    {type:'model/gltf-binary'});
}
