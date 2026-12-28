// MeshPilot. Coordinates are normalized only in this preview, never in exported files.
function makeViewer(canvas, onChange) {
  const gl = canvas.getContext("webgl2", {alpha:false, antialias:true});
  const ctx = gl ? null : canvas.getContext("2d");
  const clamp = (x,a,b) => Math.max(a,Math.min(x,b));
  const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const distance = 6, stride = 9;
  let data, floor, spread, yaw=.45, pitch=.24, scale=1, view=0;
  let mx=.17, my=.17, settle=0;
  let frame=0, program, buffer, locations, width, height, focus, R, U, E;

  // Project with the camera's orthonormal right, up and eye vectors.
  function camera() {
    const x=Math.sin(yaw), z=Math.cos(yaw), s=Math.sin(pitch), c=Math.cos(pitch);
    R=[z,0,-x]; U=[-x*s,c,-z*s]; E=[x*c,s,z*c];
    width=canvas.width; height=canvas.height;
    focus=Math.min(.42*width/mx,.365*height/my)*scale;
  }
  function draw() {
    frame=0;
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    const pixels=canvas.clientWidth*canvas.clientHeight;
    const ratio=Math.min(gl ? Math.min(2,window.devicePixelRatio||1) : settle ? .76 : 1.65,
      Math.sqrt((gl ? 3800000 : 950000)/pixels));
    const w=Math.max(1,Math.round(canvas.clientWidth*ratio));
    const h=Math.max(1,Math.round(canvas.clientHeight*ratio));
    if(canvas.width!==w) canvas.width=w;
    if(canvas.height!==h) canvas.height=h;
    camera();
    if(gl) hardware(); else software();
  }
  function schedule() { onChange?.({yaw,pitch,scale,view}); if(!frame) frame=requestAnimationFrame(draw); }
  function interact() {
    if(!gl) {
      clearTimeout(settle);
      settle=setTimeout(()=>{settle=0;schedule()},180);
    }
    schedule();
  }

  let surface,uvBuffer;
  function clearMaps(){
    if(gl&&surface)for(const tex of surface.textures)gl.deleteTexture(tex);
    surface=null;
  }
  function material(info){
    clearMaps();
    if(!info){schedule();return}
    surface=info;
    if(gl)uploadMaps();
    schedule();
  }
  function uploadMaps(){
    surface.textures=surface.maps.map(map=>{
      const tex=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D,tex);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,map.width,map.height,0,gl.RGBA,gl.UNSIGNED_BYTE,map.data);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      return tex;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER,uvBuffer);
    gl.bufferData(gl.ARRAY_BUFFER,surface.uv,gl.STATIC_DRAW);
  }
  function set(mesh) {
    clearMaps();
    const lo=[Infinity,Infinity,Infinity], hi=lo.map(n=>-n);
    const faces=mesh?.f || [];
    for(const face of faces) for(const i of face) {
      const p=mesh.v[i];
      for(let j=0;j<3;j++) {lo[j]=Math.min(lo[j],p[j]); hi[j]=Math.max(hi[j],p[j]);}
    }
    if(!faces.length) {data=null; floor=-1; spread=[1,1]; schedule(); return;}
    const center=lo.map((v,j)=>(hi[j]+v)/2);
    const k=2/(Math.max(...hi.map((v,j)=>v-lo[j]))||1);
    const points=mesh.v.map(p=>p && p.map((n,i)=>(n-center[i])*k));
    floor=(lo[1]-center[1])*k-.01;
    spread=[0,2].map(j=>Math.max(.25,(hi[j]-center[j])*k));
    data=new Float32Array(faces.length*3*stride);
    let n=0;
    faces.forEach((face,i)=>{
      const a=points[face[0]], b=points[face[1]], c=points[face[2]];
      const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=c[0]-a[0],v=c[1]-a[1],w=c[2]-a[2];
      const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u, len=Math.hypot(nx,ny,nz)||1;
      const color=mesh.colors?.[i] ?? 0xa3bdd0;
      for(const p of [a,b,c]) {
        data[n++]=p[0]; data[n++]=p[1]; data[n++]=p[2];
        data[n++]=nx/len; data[n++]=ny/len; data[n++]=nz/len;
        data[n++]=(color>>16&255)/255; data[n++]=(color>>8&255)/255; data[n++]=(color&255)/255;
      }
    });
    if(gl) upload();
    reset();
  }
  function upload() {
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    for(let i=0;i<3;i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,3,gl.FLOAT,false,4*stride,i*12);
    }
  }
  function init() {
    program=gl.createProgram();
    const common=`#version 300 es
    precision highp float;
    precision highp int;
    uniform vec3 R,U,E;
    uniform vec2 size,spread;
    uniform float focus,ground;
    uniform int mode;
    `;
    function compile(type,source){
      const sh=gl.createShader(type);
      gl.shaderSource(sh,common+source);
      gl.compileShader(sh);
      if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
      gl.attachShader(program,sh); gl.deleteShader(sh);
    }
    compile(gl.VERTEX_SHADER,`
    layout(location=0) in vec3 position;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec3 color;
    layout(location=3) in vec2 texcoord;
    out vec2 uvOut;
    out vec3 N,C,B,P;
    void main() {
      if(mode<0) {
        vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
        gl_Position=vec4(p,0.,1.);
        return;
      }
      int i=gl_VertexID%3;
      B=vec3(i==0?1.:0.,i==1?1.:0.,i==2?1.:0.);
      uvOut=texcoord; C=color; N=normal; P=position;
      float depth=6.-dot(E,P);
      gl_Position=vec4(vec2(dot(R,P),dot(U,P))*2.*focus/size,depth-6.,depth);
    }`);
    compile(gl.FRAGMENT_SHADER,`
    in vec2 uvOut;
    uniform sampler2D baseMap;
    uniform int mapped;
    uniform vec3 tint;
    in vec3 N,C,B,P;
    out vec4 pixel;
    void main() {
      if(mode<0) {
        vec2 q=(gl_FragCoord.xy-size*.5)/focus;
        vec3 ray=R*q.x+U*q.y-E;
        vec3 base=vec3(.075,.09,.114)+vec3(.024,.033,.044)*exp(-30.*dot(q,q));
        float h=6.*E.y-ground;
        vec2 p=6.*E.xz+ray.xz*h/max(.0001,-ray.y);
        vec2 uv=p*3.;
        vec2 d=abs(fract(uv-.5)-.5)/max(fwidth(uv),vec2(.0001));
        float grid=1.-smoothstep(.08,1.05,min(d.x,d.y));
        float fade=smoothstep(.25,1.35,h)*exp(-.12*dot(p,p));
        base+=vec3(.069,.084,.10)*grid*fade;
        vec2 shadow=p/spread;
        base*=1.-.74*exp(-1.85*dot(shadow,shadow))*smoothstep(.1,1.,h);
        pixel=vec4(base,1.);
        return;
      }
      vec3 n=normalize(N);
      if(mode==2) {pixel=vec4(.5+.5*n,1.);return;}
      vec3 eye=normalize(E*6.-P);
      if(dot(n,eye)<0.) n=-n;
      vec3 light=normalize(-.52*R+.83*U+.58*E);
      vec3 side=normalize(.87*R+.4*U-.25*E);
      float edge=pow(1.-clamp(dot(n,eye),0.,1.),3.);
      float diffuse=.54+.16*dot(n,U)+.49*max(0.,dot(n,light))+.18*max(0.,dot(n,side));
      vec3 albedo=C;
      if(mapped==1)albedo=tint;
      if(mapped==2)albedo=tint*texture(baseMap,uvOut).rgb;
      vec3 col=albedo*diffuse;
      col+=.09*pow(max(0.,dot(n,normalize(eye+light))),18.);
      col+=vec3(.16,.21,.27)*edge*(.8+.55*dot(n,U));
      col+=.13*pow(max(0.,dot(n,side)),5.);
      if(C.g>.73 && C.b>.8 && C.r<.45) col=max(col,C);
      if(mode==1) {
        vec3 aa=smoothstep(vec3(0.),max(fwidth(B)*1.17,vec3(.00001)),B);
        col=mix(vec3(.46,.89,.92),col*.29+.035,min(aa.x,min(aa.y,aa.z)));
      }
      pixel=vec4(col,1.);
    }`);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    buffer=gl.createBuffer();
    uvBuffer=gl.createBuffer();
    if(surface)uploadMaps();
    locations={};
    for(const n of ["R","U","E","size","spread","focus","ground","mode","mapped","tint"])
      locations[n]=gl.getUniformLocation(program,n);
    if(data) upload();
  }
  function hardware(){
    const l=locations;
    gl.viewport(0,0,width,height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniform3fv(l.R,R); gl.uniform3fv(l.U,U); gl.uniform3fv(l.E,E);
    gl.uniform2f(l.size,width,height); gl.uniform2fv(l.spread,spread||[1,1]);
    gl.uniform1f(l.focus,focus); gl.uniform1f(l.ground,floor??-1);
    gl.disable(gl.DEPTH_TEST); gl.uniform1i(l.mode,-1);
    gl.drawArrays(gl.TRIANGLES,0,3);
    if(data){
      gl.enable(gl.DEPTH_TEST); gl.uniform1i(l.mode,view);
      if(surface && view===0){
        gl.bindBuffer(gl.ARRAY_BUFFER,uvBuffer);
        gl.enableVertexAttribArray(3);
        gl.vertexAttribPointer(3,2,gl.FLOAT,false,0,0);
        for(const group of surface.groups){
          const tex=surface.textures[group.map];
          gl.uniform1i(l.mapped,tex?2:1);
          gl.uniform3fv(l.tint,group.tint);
          if(tex)gl.bindTexture(gl.TEXTURE_2D,tex);
          gl.drawArrays(gl.TRIANGLES,group.start,group.length);
        }
        gl.disableVertexAttribArray(3);
        gl.uniform1i(l.mapped,0);
      }else gl.drawArrays(gl.TRIANGLES,0,data.length/stride);
    }
  }

  // Depth-buffered fallback for disabled GPU acceleration and older devices.
  function software(){
    const im=ctx.createImageData(width,height), out=im.data;
    const zbuf=new Float32Array(width*height), a=data;
    const sx=spread ? 1/spread[0] : 0, sz=spread ? 1/spread[1] : 0;
    for(let y=0;y<height;y++){
      const v=(height*.5-y)/focus;
      const t=(6*E[1]-(floor??-1))/Math.max(.001,E[1]-v*U[1]);
      for(let x=0;x<width;x++){
        const k=4*(y*width+x), u=(x-.5*width)/focus;
        const gx=(6-t)*E[0]+t*(u*R[0]+v*U[0]), gz=(6-t)*E[2]+t*(u*R[2]+v*U[2]);
        const rad=gx*gx+gz*gz, size=t/focus*2;
        const grid=t>0 && rad<26 && Math.min(Math.abs(3*gx-Math.round(3*gx)),
          Math.abs(3*gz-Math.round(3*gz)))<size?14/(1+.24*rad):0;
        const d=spread ? (gx*sx)**2+(gz*sz)**2 : 30;
        const b=(1+grid/22+.33/(1+34*(u*u+v*v)))*(t>0?1-.71/(1+3*d*d):1);
        out[k]=19*b;out[k+1]=23*b;out[k+2]=29*b;out[k+3]=255;
      }
    }
    const p=new Float64Array(9);
    // Cap fill cost even for pathological files with overlapping triangles.
    let work=settle?7000000:24000000;
    for(let i=0;a&&i<a.length;i+=27){
      for(let j=0;j<9;j+=3){
        const k=i+j*3,x=a[k],y=a[k+1],z=a[k+2],q=1/(6-E[0]*x-E[1]*y-E[2]*z);
        p[j]=width/2+focus*q*(R[0]*x+R[2]*z);
        p[j+1]=height/2-focus*q*(U[0]*x+U[1]*y+U[2]*z);p[j+2]=q;
      }
      const x0=p[0],y0=p[1],x1=p[3],y1=p[4],x2=p[6],y2=p[7];
      const den=(y1-y2)*(x0-x2)+(x2-x1)*(y0-y2);
      if(Math.abs(den)<.0001) continue;
      const n=[a[i+3],a[i+4],a[i+5]],sign=dot(n,E)<0?-1:1;
      const nx=dot(n,R)*sign,ny=dot(n,U)*sign,nz=dot(n,E)*sign;
      let light=.54+.16*ny+.44*Math.max(0,-.52*nx+.83*ny+.58*nz)+.18*Math.max(0,nx);
      if(a[i+7]>.73&&a[i+8]>.8&&a[i+6]<.45) light=Math.max(1,light);
      const rim=48*(1-nz)**3+23*Math.max(0,-.26*nx+.42*ny+.86*nz)**18;
      const c=n.map((e,j)=>view===2?127.5*(1+e):(a[i+6+j]*255*light+rim)*(view ? .32 : 1));
      const group=surface && view===0 && surface.byFace[i/27];
      const tex=group && surface.maps[group.map];
      const xmin=Math.max(0,Math.ceil(Math.min(x0,x1,x2))), xmax=Math.min(width-1,Math.max(x0,x1,x2));
      const ymin=Math.max(0,Math.ceil(Math.min(y0,y1,y2))), ymax=Math.min(height-1,Math.max(y0,y1,y2));
      const edge=view===1 ? .76*Math.max(Math.abs(y1-y2),Math.abs(x2-x1),Math.abs(y0-y2),Math.abs(x0-x2))/Math.abs(den):0;
      if(xmin>xmax || ymin>ymax) continue;
      work-=(Math.floor(xmax)-xmin+1)*(Math.floor(ymax)-ymin+1);
      if(work<0) break;
      for(let y=ymin;y<=ymax;y++) for(let x=xmin;x<=xmax;x++){
        const u=((y1-y2)*(x-x2)+(x2-x1)*(y-y2))/den;
        const v=((y2-y0)*(x-x2)+(x0-x2)*(y-y2))/den,w=1-u-v;
        if(u<0||v<0||w<0) continue;
        const k=y*width+x,z=u*p[2]+v*p[5]+w*p[8];
        if(z<=zbuf[k]) continue;
        zbuf[k]=z;
        if(group){
          let offset=0;
          if(tex){
            const h=i/27*6,uv=surface.uv;
            const tx=(u*p[2]*uv[h]+v*p[5]*uv[h+2]+w*p[8]*uv[h+4])/z;
            const ty=(u*p[2]*uv[h+1]+v*p[5]*uv[h+3]+w*p[8]*uv[h+5])/z;
            offset=4*(Math.floor((ty-Math.floor(ty))*tex.height)*tex.width+Math.floor((tx-Math.floor(tx))*tex.width));
          }
          for(let j=0;j<3;j++)out[4*k+j]=(tex?tex.data[offset+j]:255)*light*group.tint[j]+rim;
          continue;
        }
        const wire=Math.min(u,v,w)<edge;
        out[4*k]=wire?115:c[0];out[4*k+1]=wire?229:c[1];out[4*k+2]=wire?236:c[2];
      }
    }
    ctx.putImageData(im,0,0);
    if(work<0) {
      ctx.fillStyle="#f8c979"; ctx.font="12px system-ui";
      ctx.fillText("Partial preview · excessive overlap",14,height/2);
    }
  }

  function fit(){
    scale=1;
    if(data) {
      camera();
      mx=my=.025;
      for(let i=0;i<data.length;i+=stride) {
        const x=data[i],y=data[i+1],z=data[i+2],d=distance-x*E[0]-y*E[1]-z*E[2];
        mx=Math.max(mx,Math.abs(x*R[0]+z*R[2])/d);
        my=Math.max(my,Math.abs(x*U[0]+y*U[1]+z*U[2])/d);
      }

    }
    schedule();
  }
  function reset(){yaw=.45;pitch=.24;fit();}
  function zoom(factor){scale=clamp(scale*factor,.12,8);interact();}
  function mode(name){view=name==="wire"?1:name==="normals"?2:0;schedule();}
  const pointers=new Map();
  const gap=()=>{const [a,b]=pointers.values();return Math.hypot(a.x-b.x,a.y-b.y)};
  canvas.style.touchAction="none";
  canvas.addEventListener("pointerdown",e=>{
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,e);
  });
  canvas.addEventListener("pointermove",e=>{
    const a=pointers.get(e.pointerId);
    if(!a) return;
    const d=pointers.size===2?gap():0;
    pointers.set(e.pointerId,e);
    if(d>0) zoom(gap()/d);
    if(pointers.size===1){
      yaw-=(e.x-a.x)*.009;
      pitch=clamp(pitch+(e.y-a.y)*.009,-1.535,1.535);
      interact();
    }
  });
  for(const evt of ["lostpointercapture","pointerup","pointercancel"])
    canvas.addEventListener(evt,e=>pointers.delete(e.pointerId));
  canvas.addEventListener("wheel",e=>{
    e.preventDefault();zoom(Math.exp(clamp(-e.deltaY*(e.deltaMode ? .03 : .0015),-.5,.5)));
  },{passive:false});
  canvas.addEventListener("dblclick",reset);
  if(gl){
    init();
    canvas.addEventListener("webglcontextlost",e=>e.preventDefault());
    canvas.addEventListener("webglcontextrestored",()=>{init();schedule()});
  }
  new ResizeObserver(schedule).observe(canvas);
  schedule();
  return {material,set,mode,zoom,fit,reset, sync(state){ ({yaw,pitch,scale,view}=state); schedule(); }};
}
