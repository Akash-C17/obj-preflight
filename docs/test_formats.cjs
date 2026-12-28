// Run with node docs/test_formats.cjs
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const test=require('node:test');
const load=(file,name)=>vm.runInThisContext(fs.readFileSync(__dirname+'/'+file+'.js','utf8')+'\n'+name);
const parseScene=load('gltf','readGLTF'),geo=load('geometry','Geo');
const data=Buffer.alloc(40);
data.set(new Uint8Array(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer));
data.set([0,1,2],36);
const scene={asset:{version:'2.0'},scenes:[{nodes:[0]}],nodes:[{translation:[2,0,0],children:[1]},{mesh:0,scale:[-1,1,1]}],
 meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],
 buffers:[{byteLength:40}],bufferViews:[{buffer:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:3}],
 accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]},{bufferView:1,componentType:5121,count:3,type:'SCALAR'}]};
function glb(){
 const text=JSON.stringify(scene), json=Buffer.from(text.padEnd(Math.ceil(text.length/4)*4));
 const b=Buffer.alloc(28+json.length+data.length);
 [0x46546c67,2,b.length,json.length,0x4e4f534a].forEach((v,i)=>b.writeUInt32LE(v,4*i));
 b.set(json,20);b.writeUInt32LE(data.length,20+json.length);b.writeUInt32LE(0x004e4942,24+json.length);b.set(data,28+json.length);return b;
}
function file(name,b){return Object.assign(new Blob([b]),{name});}
const json=g=>file('test.gltf',JSON.stringify(g));
test('nested transforms and mirrored winding in GLB',async()=>{
 const m=geo.parse(await parseScene(file('test.glb',glb())));
 assert.deepEqual(m.v,[[2,0,0],[1,0,0],[2,1,0]]);
 assert.deepEqual(m.f,[[0,2,1]]);
});
test('embedded and paired binary glTF',async()=>{
 const g=structuredClone(scene);
 g.buffers[0].uri='test.bin';
 const s=await parseScene(json(g),[file('test.bin',data)]);
 g.buffers[0].uri='data:application/octet-stream;base64,'+data.toString('base64');
 assert.equal(await parseScene(json(g)),s);
});
test('reject remote, out of bounds, cycles and truncated GLB',async()=>{
 const g=structuredClone(scene);
 g.buffers[0].uri='https://invalid.example/test.bin';
 await assert.rejects(parseScene(json(g)));
 g.buffers[0].uri='data:application/octet-stream;base64,'+data.toString('base64');
 g.accessors[0].count=20;
 await assert.rejects(parseScene(json(g)));
 g.accessors[0].count=3;g.nodes[0].children=[0];
 await assert.rejects(parseScene(json(g)));
 await assert.rejects(parseScene(file('test.glb',glb().subarray(0,24))));
});
test('weld duplicate triangle across split indices without modifying input',()=>{
 const m=geo.parse('v 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 0\nf 1 2 3\nf 4 2 3');
 const r=geo.repair(m);
 assert.equal(m.f.length,2);assert.equal(r.f.length,1);assert.equal(r.v.length,3);
});
test('non-indexed triangle primitives use sequential positions and reject incomplete triangles',async()=>{
 const g=structuredClone(scene);
 delete g.meshes[0].primitives[0].indices;
 g.buffers[0].uri='data:application/octet-stream;base64,'+data.toString('base64');
 const m=geo.parse(await parseScene(json(g)));
 assert.deepEqual(m.v,[[2,0,0],[1,0,0],[2,1,0]]);
 assert.deepEqual(m.f,[[0,2,1]]);
 g.accessors[0].count=2;
 await assert.rejects(parseScene(json(g)),/Check triangle layout or split this model\./);
});
if(process.env.WRITE_FIXTURE)fs.writeFileSync('/tmp/test.glb',glb());
