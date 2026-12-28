// MeshPilot · local position-only Wavefront pipeline. Indices are zero-based here.
const Geo = (() => {
  "use strict";
  const LIMIT = 250000, MAX_CORNERS = 256;
  const number = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  const index = /^[+-]?\d+$/;
  const finite = p => p && p.length === 3 && p.every(n => Number.isFinite(n) && Math.abs(n) <= 1e20);

  function valid(a,b,c) {
    const x=b[0]-a[0], y=b[1]-a[1], z=b[2]-a[2];
    const u=c[0]-a[0], w=c[1]-a[1], t=c[2]-a[2];
    return (y*t-z*w)**2 + (z*u-x*t)**2 + (x*w-y*u)**2 > 0;
  }
  // Same three position indices in any order, including reversed winding.
  function key(a,b,c) {
    const lo=Math.min(a,b,c), hi=Math.max(a,b,c);
    return lo+','+(a+b+c-lo-hi)+','+hi;
  }

  // Project onto the dominant plane. Reject crossings instead of creating
  // a fan that fills the notch in a concave polygon. Preserve source winding.
  function triangulate(ids,v,work) {
    if (ids.length === 3) return [ids];
    const n=ids.length, normal=[0,0,0], anchor=v[ids[0]];
    work(n*n);
    for (let i=0; i<n; ++i) {
      const a=v[ids[i]], b=v[ids[(i+1)%n]];
      for (let k=0;k<3;++k) {
        const x=(k+1)%3, y=(k+2)%3;
        normal[k]+=(a[x]-anchor[x])*(b[y]-anchor[y])-(a[y]-anchor[y])*(b[x]-anchor[x]);
      }
    }
    const abs=normal.map(Math.abs), axis=abs.indexOf(Math.max(...abs));
    if (!abs[axis]) return null;
    const x=(axis+1)%3, y=(axis+2)%3;
    // Canonical ordering makes a repeated polygon triangulate identically.
    const start=ids.indexOf(Math.min(...ids));
    const ring=ids.slice(start).concat(ids.slice(0,start));
    const reverse=ring[1]>ring[n-1];
    if (reverse) ring.push(...ring.splice(1).reverse());
    const sign=Math.sign(normal[axis])*(reverse ? -1 : 1);
    function turn(i,j,k) {
      const a=v[i], b=v[j], c=v[k];
      return sign*((b[x]-a[x])*(c[y]-a[y])-(b[y]-a[y])*(c[x]-a[x]));
    }
    for (let i=0; i<n; ++i) {
      const a=ring[i], b=ring[(i+1)%n];
      for (let j=i+2; j<n; ++j) {
        if (!i && j===n-1) continue;
        const c=ring[j], d=ring[(j+1)%n];
        const apart=k=>Math.max(v[a][k],v[b][k])<Math.min(v[c][k],v[d][k]) ||
                       Math.max(v[c][k],v[d][k])<Math.min(v[a][k],v[b][k]);
        if (!apart(x) && !apart(y) && turn(a,b,c)*turn(a,b,d)<=0 && turn(c,d,a)*turn(c,d,b)<=0)
          return null;
      }
    }
    const out=[];
    while (ring.length>3) {
      const m=ring.length;
      let found=false;
      for (let i=0;i<m;i++) {
        const a=ring[(i+m-1)%m], b=ring[i], c=ring[(i+1)%m];
        if (turn(a,b,c)<=0) continue;
        work(m);
        if (ring.some(p=>p!==a && p!==b && p!==c &&
            turn(a,b,p)>=0 && turn(b,c,p)>=0 && turn(c,a,p)>=0)) continue;
        out.push([a,b,c]);
        ring.splice(i,1);
        found=true;
        break;
      }
      if (!found) return null;
    }
    if (turn(...ring)<=0) return null;
    out.push(ring);
    if (reverse) for (const face of out) face.reverse();
    return out;
  }

  function parse(text) {
    if (typeof text!=='string' || text.length>12*1024*1024)
      throw Error('Choose an OBJ file up to 12 MiB.');
    if (text.includes('\0')) throw Error('Expected a plain-text OBJ file.');
    const v=[], f=[], slots=[], seen=new Set(), used=[], groups=new Map();
    let extras=false, removed=0, line=0, budget=20000000, requested=0;
    function work(cost) {
      if ((budget-=cost)<0) throw Error('Complex polygons. Triangulate the mesh before import.');
    }
    function flag(type,detail,count=1,at=line) {
      if (groups.has(type)) groups.get(type).count+=count;
      else groups.set(type,{type,count,line:at,detail});
    }
    for (const record of text.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g)) {
      if (++line>1000000 || record[0].length>65536)
        throw Error('OBJ exceeds the line limit. Split the mesh before import.');
      const row=record[0].split('#',1)[0].trim();
      if (!row) continue;
      const fields=row.split(/\s+/), kind=fields.shift();
      if (kind==='v') {
        if (slots.length>=LIMIT) throw Error('Limit of 250,000 vertex records. Split the mesh.');
        if (fields.length>3) extras=true;
        const xyz=fields.slice(0,3), point=xyz.map(Number);
        if (xyz.every(s=>number.test(s)) && finite(point)) {
          slots.push(v.length);
          v.push(point);
        } else {
          slots.push(-1);
          flag('Invalid positions','Skipped vertices with missing or unsupported coordinates.');
        }
        continue;
      }
      if (kind!=='f') { extras=true; continue; }
      if (fields.length>MAX_CORNERS) throw Error('A face exceeds 256 corners. Triangulate it first.');
      if ((requested+=Math.max(1,fields.length-2))>LIMIT) throw Error('Limit of 250,000 triangles. Split the mesh.');
      const ids=[];
      for (const token of fields) {
        const p=token.split('/');
        if (p.length>1) extras=true;
        if (p.length>3 || !p.every((s,i)=>(i===1 && p.length===3 && s==='') ||
            (index.test(s) && Number.isSafeInteger(+s) && +s!==0))) break;
        const i=+p[0], at=slots[i<0 ? slots.length+i : i-1];
        if (!(at>=0)) break;
        ids.push(at);
      }
      if (ids.length!==fields.length || ids.length<3) {
        flag('Invalid faces','Missing corners or invalid position references.');
        ++removed;
        continue;
      }
      const triangles=new Set(ids).size===ids.length ? triangulate(ids,v,work) : null;
      if (!triangles || triangles.some(([a,b,c])=>!valid(v[a],v[b],v[c]))) {
        flag('Degenerate faces','Repeated, collapsed or intersecting corners.');
        ++removed;
        continue;
      }
      let duplicate=false;
      for (const face of triangles) {
        const hash=key(...face);
        if (seen.has(hash)) { duplicate=true; continue; }
        seen.add(hash);
        f.push(face);
        for (const i of face) used[i]=true;
      }
      if (duplicate) {
        ++removed;
        flag('Duplicate faces','Repeated triangles ignored, including reversed copies.');
      }
    }
    if (!f.length) throw Error('No usable OBJ faces. Check position indices and export a polygon mesh.');
    const unused=v.length-used.filter(Boolean).length;
    if (unused) flag('Unused vertices','Positions outside the surviving faces.',unused,0);
    return {v,f,issues:[...groups.values()],removed,unused,extras};
  }

  // Compact and reindex in source order, without modifying the source.
  function clean(mesh) {
    const used=new Int32Array(mesh.v.length), seen=new Set(), v=[], f=[];
    const colors=mesh.colors ? [] : null;
    for (let i=0;i<mesh.f.length;i++) {
      const face=mesh.f[i];
      if (!face || face.length!==3 || !face.every(k=>Number.isInteger(k) && finite(mesh.v[k]))) continue;
      const [a,b,c]=face, hash=key(a,b,c);
      if (seen.has(hash) || !valid(mesh.v[a],mesh.v[b],mesh.v[c])) continue;
      seen.add(hash);
      f.push([a,b,c]);
      if (colors) colors.push(mesh.colors[i]);
      used[a]=used[b]=used[c]=1;
    }
    for (let i=0;i<used.length;i++) if (used[i]) {
      used[i]=v.length;
      v.push(mesh.v[i].slice());
    }
    for (const face of f) for (let k=0;k<3;k++) face[k]=used[face[k]];
    return {v,f,issues:[],unused:0,removed:0,extras:!!(mesh.extras || colors),...(colors?{colors}:{})};
  }

  // Voxel clustering is approximate. Disconnected indexed parts never weld
  // to one another, even when two surfaces are closer than the grid pitch.
  function reduce(mesh,ratio) {
    if (!Number.isFinite(ratio) || ratio<0 || ratio>1) throw Error('Expected a ratio between 0 and 1.');
    let best=clean(mesh);
    if (ratio===1 || best.f.length<2) return best;
    const {v,f,colors}=best, target=Math.max(1,Math.round(f.length*ratio));
    const root=Int32Array.from(v,(_,i)=>i);
    function find(i) {
      while (root[i]!==i) i=root[i]=root[root[i]];
      return i;
    }
    for (const [a,b,c] of f) root[find(b)]=root[find(c)]=find(a);
    const bounds=new Map();
    let span=0;
    for (let i=0;i<v.length;i++) {
      const r=root[i]=find(i), p=v[i];
      if (!bounds.has(r)) bounds.set(r,{lo:p.slice(),hi:p.slice(),span:0});
      const box=bounds.get(r);
      for (let k=0;k<3;k++) {
        box.lo[k]=Math.min(box.lo[k],p[k]);
        box.hi[k]=Math.max(box.hi[k],p[k]);
        box.span=Math.max(box.span,box.hi[k]-box.lo[k]);
      }
      span=Math.max(span,box.span);
    }

    function cluster(steps) {
      const cells=new Map(), remap=new Int32Array(v.length), points=[], count=[];
      for (let i=0;i<v.length;i++) {
        const box=bounds.get(root[i]), p=v[i];
        const scale=Math.max(steps/span,1/box.span);
        // 3 * 11 bits of cell coordinates plus at most 18 bits of part ID.
        let hash=root[i];
        for (let k=0;k<3;k++) hash=hash*2048+Math.round((p[k]-box.lo[k])*scale);
        let j=cells.get(hash);
        if (j===undefined) {
          j=points.length;
          cells.set(hash,j);
          points.push([0,0,0]);
          count.push(0);
        }
        remap[i]=j;
        count[j]++;
        for (let k=0;k<3;k++) points[j][k]+=p[k];
      }
      for (let i=0;i<points.length;i++)
        for (let k=0;k<3;k++) points[i][k]/=count[i];
      return {remap,points};
    }

    let low=1, high=2047, distance=Math.abs(f.length-target);
    let steps=Math.min(high,Math.max(low,Math.ceil(Math.sqrt(target/2))));
    for (let pass=0;pass<11 && low<=high && distance;pass++) {
      const {remap,points}=cluster(steps), faces=[], paint=colors ? [] : null;
      for (let i=0;i<f.length;i++) {
        const t=f[i], a=remap[t[0]], b=remap[t[1]], c=remap[t[2]];
        if (a===b || b===c || a===c) continue;
        faces.push([a,b,c]);
        if (paint) paint.push(colors[i]);
      }
      const candidate=clean({v:points,f:faces,colors:paint,extras:mesh.extras});
      const size=candidate.f.length, gap=Math.abs(size-target);
      if (size && gap<distance) {
        best=candidate;
        distance=gap;
      }
      if (size<target) low=steps+1;
      else high=steps-1;
      steps=Math.floor((low+high)/2);
    }
    return best;
  }

  function obj(mesh) {
    if (!mesh.f.length) throw Error('Nothing to export.');
    const lines=['# MeshPilot - geometry only'];
    for (const p of mesh.v) {
      if (!finite(p)) throw Error('Invalid export position.');
      lines.push('v '+p.join(' '));
    }
    for (const face of mesh.f) {
      if (face.length!==3 || !face.every(i=>Number.isInteger(i) && i>=0 && i<mesh.v.length))
        throw Error('Invalid export face.');
      lines.push('f '+face.map(i=>i+1).join(' '));
    }
    return lines.join('\n')+'\n';
  }
  // Weld exact positions only. Preserve color correspondence through clean().
  function repair(source) {
    const ids=new Map();
    const map=source.v.map((p,i)=>{
      if(!finite(p)) return i;
      const key=p.join(',');
      if(!ids.has(key)) ids.set(key,i);
      return ids.get(key);
    });
    return clean({...source,f:source.f.map(face=>face.map(i=>map[i]))});
  }
  return {parse,clean,reduce,obj,repair};
})();
