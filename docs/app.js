'use strict';
const $ = id=>document.getElementById(id);
const fmt = x=>x.toLocaleString('en-US');
const mb = n=>n<1048576 ? +(n/1024).toFixed(1)+' KiB' : +(n/1048576).toFixed(1)+' MiB';
const base = 'https://github.com/maisamakife1-ai/obj-preflight';
function el(tag,text,cls) {
  const node=document.createElement(tag);
  if (text!=null) node.textContent=text;
  if (cls) node.className=cls;
  return node;
}
function icon(name){
  const node=el('i');
  node.innerHTML='<svg aria-hidden="true"><use href="#i-'+name+'"/></svg>';
  return node;
}
document.querySelectorAll('i[data-i]').forEach(i=>i.replaceWith(icon(i.dataset.i)));
let original, cameraState;
const viewer=makeViewer($('view'),state=>{
  cameraState=state;
  if(original && !$('before').hidden) original.sync(state);
});
const assets=[], profiles={Roblox:[20000,1024],Unity:[40000,2048],Unreal:[80000,4096],Godot:[30000,2048]};
let current, busy=false, notice, dragLevel=0, limits=[...profiles.Roblox];
const mesh=a=>a.preview||a.source;
const memory=m=>m.v.length*32+m.f.length*12;
const stem=a=>a.name.replace(/\.[^.]+$/,'').replace(/[^A-Za-z0-9_-]/g,'_').slice(0,43)||'mesh';
function toast(message) {
  clearTimeout(notice);
  $('toast').textContent=message;
  $('toast').hidden=false;
  notice=setTimeout(()=>$('toast').hidden=true,4800);
}
function dialog(title,...children) {
  $('modalTitle').textContent=title;
  $('content').replaceChildren(...children);
  if(!$('modal').open) $('modal').showModal();
}
$('dismiss').onclick=()=>$('modal').close();
function action(label,doIt,style='wide secondary'){
  const b=el('button',label,style);
  b.onclick=()=>{$('modal').close();doIt()};
  return b;
}
function link(text,href){
  const a=el('a',text); a.href=href;a.target='_blank';a.rel='noopener';return a;
}
function download(name,data,type='text/plain') {
  const url=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type}));
  const a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function job(op,input,ratio){
  // File URLs have no same-origin workers in some browsers.
  if(location.protocol==='file:') return op==='parse'?Geo.parse(input):Geo.reduce(input,ratio);
  return new Promise((resolve,reject)=>{
    const w=new Worker('jobs.js');
    const done=()=>{clearTimeout(timer);w.terminate()};
    const timer=setTimeout(()=>{done();reject(Error('Operation timed out. Split this mesh into smaller parts.'))},45000);
    w.onmessage=({data})=>{done();if(data.error)reject(Error(data.error));else resolve(data.result)};
    w.onerror=()=>{done();reject(Error('The geometry worker could not start. Refresh the page.'))};
    w.postMessage({op,input,ratio});
  });
}
async function run(message,fn){
  if(busy)return;
  busy=true;$('busy').textContent=message;$('busy').hidden=false;
  document.querySelector('main').inert=document.querySelector('header').inert=true;
  try{await new Promise(r=>setTimeout(r,28));await fn()}
  catch(e){dialog('Could not finish',el('p',e.message))}
  finally{busy=false;$('busy').hidden=true;document.querySelector('main').inert=document.querySelector('header').inert=false}
}

function addExample(broken=false) {
  const name=broken?'Repair-lab.obj':'Pip.obj';
  let a=assets.find(x=>x.sample&&x.name===name);
  if(!a){
    if(assets.length>=24)return toast('Remove an asset before adding another example.');
    const source=broken?Geo.parse('v -1 -1 0\nv 1 -1 0\nv 1 1 0\nv -1 1 0\nv 0 0 0\nf 1 2 3\nf 1 3 5\nf 1 3 4\nf 1 2 3\nf 1 2 9'):Object.assign(sampleRobot(),{issues:[],unused:0,removed:0,extras:true});
    a={name,source,sample:true};assets.push(a);
  }
  choose(a);
}
$('samples').onclick=()=>dialog('Explore examples',
  action('Pip · Orbit a 3D robot and generate LODs',()=>addExample()),
  action('Texture lab · Test a 2048 × 1024 color grid',()=>run('Generating a test pattern…',textureExample)),
  action('Repair lab · Inspect bad faces and unused vertices',()=>addExample(true)),
  el('p','Examples stay separate from imported files in batch downloads.'));

function cards(){
  $('count').textContent=assets.length;
  $('items').replaceChildren();
  for (const a of assets){
    const card=el('div',null,'card'+(a===current?' active':''));
    const b=el('button',null,'open');b.title=a.name;
    const text=el('span'), tile=el('div',null,'tile');
    tile.append(icon(a.url?'image':'cube'));
    text.append(el('b',a.name),el('small',a.url?a.width+' × '+a.height:fmt(mesh(a).f.length)+' tris'+(a.sample?' · Sample':'')));
    b.append(tile,text); b.onclick=()=>choose(a);b.setAttribute('aria-pressed',a===current);
    card.append(b);
    if(!a.sample||assets.length>1){
      const remove=el('button',null,'remove');remove.append(icon('close'));remove.setAttribute('aria-label','Remove '+a.name);
      remove.onclick=()=>{assets.splice(assets.indexOf(a),1);if(a.url)IO.release(a.url);
        if(!assets.length)addExample();else if(a===current)choose(assets[0]);else cards()};
      card.append(remove);
    }
    $('items').append(card);
    if(a===current) $('shelf').scrollLeft=Math.max(0,card.offsetLeft-$('shelf').offsetLeft-5);
  }
  $('batch').disabled=!batchMeshes().length;
}
function batchMeshes(){return assets.filter(a=>!a.url&&(!a.sample||assets.every(x=>x.sample)))}
function choose(a){
  current=a;cards();
  comparison(false);
  $('compare').hidden=!a.preview;
  $('sizeResult').textContent=a.compression?.summary||'';
  $('recipe').value=a.recipe||'50';
  const pic=!!a.url;
  for(const s of ['view','cam','orbit','modes','optimize'])$(s).hidden=pic;
  $('picture').hidden=$('imageTools').hidden=!pic;
  if(pic)$('texture').src=a.url;else{$('texture').removeAttribute('src');viewer.set(mesh(a))}
  $('sample').hidden=!a.sample;
  $('assetName').textContent=a.name;
  $('subname').textContent=pic?'Texture · '+mb(a.bytes):a.preview?a.note:(a.format||'Wavefront OBJ')+(a.bytes?' · '+mb(a.bytes):'');
  $('limitText').textContent=pic?'Max edge (px)':'Triangle budget';
  $('saveText').textContent=pic?'Export PNG':'Export OBJ';
  $('exportNote').textContent=pic?'Resizes a copy · No upscaling':'Geometry only · No UVs, materials or colors';
  $('restore').disabled=!a.preview;
  $('effect').textContent=a.note||'';
  $('ratio').value=a.ratio||50;
  $('scroll').scrollTop=0;
  update();
}
function checkRow(label,value,bad,info=''){
  const row=el('div',null,'row'+(bad?' warn':''));
  row.append(icon(bad?'alert':'check'),el('span',label),el('b',value));
  $('checks').append(row);
  if(info)$('checks').append(el('p',info,'micro'));
}
function metrics(pairs){
  $('metrics').replaceChildren();
  pairs.forEach(([label,value])=>{
    const cell=el('div');cell.append(el('small',label),el('b',value));
    $('metrics').append(cell);
  });
}
function update() {
  const a=current,pic=!!a.url,m=mesh(a),limit=limits[pic?1:0];
  const amount=pic?Math.max(a.width,a.height):m.f.length;
  $('limit').value=limit;
  $('meter').style.width=Math.min(100,100*amount/limit)+'%';
  $('meter').style.background=amount>limit?'var(--warn)':'var(--mint)';
  $('usage').textContent=+(100*amount/limit).toFixed(1)+'% used';
  $('headroom').textContent=fmt(Math.abs(amount-limit))+(pic?' px':' tris')+(amount>limit?' over':' left');
  $('checks').replaceChildren();
  $('clean').hidden=pic||!!a.preview;
  $('healthTitle').textContent=pic?'Texture checks':'Mesh checks';
  if(pic){
    metrics([['Width',fmt(a.width)],['Height',fmt(a.height)],['RGBA8 est.',mb(a.width*a.height*4)]]);
    checkRow('Longest side',fmt(amount)+' px',amount>limit);
    checkRow('Format',a.name.split('.').pop().toUpperCase(),false);
    const scale=Math.min(1,limit/amount);
    checkRow('PNG output',Math.max(1,Math.round(a.width*scale))+' × '+Math.max(1,Math.round(a.height*scale)),false);
  }else{
    metrics([['Triangles',fmt(m.f.length)],['Vertices',fmt(m.v.length)],['Buffer est.',mb(memory(m))]]);
    for(const type of ['Invalid faces','Duplicate faces','Degenerate faces','Unused vertices','Invalid positions']){
      const issue=m.issues.find(i=>i.type===type);
      if(type==='Invalid positions'&&!issue)continue;
      checkRow(type,fmt(issue?.count||0),!!issue,issue?.line?'Line '+issue.line+' · '+issue.detail:'');
    }
    $('lod').disabled=$('preview').disabled=a.source.f.length>100000;
    if($('preview').disabled)$('effect').textContent='Reduction supports up to 100,000 triangles. Use Blender for larger models.';
    if(a.recipe==='budget')fitBudget();
    showTarget();
  }
  const bad=amount>limit||(!pic&&m.issues.length);
  $('status').textContent=amount>limit?'Over budget':bad?'Review':'Passed';
  $('status').className=bad?'warn':'';
}
function showTarget(){
  const n=Number($('ratio').value),p=(n-5)/95*100;
  $('percent').textContent=n+'%';
  $('estimate').textContent='~'+fmt(Math.round(current.source.f.length*n/100))+' tris';
  $('ratio').style.background='linear-gradient(90deg,var(--mint) '+p+'%,#353c45 '+p+'%)';
}
$('ratio').oninput=()=>{current.recipe=$('recipe').value='custom';current.ratio=+$('ratio').value;showTarget()};
$('recipe').onchange=()=>{
  const value=current.recipe=$('recipe').value;
  if(value==='budget') fitBudget();
  else if(value!=='custom') $('ratio').value=value;
  current.ratio=+$('ratio').value;
  showTarget();
};
function fitBudget(){
  const pct=100*limits[0]/current.source.f.length;
  $('ratio').value=Math.max(5,Math.min(100,5*Math.floor(pct/5)));
}
$('preset').onchange=()=>{const p=profiles[$('preset').value];if(p)limits=[...p];update()};
$('limit').onchange=()=>{let n=$('limit').valueAsNumber;if(n>0&&n<=99999999&&Number.isInteger(n)){
  limits[current.url?1:0]=n;$('preset').value='Custom'}else toast('Enter a positive whole number up to 99,999,999.');update()};
$('clean').onclick=()=>{
  const a=current, fixed=Geo.repair(a.source);
  if(!fixed.f.length)return toast('No usable geometry remains.');
  a.preview=fixed;
  a.note='Repaired · '+fmt(a.source.v.length-fixed.v.length)+' positions removed · '+fmt(a.source.removed+a.source.f.length-fixed.f.length)+' faces skipped';
  choose(a);
  toast('Exact positions welded. Check seams and double-sided faces before export.');
};
$('restore').onclick=()=>{current.preview=null;current.note='';current.ratio=50;current.recipe='50';choose(current)};
$('preview').onclick=()=>run('Reducing geometry…',async()=>{
  const a=current,n=+$('ratio').value;a.preview=await job('reduce',a.source,n/100);a.ratio=n;
  const source=a.source.f.length,actual=a.preview.f.length,diff=source-actual;
  a.note=fmt(source)+' → '+fmt(actual)+' triangles'+(diff?' ('+(100*diff/source).toFixed(1)+'% fewer)':' · Clean copy, no further reduction at this target');
  choose(a);
});
$('home').onclick=()=>viewer.reset();
$('closer').onclick=()=>viewer.zoom(1.2);
$('further').onclick=()=>viewer.zoom(1/1.2);
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('[data-mode]').forEach(c=>c.setAttribute('aria-pressed',c===b));
  viewer.mode(b.dataset.mode);
});

function addFiles(files){
  if(!files.length||busy)return;
  run('Reading files locally…',async()=>{
    let failures=[],first=null;
    const companions=files.filter(f=>/\.bin$/i.test(f.name));
    files=files.filter(f=>!/\.bin$/i.test(f.name));
    if(!files.length)throw Error('Select a .gltf together with its .bin file.');
    const hadSamplesOnly=assets.every(a=>a.sample);
    let tri=assets.reduce((n,a)=>n+(a.source?.f.length||0),0);
    let vert=assets.reduce((n,a)=>n+(a.source?.v.length||0),0);
    let pixels=assets.reduce((n,a)=>n+(a.url?a.width*a.height:0),0);
    const room=24-assets.length+(hadSamplesOnly?assets.length:0);
    if(files.length>room)failures.push('Only the first '+room+' files fit. Remove a card to free space.');
    for(const file of files.slice(0,room)){
      const name=file.name;
      try{
        if(file.size>12*1024*1024)throw Error('File exceeds 12 MiB.');
        const a={name,bytes:file.size};
        if(/\.(obj|glb|gltf)$/i.test(name)){
          const scene=/\.(glb|gltf)$/i.test(name);
          if(scene)a.format='glTF 2 · Static geometry';
          const text=scene?await readGLTF(file,companions):new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
          a.source=await job('parse',text);
          if(tri+a.source.f.length>400000||vert+a.source.v.length>500000)
            throw Error('Too much geometry in this session. Remove a mesh.');
          tri+=a.source.f.length;vert+=a.source.v.length;
        }else if(/\.(png|jpg|jpeg|webp)$/i.test(name)){
          Object.assign(a,await IO.image(file));
          if(pixels+a.width*a.height>64e6){IO.release(a.url);throw Error('Texture pool full. Remove an image.')}
          pixels+=a.width*a.height;
        }else throw Error('Choose an OBJ, GLB, glTF, PNG, JPEG or WebP file.');
        if(!first){
          if(hadSamplesOnly) for(const old of assets.splice(0))if(old.url)IO.release(old.url);
          first=a;
        }
        assets.push(a);
      }catch(e){failures.push(name+' — '+e.message)}
    }
    if(first)choose(first);
    if(failures.length)dialog('Import notes',...failures.map(x=>el('p',x)));
  });
}
$('drop').onclick=$('import').onclick=()=>$('files').click();
$('files').onchange=e=>{addFiles(Array.from(e.target.files));e.target.value=''};
window.addEventListener('dragenter',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();dragLevel++;$('drag').hidden=false}});
window.addEventListener('dragleave',()=>{dragLevel=Math.max(0,dragLevel-1);if(!dragLevel)$('drag').hidden=true});
window.addEventListener('dragover',e=>e.preventDefault());
window.addEventListener('drop',e=>{
  e.preventDefault();dragLevel=0;$('drag').hidden=true;
  if(!$('modal').open)addFiles(Array.from(e.dataTransfer.files));
});

function report(){
  return JSON.stringify({profile:$('preset').value,triangleBudget:limits[0],maxImageEdge:limits[1],assets:assets.map(a=>
    a.url?{name:a.name,width:a.width,height:a.height,sourceBytes:a.bytes,lastWebP:a.compression,rgba8Bytes:a.width*a.height*4,overBudget:Math.max(a.width,a.height)>limits[1]}:
      {name:a.name,sample:!!a.sample,sourceVertices:a.source.v.length,usableTriangles:a.source.f.length,sourceFindings:a.source.issues,
       operation:a.note||'Source',sourceBufferBytes:memory(a.source),previewTriangles:mesh(a).f.length,previewVertices:mesh(a).v.length,estimatedBufferBytes:memory(mesh(a)),overBudget:mesh(a).f.length>limits[0]})},null,2);
}
$('report').onclick=()=>dialog('Performance report',
  el('p','All open assets. Includes filenames and estimated memory, not measured FPS.'),
  action('Download readable report (.txt)',()=>download('meshpilot-performance.txt',performanceText())),
  action('Download data (.json)',()=>download('meshpilot-report.json',report(),'application/json')));
function confirmSave(title,description,label,fn) {
  const actions=el('div',null,'actions');
  actions.append(action('Cancel',()=>{},'secondary'),action(label,()=>run('Preparing download…',fn),'primary'));
  dialog(title,el('p',description),el('p','Geometry only. OBJ copies contain triangles and positions. UVs, materials, vertex colors, normals and object groups are omitted. Invalid faces and repeated triangles, including reversed copies, are skipped. Inspect the result before using it.'),actions);
}
$('save').onclick=()=>{
  const a=current;
  if(a.url)return run('Resizing texture…',async()=>download(stem(a)+'-resized.png',await IO.resize(a.url,limits[1])));
  confirmSave('Export geometry',fmt(mesh(a).f.length)+' triangles from '+a.name+'. The original stays unchanged.','Save OBJ',()=>{
    download(stem(a)+'-mesh.obj',Geo.obj(Geo.clean(mesh(a))));
  });
};
$('batch').onclick=()=>{
  const list=batchMeshes();
  confirmSave('Batch export',list.length+' mesh previews will be saved in a ZIP. Textures are separate. When imported files are present, examples are excluded.','Save ZIP',()=>{
    download('meshpilot-meshes.zip',IO.zip(list.map(a=>({name:stem(a)+'-mesh.obj',data:Geo.obj(Geo.clean(mesh(a)))}))));
  });
};
$('lod').onclick=()=>{
  const a=current;
  confirmSave('Build a level-of-detail pack','Create three geometry files from the source at 100%, approximately 50% and approximately 25%. Small or disconnected meshes may stay at the same count. Clustering can alter edges and create holes. A manifest records the actual results.','Build ZIP',async()=>{
    const entries=[],levels=[];
    for(const [i,ratio] of [1,.5,.25].entries()){
      $('busy').textContent='Building LOD '+i+' of 2…';
      const m=ratio===1?Geo.clean(a.source):await job('reduce',a.source,ratio);
      const name=stem(a)+'_LOD'+i+'.obj';
      entries.push({name,data:Geo.obj(m)});
      levels.push({name,ratio,actualTriangles:m.f.length,vertices:m.v.length});
    }
    entries.push({name:'levels.json',data:JSON.stringify(levels,null,2)});
    download(stem(a)+'-lod.zip',IO.zip(entries));
  });
};
$('guide').onclick=()=>{
  const links=el('p');
  links.append(link('Blender add-on',base+'/blob/main/meshpilot_blender.py'),' · ',link('CLI & documentation',base+'#readme'),' · ',link('Contribute',base+'/contribute'));
  dialog('MeshPilot · OBJ Preflight',
    el('h3','Inspect a mesh'),el('p','Drop up to 24 local OBJ, GLB, glTF or image files, 12 MiB each. Drag the preview on the right in comparison mode. In single view, drag to orbit, pinch or scroll to zoom, double-click to reset. Select matching .bin files with glTF. Static glTF 2 triangles only. No external downloads, skins, animation, materials or compressed meshes. Findings refer to converted geometry.'),
    el('h3','Check a budget'),el('p','Target profiles are editable starting estimates for one asset, not engine requirements. Change the number to use a custom limit. Buffer estimates assume 32 bytes per vertex and 12 per triangle. Images use 4 bytes per pixel before compression or mipmaps. No FPS prediction.'),
    el('h3','Optimize a copy'),el('p','The viewport skips broken and duplicate faces. Auto repair welds identical positions and removes unused vertices. It can join seams. Preview always starts from the original. Fit budget is approximate, with a minimum target of 5%. Preview reduces the source by spatial clustering. Check thin surfaces and seams. Reset restores the initial view. Export copies geometry only.'),
    el('h3','Privacy and limits'),el('p','No asset uploads or analytics. Reports include local filenames. Textures are inspected separately. Up to 250,000 triangles and positions per mesh, 256 corners per face, 100,000 triangles for reduction and 32 megapixels per image.'),
    links);
};
addExample();

async function textureExample(){
  const prior=assets.find(a=>a.sample&&a.url);
  if(prior)return choose(prior);
  const c=document.createElement('canvas');c.width=2048;c.height=1024;
  const ctx=c.getContext('2d');
  for(let y=0;y<8;y++)for(let x=0;x<16;x++){
    ctx.fillStyle='hsl('+(185+x*13)+' 52% '+(30+y*6)+'%)';
    ctx.fillRect(x*128,y*128,128,128);
    ctx.fillStyle='rgba(0,0,0,.55)';ctx.font='30px monospace';
    ctx.fillText(String.fromCharCode(65+y)+(x+1),x*128+12,y*128+44);
  }
  const png=await new Promise(r=>c.toBlob(r));
  if(!png||assets.length>=24)return toast('Remove an asset or import a texture instead.');
  const item={name:'Texture-grid.png',bytes:png.size,sample:true,...await IO.image(png)};
  assets.push(item);choose(item);
}

function comparison(active){
  $('stage').classList.toggle('split',active);
  $('legend').hidden=$('before').hidden=!active;
  $('compare').setAttribute('aria-pressed',active);
  $('compare').textContent=active?'Exit comparison':'Compare side by side';
  $('orbit').hidden=active||!!current.url;
  if(!active){if(original)original.set(null);return;}
  if(!original)original=makeViewer($('before'));
  original.set(current.source);
  original.sync(cameraState);
  $('leftCount').textContent='Source · '+fmt(current.source.f.length);
  $('rightCount').textContent='Preview · '+fmt(mesh(current).f.length);
}
$('compare').onclick=()=>comparison($('before').hidden);
$('quality').oninput=()=>$('qualityValue').textContent=$('quality').value+'%';
$('compress').onclick=()=>run('Encoding WebP…',async()=>{
  const a=current, quality=+$('quality').value;
  const file=await IO.resize(a.url,limits[1],'image/webp',quality/100);
  const summary=mb(a.bytes)+' → '+mb(file.size)+' · '+(file.size<a.bytes?
    (100-100*file.size/a.bytes).toFixed(1)+'% smaller':'No size savings');
  a.compression={bytes:file.size,quality,maxEdge:limits[1],summary};
  $('sizeResult').textContent=summary;
  toast(summary);
  download(stem(a)+'-q'+quality+'.webp',file);
});
function performanceText(){
  const r=JSON.parse(report());
  const rows=['MeshPilot 0.3 | Asset performance report',r.profile+' · '+fmt(r.triangleBudget)+' triangles / '+fmt(r.maxImageEdge)+' px per asset',
    'Estimates only. No frame times measured. Textures assume RGBA8 without mipmaps.'];
  for(const a of r.assets){
    rows.push('',JSON.stringify(a.name)+'  |  '+(a.overBudget?'OVER BUDGET':'Within budget'));
    if(a.width){
      rows.push(a.width+' × '+a.height+' · '+mb(a.rgba8Bytes)+' decoded');
      if(a.lastWebP)rows.push('Last WebP export: '+a.lastWebP.summary);
      if(a.overBudget)rows.push('Resize to '+r.maxImageEdge+' px on the long side.');
    }else{
      rows.push(a.operation,fmt(a.usableTriangles)+' → '+fmt(a.previewTriangles)+' usable triangles',
        mb(a.sourceBufferBytes)+' → '+mb(a.estimatedBufferBytes)+' estimated buffers');
      for(const f of a.sourceFindings)rows.push('Input: '+f.type+' × '+f.count);
      if(a.overBudget)rows.push('Reduce by at least '+fmt(a.previewTriangles-r.triangleBudget)+' more triangles.');
    }
  }
  return rows.join('\n');
}
