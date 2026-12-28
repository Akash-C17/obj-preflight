// Static glTF 2 geometry. No URI fetches. Convert into the shared validation pipeline.
async function readGLTF(file, companions = []) {
  const need = (ok, why='Invalid glTF layout') => { if (!ok) throw Error(why); };
  const uint = n => Number.isSafeInteger(n) && n >= 0 && n <= 16777216;
  const at = (list,i) => { need(Array.isArray(list) && uint(i) && i<list.length); return list[i]; };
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
  function push(row){need((chars+=row.length+1)<=20000000,'Geometry too large.');rows.push(row);}
  function visit(id,parent,depth){
    need(depth<64 && !seen.has(id) && seen.size<10000,'Repeated or deeply nested node.');
    seen.add(id);
    const node=at(g.nodes,id), t=transform(node);
    const m=t.map((_,i)=>[0,1,2,3].reduce((s,k)=>s+parent[i%4+4*k]*t[i-i%4+k],0));
    const flipped=m[0]*(m[5]*m[10]-m[6]*m[9])-m[4]*(m[1]*m[10]-m[2]*m[9])+m[8]*(m[1]*m[6]-m[2]*m[5])<0;
    need(!node.extensions?.EXT_mesh_gpu_instancing,'Bake instancing before export.');
    if(node.mesh!==undefined) for(const p of at(g.meshes,node.mesh).primitives){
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
  return rows.join('\n');
}
