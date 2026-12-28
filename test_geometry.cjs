const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const root=process.argv[2] || path.resolve(__dirname, 'docs');
const Geo=vm.runInThisContext(fs.readFileSync(path.join(root,'geometry.js'),'utf8')+'\nGeo');
const panel="v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\n";
const quad=panel+"f 1 2 3 4\n";
const tri=panel+"f 1 2 3\n";
const verify=mesh=>{
  assert.ok(mesh.f.length);
  const parsed=Geo.parse(Geo.obj(mesh));
  assert.deepEqual(parsed.issues,[]);
  assert.deepEqual(parsed.v,mesh.v);
  assert.deepEqual(parsed.f,mesh.f);
  if (mesh.colors) assert.equal(mesh.colors.length,mesh.f.length);
};
test("A concave panel triangulates inside its boundary with consistent winding",()=>{
  const p=[[0,0],[3,0],[3,2],[2,2],[2,1],[1,1],[1,2],[0,2]];
  for (const sign of [1,-1]) {
    const obj=p.map(([x,y])=>'v '+x+' '+y+' 0').join('\n')+'\nf '+(sign===1?'1 2 3 4 5 6 7 8':'8 7 6 5 4 3 2 1');
    const m=Geo.parse(obj);
    assert.equal(m.f.length,6);
    let area=0;
    for (const t of m.f) {
      const [a,b,c]=t.map(i=>p[i]);
      const n=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
      assert.ok(n*sign>0);
      area+=n/2;
    }
    assert.equal(area,5*sign);
    verify(m);
  }
});
test("Both winding orders survive projection along each normal",()=>{
  for (const order of [[0,1,2],[1,2,0],[2,0,1]]) {
    const text=panel.trim().split('\n').map(line=>{let p=line.split(' ').slice(1);return 'v '+order.map(i=>p[i]).join(' ')}).join('\n');
    const m=Geo.parse(text+'\nf 1 2 3 4');
    assert.equal(m.f.length,2);
    verify(m);
  }
});
test("Negative indices and valid slash notation",()=>{
  const m=Geo.parse((panel+'f -4/1 -3//2 -2/3/2 -1 # mixed\n').replaceAll('\n','\r\n'));
  assert.equal(m.extras,true);
  assert.equal(m.unused,0);
  verify(m);
});
test("Invalid positions retain their slots, diagnostics use source lines",()=>{
  const m=Geo.parse('v NaN 1 2\n'+panel+'f 1 2 3\nf -4 -3 -2\n');
  assert.equal(m.removed,1);
  assert.equal(m.v.length,4);
  assert.equal(m.f.length,1);
  assert.equal(m.issues[0].line,1);
  assert.equal(m.issues[1].line,6);
  assert.equal(m.unused,1);
  verify(Geo.clean(m));
});
test("Reversed, rotated and repeated faces are removed",()=>{
  const m=Geo.parse(quad+'f 1 2 3 4\nf 4 3 2 1\nf 2 3 4 1');
  assert.equal(m.removed,3);
  assert.equal(m.f.length,2);
  assert.equal(m.issues[0].count,3);
  verify(Geo.clean(m));
});
test("Reject zero-area, repeated, malformed, intersecting, and out-of-range corners",()=>{
  for (const face of ['1 2 5','1 2 1','1 2','1 2 3x','1/ 2 3','1 2 3/2/0','1 3 2 4','1 2 9','1 2 0','1 2 -8']) {
    const m=Geo.parse(tri+'v 2 0 0\nf '+face);
    assert.equal(m.f.length,1, face);
    assert.equal(m.removed,1,face);
    verify(Geo.clean(m));
  }
});
test("No active content, materials, untrusted comments or filenames are copied to export",()=>{
  const m=Geo.parse('# x\nmtllib https://example.invalid/asset\no body\n'+quad+'# <script>\n');
  assert.ok(m.extras);
  assert.doesNotMatch(Geo.obj(m),/example|script|mtllib|body/);
  verify(m);
});
test("No usable faces and oversize inputs fail clearly",()=>{
  for (const s of ['','\0',panel+'f 1 1 1',panel+'f 1 2 9','S'.repeat(12*1024*1024+1),panel+'f '+'1 '.repeat(257),'v 0 0 0\n'.repeat(250001)])
    assert.throws(()=>Geo.parse(s));
  assert.throws(()=>Geo.obj({v:[[NaN,1,2]],f:[[0,0,0]]}));
  assert.throws(()=>Geo.obj({v:[[0,1,2]],f:[[0,1,2]]}));
});
test("Clean compacts referenced vertices and preserves aligned face colors without mutation",()=>{
  const m={v:[[9,8,7],[0,0,0],[1,0,0],[0,1,0]],f:[[1,2,3],[3,2,1],[1,1,0],[0,0,99]],colors:[65,66,67,68]};
  let before=JSON.stringify(m);
  const fixed=Geo.clean(m);
  assert.equal(fixed.v.length,3);
  assert.deepEqual(fixed.f,[[0,1,2]]);
  assert.deepEqual(fixed.colors,[65]);
  verify(fixed);
  assert.equal(before,JSON.stringify(m));
});
test("LOD is deterministic and compact for a regular grid",()=>{
  let v=[],f=[],colors=[];
  for(let y=0;y<21;y++) for(let x=0;x<21;x++){
    let i=v.push([x,y,0])-1;
    if(x*y) {f.push([i-22,i-21,i],[i-22,i,i-1]);colors.push(1,2);}
  }
  let m={v,f,colors};
  const r=Geo.reduce(m,0.5);
  assert.ok(r.f.length>300 && r.f.length<500);
  assert.deepEqual(Geo.reduce(m,0.5),r);
  verify(r);
  assert.throws(()=>Geo.reduce(m,1.2));
  assert.throws(()=>Geo.reduce(m,NaN));
});
test("Two separate indexed panels are not merged",()=>{
  const m=Geo.parse(panel+panel+'f 1 2 3 4\nf 5 6 7 8');
  assert.equal(Geo.reduce(m,0.2).f.length,4);
});
